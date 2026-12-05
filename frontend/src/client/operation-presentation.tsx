import { ArrowDownLeft, ArrowLeftRight, ArrowUpRight, Clock3 } from "lucide-react";
import type { Operation } from "../money";
import { operationStates } from "./format";

export function operationDetails(operation: Operation, ownAccounts: Set<number>) {
  const { fromAccountId, toAccountId, type } = operation;
  if (type === "TOPUP") {
    return { title: "Пополнение через ЮKassa", sign: "+", Icon: ArrowDownLeft };
  }
  const fromOwnAccount = ownAccounts.has(fromAccountId);
  const toOwnAccount = ownAccounts.has(toAccountId);
  if (fromOwnAccount && toOwnAccount) {
    return { title: `Между своими счетами № ${fromAccountId} и № ${toAccountId}`, sign: "", Icon: ArrowLeftRight };
  }
  if (fromOwnAccount) {
    return { title: `Перевод на счёт № ${toAccountId}`, sign: "−", Icon: ArrowUpRight };
  }
  if (toOwnAccount) {
    return { title: `Перевод со счёта № ${fromAccountId}`, sign: "+", Icon: ArrowDownLeft };
  }
  return { title: `Перевод № ${operation.id}`, sign: "", Icon: ArrowLeftRight };
}

export function operationHref(operation: Pick<Operation, "type" | "id">) {
  return operation.type === "TOPUP"
    ? `/client/topups/${operation.id}`
    : `/client/operations/${operation.id}`;
}

export function OperationStatus({ operation }: { operation: Pick<Operation, "state" | "type"> }) {
  const title = operation.state === "PENDING" && operation.type === "TOPUP"
    ? "Ожидает оплаты"
    : operationStates[operation.state];
  return (
    <span className="operation-status" data-state={operation.state}>
      {operation.state === "FRAUD_CHECK_PENDING" && <Clock3 size={13} aria-hidden="true" />}
      {title}
    </span>
  );
}
