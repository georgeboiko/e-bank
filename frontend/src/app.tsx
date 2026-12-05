import {
  ArrowLeftRight, ChartNoAxesCombined, CircleGauge, ClipboardList, Landmark,
  ListChecks, LogOut, Network, ShieldCheck, SlidersHorizontal, Users, Wallet,
} from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { Link, NavLink, Navigate, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { AdminWorkspace } from "./admin/workspace";
import { sessionExpiredEvent } from "./api";
import { AntifraudWorkspace } from "./antifraud/workspace";
import { signIn, signOut, type AppRole, type Session } from "./auth";
import { ClientWorkspace } from "./client/workspace";
import { Notice, PageTitle } from "./ui";

const roles = {
  CLIENT: {
    path: "/client",
    name: "Клиент",
    links: [
      { to: "/client", label: "Обзор", icon: CircleGauge },
      { to: "/client/accounts", label: "Счета", icon: Wallet },
      { to: "/client/operations", label: "Операции", icon: ArrowLeftRight },
      { to: "/client/limits", label: "Лимиты", icon: SlidersHorizontal },
    ],
  },
  ANALYST: {
    path: "/analyst",
    name: "Аналитик",
    links: [
      { to: "/analyst/reviews", label: "Очередь проверок", icon: ClipboardList },
      { to: "/analyst/checks", label: "История проверок", icon: ListChecks },
      { to: "/analyst/graph", label: "Граф связей", icon: Network },
      { to: "/analyst/analytics", label: "Аналитика", icon: ChartNoAxesCombined },
      { to: "/analyst/rules", label: "Правила", icon: SlidersHorizontal },
    ],
  },
  ADMIN: {
    path: "/admin",
    name: "Администратор",
    links: [
      { to: "/admin/users", label: "Пользователи", icon: Users },
      { to: "/admin/accounts", label: "Счета", icon: Wallet },
      { to: "/admin/operations", label: "Операции", icon: ArrowLeftRight },
      { to: "/admin/limits", label: "Лимиты", icon: SlidersHorizontal },
      { to: "/admin/antifraud", label: "Антифрод", icon: ShieldCheck },
      { to: "/admin/analytics", label: "Аналитика", icon: ChartNoAxesCombined },
      { to: "/admin/audit", label: "Аудит", icon: ClipboardList },
    ],
  },
} as const;

function Navigation({ role }: { role: AppRole }) {
  return (
    <nav className={role === "CLIENT" ? "topbar-nav" : "workspace-nav"} aria-label="Разделы кабинета">
      {roles[role].links.map(({ to, label, icon: Icon }) => (
        <NavLink key={to} to={to} end={to === "/client"}>
          {role !== "CLIENT" && <Icon size={17} aria-hidden="true" />}{label}
        </NavLink>
      ))}
    </nav>
  );
}

function Frame({
  children, session, role,
}: {
  children: ReactNode;
  session?: Session;
  role?: AppRole;
}) {
  const [logoutFailed, setLogoutFailed] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const navigate = useNavigate();
  const staffRole = role && role !== "CLIENT" ? role : undefined;

  async function logout() {
    setLogoutFailed(false);
    setLeaving(true);
    try {
      await signOut();
    } catch {
      setLogoutFailed(true);
      setLeaving(false);
    }
  }

  return (
    <>
      <header className="topbar">
        <div className="topbar-inner">
          <Link className="brand" to={role ? roles[role].path : "/"}>
            <span className="brand-icon"><Landmark size={17} aria-hidden="true" /></span>
            E‑Bank
          </Link>
          {role === "CLIENT" && <Navigation role={role} />}
          {staffRole && <span className="workspace-role">{roles[staffRole].name}</span>}
          {session && (
            <div className="topbar-session">
              {role && session.roles.length > 1 && (
                <select aria-label="Рабочее пространство" value={role}
                  onChange={(event) => {
                    const chosenRole = session.roles.find((value) => value === event.target.value);
                    if (chosenRole) navigate(roles[chosenRole].path);
                  }}>
                  {session.roles.map((value) => <option key={value} value={value}>{roles[value].name}</option>)}
                </select>
              )}
              <button type="button" className="topbar-action" onClick={() => void logout()} disabled={leaving}>
                <LogOut size={16} aria-hidden="true" /> Выйти
              </button>
            </div>
          )}
        </div>
      </header>
      {logoutFailed && <p className="topbar-error" role="alert">Не удалось выйти из кабинета.</p>}
      <div className={staffRole ? "workspace workspace-staff" : "workspace"}>
        {staffRole && <Navigation role={staffRole} />}
        <main className="page" id="workspace-main">{children}</main>
      </div>
    </>
  );
}

function SignIn({ expired = false }: { expired?: boolean }) {
  const [state, setState] = useState<"idle" | "pending" | "error">("idle");
  return (
    <section className="entry-page">
      <h1>{expired ? "Сессия истекла" : "Вход в E‑Bank"}</h1>
      <button className="button button-primary" type="button" disabled={state === "pending"} onClick={() => {
        setState("pending");
        void signIn().catch(() => setState("error"));
      }}>
        {expired ? "Войти снова" : "Войти"}
      </button>
      {state === "error" && <Notice variant="error">Не удалось открыть страницу входа.</Notice>}
    </section>
  );
}

function SignedIn({ session }: { session: Session }) {
  const location = useLocation();
  const defaultRole = session.roles[0];
  const role = session.roles.find((candidate) =>
    location.pathname === roles[candidate].path || location.pathname.startsWith(roles[candidate].path + "/"),
  ) ?? defaultRole;

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [location.pathname]);

  if (!defaultRole) {
    return (
      <Frame session={session}>
        <PageTitle title="Нет доступа к кабинету" description="У вашей учётной записи нет роли E‑Bank." />
      </Frame>
    );
  }

  const landing = <Navigate to={roles[defaultRole].path} replace />;
  return (
    <Frame session={session} role={role}>
      <Routes>
        <Route path="/client/*" element={session.roles.includes("CLIENT") ? <ClientWorkspace /> : landing} />
        <Route path="/analyst/*" element={session.roles.includes("ANALYST") ? (
          <AntifraudWorkspace basePath="/analyst" currentUserId={session.subject} canDecide canConfigure={false} />
        ) : landing} />
        <Route path="/admin/*" element={session.roles.includes("ADMIN") ? <AdminWorkspace /> : landing} />
        <Route path="*" element={landing} />
      </Routes>
    </Frame>
  );
}

export function App({ session, failed }: { session: Session | null; failed?: boolean }) {
  const [expired, setExpired] = useState(false);

  useEffect(() => {
    const expire = () => setExpired(true);
    window.addEventListener(sessionExpiredEvent, expire);
    return () => window.removeEventListener(sessionExpiredEvent, expire);
  }, []);

  if (failed) return (
    <Frame>
      <PageTitle title="Не удалось подключиться к Keycloak" actions={(
        <button type="button" className="button button-primary" onClick={() => window.location.reload()}>Повторить</button>
      )} />
    </Frame>
  );
  if (session && !expired) return <SignedIn session={session} />;
  return <Frame><SignIn expired={expired} /></Frame>;
}
