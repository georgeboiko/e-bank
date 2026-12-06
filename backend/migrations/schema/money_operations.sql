BEGIN;

CREATE OR REPLACE FUNCTION transfer_limit_usage(p_actor_id text, p_at timestamptz)
RETURNS TABLE (
    daily_used numeric,
    monthly_used numeric,
    daily_resets_at timestamptz,
    monthly_resets_at timestamptz
)
LANGUAGE sql STABLE AS $$
    WITH periods AS (
        SELECT date_trunc('day', p_at AT TIME ZONE 'Europe/Moscow') AS day_start,
               date_trunc('month', p_at AT TIME ZONE 'Europe/Moscow') AS month_start
    )
    SELECT totals.daily_used, totals.monthly_used,
           (periods.day_start + interval '1 day') AT TIME ZONE 'Europe/Moscow',
           (periods.month_start + interval '1 month') AT TIME ZONE 'Europe/Moscow'
    FROM periods
    CROSS JOIN LATERAL (
        SELECT coalesce(sum(t.amount) FILTER (
                   WHERE t.created_at >= periods.day_start AT TIME ZONE 'Europe/Moscow'
               ), 0) AS daily_used,
               coalesce(sum(t.amount), 0) AS monthly_used
        FROM transfer AS t
        JOIN account AS a ON a.id = t.from_account_id
        WHERE a.owner_id = p_actor_id
          AND t.created_at >= periods.month_start AT TIME ZONE 'Europe/Moscow'
          AND t.created_at <= p_at
          AND t.state IN ('FRAUD_CHECK_PENDING', 'COMPLETING', 'COMPLETED', 'RELEASING_FUNDS')
    ) AS totals;
$$;

CREATE OR REPLACE FUNCTION create_transfer(
    p_actor_id text,
    p_from_account_id integer,
    p_to_account_id integer,
    p_amount numeric,
    p_idempotency_key uuid,
    p_event_id uuid,
    p_device_id text DEFAULT NULL,
    p_ip_address inet DEFAULT NULL
)
RETURNS integer LANGUAGE plpgsql AS $$
DECLARE
    sender account%ROWTYPE;
    recipient account%ROWTYPE;
    existing_transfer transfer%ROWTYPE;
    configured_limits transfer_limits%ROWTYPE;
    transfer_id_created integer;
    operation_at timestamptz;
    daily_used numeric;
    monthly_used numeric;
