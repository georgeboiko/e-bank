import { useCallback, useState, type FormEvent } from "react";
import { Link, useParams } from "react-router-dom";
import { api } from "../api";
import type { Account, AccountState, LedgerEntry, Operation } from "../money";
import { Notice, PageTitle, useQuery } from "../ui";
import { ActionNotice, ConfirmAction, DateFields, FilterForm, PageResults, StateBadge, StatusNotice } from "./components";
import {
  accountStates, amount, date, moneyApi, numberOf, operationStates, operationTypes, parseMoney,
  useAdminAction, usePagedQuery, type TransferLimits,
} from "./model";

const accountFilters = ["state", "ownerId"] as const;
const ledgerFilters = ["from", "to"] as const;
const operationFilters = ["accountId", "userId", "state", "type", "direction", "from", "to", "minAmount", "maxAmount"] as const;
const accountOptions = Object.keys(accountStates) as AccountState[];

function AccountStatus({ state }: { state: AccountState }) {
  return <StateBadge tone={state === "ACTIVE" ? "success" : state === "BLOCKED" ? "warning" : undefined}>{accountStates[state]}</StateBadge>;
}

function OperationStatus({ operation }: { operation: Operation }) {
  const { state, type } = operation;
  const text = state === "PENDING" && type === "TOPUP" ? "Ожидает оплаты" : operationStates[state];
  const tone = state === "COMPLETED" ? "success" : state === "REJECTED" || state === "CANCELLED" ? "error" : "warning";
  return <StateBadge tone={tone}>{text}</StateBadge>;
}

function AccountName({ id }: { id: number }) {
  return <Link to={`/admin/accounts/${id}`}>№ {id}</Link>;
}

function OperationName({ id }: { id: number }) {
  return <Link to={`/admin/operations/${id}`}>№ {id}</Link>;
}

