import { Navigate, Route, Routes } from "react-router-dom";
import { ClientHome } from "../client-home";
import { AccountPage, Accounts } from "./accounts";
import { Activity, LimitsPage, TransferPage } from "./activity";
import { PaymentPage, TopupPage } from "./payments";
import "./client.css";

export function ClientWorkspace() {
  return (
    <Routes>
      <Route index element={<ClientHome />} />
      <Route path="accounts" element={<Accounts />} />
      <Route path="accounts/:accountId" element={<AccountPage />} />
      <Route path="operations" element={<Activity />} />
      <Route path="operations/:transferId" element={<TransferPage />} />
      <Route path="transfer" element={<PaymentPage kind="transfer" />} />
      <Route path="topup" element={<PaymentPage kind="topup" />} />
      <Route path="topups/:topupId" element={<TopupPage />} />
      <Route path="limits" element={<LimitsPage />} />
      <Route path="*" element={<Navigate to="/client" replace />} />
    </Routes>
  );
}
