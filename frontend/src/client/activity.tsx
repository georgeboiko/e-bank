import { useCallback, useState, type FormEvent } from "react";
import { Link, Navigate, useParams, useSearchParams } from "react-router-dom";
import { getAccounts, getLimitUsage, getOperation, getOperations, type Account, type LimitPeriod } from "../money";
import { Notice, PageTitle, Pagination, useQuery } from "../ui";
import { amountCents, dateRange, dateTime, entityId, moneyInput, operationStates, rubles } from "./format";
import { operationDetails, operationHref, OperationStatus } from "./operation-presentation";
import { ClientResult } from "./result";

const pageSize = 20;
const accountOptions = (signal: AbortSignal) => getAccounts({ limit: 100 }, signal);

export function Activity() {
  const [search, setSearch] = useSearchParams();
  const accountId = search.get("accountId") ?? "";
  const direction = search.get("direction") ?? "";
  const state = search.get("state") ?? "";
  const type = search.get("type") ?? "";
  const from = search.get("from") ?? "";
  const to = search.get("to") ?? "";
  const minAmount = search.get("minAmount") ?? "";
  const maxAmount = search.get("maxAmount") ?? "";
  const offsetParam = Number(search.get("offset") ?? 0);
  const offset = Number.isSafeInteger(offsetParam) && offsetParam > 0 ? offsetParam : 0;
  const [filterError, setFilterError] = useState("");

  const accounts = useQuery(accountOptions);
  const result = useQuery(useCallback(async (signal) => {
    const dates = dateRange(from, to);
    if (!dates) throw new Error("Проверь даты периода в фильтре.");
    const selectedAccount = entityId(accountId);
    if (accountId && !selectedAccount) throw new Error("Проверь номер счёта в фильтре.");
    const minimum = moneyInput(minAmount);
    const maximum = moneyInput(maxAmount);
    if ((minAmount && !minimum) || (maxAmount && !maximum)) {
      throw new Error("Проверь суммы в фильтре.");
    }
    return getOperations({
      accountId: selectedAccount,
      direction: selectedAccount ? direction : undefined,
      state, type, ...dates, minAmount: minimum, maxAmount: maximum,
      limit: pageSize, offset,
    }, signal);
  }, [accountId, direction, state, type, from, to, minAmount, maxAmount, offset]));

  function applyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const next = new URLSearchParams();
    for (const [key, val] of form) {
      const text = String(val).trim();
      if (text) next.set(key, text);
    }

    const start = next.get("from");
    const end = next.get("to");
    if (start && end && start > end) {
      setFilterError("Дата «С» должна быть не позже даты «По».");
      return;
    }
    const min = next.get("minAmount");
    const max = next.get("maxAmount");
    const normalizedMin = min ? moneyInput(min) : undefined;
    const normalizedMax = max ? moneyInput(max) : undefined;
    if ((min && !normalizedMin) || (max && !normalizedMax)) {
      setFilterError("Укажи сумму в рублях, например 2500,50.");
      return;
    }
    if (normalizedMin && normalizedMax && amountCents(normalizedMin) > amountCents(normalizedMax)) {
      setFilterError("Минимальная сумма должна быть не больше максимальной.");
      return;
    }
    setFilterError("");
    setSearch(next);
  }

  const ownAccounts = new Set(accounts.data?.items.map(({ id }) => id));
  return (
    <div className="stack">
      <PageTitle title="Переводы и пополнения" actions={
        <div className="action-row">
          <Link className="button button-primary" to="/client/transfer">Новый перевод</Link>
          <Link className="button button-secondary" to="/client/topup">Пополнить</Link>
        </div>
      } />
      <ActivityFilters key={JSON.stringify([accountId, direction, state, type, from, to, minAmount, maxAmount])}
        accounts={accounts.data?.items ?? []} values={{ accountId, direction, state, type, from, to, minAmount, maxAmount }}
        onSubmit={applyFilters} onClear={() => {
          setFilterError("");
          setSearch({});
        }} />
      {filterError && <Notice variant="error">{filterError}</Notice>}
      <ClientResult result={result}>{(page) => (
        <div className="stack">
          {page.items.length === 0 ? <Notice variant="empty">Операций по этим фильтрам нет.</Notice> : (
            <div className="table-scroll"><table className="data-table">
              <thead><tr><th>Операция</th><th>Дата</th><th>Сумма</th><th>Статус</th></tr></thead>
              <tbody>{page.items.map((operation) => {
                const { sign, title } = operationDetails(operation, ownAccounts);
                return (
                  <tr key={operation.id}>
                    <th scope="row"><Link to={operationHref(operation)}>{title}</Link></th>
                    <td>{dateTime(operation.createdAt)}</td>
                    <td className="numbers">{sign}{rubles(operation.amount)}</td>
                    <td><OperationStatus operation={operation} /></td>
                  </tr>
                );
              })}</tbody>
            </table></div>
          )}
          <Pagination limit={page.limit} offset={page.offset} hasMore={page.hasMore} onOffsetChange={(next) => {
            setSearch((previous) => {
              const params = new URLSearchParams(previous);
              if (next) params.set("offset", String(next));
              else params.delete("offset");
              return params;
            });
          }} />
        </div>
      )}</ClientResult>
    </div>
  );
}