BEGIN
    IF p_amount IS NULL OR p_amount <= 0 OR p_amount = 'NaN'::numeric
       OR p_amount <> round(p_amount, 2) THEN
        RAISE EXCEPTION 'Сумма должна быть положительной и содержать не более двух дробных знаков'
            USING ERRCODE = '22023';
    END IF;
    IF p_from_account_id = p_to_account_id THEN
        RAISE EXCEPTION 'Счета отправителя и получателя должны различаться'
            USING ERRCODE = '22023';
    END IF;
    PERFORM id FROM account
    WHERE owner_id = p_actor_id OR id IN (p_from_account_id, p_to_account_id)
    ORDER BY id FOR UPDATE;

    SELECT * INTO existing_transfer FROM transfer WHERE idempotency_key = p_idempotency_key;
    IF NOT FOUND THEN
        SELECT * INTO sender FROM account WHERE id = p_from_account_id;
        IF NOT FOUND OR sender.type <> 'CLIENT'
           OR sender.owner_id IS DISTINCT FROM p_actor_id THEN
            RAISE EXCEPTION 'Клиентский счёт отправителя не найден или принадлежит другому пользователю'
                USING ERRCODE = 'P0002';
        END IF;
        SELECT * INTO recipient FROM account WHERE id = p_to_account_id;
        IF NOT FOUND OR recipient.type <> 'CLIENT' THEN
            RAISE EXCEPTION 'Клиентский счёт получателя не найден'
                USING ERRCODE = 'P0002';
        END IF;

        operation_at := clock_timestamp();
        INSERT INTO transfer (
            from_account_id, to_account_id, amount, idempotency_key,
            device_id, ip_address, created_at, updated_at
        ) VALUES (
            p_from_account_id, p_to_account_id, p_amount, p_idempotency_key,
            p_device_id, p_ip_address, operation_at, operation_at
        )
        ON CONFLICT (idempotency_key) DO NOTHING
        RETURNING id INTO transfer_id_created;
        IF transfer_id_created IS NULL THEN
            SELECT * INTO existing_transfer FROM transfer
            WHERE idempotency_key = p_idempotency_key;
        END IF;
    END IF;

    IF transfer_id_created IS NULL THEN
        IF NOT EXISTS (
            SELECT 1 FROM account
            WHERE id = existing_transfer.from_account_id
              AND type = 'CLIENT' AND owner_id = p_actor_id
        ) THEN
            RAISE EXCEPTION 'Клиентский счёт отправителя не найден или принадлежит другому пользователю'
                USING ERRCODE = 'P0002';
        END IF;
        IF ROW(existing_transfer.from_account_id, existing_transfer.to_account_id,
               existing_transfer.amount, existing_transfer.device_id)
           IS DISTINCT FROM
           ROW(p_from_account_id, p_to_account_id, p_amount, p_device_id) THEN
            RAISE EXCEPTION 'Ключ идемпотентности уже использован для другого запроса'
                USING ERRCODE = 'P3311';
        END IF;
        RETURN existing_transfer.id;
    END IF;

    IF sender.state <> 'ACTIVE' OR recipient.state <> 'ACTIVE' THEN
        RAISE EXCEPTION 'Оба счёта должны быть активны' USING ERRCODE = 'P3312';
    END IF;
    IF sender.balance - sender.reserved_sum < p_amount THEN
        RAISE EXCEPTION 'Недостаточно доступных средств' USING ERRCODE = 'P3313';
    END IF;

    SELECT * INTO configured_limits FROM transfer_limits WHERE id = 1 FOR SHARE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Лимиты переводов не настроены' USING ERRCODE = 'P3317';
    END IF;

    SELECT u.daily_used, u.monthly_used INTO daily_used, monthly_used
    FROM transfer_limit_usage(p_actor_id, operation_at) AS u;

    IF daily_used + p_amount > configured_limits.daily_limit THEN
        RAISE EXCEPTION 'Превышен дневной лимит переводов' USING ERRCODE = 'P3314';
    END IF;
    IF monthly_used + p_amount > configured_limits.monthly_limit THEN
        RAISE EXCEPTION 'Превышен месячный лимит переводов' USING ERRCODE = 'P3314';
    END IF;

    UPDATE account SET reserved_sum = reserved_sum + p_amount WHERE id = sender.id;
    UPDATE transfer SET state = 'FRAUD_CHECK_PENDING', updated_at = operation_at
    WHERE id = transfer_id_created;

    IF uuid_extract_version(p_event_id) IS DISTINCT FROM 7 THEN
        RAISE EXCEPTION 'Идентификатор события должен быть UUIDv7';
    END IF;

    INSERT INTO outbox_event (event_id, transfer_id, payload, created_at)
    VALUES (p_event_id, transfer_id_created, jsonb_build_object(
        'eventId', p_event_id, 'eventType', 'FraudCheckRequested', 'occurredAt', operation_at,
        'data', jsonb_build_object(
            'transferId', transfer_id_created,
            'fromAccountId', sender.id, 'toAccountId', recipient.id,
            'senderId', sender.owner_id, 'recipientId', recipient.owner_id,
            'amount', p_amount::numeric(19,2), 'deviceId', p_device_id,
            'ipAddress', host(p_ip_address), 'createdAt', operation_at
        )
    ), operation_at);

    RETURN transfer_id_created;
END;
$$;

