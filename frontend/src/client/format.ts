import type { AccountState, OperationState } from "../money";

const integerFormat = new Intl.NumberFormat("ru-RU");
const timeFormat = new Intl.DateTimeFormat("ru-RU", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
});

export const accountStates: Record<AccountState, string> = {
  ACTIVE: "Активен",
  BLOCKED: "Заблокирован",
  CLOSED: "Закрыт",
};

export const operationStates: Record<OperationState, string> = {
  PENDING: "Ожидает обработки",
  FRAUD_CHECK_PENDING: "На проверке",
  COMPLETING: "Обрабатывается",
  RELEASING_FUNDS: "Снимаем резерв",
  COMPLETED: "Выполнено",
  REJECTED: "Отклонено",
  CANCELLED: "Отменено",
};

export function dateTime(value: string) {
  return timeFormat.format(new Date(value));
}

export function amountParts(value: string) {
  const [whole, fraction = ""] = value.split(".");
  // PostgreSQL numeric(19,2) can exceed the exact range of a JavaScript number.
  const sign = whole.startsWith("-") ? "−" : "";
  return {
    whole: sign + integerFormat.format(BigInt(whole.replace(/^-/, ""))),
    fraction: fraction.padEnd(2, "0"),
  };
}

export function rubles(value: string) {
  const { whole, fraction } = amountParts(value);
  return `${whole},${fraction}\u00a0₽`;
}

export function moneyInput(value: string): string | undefined {
  const parts = /^(\d{1,17})(?:[,.](\d{1,2}))?$/.exec(value.trim());
  if (!parts) return undefined;
  return `${BigInt(parts[1])}.${(parts[2] ?? "").padEnd(2, "0")}`;
}

export function entityId(value: string | null | undefined): number | undefined {
  if (!value || !/^[1-9]\d{0,9}$/.test(value)) return undefined;
  const id = Number(value);
  return id <= 2_147_483_647 ? id : undefined;
}

export function amountCents(amount: string) {
  return BigInt(amount.replace(".", ""));
}

export function dateRange(from: string, to: string) {
  function readDay(value: string) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
    const date = new Date(`${value}T00:00:00`);
    return Number.isNaN(date.getTime()) ? undefined : date;
  }
  const start = readDay(from);
  const end = readDay(to);
  end?.setDate(end.getDate() + 1);
  return { from: start?.toISOString(), to: end?.toISOString() };
}
