import { useState, type ReactNode } from "react";
import { ApiError } from "../api";
import { SessionExpiredError, signIn } from "../auth";
import { Notice } from "../ui";

type Result<T> = {
  loading: boolean;
  data: T | null | undefined;
  error: Error | null;
  reload: () => void;
};

export function ClientResult<T>({ result, children }: { result: Result<T>; children: (data: T) => ReactNode }) {
  const [loginFailed, setLoginFailed] = useState(false);
  if (result.loading) return <p role="status" className="muted">Загрузка…</p>;
  if (result.error) {
    const expired = result.error instanceof SessionExpiredError
      || (result.error instanceof ApiError && result.error.status === 401);
    return (
      <div className="stack">
        <Notice variant="error">{expired ? "Сессия истекла." : result.error.message}</Notice>
        <div>
          {expired ? (
            <button type="button" className="button button-primary" onClick={() => {
              setLoginFailed(false);
              void signIn().catch(() => setLoginFailed(true));
            }}>Войти снова</button>
          ) : (
            <button type="button" className="button button-secondary" onClick={result.reload}>Повторить</button>
          )}
        </div>
        {loginFailed && <Notice variant="error">Не удалось открыть страницу входа.</Notice>}
      </div>
    );
  }
  return result.data == null ? null : children(result.data);
}
