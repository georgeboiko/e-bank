import Keycloak from "keycloak-js";

const homeUrl = new URL("/", window.location.origin);
const redirectUrl = new URL(
  import.meta.env.VITE_KEYCLOAK_REDIRECT_URI || "/auth/callback",
  homeUrl,
);
const returnPathKey = "ebank.auth.returnPath";

export type AppRole = "ADMIN" | "ANALYST" | "CLIENT";
export type Session = { roles: AppRole[]; subject: string };

const keycloak = new Keycloak({
  url: import.meta.env.VITE_KEYCLOAK_URL || "http://localhost:8088/auth",
  realm: import.meta.env.VITE_KEYCLOAK_REALM || "ebank",
  clientId: import.meta.env.VITE_KEYCLOAK_CLIENT_ID || "ebank-web",
});

function saveReturnPath() {
  if (window.location.pathname === redirectUrl.pathname) return;
  const { pathname, search, hash } = window.location;
  window.sessionStorage.setItem(returnPathKey, pathname + search + hash);
}

function restoreReturnPath() {
  const saved = window.sessionStorage.getItem(returnPathKey);
  window.sessionStorage.removeItem(returnPathKey);
  const url = new URL(saved || "/", homeUrl);
  const path = url.origin === homeUrl.origin && url.pathname !== redirectUrl.pathname
    ? url.pathname + url.search + url.hash
    : "/";
  window.history.replaceState(window.history.state, "", path);
}

export async function initializeSession(): Promise<Session | null> {
  saveReturnPath();
  const signedIn = await keycloak.init({
    onLoad: "check-sso",
    pkceMethod: "S256",
    redirectUri: redirectUrl.href,
    checkLoginIframe: false,
  });

  if (window.location.pathname === redirectUrl.pathname) {
    restoreReturnPath();
  }
  if (!signedIn) {
    return null;
  }

  const subject = currentSubject();
  if (!subject) throw new SessionExpiredError();
  const roles: AppRole[] = [];
  if (keycloak.hasRealmRole("ADMIN")) roles.push("ADMIN");
  if (keycloak.hasRealmRole("ANALYST")) roles.push("ANALYST");
  // Money returns a bank-wide list if the token also has the ADMIN role.
  if (!roles.includes("ADMIN") && keycloak.hasRealmRole("CLIENT")) roles.push("CLIENT");
  return { roles, subject };
}

export function currentSubject(): string | undefined {
  return keycloak.subject;
}

export function signIn(): Promise<void> {
  saveReturnPath();
  return keycloak.login({ redirectUri: redirectUrl.href });
}

export function signOut(): Promise<void> {
  window.sessionStorage.removeItem(returnPathKey);
  return keycloak.logout({ redirectUri: homeUrl.href });
}

export async function accessToken(): Promise<string> {
  try {
    await keycloak.updateToken(30);
  } catch {
    throw new SessionExpiredError();
  }
  if (!keycloak.token) {
    throw new SessionExpiredError();
  }
  return keycloak.token;
}

export class SessionExpiredError extends Error {
  constructor() {
    super("Сессия истекла");
  }
}
