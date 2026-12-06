export const antifraudPath = "/api/antifraud/v1";
export const pageSize = 20;

export type Page<T> = {
  items: T[];
  limit: number;
  offset: number;
  hasMore: boolean;
};

export type ReviewStatus = "OPEN" | "IN_PROGRESS" | "CLOSED";
export type Decision = "APPROVED" | "REJECTED";
export type AutomaticDecision = Decision | "REVIEW_REQUIRED";

export type ReviewCase = {
  id: number;
  checkId: number;
  transferId: number;
  analystId: string | null;
  status: ReviewStatus;
  decision: Decision | null;
  comment: string | null;
  createdAt: string;
  decidedAt: string | null;
};

export type CheckSummary = {
  id: number;
  transferId: number;
  riskScore: number;
  automaticDecision: AutomaticDecision;
  finalDecision: Decision | null;
  decisionSource: "AUTOMATIC" | "ANALYST" | null;
  reviewCaseId: number | null;
  checkedAt: string;
};

export type Check = CheckSummary & {
  transfer: {
    fromAccountId: number;
    toAccountId: number;
    senderId: string;
    recipientId: string;
    amount: string;
    deviceId: string | null;
    ipAddress: string | null;
    createdAt: string;
    receivedAt: string;
    geo: {
      status: "FRESH" | "CACHED" | "STALE" | "MISSING";
      latitude: number | null;
      longitude: number | null;
      resolvedAt: string | null;
    };
  };
  rules: Array<{ ruleId: number; status: "TRIGGERED" | "NOT_TRIGGERED" | "SKIPPED"; score: number; reason: string }>;
};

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

export const statuses: Record<ReviewStatus, string> = {
  OPEN: "Новая",
  IN_PROGRESS: "В работе",
  CLOSED: "Закрыта",
};

export const decisions: Record<AutomaticDecision, string> = {
  APPROVED: "Одобрено",
  REVIEW_REQUIRED: "Ручная проверка",
  REJECTED: "Отклонено",
};

export const ruleNames: Record<number, string> = {
  1: "Частые попытки",
  2: "Необычная сумма",
  3: "Недавнее устройство",
  4: "Много новых получателей",
  5: "Много отправителей",
  6: "Общее устройство",
  7: "Замыкание цикла",
  8: "Резкая смена геолокации",
};

const dateTime = new Intl.DateTimeFormat("ru-RU", { dateStyle: "medium", timeStyle: "short" });

export function timeLabel(value: string | null): string {
  return value ? dateTime.format(new Date(value)) : "—";
}

export function amountLabel(value: string): string {
  const [whole, fraction = "00"] = value.split(".");
  return whole.replace(/\B(?=(\d{3})+(?!\d))/g, "\u00a0") + "," + fraction + "\u00a0₽";
}

export function isoDate(value: string): string {
  const day = /^([0-9]{4}-[0-9]{2}-[0-9]{2})(?:T(?!24:)|$)/.exec(value)?.[1];
  if (!day) return "";
  const calendarDate = new Date(`${day}T00:00:00Z`);
  if (!Number.isFinite(calendarDate.valueOf()) || !calendarDate.toISOString().startsWith(day)) return "";
  const date = new Date(value);
  if (!Number.isFinite(date.valueOf())) return "";
  const iso = date.toISOString();
  return /^\d{4}-/.test(iso) ? iso : "";
}

export function readFields(form: HTMLFormElement): Record<string, string> | null {
  const fields: Record<string, string> = {};
  for (const [key, value] of new FormData(form)) {
    const text = String(value).trim();
    if (text && (key === "from" || key === "to")) {
      fields[key] = isoDate(text);
      if (!fields[key]) return null;
    } else {
      fields[key] = text;
    }
  }
  return fields;
}