CREATE OR REPLACE PROCEDURE apply_antifraud_decision(p_payload jsonb)
LANGUAGE plpgsql AS $$
DECLARE
    p_event_id uuid := (p_payload->>'eventId')::uuid;
    p_transfer_id integer := (p_payload->'data'->>'transferId')::integer;
    p_decision text := p_payload->'data'->>'decision';
    p_risk_score integer := (p_payload->'data'->>'riskScore')::integer;
    p_occurred_at timestamptz := (p_payload->>'occurredAt')::timestamptz;
    p_source text := p_payload->'data'->>'source';
    current_transfer transfer%ROWTYPE;
    received_event inbox_event%ROWTYPE;
    inserted_event_id uuid;
    operation_at timestamptz;
BEGIN
    IF jsonb_typeof(p_payload) IS DISTINCT FROM 'object'
       OR p_payload->>'eventType' IS DISTINCT FROM 'FraudDecision'
       OR jsonb_typeof(p_payload->'data') IS DISTINCT FROM 'object'
       OR jsonb_typeof(p_payload->'data'->'triggeredRules') IS DISTINCT FROM 'array' THEN
        RAISE EXCEPTION 'Требуется сообщение FraudDecision с массивом triggeredRules';
    END IF;
    IF uuid_extract_version(p_event_id) IS DISTINCT FROM 7 THEN
        RAISE EXCEPTION 'Идентификатор события должен быть UUIDv7';
    END IF;
    IF p_decision IS NULL OR p_decision NOT IN ('APPROVED', 'REJECTED')
       OR p_risk_score IS NULL OR p_risk_score NOT BETWEEN 0 AND 100
       OR p_occurred_at IS NULL THEN
        RAISE EXCEPTION 'Требуется окончательное решение с баллом 0–100 и временем события';
    END IF;
    IF p_source IS NULL OR p_source NOT IN ('AUTOMATIC', 'ANALYST') THEN
        RAISE EXCEPTION 'Источник решения должен быть AUTOMATIC или ANALYST';
    END IF;

    SELECT * INTO current_transfer FROM transfer WHERE id = p_transfer_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Перевод % не найден', p_transfer_id;
    END IF;

    INSERT INTO inbox_event (event_id, transfer_id, payload)
    VALUES (p_event_id, p_transfer_id, p_payload)
    ON CONFLICT DO NOTHING RETURNING event_id INTO inserted_event_id;

    IF inserted_event_id IS NULL THEN
        SELECT * INTO received_event FROM inbox_event WHERE event_id = p_event_id;
        IF NOT FOUND OR received_event.transfer_id IS DISTINCT FROM p_transfer_id
           OR received_event.payload IS DISTINCT FROM p_payload THEN
            RAISE EXCEPTION 'Событие или перевод уже зарегистрированы с другими данными';
        END IF;
        IF received_event.applied THEN
            RETURN;
        END IF;
    END IF;

    IF current_transfer.state <> 'FRAUD_CHECK_PENDING' THEN
        RAISE EXCEPTION 'Перевод % не ожидает решения антифрода', p_transfer_id;
    END IF;

    operation_at := clock_timestamp();

    IF p_decision = 'APPROVED' THEN
        UPDATE transfer SET state = 'COMPLETING', updated_at = operation_at
        WHERE id = p_transfer_id;
    ELSE
        UPDATE transfer SET state = 'RELEASING_FUNDS', reject_cause = 'ANTIFRAUD_REJECTED',
            updated_at = operation_at WHERE id = p_transfer_id;
    END IF;

    UPDATE inbox_event SET applied = true, processed_at = operation_at
    WHERE event_id = p_event_id;
END;
$$;

CREATE OR REPLACE FUNCTION commit_transfer(p_transfer_id integer)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE
    current_transfer transfer%ROWTYPE;
    sender account%ROWTYPE;
    recipient account%ROWTYPE;
    operation_at timestamptz;
