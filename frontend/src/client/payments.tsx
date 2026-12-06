import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Link, Navigate, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { ApiError } from "../api";
import { currentSubject } from "../auth";
import {
  createTopup, createTransfer, getAccounts, getTopup, refreshTopup,
  type Account, type Topup, type TopupDraft, type TransferDraft,
} from "../money";
import { Notice, PageTitle, useQuery } from "../ui";
import { amountCents, dateTime, entityId, moneyInput, rubles } from "./format";
import { OperationStatus } from "./operation-presentation";
import { ClientResult } from "./result";

type PaymentKind = "transfer" | "topup";
type Attempt =
  | { kind: "transfer"; key: string; draft: TransferDraft }
  | { kind: "topup"; key: string; draft: TopupDraft };

function sessionValue(name: string) {
  const subject = currentSubject();
  if (!subject) return null;
  try {
    return sessionStorage.getItem(`ebank:client:${subject}:${name}`);
  } catch {
    return null;
  }
}

function saveSessionValue(name: string, value: string | null) {
  const subject = currentSubject();
  if (!subject) return;
  try {
    const key = `ebank:client:${subject}:${name}`;
    if (value === null) sessionStorage.removeItem(key);
    else sessionStorage.setItem(key, value);
  } catch {
    // The form still holds its pending attempt if tab storage is unavailable.
  }
}

function pendingAttempt(kind: PaymentKind): Attempt | null {
  const saved = sessionValue(kind);
  if (!saved) return null;
  try {
    const value = JSON.parse(saved) as Attempt | null;
    return value?.kind === kind && value.key && value.draft?.amount ? value : null;
  } catch {
    return null;
  }
}

function browserDeviceId(): string | undefined {
  try {
    const storageKey = "ebank:deviceId";
    const value = localStorage.getItem(storageKey);
    if (value && /^[0-9a-f-]{36}$/i.test(value)) return value;
    const id = crypto.randomUUID();
    localStorage.setItem(storageKey, id);
    return id;
  } catch {
    return undefined;
  }
}

const activeAccounts = (signal: AbortSignal) => getAccounts({ state: "ACTIVE", limit: 100 }, signal);

export function PaymentPage({ kind }: { kind: PaymentKind }) {
  const [search] = useSearchParams();
  const paymentReturn = kind === "topup" && search.get("return") === "1";
  if (paymentReturn) {
    const id = entityId(sessionValue("payment-return"));
    return <Navigate replace to={id ? `/client/topups/${id}?fromPayment=1` : "/client/operations?type=TOPUP"} />;
  }
  return <PaymentDraftPage key={kind} kind={kind} accountId={search.get("accountId")} />;
}

function PaymentDraftPage({ kind, accountId }: { kind: PaymentKind; accountId: string | null }) {
  const accounts = useQuery(activeAccounts);
  return (
    <div className="stack">
      <PageTitle title={kind === "transfer" ? "Новый перевод" : "Пополнение через ЮKassa"} />
      <ClientResult result={accounts}>{({ items }) => (
        <PaymentForm key={accountId ?? undefined} kind={kind} accounts={items} accountId={accountId} />
      )}</ClientResult>
    </div>
  );
}