export function AccountsPage() {
  const query = usePagedQuery<Account>(moneyApi + "/accounts", accountFilters);
  return (
    <div className="stack admin-workspace">
      <PageTitle title="Счета" />
      <FilterForm filters={query.filters} onApply={query.setFilters}>
        <label className="field">
          ID владельца
          <input name="ownerId" defaultValue={query.filters.ownerId} />
        </label>
        <label className="field">
          Состояние
          <select name="state" defaultValue={query.filters.state}>
            <option value="">Любое</option>
            {accountOptions.map((state) => <option key={state} value={state}>{accountStates[state]}</option>)}
          </select>
        </label>
      </FilterForm>
      <PageResults query={query} empty="Счета не найдены.">
        {(accounts) => (
          <div className="table-scroll">
            <table className="data-table">
              <thead><tr><th>Счёт</th><th>Владелец</th><th>Состояние</th><th>Баланс</th><th>Доступно</th></tr></thead>
              <tbody>
                {accounts.map((account) => (
                  <tr key={account.id}>
                    <td><AccountName id={account.id} /><small className="admin-subtext">{date(account.openedAt)}</small></td>
                    <td>
                      {account.ownerId
                        ? <Link className="admin-id" to={`/admin/users/${encodeURIComponent(account.ownerId)}`}>{account.ownerId}</Link>
                        : "Технический счёт"}
                    </td>
                    <td><AccountStatus state={account.state} /></td>
                    <td className="numbers admin-money">{amount(account.balance)}</td>
                    <td className="numbers admin-money">{amount(account.availableBalance)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </PageResults>
    </div>
  );
}

export function AccountPage() {
  const { accountId } = useParams();
  const id = numberOf(accountId);
  const endpoint = moneyApi + "/accounts/" + id;
  const load = useCallback((signal: AbortSignal) =>
    id ? api<Account>(endpoint, { signal }) : Promise.resolve(null), [endpoint, id]);
  const query = useQuery(load);
  const ledger = usePagedQuery<LedgerEntry>(endpoint + "/ledger", ledgerFilters, id !== null);
  const action = useAdminAction(query.reload);
  const [confirmClose, setConfirmClose] = useState(false);
  const account = query.data;
  const disabled = action.pending || query.loading || !!query.error;

  function setState(state: AccountState) {
    setConfirmClose(false);
    void action.run(
      () => api(endpoint + "/state", { method: "PATCH", body: JSON.stringify({ state }) }),
      "Состояние счёта обновлено.",
    );
  }

  function updateState(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const state = new FormData(event.currentTarget).get("state") as AccountState;
    if (state === account?.state) return;
    if (state === "CLOSED") setConfirmClose(true);
    else setState(state);
  }

  if (!id) return <Notice variant="error">Некорректный номер счёта.</Notice>;
  return (
    <div className="stack admin-workspace">
      <Link className="admin-back" to="/admin/accounts">← Счета</Link>
      <PageTitle title={`Счёт № ${id}`} actions={
        <div className="action-row">
          <Link className="button button-secondary" to={`/admin/operations?accountId=${id}`}>Операции</Link>
          <Link className="button button-secondary" to={`/admin/audit?service=money&accountId=${id}`}>Аудит</Link>
        </div>
      } />
      <StatusNotice {...query} />
      <ActionNotice action={action} />
      {account && (
        <>
          <div className="split admin-details">
            <section className="panel stack">
              <h2>Сведения о счёте</h2>
              <dl className="detail-list">
                <div><dt>Тип</dt><dd>{account.type === "CLIENT" ? "Клиентский" : "Технический"}</dd></div>
                <div><dt>Владелец</dt><dd>{account.ownerId ? <Link className="admin-id" to={`/admin/users/${encodeURIComponent(account.ownerId)}`}>{account.ownerId}</Link> : "—"}</dd></div>
                <div><dt>Открыт</dt><dd>{date(account.openedAt)}</dd></div>
                <div><dt>Состояние</dt><dd><AccountStatus state={account.state} /></dd></div>
              </dl>
            </section>
            <section className="panel stack">
              <h2>Баланс</h2>
              <dl className="detail-list numbers">
                <div><dt>Доступно</dt><dd>{amount(account.availableBalance)}</dd></div>
                <div><dt>На счёте</dt><dd>{amount(account.balance)}</dd></div>
                <div><dt>В резерве</dt><dd>{amount(account.reservedSum)}</dd></div>
              </dl>
              {account.state !== "CLOSED" && (confirmClose ? (
                <ConfirmAction
                  message="Закрыть счёт? Закрытый счёт нельзя открыть повторно."
                  label="Закрыть счёт" pending={disabled}
                  onConfirm={() => setState("CLOSED")} onCancel={() => setConfirmClose(false)}
                />
              ) : (
                <form className="admin-inline-form" key={account.state} onSubmit={updateState}>
                  <label className="field">
                    Новое состояние
                    <select name="state" defaultValue={account.state} disabled={disabled}>
                      {accountOptions.map((state) => <option key={state} value={state}>{accountStates[state]}</option>)}
                    </select>
                  </label>
                  <button type="submit" className="button button-primary" disabled={disabled}>Сохранить</button>
                </form>
              ))}
            </section>
          </div>
          <section className="stack" aria-label="Проводки по счёту">
            <h2>Проводки</h2>
            <FilterForm filters={ledger.filters} onApply={ledger.setFilters}>
              <DateFields from={ledger.filters.from} to={ledger.filters.to} />
            </FilterForm>
            <PageResults query={ledger} empty="Проводок за этот период нет.">
              {(entries) => (
                <div className="table-scroll">
                  <table className="data-table">
                    <thead><tr><th>Проводка</th><th>Операция</th><th>Сумма</th><th>Время</th></tr></thead>
                    <tbody>
                      {entries.map((entry) => (
                        <tr key={entry.id}>
                          <td>№ {entry.id}</td><td><OperationName id={entry.transferId} /></td>
                          <td className="numbers admin-money">{amount(entry.amount)}</td><td>{date(entry.createdAt)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </PageResults>
          </section>
        </>
      )}
    </div>
  );
}

function validateOperations(values: Record<string, string>) {
  if (values.direction && !values.accountId) return "Для выбора направления укажи счёт.";
  if (values.accountId && !numberOf(values.accountId)) return "Проверь номер счёта.";
  const min = parseMoney(values.minAmount);
  const max = parseMoney(values.maxAmount);
  if ((values.minAmount.trim() && !min) || (values.maxAmount.trim() && !max)) return "Укажи суммы с точностью до двух знаков после запятой.";
  if (min && max && min.cents > max.cents) return "Минимальная сумма больше максимальной.";
  return "";
}

export function OperationsPage() {
  const query = usePagedQuery<Operation>(moneyApi + "/transfers", operationFilters);
  return (
    <div className="stack admin-workspace">
      <PageTitle title="Операции" />
      <FilterForm filters={query.filters} onApply={query.setFilters} validate={validateOperations}>
        <label className="field">Счёт<input name="accountId" inputMode="numeric" defaultValue={query.filters.accountId} /></label>
        <label className="field">ID клиента<input name="userId" defaultValue={query.filters.userId} /></label>
        <label className="field">
          Направление по счёту
          <select name="direction" defaultValue={query.filters.direction}>
            <option value="">Любое</option><option value="INCOMING">Входящие</option><option value="OUTGOING">Исходящие</option>
          </select>
        </label>
        <label className="field">
          Тип операции
          <select name="type" defaultValue={query.filters.type}>
            <option value="">Любой</option>
            {Object.entries(operationTypes).map(([type, label]) => <option key={type} value={type}>{label}</option>)}
          </select>
        </label>
        <label className="field">
          Состояние
          <select name="state" defaultValue={query.filters.state}>
            <option value="">Любое</option>
            {Object.entries(operationStates).map(([state, label]) => <option key={state} value={state}>{label}</option>)}
          </select>
        </label>
        <DateFields from={query.filters.from} to={query.filters.to} />
        <label className="field">Сумма от, ₽<input name="minAmount" inputMode="decimal" defaultValue={query.filters.minAmount} /></label>
        <label className="field">Сумма до, ₽<input name="maxAmount" inputMode="decimal" defaultValue={query.filters.maxAmount} /></label>
      </FilterForm>
      <PageResults query={query} empty="Операции по выбранным фильтрам не найдены.">
        {(operations) => (
          <div className="table-scroll">
            <table className="data-table">
              <thead><tr><th>Операция</th><th>Отправитель</th><th>Получатель</th><th>Сумма</th><th>Состояние</th></tr></thead>
              <tbody>
                {operations.map((operation) => (
                  <tr key={operation.id}>
                    <td>
                      <OperationName id={operation.id} /> {operationTypes[operation.type]}
                      <small className="admin-subtext">{date(operation.createdAt)}</small>
                    </td>
                    <td><AccountName id={operation.fromAccountId} /></td><td><AccountName id={operation.toAccountId} /></td>
                    <td className="numbers admin-money">{amount(operation.amount)}</td><td><OperationStatus operation={operation} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </PageResults>
    </div>
  );
}

export function OperationPage() {
  const { transferId } = useParams();
  const id = numberOf(transferId);
  const load = useCallback((signal: AbortSignal) =>
    id ? api<Operation>(`${moneyApi}/transfers/${id}`, { signal }) : Promise.resolve(null), [id]);
  const query = useQuery(load);
  const operation = query.data;

  if (!id) return <Notice variant="error">Некорректный номер операции.</Notice>;
  return (
    <div className="stack admin-workspace">
      <Link className="admin-back" to="/admin/operations">← Операции</Link>
      <PageTitle
        title={`${operation ? operationTypes[operation.type] : "Операция"} № ${id}`}
        actions={<button type="button" className="button button-secondary" disabled={query.loading} onClick={query.reload}>Обновить</button>}
      />
      <StatusNotice {...query} />
      {operation && (
        <section className="panel">
          <dl className="detail-list">
            <div><dt>Сумма</dt><dd className="numbers">{amount(operation.amount)}</dd></div>
            <div><dt>Состояние</dt><dd><OperationStatus operation={operation} /></dd></div>
            <div><dt>Со счёта</dt><dd><AccountName id={operation.fromAccountId} /></dd></div>
            <div><dt>На счёт</dt><dd><AccountName id={operation.toAccountId} /></dd></div>
            <div><dt>Создана</dt><dd>{date(operation.createdAt)}</dd></div>
            <div><dt>Обновлена</dt><dd>{date(operation.updatedAt)}</dd></div>
            <div><dt>Завершена</dt><dd>{date(operation.finishedAt)}</dd></div>
            {operation.rejectCause && <div><dt>Причина отклонения</dt><dd>Отклонена антифродом</dd></div>}
          </dl>
        </section>
      )}
    </div>
  );
}

export function LimitsPage() {
  const load = useCallback((signal: AbortSignal) => api<TransferLimits>(moneyApi + "/limits", { signal }), []);
  const query = useQuery(load);
  const action = useAdminAction(query.reload);
  const [issue, setIssue] = useState("");
  const limits = query.data;
  const disabled = action.pending || query.loading || !!query.error;

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const daily = parseMoney(String(form.get("dailyLimit")));
    const monthly = parseMoney(String(form.get("monthlyLimit")));
    if (!daily || !monthly || daily.cents <= 0n || monthly.cents <= 0n) {
      setIssue("Введи положительные суммы с точностью до копейки.");
      return;
    }
    setIssue("");
    void action.run(
      () => api(moneyApi + "/limits", { method: "PUT", body: JSON.stringify({ dailyLimit: daily.text, monthlyLimit: monthly.text }) }),
      "Лимиты сохранены.",
    );
  }

  return (
    <div className="stack admin-workspace">
      <PageTitle title="Лимиты переводов" description="Общие лимиты для всех клиентов. Расход считается отдельно для каждого клиента." />
      <StatusNotice {...query} />
      {issue && <Notice variant="error">{issue}</Notice>}
      <ActionNotice action={action} />
      {limits && (
        <form className="panel stack" onSubmit={save} key={limits.dailyLimit + ":" + limits.monthlyLimit}>
          <div className="form-grid">
            <label className="field">На сутки, ₽<input required name="dailyLimit" inputMode="decimal" defaultValue={limits.dailyLimit} disabled={disabled} /></label>
            <label className="field">На месяц, ₽<input required name="monthlyLimit" inputMode="decimal" defaultValue={limits.monthlyLimit} disabled={disabled} /></label>
          </div>
          <div className="form-actions"><button type="submit" className="button button-primary" disabled={disabled}>Сохранить лимиты</button></div>
        </form>
      )}
    </div>
  );
}
