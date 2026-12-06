import { useCallback, useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api, queryString } from "../api";
import { Notice, PageTitle, useQuery } from "../ui";
import { amountLabel, antifraudPath, decisions, isoDate, readFields, ruleNames, timeLabel, type AutomaticDecision } from "./types";

export type AntifraudSummary = {
  from: string;
  to: string;
  checkCount: number;
  checksByAutomaticDecision: Record<AutomaticDecision, number>;
  riskScoreBuckets: Array<{ minScore: number; maxScore: number; count: number }>;
  openReviewCount: number;
  averageProcessingMs: number | null;
  triggeredRules: Array<{ ruleId: number; count: number }>;
  topRiskUsers: Array<{ userId: string; warningCount: number; maxScore: number }>;
  sharedDevices: Array<{ deviceId: string; userCount: number; attemptCount: number }>;
  accountsByCounterpartyCount: Array<{
    accountId: number;
    incomingClients: number;
    outgoingClients: number;
    incomingAttemptedAmount: string;
    outgoingAttemptedAmount: string;
  }>;
};

type Period = { from: string; to: string; topLimit: string | number };
const day = 86_400_000;
const numberFormat = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 1 });
const displayDate = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const analyticsPath = antifraudPath + "/analytics";

function initialPeriod(): Period {
  const end = Math.ceil(Date.now() / 60_000) * 60_000;
  return { from: new Date(end - 7 * day).toISOString(), to: new Date(end).toISOString(), topLimit: 10 };
}

