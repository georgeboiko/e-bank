import { useCallback, useState, type FormEvent, type ReactNode } from "react";
import { Link, Navigate, NavLink, Route, Routes, useParams } from "react-router-dom";
import { api, queryString } from "../api";
import { Notice, PageTitle, Pagination, useQuery } from "../ui";
import { Analytics } from "./analytics";
import { GraphExplorer } from "./graph";
import { Rules } from "./rules";
import {
  amountLabel, antifraudPath, decisions, pageSize, readFields, ruleNames, statuses, timeLabel,
  type AuditEvent, type Check, type CheckSummary, type Decision, type Page, type ReviewCase,
} from "./types";
import "./antifraud.css";

type Props = {
  basePath: string;
  canDecide: boolean;
  canConfigure: boolean;
  currentUserId?: string;
};

const sectionLinks = [
  ["reviews", "Очередь"],
  ["checks", "Проверки"],
  ["graph", "Граф"],
  ["rules", "Правила"],
  ["analytics", "Аналитика"],
  ["audit", "Аудит"],
];

export function AntifraudWorkspace({ basePath, canDecide, canConfigure, currentUserId }: Props) {
  return (
    <div className="fraud-workspace stack">
      {canConfigure && <nav className="fraud-nav action-row" aria-label="Разделы антифрода">
        {sectionLinks.map(([path, label]) => (
          <NavLink key={path} to={basePath + "/" + path}>{label}</NavLink>
        ))}
      </nav>}
      <Routes>
        <Route index element={<Navigate to="reviews" replace />} />
        <Route path="reviews" element={<ReviewQueue basePath={basePath} />} />
        <Route path="reviews/:caseId" element={
          <ReviewRoute basePath={basePath} canDecide={canDecide} currentUserId={currentUserId} />
        } />
        <Route path="checks" element={<CheckHistory basePath={basePath} />} />
        <Route path="checks/:checkId" element={<CheckRoute basePath={basePath} />} />
        <Route path="graph" element={<GraphExplorer />} />
        <Route path="rules" element={<Rules canConfigure={canConfigure} />} />
        <Route path="analytics" element={<Analytics basePath={basePath} />} />
        {canConfigure && <Route path="audit" element={<AuditTrail basePath={basePath} standalone />} />}
        <Route path="*" element={<Notice variant="error">Раздел антифрода не найден.</Notice>} />
      </Routes>
    </div>
  );
}

function usePage<T>(path: string) {
  const [offset, setOffset] = useState(0);
  const [filters, setFilters] = useState<Record<string, string>>({});
  const [filterError, setFilterError] = useState("");
  const url = antifraudPath + path + queryString({ ...filters, limit: pageSize, offset });
  const result = useQuery(useCallback((signal) => api<Page<T>>(url, { signal }), [url]));
  function applyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = readFields(event.currentTarget);
    if (!fields) {
      setFilterError("Проверь даты периода.");
      return;
    }
    setFilterError("");
    setFilters(fields);
    setOffset(0);
  }
  return { ...result, offset, setOffset, applyFilters, filterError };
}

function Loadable({ loading, error, reload, children }: {
  loading: boolean;
  error: Error | null;
  reload: () => void;
  children?: ReactNode;
}) {
  if (loading) return <p className="muted" role="status">Загрузка…</p>;
  if (error) return (
    <Notice variant="error">
      <div className="action-row">
        <span>{error.message}</span>
        <button type="button" className="button button-secondary" onClick={reload}>Повторить</button>
      </div>
    </Notice>
  );
  return children;
}

function PeriodInputs() {
  return (
    <>
      <label className="field">Начало периода<input type="datetime-local" name="from" /></label>
      <label className="field">Конец периода<input type="datetime-local" name="to" /></label>
    </>
  );
}

