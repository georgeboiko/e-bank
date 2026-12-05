import { useCallback, useEffect, useState, type ReactNode } from "react";

export function PageTitle({
  title, description, actions,
}: {
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <header className="page-title">
      <div>
        <h1>{title}</h1>
        {description && <p className="muted">{description}</p>}
      </div>
      {actions && <div className="action-row">{actions}</div>}
    </header>
  );
}

export function Notice({
  children, variant = "info",
}: {
  children: ReactNode;
  variant?: "error" | "empty" | "info" | "success";
}) {
  return <div className={`notice notice-${variant}`} role={variant === "error" ? "alert" : "status"}>{children}</div>;
}

export function Pagination({
  limit, offset, hasMore, onOffsetChange,
}: {
  limit: number;
  offset: number;
  hasMore: boolean;
  onOffsetChange: (offset: number) => void;
}) {
  if (offset === 0 && !hasMore) return null;
  return (
    <nav className="pagination" aria-label="Страницы">
      <button type="button" className="button button-secondary" disabled={offset === 0}
        onClick={() => onOffsetChange(Math.max(offset - limit, 0))}>Назад</button>
      <span className="muted">Страница {Math.floor(offset / limit) + 1}</span>
      <button type="button" className="button button-secondary" disabled={!hasMore}
        onClick={() => onOffsetChange(offset + limit)}>Далее</button>
    </nav>
  );
}

type QueryState<T> = { data: T | undefined; error: Error | null; loading: boolean };

export function useQuery<T>(load: (signal: AbortSignal) => Promise<T>) {
  const [state, setState] = useState<QueryState<T>>({ data: undefined, error: null, loading: true });
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setState({ data: undefined, error: null, loading: true });
    void load(controller.signal).then(
      (data) => {
        if (!controller.signal.aborted) setState({ data, error: null, loading: false });
      },
      (error: unknown) => {
        if (controller.signal.aborted) return;
        const cause = error instanceof Error ? error : new Error("Не удалось загрузить данные.");
        setState({ data: undefined, error: cause, loading: false });
      },
    );
    return () => controller.abort();
  }, [load, revision]);

  const reload = useCallback(() => setRevision((value) => value + 1), []);
  return { ...state, reload };
}