function localInputDate(iso: string) {
  const date = new Date(iso);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

type Count = { label: string; count: number };

function CountBars({ values }: { values: Count[] }) {
  const max = Math.max(1, ...values.map(({ count }) => count));
  return (
    <ol className="fraud-bars">
      {values.map(({ label, count }) => (
        <li key={label}>
          <div className="fraud-bar-label"><span>{label}</span><strong className="numbers">{numberFormat.format(count)}</strong></div>
          <div className="fraud-bar-track" aria-hidden="true"><div style={{ width: count * 100 / max + "%" }} /></div>
        </li>
      ))}
    </ol>
  );
}

function Timeline({ period }: { period: Period }) {
  const [enabled, setEnabled] = useState(false);
  const { from, to } = period;
  const result = useQuery(useCallback(async (signal): Promise<Count[]> => {
    if (!enabled) return [];
    const first = Date.parse(from);
    const duration = Date.parse(to) - first;
    const intervals = Math.min(7, Math.max(1, Math.ceil(duration / day)));
    const starts = Array.from({ length: intervals }, (_, index) => {
      const start = first + Math.round(index * duration / intervals);
      const end = first + Math.round((index + 1) * duration / intervals);
      return { from: new Date(start).toISOString(), to: new Date(end).toISOString() };
    });
    const reports = await Promise.all(starts.map(async (range) => {
      const summary = await api<AntifraudSummary>(analyticsPath + queryString({ ...range, topLimit: 1 }), { signal });
      return {
        label: displayDate.format(new Date(range.from)) + " — " + displayDate.format(new Date(range.to)),
        count: summary.checkCount,
      };
    }));
    return reports;
  }, [enabled, from, to]));

  return (
    <section className="panel stack">
      <h2>Проверки по времени</h2>
      {!enabled ? (
        <div><button className="button button-secondary" onClick={() => setEnabled(true)}>Показать динамику</button></div>
      ) : result.loading ? <p className="muted" role="status">Загрузка динамики…</p> : result.error ? (
        <Notice variant="error"><div className="action-row">{result.error.message}
          <button className="button button-secondary" onClick={result.reload}>Повторить</button>
        </div></Notice>
      ) : <CountBars values={result.data ?? []} />}
    </section>
  );
}

export function Analytics({ basePath }: { basePath: string }) {
  const [search] = useSearchParams();
  const [period, setPeriod] = useState(() => {
    const from = isoDate(search.get("from") ?? "");
    const to = isoDate(search.get("to") ?? "");
    const start = Date.parse(from);
    const end = Date.parse(to);
    if (from && to && start < end && end - start <= 31 * day) return { from, to, topLimit: 10 };
    return initialPeriod();
  });
  const [formError, setFormError] = useState("");
  const path = analyticsPath + queryString(period);
  const { data, error, loading, reload } = useQuery(useCallback((signal) => api<AntifraudSummary>(path, { signal }), [path]));
  const graphLink = (rootType: string, rootId: string | number) => basePath + "/graph" + queryString({
    rootType, rootId, from: period.from, to: period.to,
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = readFields(event.currentTarget);
    if (!fields) {
      setFormError("Проверь даты периода.");
      return;
    }
    const { from, to, topLimit } = fields;
    if (!from || !to || from >= to || Date.parse(to) - Date.parse(from) > 31 * day) {
      setFormError("Начало должно быть раньше конца, период — до 31 суток.");
      return;
    }
    setFormError("");
    setPeriod({ from, to, topLimit });
  }

  return (
    <>
      <PageTitle title="Аналитика антифрода" />
      <form className="panel form-grid" onSubmit={submit}>
        <label className="field">Начало периода<input name="from" type="datetime-local" defaultValue={localInputDate(period.from)} required /></label>
        <label className="field">Конец периода<input name="to" type="datetime-local" defaultValue={localInputDate(period.to)} required /></label>
        <label className="field">Размер рейтингов<input name="topLimit" type="number" min={1} max={50} defaultValue={period.topLimit} required /></label>
        <div className="form-actions"><button className="button button-secondary">Обновить отчёт</button></div>
        {formError && <Notice variant="error">{formError}</Notice>}
      </form>
      {loading && <p className="muted" role="status">Загрузка аналитики…</p>}
      {error && <Notice variant="error"><div className="action-row">
        {error.message}<button className="button button-secondary" onClick={reload}>Повторить</button>
      </div></Notice>}
      {data && !loading && !error && (
        <>
          <section className="panel stack">
            <h2>Сводка проверок</h2>
            <p className="muted">{timeLabel(data.from)} — {timeLabel(data.to)}</p>
            <dl className="fraud-metrics">
              <div><dt>Проверок за период</dt><dd className="numbers">{numberFormat.format(data.checkCount)}</dd></div>
              <div><dt>Открыто сейчас</dt><dd className="numbers">{numberFormat.format(data.openReviewCount)}</dd></div>
              <div><dt>Средняя обработка</dt><dd className="numbers">{data.averageProcessingMs === null ? "—" : numberFormat.format(data.averageProcessingMs) + " мс"}</dd></div>
            </dl>
          </section>
          <Timeline key={period.from + period.to} period={period} />
          <div className="split">
            <section className="panel stack">
              <h2>Автоматические решения</h2>
              <CountBars values={Object.entries(data.checksByAutomaticDecision).map(([code, count]) => ({
                label: decisions[code as AutomaticDecision], count,
              }))} />
              <h2>Распределение риска</h2>
              <CountBars values={data.riskScoreBuckets.map(({ minScore, maxScore, count }) => ({
                label: minScore + "–" + maxScore + " баллов", count,
              }))} />
            </section>
            <section className="panel stack">
              <h2>Срабатывания правил</h2>
              <CountBars values={data.triggeredRules.map(({ ruleId, count }) => ({
                label: "R" + ruleId + " " + ruleNames[ruleId], count,
              }))} />
            </section>
          </div>
          <div className="split">
            <section className="panel stack">
              <h2>Клиенты с сигналами риска</h2>
              {data.topRiskUsers.length ? <div className="table-scroll"><table className="data-table">
                <thead><tr><th>Клиент</th><th>Сигналы</th><th>Макс. балл</th></tr></thead>
                <tbody>{data.topRiskUsers.map((user) => <tr key={user.userId}>
                  <td className="fraud-identifier"><Link to={graphLink("USER", user.userId)}>{user.userId}</Link></td>
                  <td>{user.warningCount}</td><td>{user.maxScore}</td>
                </tr>)}</tbody>
              </table></div> : <Notice variant="empty">Сигналов за период нет.</Notice>}
            </section>
            <section className="panel stack">
              <h2>Общие устройства</h2>
              {data.sharedDevices.length ? <div className="table-scroll"><table className="data-table">
                <thead><tr><th>Устройство</th><th>Клиенты</th><th>Попытки</th></tr></thead>
                <tbody>{data.sharedDevices.map((device) => <tr key={device.deviceId}>
                  <td className="fraud-identifier"><Link to={graphLink("DEVICE", device.deviceId)}>{device.deviceId}</Link></td>
                  <td>{device.userCount}</td><td>{device.attemptCount}</td>
                </tr>)}</tbody>
              </table></div> : <Notice variant="empty">Общих устройств за период нет.</Notice>}
            </section>
          </div>
          <section className="panel stack">
            <h2>Счета по числу контрагентов</h2>
            {data.accountsByCounterpartyCount.length ? <div className="table-scroll"><table className="data-table">
              <thead><tr><th>Счёт</th><th>Отправители</th><th>Получатели</th><th>Входящие попытки</th><th>Исходящие попытки</th></tr></thead>
              <tbody>{data.accountsByCounterpartyCount.map((account) => <tr key={account.accountId}>
                <td><Link to={graphLink("BANK_ACCOUNT", account.accountId)}>№ {account.accountId}</Link></td>
                <td>{account.incomingClients}</td><td>{account.outgoingClients}</td>
                <td className="numbers">{amountLabel(account.incomingAttemptedAmount)}</td>
                <td className="numbers">{amountLabel(account.outgoingAttemptedAmount)}</td>
              </tr>)}</tbody>
            </table></div> : <Notice variant="empty">Данных о контрагентах за период нет.</Notice>}
          </section>
        </>
      )}
    </>
  );
}
