import { Navigate } from "react-router-dom";
import { getAdminToken, getAdminUser } from "../services/api";

const AdminProtectedRoute = ({ children, requireFullAdmin = false }) => {
  const token = getAdminToken();
  const user = getAdminUser();

  if (!token || !user) {
    return <Navigate to="/login" replace />;
  }

  if (!["PLATFORM_ADMIN", "SUPPORT_ADMIN"].includes(user.role)) {
    return <Navigate to="/login" replace />;
  }

  if (requireFullAdmin && user.role !== "PLATFORM_ADMIN") {
    return (
      <div className="card" style={{ maxWidth: 520, margin: "4rem auto", textAlign: "center" }}>
        <h2 style={{ color: "#dc2626", marginBottom: "0.5rem" }}>Access Restricted</h2>
        <p style={{ color: "#64748b", fontSize: "0.9rem" }}>
          This module requires <strong>PLATFORM_ADMIN</strong> privileges. Your current role is{" "}
          <strong>{user.role}</strong>.
        </p>
      </div>
    );
  }

  return children;
};

export default AdminProtectedRoute;