BEGIN
    SELECT * INTO current_transfer FROM transfer WHERE id = p_transfer_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Перевод % не найден', p_transfer_id;
    END IF;
    IF current_transfer.state = 'COMPLETED' THEN
        RETURN;
    END IF;
    IF current_transfer.state <> 'COMPLETING' THEN
        RAISE EXCEPTION 'Перевод % не находится в COMPLETING', p_transfer_id;
    END IF;

    PERFORM id FROM account
    WHERE id IN (current_transfer.from_account_id, current_transfer.to_account_id)
    ORDER BY id FOR UPDATE;
    SELECT * INTO sender FROM account WHERE id = current_transfer.from_account_id;
    SELECT * INTO recipient FROM account WHERE id = current_transfer.to_account_id;
    IF sender.state <> 'ACTIVE' OR recipient.state <> 'ACTIVE' THEN
        RAISE EXCEPTION 'Для исполнения перевода оба счёта должны быть активны';
    END IF;
    operation_at := clock_timestamp();

    IF sender.type = 'CLIENT' THEN
        IF sender.reserved_sum < current_transfer.amount THEN
            RAISE EXCEPTION 'Для перевода % недостаточно зарезервированных средств', p_transfer_id;
        END IF;
        UPDATE account SET reserved_sum = reserved_sum - current_transfer.amount
        WHERE id = sender.id;
    END IF;
    INSERT INTO ledger_entry (transfer_id, account_id, amount, created_at) VALUES
        (p_transfer_id, sender.id, -current_transfer.amount, operation_at),
        (p_transfer_id, recipient.id, current_transfer.amount, operation_at);
    UPDATE transfer SET state = 'COMPLETED', updated_at = operation_at,
        finished_at = operation_at WHERE id = p_transfer_id;
END;
$$;

CREATE OR REPLACE FUNCTION release_funds(p_transfer_id integer)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE
    current_transfer transfer%ROWTYPE;
    sender account%ROWTYPE;
    operation_at timestamptz;
BEGIN
    SELECT * INTO current_transfer FROM transfer WHERE id = p_transfer_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Перевод % не найден', p_transfer_id;
    END IF;
    IF current_transfer.state = 'REJECTED' THEN
        RETURN;
    END IF;
    IF current_transfer.state <> 'RELEASING_FUNDS' THEN
        RAISE EXCEPTION 'Перевод % не находится в RELEASING_FUNDS', p_transfer_id;
    END IF;

    SELECT * INTO sender FROM account
    WHERE id = current_transfer.from_account_id FOR UPDATE;
    IF sender.reserved_sum < current_transfer.amount THEN
        RAISE EXCEPTION 'Для перевода % недостаточно зарезервированных средств', p_transfer_id;
    END IF;
    operation_at := clock_timestamp();

    UPDATE account SET reserved_sum = reserved_sum - current_transfer.amount
    WHERE id = sender.id;
    UPDATE transfer SET state = 'REJECTED', updated_at = operation_at,
        finished_at = operation_at WHERE id = p_transfer_id;
END;
$$;

CREATE OR REPLACE FUNCTION create_topup(
    p_actor_id text,
    p_technical_account_id integer,
    p_to_account_id integer,
    p_amount numeric,
    p_idempotency_key uuid
)
RETURNS integer LANGUAGE plpgsql AS $$
DECLARE
    sender account%ROWTYPE;
    recipient account%ROWTYPE;
    existing_transfer transfer%ROWTYPE;
    transfer_id_created integer;
    operation_at timestamptz;
