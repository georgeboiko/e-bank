import { useCallback, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { getAccount, getAccounts, getLedger, openAccount } from "../money";
import { Notice, PageTitle, Pagination, useQuery } from "../ui";
import { accountStates, dateRange, dateTime, entityId, rubles } from "./format";
import { ClientResult } from "./result";

const pageSize = 20;

export function Accounts() {
  const [offset, setOffset] = useState(0);
  const [state, setState] = useState("");
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const [error, setError] = useState("");
  const navigate = useNavigate();
  const result = useQuery(useCallback(
    (signal) => getAccounts({ limit: pageSize, offset, state }, signal), [offset, state],
  ));

  async function createAccount() {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      const account = await openAccount();
      navigate(`/client/accounts/${account.id}`);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Не удалось открыть счёт.");
      result.reload();
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  return (
    <div className="stack">
      <PageTitle title="Мои счета" actions={
        <button type="button" className="button button-primary" disabled={busy}
          onClick={() => void createAccount()}>{busy ? "Открываем…" : "Открыть счёт"}</button>
      } />
      {error && <Notice variant="error">{error}</Notice>}
      <label className="field client-short-field">
        Состояние
        <select value={state} onChange={(event) => {
          setState(event.target.value);
          setOffset(0);
        }}>
          <option value="">Все счета</option>
          {Object.entries(accountStates).map(([key, title]) => <option key={key} value={key}>{title}</option>)}
        </select>
      </label>
      <ClientResult result={result}>{(page) => page.items.length === 0 && !offset ? (
        <Notice variant="empty">{state ? "Счетов с таким состоянием нет." : "У вас пока нет открытых счетов."}</Notice>
      ) : (
        <div className="stack">
          <div className="table-scroll"><table className="data-table">
            <thead><tr><th>Счёт</th><th>Состояние</th><th>Баланс</th><th>В резерве</th><th>Доступно</th></tr></thead>
            <tbody>{page.items.map((account) => (
              <tr key={account.id}>
                <th scope="row"><Link to={`/client/accounts/${account.id}`}>№ {account.id}</Link></th>
                <td>{accountStates[account.state]}</td>
                <td className="numbers">{rubles(account.balance)}</td>
                <td className="numbers">{rubles(account.reservedSum)}</td>
                <td className="numbers">{rubles(account.availableBalance)}</td>
              </tr>
            ))}</tbody>
          </table></div>
          <Pagination limit={page.limit} offset={page.offset} hasMore={page.hasMore} onOffsetChange={setOffset} />
        </div>
      )}</ClientResult>
    </div>
  );
}

export function AccountPage() {
  const id = entityId(useParams().accountId);
  return id === undefined ? (
    <Notice variant="error">Некорректный номер счёта.</Notice>
  ) : (
    <AccountDetails key={id} id={id} />
  );
}

function AccountDetails({ id }: { id: number }) {
  const result = useQuery(useCallback((signal) => getAccount(id, signal), [id]));
  return (
    <div className="stack">
      <div><Link to="/client/accounts">Все счета</Link></div>
      <ClientResult result={result}>{(account) => (
        <>
          <PageTitle title={`Счёт № ${id}`} actions={account.state === "ACTIVE" && (
            <div className="action-row">
              <Link className="button button-primary" to={`/client/transfer?accountId=${id}`}>Перевести</Link>
              <Link className="button button-secondary" to={`/client/topup?accountId=${id}`}>Пополнить</Link>
            </div>
          )} />
          <dl className="panel detail-list">
            <div><dt>Состояние</dt><dd>{accountStates[account.state]}</dd></div>
            <div><dt>Доступно</dt><dd className="numbers">{rubles(account.availableBalance)}</dd></div>
            <div><dt>Баланс</dt><dd className="numbers">{rubles(account.balance)}</dd></div>
            <div><dt>В резерве</dt><dd className="numbers">{rubles(account.reservedSum)}</dd></div>
            <div><dt>Дата открытия</dt><dd>{dateTime(account.openedAt)}</dd></div>
          </dl>
          <div><Link to={`/client/operations?accountId=${id}`}>Переводы и пополнения по счёту</Link></div>
          <Ledger id={id} />
        </>
      )}</ClientResult>
    </div>
  );
}

function Ledger({ id }: { id: number }) {
  const [search, setSearch] = useSearchParams();
  const from = search.get("from") ?? "";
  const to = search.get("to") ?? "";
  const offsetParam = Number(search.get("offset") ?? 0);
  const offset = Number.isSafeInteger(offsetParam) && offsetParam > 0 ? offsetParam : 0;
  const [filterError, setFilterError] = useState("");
  const result = useQuery(useCallback(async (signal) => {
    const dates = dateRange(from, to);
    if (!dates) throw new Error("Проверь даты периода в фильтре.");
    return getLedger(id, { ...dates, limit: pageSize, offset }, signal);
  }, [id, from, to, offset]));

  function applyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const dates = { from: String(form.get("from") ?? ""), to: String(form.get("to") ?? "") };
    if (dates.from && dates.to && dates.from > dates.to) {
      setFilterError("Дата «С» должна быть не позже даты «По».");
      return;
    }
    setFilterError("");
    setSearch(Object.entries(dates).filter(([, value]) => value !== ""));
  }

  return (
    <section className="stack" aria-labelledby="account-ledger">
      <h2 id="account-ledger">Проводки</h2>
      <form className="panel form-grid" key={`${from}:${to}`} onSubmit={applyFilters}>
        <label className="field">С <input type="date" name="from" defaultValue={from} /></label>
        <label className="field">По <input type="date" name="to" defaultValue={to} /></label>
        <div className="form-actions"><button type="submit" className="button button-secondary">Применить</button></div>
      </form>
      {filterError && <Notice variant="error">{filterError}</Notice>}
      <ClientResult result={result}>{(page) => (
        <>
          {page.items.length === 0 ? <Notice variant="empty">Проводок за этот период нет.</Notice> : (
            <div className="table-scroll"><table className="data-table">
              <thead><tr><th>Дата</th><th>Операция</th><th>Сумма</th></tr></thead>
              <tbody>{page.items.map((entry) => (
                <tr key={entry.id}>
                  <td>{dateTime(entry.createdAt)}</td>
                  <td><Link to={`/client/operations/${entry.transferId}`}>№ {entry.transferId}</Link></td>
                  <td className="numbers">{rubles(entry.amount)}</td>
                </tr>
              ))}</tbody>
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
        </>
      )}</ClientResult>
    </section>
  );
}