function ReviewQueue({ basePath }: { basePath: string }) {
  const result = usePage<ReviewCase>("/review-cases");
  return (
    <>
      <PageTitle title="Очередь рассмотрений" />
      <form className="panel form-grid" onSubmit={result.applyFilters}>
        <label className="field">Статус
          <select name="status" defaultValue="">
            <option value="">Все незакрытые</option>
            {Object.entries(statuses).map(([value, name]) => <option key={value} value={value}>{name}</option>)}
          </select>
        </label>
        <label className="field">ID аналитика<input name="analystId" /></label>
        <PeriodInputs />
        <div className="form-actions"><button className="button button-secondary">Применить фильтры</button></div>
        {result.filterError && <Notice variant="error">{result.filterError}</Notice>}
      </form>
      <Loadable {...result}>
        {result.data && (
          <section className="panel stack">
            {result.data.items.length === 0 ? <Notice variant="empty">Карточек по фильтру нет.</Notice> : (
              <div className="table-scroll">
                <table className="data-table">
                  <thead><tr><th>Карточка</th><th>Перевод</th><th>Статус</th><th>Аналитик</th><th>Создана</th><th>Решение</th></tr></thead>
                  <tbody>
                    {result.data.items.map((item) => (
                      <tr key={item.id}>
                        <td><Link to={basePath + "/reviews/" + item.id}>№ {item.id}</Link></td>
                        <td>№ {item.transferId}</td>
                        <td><span className="badge" data-state={item.status}>{statuses[item.status]}</span></td>
                        <td className="fraud-identifier">{item.analystId ?? "—"}</td>
                        <td>{timeLabel(item.createdAt)}</td>
                        <td>{item.decision ? decisions[item.decision] : "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <Pagination limit={result.data.limit} offset={result.offset} hasMore={result.data.hasMore} onOffsetChange={result.setOffset} />
          </section>
        )}
      </Loadable>
    </>
  );
}

function ReviewRoute({ basePath, canDecide, currentUserId }: Pick<Props, "basePath" | "canDecide" | "currentUserId">) {
  const { caseId = "" } = useParams();
  return <ReviewDetail key={caseId} caseId={caseId} basePath={basePath} canDecide={canDecide} currentUserId={currentUserId} />;
}

function ReviewDetail({ caseId, basePath, canDecide, currentUserId }: Pick<Props, "basePath" | "canDecide" | "currentUserId"> & { caseId: string }) {
  const path = antifraudPath + "/review-cases/" + encodeURIComponent(caseId);
  const query = useQuery(useCallback((signal) => api<ReviewCase>(path, { signal }), [path]));
  const [updated, setUpdated] = useState<ReviewCase>();
  const [pending, setPending] = useState(false);
  const [mutationError, setMutationError] = useState("");
  const data = updated ?? query.data;
  const canAct = canDecide && data?.status !== "CLOSED"
    && (!data?.analystId || !currentUserId || data.analystId === currentUserId);

  async function mutate(action: "claim" | "decision", decision?: Decision, comment?: string | null) {
    if (pending) return;
    setPending(true);
    setMutationError("");
    try {
      setUpdated(await api<ReviewCase>(path + "/" + action, {
        method: "POST",
        body: decision ? JSON.stringify({ decision, comment }) : undefined,
      }));
    } catch (error) {
      setMutationError(error instanceof Error ? error.message : "Не удалось выполнить действие.");
      query.reload();
      setUpdated(undefined);
    } finally {
      setPending(false);
    }
  }

  function decide(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const decision = form.get("decision");
    if (decision === "APPROVED" || decision === "REJECTED") {
      void mutate("decision", decision, String(form.get("comment") ?? "").trim() || null);
    }
  }

  return (
    <>
      <PageTitle title={"Рассмотрение № " + caseId} actions={
        <Link className="button button-secondary" to={basePath + "/reviews"}>К очереди</Link>
      } />
      <Loadable {...query}>
        {data && (
          <>
            <section className="panel stack">
              <h2>Карточка рассмотрения</h2>
              <dl className="detail-list">
                <div><dt>Перевод</dt><dd>№ {data.transferId}</dd></div>
                <div><dt>Статус</dt><dd><span className="badge" data-state={data.status}>{statuses[data.status]}</span></dd></div>
                <div><dt>Аналитик</dt><dd className="fraud-identifier">{data.analystId ?? "Не назначен"}</dd></div>
                <div><dt>Создана</dt><dd>{timeLabel(data.createdAt)}</dd></div>
                <div><dt>Решение</dt><dd>{data.decision ? decisions[data.decision] : "Ожидается"}</dd></div>
                {data.decidedAt && <div><dt>Закрыта</dt><dd>{timeLabel(data.decidedAt)}</dd></div>}
                {data.comment && <div><dt>Комментарий</dt><dd className="fraud-comment">{data.comment}</dd></div>}
              </dl>
              {canAct && (
                <form className="form-grid" onSubmit={decide}>
                  <label className="field">Решение
                    <select name="decision" required defaultValue="" disabled={pending}>
                      <option value="" disabled>Выбрать</option>
                      <option value="APPROVED">Одобрить</option>
                      <option value="REJECTED">Отклонить</option>
                    </select>
                  </label>
                  <label className="field">Комментарий<textarea name="comment" rows={2} disabled={pending} /></label>
                  <div className="form-actions action-row">
                    {data.status === "OPEN" && (
                      <button type="button" className="button button-secondary" disabled={pending} onClick={() => void mutate("claim")}>
                        Взять в работу
                      </button>
                    )}
                    <button className="button button-primary" disabled={pending}>Зафиксировать решение</button>
                  </div>
                </form>
              )}
              {mutationError && <Notice variant="error">{mutationError}</Notice>}
            </section>
            <CheckSections basePath={basePath} checkId={String(data.checkId)} revision={data.decidedAt ?? data.status} />
          </>
        )}
      </Loadable>
    </>
  );
}

function CheckHistory({ basePath }: { basePath: string }) {
  const result = usePage<CheckSummary>("/checks");
  return (
    <>
      <PageTitle title="История проверок" />
      <form className="panel form-grid" onSubmit={result.applyFilters}>
        <label className="field">№ перевода<input type="number" min={1} name="transferId" /></label>
        <label className="field">ID участника<input name="userId" /></label>
        <label className="field">Счёт отправителя<input type="number" min={1} name="fromAccountId" /></label>
        <label className="field">Счёт получателя<input type="number" min={1} name="toAccountId" /></label>
        <label className="field">Автоматическое решение
          <select name="automaticDecision" defaultValue="">
            <option value="">Любое</option>
            {Object.entries(decisions).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <label className="field">Минимум баллов<input type="number" min={0} max={100} name="minScore" /></label>
        <label className="field">Максимум баллов<input type="number" min={0} max={100} name="maxScore" /></label>
        <PeriodInputs />
        <div className="form-actions"><button className="button button-secondary">Применить фильтры</button></div>
        {result.filterError && <Notice variant="error">{result.filterError}</Notice>}
      </form>
      <Loadable {...result}>
        {result.data && (
          <section className="panel stack">
            {result.data.items.length === 0 ? <Notice variant="empty">Проверок по фильтру нет.</Notice> : (
              <div className="table-scroll">
                <table className="data-table">
                  <thead><tr><th>Проверка</th><th>Перевод</th><th>Риск</th><th>Автоматическое решение</th><th>Итог</th><th>Время</th></tr></thead>
                  <tbody>{result.data.items.map((check) => (
                    <tr key={check.id}>
                      <td><Link to={basePath + "/checks/" + check.id}>№ {check.id}</Link></td>
                      <td>№ {check.transferId}</td>
                      <td className="numbers">{check.riskScore} / 100</td>
                      <td><span className="badge" data-state={check.automaticDecision}>{decisions[check.automaticDecision]}</span></td>
                      <td>{check.finalDecision ? decisions[check.finalDecision] : "Ожидается"}</td>
                      <td>{timeLabel(check.checkedAt)}</td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            )}
            <Pagination limit={result.data.limit} offset={result.offset} hasMore={result.data.hasMore} onOffsetChange={result.setOffset} />
          </section>
        )}
      </Loadable>
    </>
  );
}

function CheckRoute({ basePath }: { basePath: string }) {
  const { checkId = "" } = useParams();
  return (
    <>
      <PageTitle title={"Проверка № " + checkId} actions={
        <Link className="button button-secondary" to={basePath + "/checks"}>К проверкам</Link>
      } />
      <CheckSections key={checkId} basePath={basePath} checkId={checkId} />
    </>
  );
}

function CheckSections({ basePath, checkId, revision }: { basePath: string; checkId: string; revision?: string }) {
  const path = antifraudPath + "/checks/" + encodeURIComponent(checkId);
  return <CheckSectionsContents key={path + (revision ?? "")} basePath={basePath} checkId={checkId} path={path} />;
}

function CheckSectionsContents({ basePath, checkId, path }: { basePath: string; checkId: string; path: string }) {
  const result = useQuery(useCallback((signal) => api<Check>(path, { signal }), [path]));
  const check = result.data;
  if (!check) return <Loadable {...result} />;
  const { transfer, rules } = check;
  const geoStatus = { FRESH: "Актуальные", CACHED: "Из кэша", STALE: "Устаревшие", MISSING: "Нет данных" };
  const ruleStatus = { TRIGGERED: "Сработало", NOT_TRIGGERED: "Не сработало", SKIPPED: "Пропущено" };
  return (
    <Loadable {...result}>
      <div className="split">
        <section className="panel stack">
          <h2>Проверка № {check.id}</h2>
          <dl className="detail-list">
            <div><dt>Оценка риска</dt><dd className="numbers">{check.riskScore} / 100</dd></div>
            <div><dt>Автоматическое решение</dt><dd>{decisions[check.automaticDecision]}</dd></div>
            <div><dt>Итоговое решение</dt><dd>{check.finalDecision ? decisions[check.finalDecision] : "Ожидается"}</dd></div>
            <div>
              <dt>Источник решения</dt>
              <dd>{check.decisionSource === "ANALYST" ? "Аналитик" : check.decisionSource === "AUTOMATIC" ? "Правила" : "—"}</dd>
            </div>
            <div><dt>Проверена</dt><dd>{timeLabel(check.checkedAt)}</dd></div>
          </dl>
          <div className="action-row">
            <Link className="button button-secondary" to={basePath + "/graph?checkId=" + checkId}>Граф связей</Link>
            {check.reviewCaseId && (
              <Link className="button button-secondary" to={basePath + "/reviews/" + check.reviewCaseId}>Карточка № {check.reviewCaseId}</Link>
            )}
          </div>
        </section>
        <section className="panel stack">
          <h2>Попытка перевода № {check.transferId}</h2>
          <dl className="detail-list">
            <div><dt>Сумма</dt><dd className="numbers">{amountLabel(transfer.amount)}</dd></div>
            <div><dt>Счета</dt><dd>№ {transfer.fromAccountId} → № {transfer.toAccountId}</dd></div>
            <div><dt>Отправитель</dt><dd className="fraud-identifier">{transfer.senderId}</dd></div>
            <div><dt>Получатель</dt><dd className="fraud-identifier">{transfer.recipientId}</dd></div>
            <div><dt>Устройство</dt><dd className="fraud-identifier">{transfer.deviceId ?? "—"}</dd></div>
            <div><dt>IP-адрес</dt><dd className="fraud-identifier">{transfer.ipAddress ?? "—"}</dd></div>
            <div>
              <dt>Геоданные</dt>
              <dd>{geoStatus[transfer.geo.status]}
                {transfer.geo.latitude !== null && transfer.geo.longitude !== null &&
                  <span> · {transfer.geo.latitude}, {transfer.geo.longitude}</span>}
              </dd>
            </div>
            <div><dt>Создана</dt><dd>{timeLabel(transfer.createdAt)}</dd></div>
            <div><dt>Получена</dt><dd>{timeLabel(transfer.receivedAt)}</dd></div>
          </dl>
        </section>
      </div>
      <section className="panel stack">
        <h2>Результаты правил</h2>
        <div className="table-scroll">
          <table className="data-table">
            <thead><tr><th>Правило</th><th>Результат</th><th>Баллы</th><th>Причина</th></tr></thead>
            <tbody>{rules.map((rule) => (
              <tr key={rule.ruleId}>
                <td>R{rule.ruleId} {ruleNames[rule.ruleId]}</td>
                <td><span className="badge" data-state={rule.status}>{ruleStatus[rule.status]}</span></td>
                <td className="numbers">{rule.score}</td><td>{rule.reason}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      </section>
      <AuditTrail basePath={basePath} checkId={checkId} />
    </Loadable>
  );
}

const actorLabels = { USER: "Клиент", ANALYST: "Аналитик", ADMIN: "Администратор", SYSTEM: "Система" };

function auditObject(basePath: string, event: AuditEvent) {
  if (!event.objectId) return event.objectType;
  const id = encodeURIComponent(event.objectId);
  if (event.objectType === "ANTIFRAUD_CHECK") return <Link to={basePath + "/checks/" + id}>Проверка № {event.objectId}</Link>;
  if (event.objectType === "REVIEW_CASE") return <Link to={basePath + "/reviews/" + id}>Рассмотрение № {event.objectId}</Link>;
  if (event.objectType === "RULE") return "Правило R" + event.objectId;
  return event.objectType + " " + event.objectId;
}

function AuditTrail({ basePath, checkId, standalone }: { basePath: string; checkId?: string; standalone?: boolean }) {
  const path = checkId ? "/checks/" + encodeURIComponent(checkId) + "/audit" : "/audit";
  const result = usePage<AuditEvent>(path);
  return (
    <>
      {standalone && <PageTitle title="Аудит антифрода" />}
      <section className="panel stack">
        {!standalone && <h2>Действия по проверке</h2>}
        {standalone && (
          <form className="form-grid" onSubmit={result.applyFilters}>
            <label className="field">№ проверки<input type="number" min={1} name="checkId" /></label>
            <label className="field">ID исполнителя<input name="actorId" /></label>
            <label className="field">Код действия<input name="action" /></label>
            <PeriodInputs />
            <div className="form-actions"><button className="button button-secondary">Применить фильтры</button></div>
            {result.filterError && <Notice variant="error">{result.filterError}</Notice>}
          </form>
        )}
        <Loadable {...result}>
          {result.data && (
            <>
              {result.data.items.length === 0 ? <Notice variant="empty">Записей аудита нет.</Notice> : (
                <div className="table-scroll">
                  <table className="data-table">
                    <thead><tr><th>Действие</th><th>Исполнитель</th><th>Объект</th><th>Время</th><th>Детали</th></tr></thead>
                    <tbody>{result.data.items.map((event) => (
                      <tr key={event.id}>
                        <td>{event.action}</td>
                        <td>{actorLabels[event.actorType]}{event.actorId && <small className="fraud-identifier muted">{event.actorId}</small>}</td>
                        <td>{auditObject(basePath, event)}</td>
                        <td>{timeLabel(event.occurredAt)}</td>
                        <td><details><summary>Подробнее</summary><pre className="fraud-details">{JSON.stringify(event.details, null, 2)}</pre></details></td>
                      </tr>
                    ))}</tbody>
                  </table>
                </div>
              )}
              <Pagination limit={result.data.limit} offset={result.offset} hasMore={result.data.hasMore} onOffsetChange={result.setOffset} />
            </>
          )}
        </Loadable>
      </section>
    </>
  );
}
