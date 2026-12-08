import { useCallback, useState, type FormEvent } from "react";
import { Link, useParams } from "react-router-dom";
import { api } from "../api";
import { PageTitle, useQuery } from "../ui";
import { ActionNotice, ConfirmAction, FilterForm, PageResults, StateBadge, StatusNotice } from "./components";
import { personName, roleOptions, roles, useAdminAction, usePagedQuery, usersApi, type User } from "./model";

const userFilters = ["q", "enabled", "role"] as const;

type UserDetails = User & { inheritedRoles: User["roles"] };

function UserStatus({ enabled }: { enabled: boolean }) {
  return <StateBadge tone={enabled ? "success" : "error"}>{enabled ? "Активен" : "Заблокирован"}</StateBadge>;
}

function UserRoles({ user }: { user: User }) {
  if (!user.roles.length) return <span className="muted">Без роли</span>;
  return (
    <span className="admin-roles">
      {user.roles.map((role) => <StateBadge key={role}>{roles[role]}</StateBadge>)}
    </span>
  );
}

export function UsersPage() {
  const query = usePagedQuery<User>(usersApi + "/users", userFilters);

  return (
    <div className="stack admin-workspace">
      <PageTitle title="Пользователи" />
      <FilterForm filters={query.filters} onApply={query.setFilters}>
        <label className="field">
          Поиск
          <input name="q" type="search" defaultValue={query.filters.q} placeholder="Логин, имя или email" />
        </label>
        <label className="field">
          Состояние
          <select name="enabled" defaultValue={query.filters.enabled}>
            <option value="">Любое</option>
            <option value="true">Активные</option>
            <option value="false">Заблокированные</option>
          </select>
        </label>
        <label className="field">
          Роль
          <select name="role" defaultValue={query.filters.role}>
            <option value="">Любая</option>
            {roleOptions.map((role) => <option key={role} value={role}>{roles[role]}</option>)}
          </select>
        </label>
      </FilterForm>
      <PageResults query={query} empty="Пользователи не найдены.">
        {(users) => (
          <div className="table-scroll">
            <table className="data-table">
              <thead><tr><th>Пользователь</th><th>Email</th><th>Роли</th><th>Состояние</th></tr></thead>
              <tbody>
                {users.map((user) => (
                  <tr key={user.id}>
                    <td>
                      <Link to={`/admin/users/${encodeURIComponent(user.id)}`}>{user.username}</Link>
                      {personName(user) && <small className="admin-subtext">{personName(user)}</small>}
                    </td>
                    <td>{user.email || "—"}</td>
                    <td><UserRoles user={user} /></td>
                    <td><UserStatus enabled={user.enabled} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </PageResults>
    </div>
  );
}

export function UserPage() {
  const { userId = "" } = useParams();
  const endpoint = usersApi + "/users/" + encodeURIComponent(userId);
  const load = useCallback((signal: AbortSignal) => api<UserDetails>(endpoint, { signal }), [endpoint]);
  const query = useQuery(load);
  const action = useAdminAction(query.reload);
  const [confirm, setConfirm] = useState<"disable" | "sessions" | null>(null);
  const user = query.data;
  const disabled = action.pending || query.loading || !!query.error;

  function setStatus(enabled: boolean) {
    setConfirm(null);
    void action.run(
      () => api(endpoint + "/status", { method: "PATCH", body: JSON.stringify({ enabled }) }),
      enabled ? "Пользователь разблокирован." : "Пользователь заблокирован, сессии завершены.",
    );
  }

  function saveRoles(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const newRoles = new FormData(event.currentTarget).getAll("roles");
    void action.run(
      () => api(endpoint + "/roles", { method: "PUT", body: JSON.stringify({ roles: newRoles }) }),
      "Роли сохранены.",
    );
  }

  function closeSessions() {
    setConfirm(null);
    void action.run(() => api(endpoint + "/sessions", { method: "DELETE" }), "Сессии завершены.");
  }

  const related = user ? (
    <div className="action-row">
      <Link className="button button-secondary" to={`/admin/accounts?ownerId=${encodeURIComponent(user.id)}`}>Счета</Link>
      <Link className="button button-secondary" to={`/admin/operations?userId=${encodeURIComponent(user.id)}`}>Операции</Link>
    </div>
  ) : null;

  return (
    <div className="stack admin-workspace">
      <Link className="admin-back" to="/admin/users">← Пользователи</Link>
      <PageTitle title={user?.username || "Пользователь"} actions={related} />
      <StatusNotice {...query} />
      <ActionNotice action={action} />
      {user && (
        <div className="split admin-details">
          <section className="panel stack">
            <h2>Учётная запись</h2>
            <dl className="detail-list">
              <div><dt>Имя</dt><dd>{personName(user) || "—"}</dd></div>
              <div><dt>Email</dt><dd>{user.email || "—"}</dd></div>
              <div><dt>ID</dt><dd className="admin-id">{user.id}</dd></div>
              <div><dt>Состояние</dt><dd><UserStatus enabled={user.enabled} /></dd></div>
            </dl>
            {confirm === null ? (
              <div className="action-row">
                <button type="button" className="button button-secondary" disabled={disabled} onClick={() => {
                  if (user.enabled) setConfirm("disable");
                  else setStatus(true);
                }}>
                  {user.enabled ? "Заблокировать" : "Разблокировать"}
                </button>
                <button type="button" className="button button-secondary" disabled={disabled} onClick={() => setConfirm("sessions")}>
                  Завершить сессии
                </button>
              </div>
            ) : (
              <ConfirmAction
                message={confirm === "disable" ? "Заблокировать пользователя и завершить его активные сессии?" : "Завершить все активные сессии пользователя?"}
                label={confirm === "disable" ? "Заблокировать" : "Завершить сессии"}
                pending={disabled}
                onConfirm={confirm === "disable" ? () => setStatus(false) : closeSessions}
                onCancel={() => setConfirm(null)}
              />
            )}
          </section>
          <form className="panel stack" onSubmit={saveRoles} key={user.id + ":" + user.roles.join(",")}>
            <h2>Роли</h2>
            <fieldset className="admin-checkboxes" disabled={disabled}>
              <legend className="admin-sr-only">Роли пользователя</legend>
              {roleOptions.map((role) => {
                const inherited = user.inheritedRoles?.includes(role) ?? false;
                return (
                  <label key={role + ":" + inherited}>
                    <input type="checkbox" name="roles" value={role} defaultChecked={inherited || user.roles.includes(role)} disabled={inherited} />
                    {roles[role]}{inherited && " (наследуется)"}
                  </label>
                );
              })}
            </fieldset>
            <div className="form-actions">
              <button type="submit" className="button button-primary" disabled={disabled}>Сохранить роли</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