BEGIN
    IF p_amount IS NULL OR p_amount <= 0 OR p_amount = 'NaN'::numeric
       OR p_amount <> round(p_amount, 2) THEN
        RAISE EXCEPTION 'Сумма должна быть положительной и содержать не более двух дробных знаков' USING ERRCODE = '22023';
    END IF;
    PERFORM id FROM account
    WHERE id IN (p_technical_account_id, p_to_account_id)
    ORDER BY id FOR UPDATE;
    SELECT * INTO existing_transfer FROM transfer WHERE idempotency_key = p_idempotency_key;
    IF FOUND THEN
        IF NOT EXISTS (
            SELECT 1
            FROM account original_sender
            JOIN account original_recipient ON original_recipient.id = existing_transfer.to_account_id
            WHERE original_sender.id = existing_transfer.from_account_id
              AND coalesce(original_sender.owner_id, original_recipient.owner_id) = p_actor_id
        ) THEN
            RAISE EXCEPTION 'Заявка с этим ключом недоступна' USING ERRCODE = 'P0002';
        END IF;
        IF ROW(existing_transfer.from_account_id, existing_transfer.to_account_id, existing_transfer.amount)
           IS DISTINCT FROM ROW(p_technical_account_id, p_to_account_id, p_amount) THEN
            RAISE EXCEPTION 'Ключ идемпотентности уже использован для другого запроса' USING ERRCODE = 'P3311';
        END IF;
        RETURN existing_transfer.id;
    END IF;

    SELECT * INTO sender FROM account WHERE id = p_technical_account_id;
    IF NOT FOUND OR sender.type <> 'TECHNICAL' THEN
        RAISE EXCEPTION 'Технический счёт не найден';
    END IF;
    SELECT * INTO recipient FROM account WHERE id = p_to_account_id;
    IF NOT FOUND OR recipient.type <> 'CLIENT'
       OR recipient.owner_id IS DISTINCT FROM p_actor_id THEN
        RAISE EXCEPTION 'Клиентский счёт получателя не найден или принадлежит другому пользователю' USING ERRCODE = 'P0002';
    END IF;

    IF sender.state <> 'ACTIVE' OR recipient.state <> 'ACTIVE' THEN
        RAISE EXCEPTION 'Оба счёта должны быть активны' USING ERRCODE = 'P3312';
    END IF;
    operation_at := clock_timestamp();

    INSERT INTO transfer (
        from_account_id, to_account_id, amount, idempotency_key, created_at, updated_at
    ) VALUES (
        sender.id, recipient.id, p_amount, p_idempotency_key, operation_at, operation_at
    ) RETURNING id INTO transfer_id_created;
    RETURN transfer_id_created;
END;
$$;

CREATE OR REPLACE FUNCTION register_topup_payment(
    p_transfer_id integer,
    p_external_payment_id text
)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE
    current_transfer transfer%ROWTYPE;
    existing_payment external_payment%ROWTYPE;
BEGIN
    IF p_external_payment_id IS NULL OR btrim(p_external_payment_id) = '' THEN
        RAISE EXCEPTION 'Нужен идентификатор внешнего платежа';
    END IF;
    SELECT * INTO current_transfer FROM transfer WHERE id = p_transfer_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Пополнение % не найдено', p_transfer_id;
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM account WHERE id = current_transfer.from_account_id AND type = 'TECHNICAL'
    ) OR NOT EXISTS (
        SELECT 1 FROM account WHERE id = current_transfer.to_account_id AND type = 'CLIENT'
    ) THEN
        RAISE EXCEPTION 'Перевод % не является пополнением', p_transfer_id;
    END IF;

    SELECT * INTO existing_payment FROM external_payment WHERE transfer_id = p_transfer_id;
    IF FOUND THEN
        IF existing_payment.external_payment_id IS DISTINCT FROM p_external_payment_id THEN
            RAISE EXCEPTION 'Пополнение % связано с другим внешним платежом', p_transfer_id;
        END IF;
        RETURN;
    END IF;
    IF current_transfer.state <> 'PENDING' THEN
        RAISE EXCEPTION 'Пополнение % не находится в PENDING', p_transfer_id;
    END IF;

    INSERT INTO external_payment (transfer_id, amount, external_payment_id)
    VALUES (p_transfer_id, current_transfer.amount, p_external_payment_id);
END;
$$;

CREATE OR REPLACE FUNCTION confirm_topup(
    p_transfer_id integer,
    p_external_payment_id text,
    p_amount numeric,
    p_currency text
)
RETURNS integer LANGUAGE plpgsql AS $$
DECLARE
    current_transfer transfer%ROWTYPE;
    payment external_payment%ROWTYPE;
    sender account%ROWTYPE;
    recipient account%ROWTYPE;
    operation_at timestamptz;
