import { Landmark, LogOut } from "lucide-react";
import { useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { initializeSession, signIn, signOut } from "./auth";
import { ClientHome } from "./client-home";
import "./styles.css";

function Frame({ children, client }: { children: ReactNode; client?: boolean }) {
  const [logoutFailed, setLogoutFailed] = useState(false);

  return (
    <>
      <header className="topbar">
        <div className="topbar-inner">
          <a className="brand" href="/">
            <span className="brand-icon"><Landmark size={17} aria-hidden="true" /></span>
            E‑Bank
          </a>
          {client && (
            <nav className="topbar-nav" aria-label="Разделы кабинета">
              <a href="#overview" aria-current="page">Обзор</a>
              <a href="#accounts">Счета</a>
              <a href="#operations">Операции</a>
            </nav>
          )}
          {client && (
            <button type="button" className="topbar-action" onClick={() => {
              setLogoutFailed(false);
              void signOut().catch(() => setLogoutFailed(true));
            }}>
              <LogOut size={16} aria-hidden="true" />
              Выйти
            </button>
          )}
        </div>
      </header>
      {logoutFailed && <p className="topbar-error" role="alert">Не удалось выйти из кабинета.</p>}
      {children}
    </>
  );
}

function Entry({ restricted }: { restricted?: boolean }) {
  const [signInFailed, setSignInFailed] = useState(false);
  const action = restricted ? signOut : signIn;

  return (
    <main className="page entry-page">
      <h1>{restricted ? "Кабинет клиента недоступен" : "Вход в E‑Bank"}</h1>
      {restricted && <p>Для просмотра своих счетов войдите с ролью клиента.</p>}
      <button className="button button-primary" type="button" onClick={() => {
        setSignInFailed(false);
        void action().catch(() => setSignInFailed(true));
      }}>
        {restricted ? "Выйти" : "Войти"}
      </button>
      {signInFailed && <p role="alert">Не удалось продолжить. Попробуйте ещё раз.</p>}
    </main>
  );
}

const container = document.getElementById("root");
if (!container) {
  throw new Error("Missing root element");
}

const root = createRoot(container);
root.render(<Frame><main className="page entry-page"><p role="status">Проверяем сессию…</p></main></Frame>);

void initializeSession()
  .then((session) => {
    if (session === "client") {
      root.render(<Frame client><ClientHome /></Frame>);
    } else {
      root.render(<Frame><Entry restricted={session === "other-role"} /></Frame>);
    }
  })
  .catch(() => {
    root.render(
      <Frame>
        <main className="page entry-page">
          <h1>Не удалось подключиться к Keycloak</h1>
          <button type="button" className="button button-primary" onClick={() => window.location.reload()}>
            Повторить
          </button>
        </main>
      </Frame>,
    );
  });
