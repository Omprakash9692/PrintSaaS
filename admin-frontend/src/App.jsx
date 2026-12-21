import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import AdminProtectedRoute from "./components/AdminProtectedRoute";
import AdminLayout from "./components/AdminLayout";
import AdminLogin from "./pages/AdminLogin";
import PlatformDashboard from "./pages/PlatformDashboard";
import ShopManagement from "./pages/ShopManagement";
import AgentFleetMonitor from "./pages/AgentFleetMonitor";
import OrderStreamMonitor from "./pages/OrderStreamMonitor";
import PaymentAudit from "./pages/PaymentAudit";
import SubscriptionManager from "./pages/SubscriptionManager";
import PlatformAnalytics from "./pages/PlatformAnalytics";
import SupportManager from "./pages/SupportManager";
import AuditLogs from "./pages/AuditLogs";

const ProtectedPage = ({ children, requireFullAdmin = false }) => (
  <AdminProtectedRoute requireFullAdmin={requireFullAdmin}>
    <AdminLayout>{children}</AdminLayout>
  </AdminProtectedRoute>
);

const App = () => (
  <BrowserRouter>
    <Routes>
      <Route path="/login" element={<AdminLogin />} />
      <Route path="/" element={<ProtectedPage><PlatformDashboard /></ProtectedPage>} />
      <Route path="/shops" element={<ProtectedPage><ShopManagement /></ProtectedPage>} />
      <Route path="/agents" element={<ProtectedPage><AgentFleetMonitor /></ProtectedPage>} />
      <Route path="/orders" element={<ProtectedPage><OrderStreamMonitor /></ProtectedPage>} />
      <Route path="/analytics" element={<ProtectedPage><PlatformAnalytics /></ProtectedPage>} />
      <Route path="/support" element={<ProtectedPage><SupportManager /></ProtectedPage>} />
      <Route path="/payments" element={<ProtectedPage requireFullAdmin={true}><PaymentAudit /></ProtectedPage>} />
      <Route path="/subscriptions" element={<ProtectedPage requireFullAdmin={true}><SubscriptionManager /></ProtectedPage>} />
      <Route path="/audit-logs" element={<ProtectedPage requireFullAdmin={true}><AuditLogs /></ProtectedPage>} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  </BrowserRouter>
);

export default App;