function PaymentForm({ kind, accounts, accountId }: { kind: PaymentKind; accounts: Account[]; accountId: string | null }) {
  const [attempt, setAttempt] = useState(() => pendingAttempt(kind));
  const savedAccount = attempt?.kind === "transfer" ? attempt.draft.fromAccountId : attempt?.draft.accountId;
  const requestedAccount = entityId(accountId);
  const initialAccount = savedAccount ?? (accountId === null
    ? accounts[0]?.id
    : accounts.find(({ id }) => id === requestedAccount)?.id);
  const [source, setSource] = useState(initialAccount ? String(initialAccount) : "");
  const [destination, setDestination] = useState(attempt?.kind === "transfer" ? String(attempt.draft.toAccountId) : "");
  const [amount, setAmount] = useState(attempt?.draft.amount ?? "");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const mounted = useRef(false);
  const navigate = useNavigate();

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  function prepareAttempt(): Attempt | null {
    const from = entityId(source);
    const normalized = moneyInput(amount);
    if (!from || !accounts.some(({ id }) => id === from)) {
      setError("Выбери активный счёт.");
      return null;
    }
    if (!normalized || amountCents(normalized) <= 0n) {
      setError("Укажи положительную сумму в рублях, например 2500,50.");
      return null;
    }
    if (typeof crypto.randomUUID !== "function") {
      setError("Открой E‑Bank по HTTPS или на localhost для создания операции.");
      return null;
    }
    const key = crypto.randomUUID();
    if (kind === "topup") {
      return { kind, key, draft: { accountId: from, amount: normalized } };
    }
    const to = entityId(destination);
    if (!to || to === from) {
      setError("Укажи номер счёта получателя. Счета должны различаться.");
      return null;
    }
    return { kind, key, draft: { fromAccountId: from, toAccountId: to, amount: normalized, deviceId: browserDeviceId() } };
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending.current) return;
    setError("");
    const request = attempt ?? prepareAttempt();
    if (!request) return;
    pending.current = true;
    setBusy(true);
    setAttempt(request);
    saveSessionValue(kind, JSON.stringify(request));
    try {
      const created = request.kind === "topup"
        ? await createTopup(request.draft, request.key)
        : await createTransfer(request.draft, request.key);
      if (pendingAttempt(kind)?.key === request.key) saveSessionValue(kind, null);
      if (mounted.current) {
        navigate(`/client/${request.kind === "topup" ? "topups" : "operations"}/${created.id}`, { replace: true });
      }
    } catch (failure) {
      const unauthenticated = failure instanceof ApiError && failure.status === 401;
      const definitive = failure instanceof ApiError && failure.status >= 400 && failure.status < 500
        && !unauthenticated && failure.status !== 408 && failure.status !== 429;
      if (definitive) {
        if (pendingAttempt(kind)?.key === request.key) saveSessionValue(kind, null);
        setAttempt(null);
      }
      setError(failure instanceof Error ? failure.message : "Не удалось выполнить операцию.");
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  if (!attempt && accounts.length === 0) {
    return (
      <div className="stack">
        <Notice variant="empty">Для операции нужен активный счёт.</Notice>
        <div><Link className="button button-secondary" to="/client/accounts">Мои счета</Link></div>
      </div>
    );
  }

  return (
    <form className="panel stack client-payment-form" onSubmit={(event) => void submit(event)}>
      {attempt && !busy && <Notice variant="info">Предыдущая попытка могла дойти до банка. Повтори запрос с теми же данными, чтобы получить результат операции.</Notice>}
      {error && <Notice variant="error">{error}</Notice>}
      {!attempt && !source && accountId !== null && !error &&
        <Notice variant="error">Счёт из ссылки недоступен. Выбери активный счёт.</Notice>}
      <label className="field">
        {kind === "transfer" ? "Счёт списания" : "Счёт пополнения"}
        <select value={source} onChange={(event) => setSource(event.target.value)} disabled={busy || !!attempt} required>
          <option value="" disabled>Выбрать счёт</option>
          {accounts.map(({ id, availableBalance }) => (
            <option value={id} key={id}>Счёт № {id} · {rubles(availableBalance)}</option>
          ))}
          {source && !accounts.some(({ id }) => String(id) === source) &&
            <option value={source}>Счёт № {source}</option>}
        </select>
      </label>
      {kind === "transfer" && (
        <label className="field">
          Счёт получателя
          <input value={destination} onChange={(event) => setDestination(event.target.value)}
            inputMode="numeric" disabled={busy || !!attempt} required />
        </label>
      )}
      <label className="field">
        Сумма, ₽
        <input value={amount} onChange={(event) => setAmount(event.target.value)}
          inputMode="decimal" disabled={busy || !!attempt} required />
      </label>
      <div className="form-actions action-row">
        <button type="submit" className="button button-primary" disabled={busy}>
          {busy ? "Отправляем…" : attempt ? "Повторить запрос" : kind === "transfer" ? "Отправить перевод" : "Создать заявку"}
        </button>
        <Link className="button button-secondary" to="/client/operations">История операций</Link>
      </div>
    </form>
  );
}

export function TopupPage() {
  const id = entityId(useParams().topupId);
  return id === undefined ? (
    <Notice variant="error">Некорректный номер пополнения.</Notice>
  ) : (
    <TopupDetails key={id} id={id} />
  );
}

function confirmationLink(value: string | null) {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

function TopupDetails({ id }: { id: number }) {
  const result = useQuery(useCallback((signal) => getTopup(id, signal), [id]));
  const [search, setSearch] = useSearchParams();
  const returnedFromPayment = search.get("fromPayment") === "1";
  const initialState = result.data?.state;
  const [checked, setChecked] = useState<Topup | null>(null);
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const [error, setError] = useState("");

  const verifyPayment = useCallback(async () => {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      setChecked(await refreshTopup(id));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Не удалось проверить оплату.");
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }, [id]);

  useEffect(() => {
    if (!returnedFromPayment || !initialState) return;
    setSearch((previous) => {
      const next = new URLSearchParams(previous);
      next.delete("fromPayment");
      return next;
    }, { replace: true });
    if (initialState === "PENDING") void verifyPayment();
  }, [returnedFromPayment, initialState, setSearch, verifyPayment]);

  return (
    <div className="stack">
      <div><Link to="/client/operations?type=TOPUP">Все пополнения</Link></div>
      <PageTitle title={`Пополнение № ${id}`} />
      {error && <Notice variant="error">{error}</Notice>}
      <ClientResult result={result}>{(initial) => {
        const topup = checked ?? initial;
        const href = topup.state === "PENDING" ? confirmationLink(topup.confirmationUrl) : null;
        return (
          <div className="stack">
            <dl className="panel detail-list">
              <div><dt>Статус</dt><dd><OperationStatus operation={{ state: topup.state, type: "TOPUP" }} /></dd></div>
              <div><dt>Сумма</dt><dd className="numbers">{rubles(topup.amount)}</dd></div>
              <div><dt>Счёт</dt><dd><Link to={`/client/accounts/${topup.accountId}`}>№ {topup.accountId}</Link></dd></div>
              <div><dt>Создано</dt><dd>{dateTime(topup.createdAt)}</dd></div>
              <div><dt>Обновлено</dt><dd>{dateTime(topup.updatedAt)}</dd></div>
              {topup.finishedAt && <div><dt>Завершено</dt><dd>{dateTime(topup.finishedAt)}</dd></div>}
            </dl>
            <div className="action-row">
              {href && <a className="button button-primary" href={href} referrerPolicy="no-referrer"
                onClick={() => saveSessionValue("payment-return", String(id))}>Перейти к оплате</a>}
              {topup.state === "PENDING" && <button type="button" className="button button-secondary" disabled={busy}
                onClick={() => void verifyPayment()}>{busy ? "Проверяем…" : "Проверить оплату"}</button>}
              {topup.state === "COMPLETING" && <button type="button" className="button button-secondary"
                onClick={() => { setChecked(null); result.reload(); }}>Обновить статус</button>}
            </div>
          </div>
        );
      }}</ClientResult>
    </div>
  );
}
