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

export class MoneyApiError extends Error {
  readonly status: number;

  constructor(status: number) {
    super(`Money API returned HTTP ${status}`);
    this.name = "MoneyApiError";
    this.status = status;
  }
}

async function getItems<T>(path: string, token: string, signal: AbortSignal): Promise<T[]> {
  const response = await fetch(`/api/money/v1${path}`, {
    headers: {
      Accept: "application/json",
      Authorization: `Bearer ${token}`,
    },
    cache: "no-store",
    signal,
  });
  if (!response.ok) {
    throw new MoneyApiError(response.status);
  }

  const page: { items: T[] } = await response.json();
  return page.items;
}

export async function loadDashboard(token: string, signal: AbortSignal): Promise<DashboardData> {
  const [accounts, operations] = await Promise.all([
    getItems<Account>("/accounts?limit=100", token, signal),
    getItems<Operation>("/transfers?limit=5", token, signal),
  ]);
  return {
    accounts: accounts.filter((account) => account.type === "CLIENT"),
    operations,
  };
}
