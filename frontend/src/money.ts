import { api, queryString } from "./api";

export type AccountState = "ACTIVE" | "BLOCKED" | "CLOSED";

export type Account = {
  id: number;
  ownerId: string | null;
  type: "CLIENT" | "TECHNICAL";
  state: AccountState;
  balance: string;
  reservedSum: string;
  availableBalance: string;
  openedAt: string;
};

export type OperationState =
  | "PENDING"
  | "FRAUD_CHECK_PENDING"
  | "COMPLETING"
  | "RELEASING_FUNDS"
  | "COMPLETED"
  | "REJECTED"
  | "CANCELLED";

export type Operation = {
  id: number;
  type: "TRANSFER" | "TOPUP";
  fromAccountId: number;
  toAccountId: number;
  amount: string;
  state: OperationState;
  rejectCause: "ANTIFRAUD_REJECTED" | null;
  createdAt: string;
  updatedAt: string;
  finishedAt: string | null;
};

export type DashboardData = {
  accounts: Account[];
  operations: Operation[];
};

export type MoneyPage<T> = {
  items: T[];
  limit: number;
  offset: number;
  hasMore: boolean;
};

export type LedgerEntry = {
  id: number;
  accountId: number;
  transferId: number;
  amount: string;
  createdAt: string;
};

export type Topup = Pick<Operation, "id" | "amount" | "createdAt" | "updatedAt" | "finishedAt"> & {
  accountId: number;
  state: Extract<OperationState, "PENDING" | "COMPLETING" | "COMPLETED" | "CANCELLED">;
  confirmationUrl: string | null;
};

export type TransferDraft = {
  fromAccountId: number;
  toAccountId: number;
  amount: string;
  deviceId?: string;
};

export type TopupDraft = { accountId: number; amount: string };

export type LimitPeriod = { limit: string; used: string; remaining: string; resetsAt: string };
export type LimitUsage = { timeZone: string; daily: LimitPeriod; monthly: LimitPeriod };

const moneyPath = "/api/money/v1";
type Filters = Record<string, string | number | undefined>;

export function getAccounts(filters: Filters, signal?: AbortSignal): Promise<MoneyPage<Account>> {
  return api(`${moneyPath}/accounts${queryString(filters)}`, { signal });
}

export function getOperations(filters: Filters, signal?: AbortSignal): Promise<MoneyPage<Operation>> {
  return api(`${moneyPath}/transfers${queryString(filters)}`, { signal });
}

export function getAccount(id: number, signal: AbortSignal): Promise<Account> {
  return api(`${moneyPath}/accounts/${id}`, { signal });
}

export function getLedger(id: number, filters: Filters, signal: AbortSignal): Promise<MoneyPage<LedgerEntry>> {
  return api(`${moneyPath}/accounts/${id}/ledger${queryString(filters)}`, { signal });
}

export function getOperation(id: number, signal: AbortSignal): Promise<Operation> {
  return api(`${moneyPath}/transfers/${id}`, { signal });
}

export function getTopup(id: number, signal: AbortSignal): Promise<Topup> {
  return api(`${moneyPath}/topups/${id}`, { signal });
}

export function refreshTopup(id: number): Promise<Topup> {
  return api(`${moneyPath}/topups/${id}/refresh`, { method: "POST", signal: AbortSignal.timeout(15_000) });
}

export function getLimitUsage(signal: AbortSignal): Promise<LimitUsage> {
  return api(`${moneyPath}/limits/usage`, { signal });
}

export function openAccount(): Promise<Account> {
  return api(`${moneyPath}/accounts`, { method: "POST", signal: AbortSignal.timeout(15_000) });
}

export function createTransfer(draft: TransferDraft, key: string): Promise<Operation> {
  return createOperation("transfers", draft, key);
}

export function createTopup(draft: TopupDraft, key: string): Promise<Topup> {
  return createOperation("topups", draft, key);
}

function createOperation<T>(path: "topups" | "transfers", draft: TopupDraft | TransferDraft, key: string): Promise<T> {
  return api(`${moneyPath}/${path}`, {
    method: "POST",
    headers: { "Idempotency-Key": key },
    body: JSON.stringify(draft),
    signal: AbortSignal.timeout(15_000),
  });
}

export async function loadDashboard(signal: AbortSignal): Promise<DashboardData> {
  const [accountsPage, operationsPage] = await Promise.all([
    getAccounts({ limit: 100 }, signal),
    getOperations({ limit: 5 }, signal),
  ]);
  return {
    accounts: accountsPage.items,
    operations: operationsPage.items,
  };
}
