import { useCallback, useState, type FormEvent } from "react";
import { api } from "../api";
import { Notice, PageTitle, useQuery } from "../ui";
import { antifraudPath } from "./types";

type RuleConfig = {
  ruleId: number;
  name: string;
  enabled: boolean;
  points: Record<string, number>;
  parameters: Record<string, string | number>;
};

const pointLabels: Record<string, string> = {
  weak: "Баллы за слабый сигнал",
  strong: "Баллы за сильный сигнал",
  triggered: "Баллы за срабатывание",
};

const parameterLabels: Record<string, string> = {
  shortWindowSeconds: "Короткое окно, сек.",
  shortCount: "Порог короткого окна",
  longWindowSeconds: "Длинное окно, сек.",
  longCount: "Порог длинного окна",
  historyDays: "Глубина истории, дней",
  weakMinAmount: "Минимум для слабого сигнала, ₽",
  weakMedianFactor: "Коэффициент медианы для слабого сигнала",
  weakMadFactor: "Коэффициент отклонения для слабого сигнала",
  strongMinAmount: "Минимум для сильного сигнала, ₽",
  strongMedianFactor: "Коэффициент медианы для сильного сигнала",
  strongMadFactor: "Коэффициент отклонения для сильного сигнала",
  newDeviceWindowSeconds: "Возраст нового устройства, сек.",
  windowSeconds: "Окно наблюдения, сек.",
  minNewRecipients: "Минимум новых получателей",
  minSenders: "Минимум отправителей",
  minUsers: "Минимум клиентов",
  maxAmountRatio: "Предельное соотношение сумм",
  minDistanceKm: "Минимальное расстояние, км",
};

export function Rules({ canConfigure }: { canConfigure: boolean }) {
  const { data, error, loading, reload } = useQuery(useCallback((signal) => api<RuleConfig[]>(antifraudPath + "/rules", { signal }), []));
  return (
    <>
      <PageTitle title="Правила антифрода" />
      {loading && <p className="muted" role="status">Загрузка правил…</p>}
      {error && <Notice variant="error"><div className="action-row">
        {error.message}<button className="button button-secondary" onClick={reload}>Повторить</button>
      </div></Notice>}
      <div className="stack">
        {data?.map((rule) => <RulePanel key={rule.ruleId} rule={rule} canConfigure={canConfigure} />)}
      </div>
    </>
  );
}

function RulePanel({ rule, canConfigure }: { rule: RuleConfig; canConfigure: boolean }) {
  const [saved, setSaved] = useState<RuleConfig | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const config = saved ?? rule;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const form = new FormData(event.currentTarget);
    setPending(true);
    setError("");
    try {
      const points = Object.fromEntries(Object.keys(config.points).map((key) => [key, Number(form.get("points." + key))]));
      const parameters = Object.fromEntries(Object.entries(config.parameters).map(([key, value]) => {
        const raw = String(form.get("parameters." + key)).trim().replace(",", ".");
        if (typeof value === "number") return [key, Number(raw)];
        const match = /^(0|[1-9]\d{0,16})(?:\.(\d{1,2}))?$/.exec(raw);
        if (!match) throw new Error("Сумма должна содержать не более двух цифр после запятой.");
        const formatted = match[1] + "." + (match[2] ?? "").padEnd(2, "0");
        if (formatted === "0.00") throw new Error("Сумма должна быть положительной.");
        return [key, formatted];
      }));
      setSaved(await api<RuleConfig>(antifraudPath + "/rules/" + config.ruleId, {
        method: "PUT",
        body: JSON.stringify({ enabled: form.has("enabled"), points, parameters }),
      }));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Не удалось сохранить параметры.");
    } finally {
      setPending(false);
    }
  }

  return (
    <details className="panel fraud-rule">
      <summary>
        <strong>R{config.ruleId}. {config.name}</strong>
        {" "}
        <span className="badge" data-state={config.enabled ? "APPROVED" : "SKIPPED"}>{config.enabled ? "Включено" : "Выключено"}</span>
      </summary>
      {canConfigure ? (
        <form className="form-grid" onSubmit={(event) => void submit(event)} key={JSON.stringify(config)}>
          <label className="fraud-checkbox"><input type="checkbox" name="enabled" defaultChecked={config.enabled} disabled={pending} /> Правило включено</label>
          {Object.entries(config.points).map(([key, value]) => (
            <label key={key} className="field">{pointLabels[key]}
              <input name={"points." + key} type="number" min={1} max={100} defaultValue={value} required disabled={pending} />
            </label>
          ))}
          {Object.entries(config.parameters).map(([key, value]) => {
            const money = typeof value === "string";
            const decimal = key.endsWith("Factor") || key === "maxAmountRatio" || key === "minDistanceKm";
            return (
              <label key={key} className="field">{parameterLabels[key] ?? key}
                <input name={"parameters." + key} type={money ? "text" : "number"} inputMode={money ? "decimal" : undefined}
                  step={decimal ? "any" : undefined} min={money ? undefined : decimal && key !== "maxAmountRatio" ? 0 : 1}
                  defaultValue={value} maxLength={money ? 20 : undefined} disabled={pending} required />
              </label>
            );
          })}
          <div className="form-actions"><button className="button button-primary" disabled={pending}>{pending ? "Сохраняем…" : "Сохранить настройки"}</button></div>
          {error && <Notice variant="error">{error}</Notice>}
          {saved && !error && !pending && <Notice variant="success">Настройки сохранены.</Notice>}
        </form>
      ) : (
        <dl className="detail-list">
          {Object.entries(config.points).map(([key, value]) => (
            <div key={key}><dt>{pointLabels[key]}</dt><dd className="numbers">{value}</dd></div>
          ))}
          {Object.entries(config.parameters).map(([key, value]) => (
            <div key={key}><dt>{parameterLabels[key] ?? key}</dt><dd className="numbers">{value}</dd></div>
          ))}
        </dl>
      )}
    </details>
  );
}
