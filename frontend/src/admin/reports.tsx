import { useCallback, useState, type FormEvent, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api, queryString } from "../api";
import type { AntifraudSummary } from "../antifraud/analytics";
import { antifraudPath } from "../antifraud/types";
import type { AccountState, OperationState } from "../money";
import { Notice, PageTitle, useQuery } from "../ui";
import { DateFields, FilterForm, PageResults, StatusNotice } from "./components";
import {
  amount, auditTime, date, inputTime, moneyApi, numberOf, operationStates,
  usePagedQuery, usersApi, validPeriod, type AuditEvent,
} from "./model";

type UserAnalytics = {
  enabledUsers: number;
  disabledUsers: number;
  loginCount: number;
  uniqueLoggedInUsers: number;
  administrativeActionCount: number;
};

type MoneyAnalytics = {
  createdTransferCount: number;
  transfersByState: Record<OperationState, number>;
  completedShare: number;
  rejectedShare: number;
  turnover: string;
  topupTurnover: string;
  accountsByState: Record<AccountState, number>;
};

const integer = new Intl.NumberFormat("ru-RU");
const percent = new Intl.NumberFormat("ru-RU", { style: "percent", maximumFractionDigits: 1 });
const userAuditFilters = ["from", "to", "actorId", "userId", "action"] as const;
const moneyAuditFilters = ["from", "to", "actorId", "accountId", "action"] as const;

const auditActions: Record<string, string> = {
  USER_BLOCKED: "Пользователь заблокирован",
  USER_UNBLOCKED: "Блокировка пользователя снята",
  USER_ROLES_CHANGED: "Роли изменены",
  USER_SESSIONS_TERMINATED: "Сессии завершены",
  ACCOUNT_BLOCKED: "Счёт заблокирован",
  ACCOUNT_UNBLOCKED: "Блокировка счёта снята",
  ACCOUNT_CLOSED: "Счёт закрыт",
  LIMIT_CHANGED: "Лимиты изменены",
  TRANSFER_CREATED: "Операция создана",
  TRANSFER_STATE_CHANGED: "Состояние операции изменено",
};

const actorTypes: Record<AuditEvent["actorType"], string> = {
  USER: "Пользователь",
  ANALYST: "Аналитик",
  ADMIN: "Администратор",
  SYSTEM: "Система",
};

function Stat({ label, children }: { label: string; children: ReactNode }) {
  return <div><dt>{label}</dt><dd className="numbers">{children}</dd></div>;
}

function MoneyReport({ report }: { report: MoneyAnalytics }) {
  const transferStates = Object.keys(operationStates) as OperationState[];
  const max = Math.max(1, ...Object.values(report.transfersByState));

  return (
    <div className="stack">
      <dl className="admin-stats">
        <Stat label="Оборот">{amount(report.turnover)}</Stat>
        <Stat label="Оборот пополнений">{amount(report.topupTurnover)}</Stat>
        <Stat label="Создано операций">{integer.format(report.createdTransferCount)}</Stat>
        <Stat label="Доля выполненных">{percent.format(report.completedShare)}</Stat>
        <Stat label="Доля отклонённых">{percent.format(report.rejectedShare)}</Stat>
      </dl>
      <section className="stack">
        <h3>Операции по состояниям</h3>
        <ul className="admin-bars">
          {transferStates.map((state) => {
            const count = report.transfersByState[state];
            return (
              <li key={state}>
                <span>{operationStates[state]}</span>
                <meter aria-label={operationStates[state]} min={0} max={max} value={count} />
                <span className="numbers">{integer.format(count)}</span>
              </li>
            );
          })}
        </ul>
      </section>
      <section className="stack">
        <h3>Клиентские счета сейчас</h3>
        <dl className="admin-stats">
          <Stat label="Активные">{integer.format(report.accountsByState.ACTIVE)}</Stat>
          <Stat label="Заблокированные">{integer.format(report.accountsByState.BLOCKED)}</Stat>
          <Stat label="Закрытые">{integer.format(report.accountsByState.CLOSED)}</Stat>
        </dl>
      </section>
    </div>
  );
}

function UserReport({ report }: { report: UserAnalytics }) {
  return (
    <div className="stack">
      <dl className="admin-stats">
        <Stat label="Активные пользователи сейчас">{integer.format(report.enabledUsers)}</Stat>
        <Stat label="Заблокированные пользователи сейчас">{integer.format(report.disabledUsers)}</Stat>
        <Stat label="Входы за период">{integer.format(report.loginCount)}</Stat>
        <Stat label="Вошедшие пользователи за период">{integer.format(report.uniqueLoggedInUsers)}</Stat>
        <Stat label="Действия администраторов за период">{integer.format(report.administrativeActionCount)}</Stat>
      </dl>
    </div>
  );
}

