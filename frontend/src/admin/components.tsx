import { useState, type FormEvent, type ReactNode } from "react";
import { Notice, Pagination } from "../ui";
import { validPeriod, type useAdminAction, type usePagedQuery } from "./model";

type Filters = Record<string, string>;

export function FilterForm({ filters, onApply, children, validate }: {
  filters: Filters;
  onApply: (values: Filters) => void;
  children: ReactNode;
  validate?: (values: Filters) => string;
}) {
  const [issue, setIssue] = useState("");

  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = Object.fromEntries([...new FormData(event.currentTarget)].map(([key, value]) => [key, String(value)]));
    const invalidPeriod = !validPeriod(values.from, values.to);
    const validationIssue = invalidPeriod ? "Начало периода должно быть раньше окончания." : validate?.(values) ?? "";
    setIssue(validationIssue);
    if (!validationIssue) onApply(values);
  }

  return (
    <form className="panel stack" key={JSON.stringify(filters)} onSubmit={apply} onReset={() => {
      setIssue("");
      onApply({});
    }}>
      <div className="form-grid">{children}</div>
      {issue && <Notice variant="error">{issue}</Notice>}
      <div className="form-actions">
        <button type="submit" className="button button-primary">Применить</button>
        <button type="reset" className="button button-secondary">Сбросить</button>
      </div>
    </form>
  );
}

export function DateFields({ from, to, required }: { from: string; to: string; required?: boolean }) {
  return (
    <>
      <label className="field">
        Начало периода
        <input type="datetime-local" name="from" defaultValue={from} required={required} />
      </label>
      <label className="field">
        Конец периода
        <input type="datetime-local" name="to" defaultValue={to} required={required} />
      </label>
    </>
  );
}

export function StateBadge({ children, tone }: {
  children: ReactNode;
  tone?: "success" | "warning" | "error";
}) {
  return <span className="badge" data-tone={tone}>{children}</span>;
}

export function StatusNotice({ loading, error, reload }: {
  loading: boolean;
  error: Error | null;
  reload: () => void;
}) {
  if (loading) return <p className="muted" role="status">Загружаем данные…</p>;
  if (!error) return null;
  return (
    <Notice variant="error">
      <div className="action-row">
        <span>{error.message}</span>
        <button type="button" className="button button-secondary" onClick={reload}>Повторить</button>
      </div>
    </Notice>
  );
}

export function PageResults<T>({ query, empty, children }: {
  query: ReturnType<typeof usePagedQuery<T>>;
  empty: string;
  children: (items: T[]) => ReactNode;
}) {
  const { data, loading, error, reload, setOffset } = query;
  if (loading || error || !data) return <StatusNotice loading={loading} error={error} reload={reload} />;
  return (
    <>
      {data.items.length ? children(data.items) : <Notice variant="empty">{empty}</Notice>}
      <Pagination limit={data.limit} offset={data.offset} hasMore={data.hasMore} onOffsetChange={setOffset} />
    </>
  );
}

export function ActionNotice({ action }: { action: ReturnType<typeof useAdminAction> }) {
  if (action.issue) return <Notice variant="error">{action.issue}</Notice>;
  if (action.result) return <Notice variant="success">{action.result}</Notice>;
  return null;
}

export function ConfirmAction({ message, label, pending, onConfirm, onCancel }: {
  message: string;
  label: string;
  pending: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <div className="admin-confirm stack">
      <p>{message}</p>
      <div className="form-actions">
        <button type="button" className="button button-primary" disabled={pending} onClick={onConfirm}>{label}</button>
        <button type="button" className="button button-secondary" disabled={pending} onClick={onCancel}>Отмена</button>
      </div>
    </div>
  );
}