BEGIN
    SELECT * INTO current_transfer FROM transfer WHERE id = p_transfer_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Пополнение % не найдено', p_transfer_id USING ERRCODE = 'P0002';
    END IF;
    SELECT * INTO payment FROM external_payment WHERE transfer_id = p_transfer_id;
    IF NOT FOUND OR payment.external_payment_id IS DISTINCT FROM p_external_payment_id
       OR payment.amount IS DISTINCT FROM p_amount
       OR current_transfer.amount IS DISTINCT FROM p_amount
       OR p_currency IS DISTINCT FROM 'RUB' THEN
        RAISE EXCEPTION 'Идентификатор, сумма или валюта платежа не соответствуют пополнению %',
            p_transfer_id USING ERRCODE = 'P3315';
    END IF;
    IF current_transfer.state IN ('COMPLETING', 'COMPLETED') THEN
        RETURN current_transfer.id;
    END IF;
    IF current_transfer.state <> 'PENDING' THEN
        RAISE EXCEPTION 'Пополнение % не находится в PENDING', p_transfer_id USING ERRCODE = 'P3316';
    END IF;

    PERFORM id FROM account
    WHERE id IN (current_transfer.from_account_id, current_transfer.to_account_id)
    ORDER BY id FOR UPDATE;
    SELECT * INTO sender FROM account WHERE id = current_transfer.from_account_id;
    SELECT * INTO recipient FROM account WHERE id = current_transfer.to_account_id;
    IF sender.type <> 'TECHNICAL' OR recipient.type <> 'CLIENT' THEN
        RAISE EXCEPTION 'Перевод % не является пополнением', p_transfer_id;
    END IF;
    IF sender.state <> 'ACTIVE' OR recipient.state <> 'ACTIVE' THEN
        RAISE EXCEPTION 'Оба счёта должны быть активны' USING ERRCODE = 'P3312';
    END IF;
    operation_at := clock_timestamp();

    UPDATE transfer SET state = 'COMPLETING', updated_at = operation_at
    WHERE id = p_transfer_id;

    RETURN current_transfer.id;
END;
$$;

CREATE OR REPLACE FUNCTION cancel_topup(p_transfer_id integer, p_external_payment_id text)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE
    current_transfer transfer%ROWTYPE;
    registered_payment_id text;
    operation_at timestamptz;
BEGIN
    SELECT * INTO current_transfer FROM transfer WHERE id = p_transfer_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Пополнение % не найдено', p_transfer_id USING ERRCODE = 'P0002';
    END IF;
    SELECT external_payment_id INTO registered_payment_id
    FROM external_payment WHERE transfer_id = p_transfer_id;
    IF registered_payment_id IS DISTINCT FROM p_external_payment_id THEN
        RAISE EXCEPTION 'Внешний платёж не соответствует пополнению %', p_transfer_id USING ERRCODE = 'P3315';
    END IF;
    -- NULL допускает отмену пополнения до регистрации внешнего платежа.
    IF registered_payment_id IS NULL AND NOT EXISTS (
        SELECT 1 FROM account sender CROSS JOIN account recipient
        WHERE sender.id = current_transfer.from_account_id AND sender.type = 'TECHNICAL'
          AND recipient.id = current_transfer.to_account_id AND recipient.type = 'CLIENT'
    ) THEN
        RAISE EXCEPTION 'Перевод % не является пополнением', p_transfer_id USING ERRCODE = 'P3316';
    END IF;
    IF current_transfer.state = 'CANCELLED' THEN
        RETURN;
    END IF;
    IF current_transfer.state <> 'PENDING' THEN
        RAISE EXCEPTION 'Пополнение % не находится в PENDING', p_transfer_id USING ERRCODE = 'P3316';
    END IF;
    operation_at := clock_timestamp();
    UPDATE transfer SET state = 'CANCELLED', updated_at = operation_at,
        finished_at = operation_at WHERE id = p_transfer_id;
END;
$$;

COMMIT;
