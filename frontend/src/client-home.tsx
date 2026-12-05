import { ArrowUpRight, Plus } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { accountStates, amountParts, dateTime, rubles } from "./client/format";
import { operationDetails, operationHref, OperationStatus } from "./client/operation-presentation";
import { ClientResult } from "./client/result";
import { loadDashboard, type Account, type DashboardData } from "./money";
import { useQuery } from "./ui";

function AccountSummary({ accounts, selected }: { accounts: Account[]; selected: Account }) {
  const [selectedId, setSelectedId] = useState(selected.id);
  const account = accounts.find(({ id }) => id === selectedId) ?? selected;
  const available = amountParts(account.availableBalance);

  return (
    <section className="summary" aria-labelledby="balance-heading">
      <div className="balance">
        <h1 id="balance-heading">Доступно на счёте</h1>
        <p className="balance-amount" aria-live="polite">
          {available.whole}<span>,{available.fraction}&nbsp;₽</span>
        </p>
        <div className="action-row">
          <Link className="button button-primary balance-link" to={`/client/transfer?accountId=${account.id}`}>
            Перевести <ArrowUpRight size={16} aria-hidden="true" />
          </Link>
          <Link className="button button-secondary balance-link" to={`/client/topup?accountId=${account.id}`}>
            Пополнить <Plus size={16} aria-hidden="true" />
          </Link>
        </div>
      </div>
      <section className="account-panel" id="accounts" aria-labelledby="accounts-heading">
        <h2 id="accounts-heading">{accounts.length === 1 ? `Счёт № ${account.id}` : "Счета"}</h2>
        {accounts.length > 1 && (
          <ul className="account-options">
            {accounts.map((option) => (
              <li key={option.id}>
                <button type="button" aria-pressed={option.id === account.id}
                  onClick={() => setSelectedId(option.id)}>
                  <span>Счёт № {option.id}</span>
                  <span>{rubles(option.availableBalance)}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {account.state !== "ACTIVE" && <p className="account-state">{accountStates[account.state]}</p>}
        <dl className="account-values">
          <div><dt>Баланс</dt><dd>{rubles(account.balance)}</dd></div>
          <div><dt>В резерве</dt><dd>{rubles(account.reservedSum)}</dd></div>
        </dl>
        <Link className="client-panel-link" to={`/client/accounts/${account.id}`}>Проводки по счёту</Link>
      </section>
    </section>
  );
}

function RecentOperations({ operations, accounts }: DashboardData) {
  const ownAccounts = new Set(accounts.map(({ id }) => id));

  return (
    <section className="operations" id="operations" aria-labelledby="operations-heading">
      <div className="toolbar">
        <h2 id="operations-heading">Последние операции</h2>
        <Link to="/client/operations">Вся история</Link>
      </div>
      {operations.length === 0 ? (
        <p className="section-empty">Операций пока нет.</p>
      ) : (
        <ul className="operation-list">
          {operations.map((operation) => {
            const { title, sign, Icon } = operationDetails(operation, ownAccounts);
            return (
              <li key={operation.id} className="operation">
                <div className="operation-description">
                  <span className="operation-icon"><Icon size={17} aria-hidden="true" /></span>
                  <div>
                    <Link to={operationHref(operation)}><strong>{title}</strong></Link>
                    <time dateTime={operation.createdAt}>{dateTime(operation.createdAt)}</time>
                  </div>
                </div>
                <span className="operation-amount">{sign}{rubles(operation.amount)}</span>
                <OperationStatus operation={operation} />
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

export function ClientHome() {
  const result = useQuery(loadDashboard);
  return (
    <ClientResult result={result}>{({ accounts, operations }) => {
      const selected = accounts.find(({ state }) => state === "ACTIVE") ?? accounts[0];
      return (
        <div id="overview">
          {selected ? <AccountSummary accounts={accounts} selected={selected} /> : (
            <section className="no-accounts" id="accounts" aria-labelledby="accounts-heading">
              <h1 id="accounts-heading">Мои счета</h1>
              <p>У вас пока нет открытых счетов.</p>
              <div><Link className="button button-primary" to="/client/accounts">Открыть счёт</Link></div>
            </section>
          )}
          <RecentOperations accounts={accounts} operations={operations} />
        </div>
      );
    }}</ClientResult>
  );
}