export function AnalyticsPage() {
  const [period, setPeriod] = useState(() => {
    const now = new Date();
    return { from: inputTime(new Date(now.getTime() - 7 * 86_400_000)), to: inputTime(now) };
  });
  const [issue, setIssue] = useState("");
  const filters = { from: auditTime(period.from), to: auditTime(period.to) };
  const query = queryString(filters);
  const antifraudQuery = queryString({ ...filters, topLimit: 1 });
  const loadMoney = useCallback((signal: AbortSignal) => api<MoneyAnalytics>(moneyApi + "/analytics" + query, { signal }), [query]);
  const loadUser = useCallback((signal: AbortSignal) => api<UserAnalytics>(usersApi + "/analytics" + query, { signal }), [query]);
  const loadAntifraud = useCallback((signal: AbortSignal) => api<AntifraudSummary>(
    antifraudPath + "/analytics" + antifraudQuery, { signal },
  ), [antifraudQuery]);
  const money = useQuery(loadMoney);
  const user = useQuery(loadUser);
  const antifraud = useQuery(loadAntifraud);

  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const from = String(form.get("from"));
    const to = String(form.get("to"));
    if (!validPeriod(from, to, 31)) {
      setIssue("Выбери период до 31 суток. Начало должно быть раньше окончания.");
      return;
    }
    setIssue("");
    setPeriod({ from, to });
  }

  return (
    <div className="stack admin-workspace">
      <PageTitle title="Аналитика" actions={
        <Link className="button button-secondary" to={"/admin/antifraud/analytics" + query}>Аналитика антифрода</Link>
      } />
      <form className="panel stack" onSubmit={apply}>
        <div className="form-grid"><DateFields from={period.from} to={period.to} required /></div>
        {issue && <Notice variant="error">{issue}</Notice>}
        <div className="form-actions"><button type="submit" className="button button-primary">Показать</button></div>
      </form>
      <section className="panel stack">
        <h2>Финансы</h2>
        <StatusNotice {...money} />
        {!money.loading && !money.error && money.data && <MoneyReport report={money.data} />}
      </section>
      <section className="panel stack">
        <h2>Пользователи и входы</h2>
        <StatusNotice {...user} />
        {!user.loading && !user.error && user.data && <UserReport report={user.data} />}
      </section>
      <section className="panel stack">
        <h2>Антифрод</h2>
        <StatusNotice {...antifraud} />
        {!antifraud.loading && !antifraud.error && antifraud.data && (
          <dl className="admin-stats">
            <Stat label="Проверок за период">{integer.format(antifraud.data.checkCount)}</Stat>
            <Stat label="Ожидают ручного решения">{integer.format(antifraud.data.openReviewCount)}</Stat>
            <Stat label="Автоматически отклонено">{integer.format(antifraud.data.checksByAutomaticDecision.REJECTED)}</Stat>
          </dl>
        )}
      </section>
    </div>
  );
}

function AuditObject({ event }: { event: AuditEvent }) {
  const id = event.objectId;
  if (!id) return <>{event.objectType}</>;
  switch (event.objectType) {
    case "USER":
      return <Link className="admin-id" to={`/admin/users/${encodeURIComponent(id)}`}>{id}</Link>;
    case "ACCOUNT":
      return <Link to={`/admin/accounts/${encodeURIComponent(id)}`}>Счёт № {id}</Link>;
    case "TRANSFER":
      return <Link to={`/admin/operations/${encodeURIComponent(id)}`}>Операция № {id}</Link>;
    case "TRANSFER_LIMITS":
      return <Link to="/admin/limits">Лимиты переводов</Link>;
    default:
      return <>{event.objectType} · {id}</>;
  }
}

export function AuditPage() {
  const [params] = useSearchParams();
  const user = params.get("service") === "user";
  const query = usePagedQuery<AuditEvent>(user ? usersApi + "/audit" : moneyApi + "/audit", user ? userAuditFilters : moneyAuditFilters);
  return (
    <div className="stack admin-workspace">
      <PageTitle title="Аудит" />
      <nav className="action-row" aria-label="Журналы аудита">
        <Link className={`button ${!user ? "button-primary" : "button-secondary"}`} to="/admin/audit?service=money" aria-current={!user ? "page" : undefined}>Финансы</Link>
        <Link className={`button ${user ? "button-primary" : "button-secondary"}`} to="/admin/audit?service=user" aria-current={user ? "page" : undefined}>Пользователи</Link>
        <Link className="button button-secondary" to="/admin/antifraud/audit">Антифрод</Link>
      </nav>
      <FilterForm
        key={user ? "users" : "money"}
        filters={query.filters}
        onApply={query.setFilters}
        validate={(values) => values.accountId && !numberOf(values.accountId) ? "Проверь номер счёта." : ""}
      >
        <DateFields from={query.filters.from} to={query.filters.to} />
        <label className="field">ID исполнителя<input name="actorId" defaultValue={query.filters.actorId} /></label>
        {user
          ? <label className="field">ID пользователя<input name="userId" defaultValue={query.filters.userId} /></label>
          : <label className="field">Счёт<input name="accountId" inputMode="numeric" defaultValue={query.filters.accountId} /></label>}
        <label className="field">Код действия<input name="action" defaultValue={query.filters.action} placeholder={user ? "USER_BLOCKED" : "LIMIT_CHANGED"} /></label>
      </FilterForm>
      <PageResults query={query} empty="Событий по выбранным фильтрам нет.">
        {(events) => (
          <div className="table-scroll">
            <table className="data-table">
              <thead><tr><th>Время</th><th>Действие</th><th>Исполнитель</th><th>Объект</th><th>Данные</th></tr></thead>
              <tbody>
                {events.map((event) => (
                  <tr key={event.id}>
                    <td>{date(event.occurredAt)}</td>
                    <td>{auditActions[event.action] || event.action}<small className="admin-subtext">{auditActions[event.action] && event.action}</small></td>
                    <td>
                      {actorTypes[event.actorType]}
                      {event.actorId && <small className="admin-subtext"><Link className="admin-id" to={`/admin/users/${encodeURIComponent(event.actorId)}`}>{event.actorId}</Link></small>}
                    </td>
                    <td><AuditObject event={event} /></td>
                    <td>
                      {Object.keys(event.details).length > 0 ? (
                        <details className="admin-audit-data">
                          <summary>Детали</summary>
                          <pre>{JSON.stringify(event.details, null, 2)}</pre>
                        </details>
                      ) : "—"}
                    </td>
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
