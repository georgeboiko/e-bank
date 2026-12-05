import Keycloak from "keycloak-js";

const homeUrl = new URL("/", window.location.origin);
const redirectUrl = new URL(
  import.meta.env.VITE_KEYCLOAK_REDIRECT_URI || "/auth/callback",
  homeUrl,
);

const keycloak = new Keycloak({
  url: import.meta.env.VITE_KEYCLOAK_URL || "http://localhost:8088/auth",
  realm: import.meta.env.VITE_KEYCLOAK_REALM || "ebank",
  clientId: import.meta.env.VITE_KEYCLOAK_CLIENT_ID || "ebank-web",
});

export async function initializeSession(): Promise<"signed-out" | "client" | "other-role"> {
  const signedIn = await keycloak.init({
    onLoad: "check-sso",
    pkceMethod: "S256",
    redirectUri: redirectUrl.href,
    checkLoginIframe: false,
  });

  if (window.location.pathname === redirectUrl.pathname) {
    window.history.replaceState(window.history.state, "", homeUrl.pathname);
  }
  if (!signedIn) {
    return "signed-out";
  }

  // Money returns a bank-wide list for ADMIN, including users who also have CLIENT.
  return keycloak.hasRealmRole("CLIENT") && !keycloak.hasRealmRole("ADMIN")
    ? "client"
    : "other-role";
}

export function signIn(): Promise<void> {
  return keycloak.login({ redirectUri: redirectUrl.href });
}

export function signOut(): Promise<void> {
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
