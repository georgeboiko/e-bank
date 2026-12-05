import { Navigate, Route, Routes } from "react-router-dom";
import { AntifraudWorkspace } from "../antifraud/workspace";
import { AccountPage, AccountsPage, LimitsPage, OperationPage, OperationsPage } from "./money";
import { AnalyticsPage, AuditPage } from "./reports";
import { UserPage, UsersPage } from "./users";
import "./admin.css";

export function AdminWorkspace() {
  return (
    <Routes>
      <Route index element={<Navigate to="users" replace />} />
      <Route path="users" element={<UsersPage />} />
      <Route path="users/:userId" element={<UserPage />} />
      <Route path="accounts" element={<AccountsPage />} />
      <Route path="accounts/:accountId" element={<AccountPage />} />
      <Route path="operations" element={<OperationsPage />} />
      <Route path="operations/:transferId" element={<OperationPage />} />
      <Route path="limits" element={<LimitsPage />} />
      <Route path="analytics" element={<AnalyticsPage />} />
      <Route path="audit" element={<AuditPage />} />
      <Route path="antifraud/*" element={
        <AntifraudWorkspace basePath="/admin/antifraud" canDecide={false} canConfigure={true} />
      } />
      <Route path="*" element={<Navigate to="/admin/users" replace />} />
    </Routes>
  );
}