function ActivityFilters({
  accounts, values, onSubmit, onClear,
}: {
  accounts: Account[];
  values: Record<"accountId" | "direction" | "state" | "type" | "from" | "to" | "minAmount" | "maxAmount", string>;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onClear: () => void;
}) {
  const [accountId, setAccountId] = useState(values.accountId);

  return (
    <form className="panel form-grid" onSubmit={onSubmit}>
      <label className="field">
        Счёт
        <select name="accountId" value={accountId} onChange={(event) => setAccountId(event.target.value)}>
          <option value="">Все счета</option>
          {accounts.map(({ id }) => <option value={id} key={id}>Счёт № {id}</option>)}
          {accountId && !accounts.some(({ id }) => String(id) === accountId) &&
            <option value={accountId}>Счёт № {accountId}</option>}
        </select>
      </label>
      <label className="field">
        Направление
        <select name="direction" key={accountId} disabled={!accountId}
          defaultValue={accountId === values.accountId ? values.direction : ""}>
          <option value="">Любое</option>
          <option value="INCOMING">Входящие</option>
          <option value="OUTGOING">Исходящие</option>
        </select>
      </label>
      <label className="field">
        Тип
        <select name="type" defaultValue={values.type}>
          <option value="">Все операции</option>
          <option value="TRANSFER">Переводы</option>
          <option value="TOPUP">Пополнения</option>
        </select>
      </label>
      <label className="field">
        Статус
        <select name="state" defaultValue={values.state}>
          <option value="">Любой</option>
          {Object.entries(operationStates).map(([key, title]) => <option key={key} value={key}>{title}</option>)}
        </select>
      </label>
      <label className="field">С <input type="date" name="from" defaultValue={values.from} /></label>
      <label className="field">По <input type="date" name="to" defaultValue={values.to} /></label>
      <label className="field">От, ₽ <input name="minAmount" inputMode="decimal" defaultValue={values.minAmount} /></label>
      <label className="field">До, ₽ <input name="maxAmount" inputMode="decimal" defaultValue={values.maxAmount} /></label>
      <div className="form-actions action-row">
        <button type="submit" className="button button-primary">Применить</button>
        <button type="reset" className="button button-secondary" onClick={onClear}>Сбросить</button>
      </div>
    </form>
  );
}

export function TransferPage() {
  const id = entityId(useParams().transferId);
  return id === undefined ? (
    <Notice variant="error">Некорректный номер операции.</Notice>
  ) : (
    <TransferDetails key={id} id={id} />
  );
}

function TransferDetails({ id }: { id: number }) {
  const result = useQuery(useCallback((signal) => getOperation(id, signal), [id]));
  return (
    <div className="stack">
      <div><Link to="/client/operations">Все операции</Link></div>
      <ClientResult result={result}>{(operation) => operation.type === "TOPUP" ? (
        <Navigate replace to={operationHref(operation)} />
      ) : (
        <div className="stack">
          <PageTitle title={`Перевод № ${id}`} actions={
            <button type="button" className="button button-secondary" onClick={result.reload}>Обновить статус</button>
          } />
          <dl className="panel detail-list">
            <div><dt>Статус</dt><dd><OperationStatus operation={operation} /></dd></div>
            <div><dt>Сумма</dt><dd className="numbers">{rubles(operation.amount)}</dd></div>
            <div><dt>Со счёта</dt><dd>№ {operation.fromAccountId}</dd></div>
            <div><dt>На счёт</dt><dd>№ {operation.toAccountId}</dd></div>
            <div><dt>Создан</dt><dd>{dateTime(operation.createdAt)}</dd></div>
            <div><dt>Обновлён</dt><dd>{dateTime(operation.updatedAt)}</dd></div>
            {operation.finishedAt && <div><dt>Завершён</dt><dd>{dateTime(operation.finishedAt)}</dd></div>}
          </dl>
          {operation.rejectCause === "ANTIFRAUD_REJECTED" &&
            <Notice variant="info">Антифрод отклонил перевод.</Notice>}
        </div>
      )}</ClientResult>
    </div>
  );
}

export function LimitsPage() {
  const result = useQuery(getLimitUsage);
  return (
    <div className="stack">
      <PageTitle title="Лимиты переводов" />
      <ClientResult result={result}>{({ daily, monthly, timeZone }) => (
        <div className="split">
          <LimitCard title="За день" period={daily} timeZone={timeZone} />
          <LimitCard title="За месяц" period={monthly} timeZone={timeZone} />
        </div>
      )}</ClientResult>
    </div>
  );
}

function LimitCard({ title, period, timeZone }: { title: string; period: LimitPeriod; timeZone: string }) {
  const limit = amountCents(period.limit);
  const used = amountCents(period.used);
  const percent = limit > 0n ? Math.min(Number(used * 100n / limit), 100) : 0;
  const resetsAt = new Intl.DateTimeFormat("ru-RU", {
    day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", timeZone,
  }).format(new Date(period.resetsAt));
  return (
    <section className="panel stack">
      <h2>{title}</h2>
      <progress className="client-progress" max={100} value={percent} aria-label={`Использовано ${title.toLowerCase()}`} />
      <dl className="detail-list">
        <div><dt>Лимит</dt><dd className="numbers">{rubles(period.limit)}</dd></div>
        <div><dt>Использовано</dt><dd className="numbers">{rubles(period.used)}</dd></div>
        <div><dt>Осталось</dt><dd className="numbers">{rubles(period.remaining)}</dd></div>
        <div><dt>Обновится</dt><dd>{resetsAt} МСК</dd></div>
      </dl>
    </section>
  );
}
