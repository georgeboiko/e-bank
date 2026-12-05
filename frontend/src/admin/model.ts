import { useCallback, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { api, queryString } from "../api";
import { amountCents, entityId, moneyInput } from "../client/format";
import type { AccountState, MoneyPage, OperationState } from "../money";
import { useQuery } from "../ui";

export { rubles as amount } from "../client/format";

export const usersApi = "/api/users/v1/admin";
export const moneyApi = "/api/money/v1";
const pageSize = 20;

export const roles = {
  CLIENT: "Клиент",
  ANALYST: "Аналитик",
  ADMIN: "Администратор",
};
export type Role = keyof typeof roles;
export const roleOptions = Object.keys(roles) as Role[];

export const accountStates: Record<AccountState, string> = {
  ACTIVE: "Активен",
  BLOCKED: "Заблокирован",
  CLOSED: "Закрыт",
};
export const operationStates: Record<OperationState, string> = {
  PENDING: "Ожидает обработки",
  FRAUD_CHECK_PENDING: "На проверке",
  COMPLETING: "Проводится",
  RELEASING_FUNDS: "Снимается резерв",
  COMPLETED: "Выполнена",
  REJECTED: "Отклонена",
  CANCELLED: "Отменена",
};
export const operationTypes = { TRANSFER: "Перевод", TOPUP: "Пополнение" };

export type User = {
  id: string;
  username: string;
  firstName: string | null;
  lastName: string | null;
  email: string | null;
  enabled: boolean;
  roles: Role[];
};

export type TransferLimits = { dailyLimit: string; monthlyLimit: string };

export type AuditEvent = {
  id: string;
  occurredAt: string;
  actorType: "USER" | "ANALYST" | "ADMIN" | "SYSTEM";
  actorId: string | null;
  action: string;
  objectType: string;
  objectId: string | null;
  details: Record<string, unknown>;
};

export function auditTime(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.valueOf()) ? value : date.toISOString();
}

export function inputTime(date: Date) {
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

export function validPeriod(from: string, to: string, maxDays?: number) {
  if (!from || !to) return true;
  const start = new Date(from).valueOf();
  const end = new Date(to).valueOf();
  return start < end && (maxDays === undefined || end - start <= maxDays * 86_400_000);
}

export function parseMoney(value: string) {
  const text = moneyInput(value);
  return text ? { text, cents: amountCents(text) } : null;
}

const dateTime = new Intl.DateTimeFormat("ru-RU", { dateStyle: "short", timeStyle: "short" });

export function date(value: string | null) {
  return value ? dateTime.format(new Date(value)) : "—";
}

export function personName(user: User) {
  return [user.firstName, user.lastName].filter(Boolean).join(" ");
}

export function numberOf(value: string | undefined) {
  return entityId(value) ?? null;
}

export function usePagedQuery<T>(endpoint: string, keys: readonly string[], active = true) {
  const [params, setParams] = useSearchParams();
  const offsetText = params.get("offset") ?? "";
  const offset = /^\d+$/.test(offsetText) && Number.isSafeInteger(Number(offsetText)) ? Number(offsetText) : 0;
  const filters = Object.fromEntries(keys.map((key) => [key, params.get(key) ?? ""]));
  const serverFilters = { ...filters };
  for (const key of ["from", "to"]) {
    if (serverFilters[key]) serverFilters[key] = auditTime(serverFilters[key]);
  }
  for (const key of ["minAmount", "maxAmount"]) {
    if (serverFilters[key]) serverFilters[key] = parseMoney(serverFilters[key])?.text ?? serverFilters[key];
  }
  const url = endpoint + queryString({ ...serverFilters, limit: pageSize, offset });
  const load = useCallback((signal: AbortSignal) =>
    active ? api<MoneyPage<T>>(url, { signal }) : Promise.resolve({ items: [], limit: pageSize, offset: 0, hasMore: false }),
  [active, url]);
  return {
    ...useQuery(load),
    filters,
    setFilters: (values: Record<string, string>) => {
      const next = new URLSearchParams(params);
      next.delete("offset");
      for (const key of keys) {
        const value = values[key]?.trim();
        if (value) next.set(key, value);
        else next.delete(key);
      }
      setParams(next);
    },
    setOffset: (nextOffset: number) => {
      const next = new URLSearchParams(params);
      if (nextOffset) next.set("offset", String(nextOffset));
      else next.delete("offset");
      setParams(next);
    },
  };
}

export function useAdminAction(reload?: () => void) {
  const [pending, setPending] = useState(false);
  const [issue, setIssue] = useState("");
  const [result, setResult] = useState("");

  async function run(action: () => Promise<unknown>, message: string) {
    if (pending) return;
    setPending(true);
    setIssue("");
    setResult("");
    try {
      await action();
      reload?.();
      setResult(message);
    } catch (error) {
      setIssue(error instanceof Error ? error.message : "Не удалось выполнить действие.");
      reload?.();
    } finally {
      setPending(false);
    }
  }

  return { pending, issue, result, run };
}
