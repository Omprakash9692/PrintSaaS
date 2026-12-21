import { NavLink, useNavigate } from "react-router-dom";
import {
  LayoutDashboard,
  Store,
  Cpu,
  FileText,
  CreditCard,
  Repeat,
  BarChart3,
  LifeBuoy,
  ShieldCheck,
  LogOut,
} from "lucide-react";
import { getAdminUser } from "../services/api";

const AdminLayout = ({ children }) => {
  const navigate = useNavigate();
  const user = getAdminUser();
  const isFullAdmin = user?.role === "PLATFORM_ADMIN";

  const handleLogout = () => {
    localStorage.removeItem("admin_token");
    localStorage.removeItem("admin_user");
    navigate("/login");
  };

  return (
    <div className="admin-shell">
      <aside className="admin-sidebar">
        <div className="brand">
          <ShieldCheck size={22} color="#818cf8" />
          <span>PrintSaaS</span>
          <span className="brand-badge">Admin</span>
        </div>

        <nav className="nav-list">
          <NavLink to="/" end className={({ isActive }) => `nav-link ${isActive ? "active" : ""}`}>
            <LayoutDashboard size={17} /> Overview
          </NavLink>
          <NavLink to="/shops" className={({ isActive }) => `nav-link ${isActive ? "active" : ""}`}>
            <Store size={17} /> Shops
          </NavLink>
          <NavLink to="/agents" className={({ isActive }) => `nav-link ${isActive ? "active" : ""}`}>
            <Cpu size={17} /> Agent Fleet
          </NavLink>
          <NavLink to="/orders" className={({ isActive }) => `nav-link ${isActive ? "active" : ""}`}>
            <FileText size={17} /> Orders Stream
          </NavLink>
          <NavLink to="/analytics" className={({ isActive }) => `nav-link ${isActive ? "active" : ""}`}>
            <BarChart3 size={17} /> Analytics
          </NavLink>
          <NavLink to="/support" className={({ isActive }) => `nav-link ${isActive ? "active" : ""}`}>
            <LifeBuoy size={17} /> Support Desk
          </NavLink>

          {isFullAdmin && (
            <>
              <NavLink to="/payments" className={({ isActive }) => `nav-link ${isActive ? "active" : ""}`}>
                <CreditCard size={17} /> Payments (GMV)
              </NavLink>
              <NavLink to="/subscriptions" className={({ isActive }) => `nav-link ${isActive ? "active" : ""}`}>
                <Repeat size={17} /> Subscriptions
              </NavLink>
              <NavLink to="/audit-logs" className={({ isActive }) => `nav-link ${isActive ? "active" : ""}`}>
                <ShieldCheck size={17} /> Audit Logs
              </NavLink>
            </>
          )}
        </nav>

        <div className="sidebar-footer">
          <div style={{ color: "#f8fafc", fontWeight: 600 }}>{user?.name || "Administrator"}</div>
          <div style={{ color: "#94a3b8", fontSize: "0.72rem", marginBottom: "0.65rem" }}>
            {user?.email} • {user?.role}
          </div>
          <button type="button" className="btn btn-sm" style={{ width: "100%", justifyContent: "center" }} onClick={handleLogout}>
            <LogOut size={14} /> Sign Out
          </button>
        </div>
      </aside>

      <main className="admin-main">{children}</main>
    </div>
  );
};

export default AdminLayout;
