import { ArrowDown, ArrowDownLeft, ArrowLeftRight, ArrowUpRight, Clock3 } from "lucide-react";
import { useEffect, useState } from "react";
import { accessToken, SessionExpiredError, signIn } from "./auth";
import { loadDashboard, MoneyApiError, type Account, type DashboardData, type Operation } from "./money";

type DashboardState =
  | { kind: "loading" }
  | { kind: "ready"; data: DashboardData }
  | { kind: "error"; sessionExpired: boolean };

const integerFormat = new Intl.NumberFormat("ru-RU");
const timeFormat = new Intl.DateTimeFormat("ru-RU", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
});

function amountParts(value: string) {
  const [whole, fraction = ""] = value.split(".");
  // PostgreSQL numeric(19,2) can exceed the exact range of a JavaScript number.
  const sign = whole.startsWith("-") ? "−" : "";
  return {
    whole: sign + integerFormat.format(BigInt(whole.replace(/^-/, ""))),
    fraction: fraction.padEnd(2, "0"),
  };
}

function rubles(value: string) {
  const { whole, fraction } = amountParts(value);
  return `${whole},${fraction}\u00a0₽`;
}

function AccountSummary({ accounts, selected }: { accounts: Account[]; selected: Account }) {
  const [selectedId, setSelectedId] = useState(selected.id);
  const account = accounts.find(({ id }) => id === selectedId) ?? selected;
  const available = amountParts(account.availableBalance);
  const accountStates = { ACTIVE: "Активен", BLOCKED: "Заблокирован", CLOSED: "Закрыт" };

  return (
    <section className="summary" aria-labelledby="balance-heading">
      <div className="balance">
        <h1 id="balance-heading">Доступно на счёте</h1>
        <p className="balance-amount" aria-live="polite">
          {available.whole}<span>,{available.fraction}&nbsp;₽</span>
        </p>
        <a className="button button-primary balance-link" href="#operations">
          Последние операции <ArrowDown size={16} aria-hidden="true" />
        </a>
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
      </section>
    </section>
  );
}

function operationDetails(operation: Operation, ownAccounts: Set<number>) {
  const { fromAccountId, toAccountId, type } = operation;
  if (type === "TOPUP") {
    return { title: "Пополнение через ЮKassa", sign: "+", Icon: ArrowDownLeft };
  }
  const fromOwnAccount = ownAccounts.has(fromAccountId);
  const toOwnAccount = ownAccounts.has(toAccountId);
  if (fromOwnAccount && toOwnAccount) {
    return { title: `Между своими счетами № ${fromAccountId} и № ${toAccountId}`, sign: "", Icon: ArrowLeftRight };
  }
  if (fromOwnAccount) {
    return { title: `Перевод на счёт № ${toAccountId}`, sign: "−", Icon: ArrowUpRight };
  }
  if (toOwnAccount) {
    return { title: `Перевод со счёта № ${fromAccountId}`, sign: "+", Icon: ArrowDownLeft };
  }
  return { title: `Перевод № ${operation.id}`, sign: "", Icon: ArrowLeftRight };
}

function OperationStatus({ operation }: { operation: Operation }) {
  const states = {
    PENDING: operation.type === "TOPUP" ? "Ожидает оплаты" : "Ожидает обработки",
    FRAUD_CHECK_PENDING: "На проверке",
    COMPLETING: "Обрабатывается",
    RELEASING_FUNDS: "Снимаем резерв",
    COMPLETED: "Выполнено",
    REJECTED: "Отклонено",
    CANCELLED: "Отменено",
  };

  return (
    <span className="operation-status" data-state={operation.state}>
      {operation.state === "FRAUD_CHECK_PENDING" && <Clock3 size={13} aria-hidden="true" />}
      {states[operation.state]}
    </span>
  );
}

function RecentOperations({ operations, accounts }: DashboardData) {
  const ownAccounts = new Set(accounts.map(({ id }) => id));

  return (
    <section className="operations" id="operations" aria-labelledby="operations-heading">
      <h2 id="operations-heading">Последние операции</h2>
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
                    <strong>{title}</strong>
                    <time dateTime={operation.createdAt}>{timeFormat.format(new Date(operation.createdAt))}</time>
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
  const [state, setState] = useState<DashboardState>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [loginFailed, setLoginFailed] = useState(false);

  useEffect(() => {
    const request = new AbortController();
    void accessToken()
      .then((token) => loadDashboard(token, request.signal))
      .then((data) => {
        if (!request.signal.aborted) {
          setState({ kind: "ready", data });
        }
      })
      .catch((error: unknown) => {
        if (!request.signal.aborted) {
          const sessionExpired = error instanceof SessionExpiredError
            || (error instanceof MoneyApiError && error.status === 401);
          setState({ kind: "error", sessionExpired });
        }
      });
    return () => request.abort();
  }, [attempt]);

  if (state.kind === "loading") {
    return (
      <main className="page entry-page" id="overview">
        <p role="status">Загружаем счета и операции…</p>
      </main>
    );
  }

  if (state.kind === "error") {
    return (
      <main className="page entry-page" id="overview">
        <h1>{state.sessionExpired ? "Сессия истекла" : "Не удалось загрузить счета и операции"}</h1>
        {state.sessionExpired ? (
          <button type="button" className="button button-primary" onClick={() => {
            setLoginFailed(false);
            void signIn().catch(() => setLoginFailed(true));
          }}>
            Войти снова
          </button>
        ) : (
          <button type="button" className="button button-primary" onClick={() => {
            setState({ kind: "loading" });
            setAttempt(attempt + 1);
          }}>
            Повторить
          </button>
        )}
        {loginFailed && <p role="alert">Не удалось открыть страницу входа.</p>}
      </main>
    );
  }

  const { accounts, operations } = state.data;
  const selected = accounts.find(({ state }) => state === "ACTIVE") ?? accounts[0];
  return (
    <main className="page" id="overview">
      {selected ? <AccountSummary accounts={accounts} selected={selected} /> : (
        <section className="no-accounts" id="accounts" aria-labelledby="accounts-heading">
          <h1 id="accounts-heading">Мои счета</h1>
          <p>У вас пока нет открытых счетов.</p>
        </section>
      )}
      <RecentOperations accounts={accounts} operations={operations} />
    </main>
  );
}
