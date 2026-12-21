import { useEffect, useState } from "react";
import { RefreshCw, CheckCircle, Ban } from "lucide-react";
import { adminFetch, formatPaise, getAdminUser } from "../services/api";

const ShopManagement = () => {
  const [shops, setShops] = useState([]);
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const user = getAdminUser();
  const isFullAdmin = user?.role === "PLATFORM_ADMIN";

  const load = async () => {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams({ status: statusFilter, search });
      const res = await adminFetch(`/admin/shops?${params.toString()}`);
      setShops(res.shops || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, [statusFilter]);

  const changeStatus = async (shopCode, status) => {
    let reason = "";
    if (status === "SUSPENDED") {
      reason = window.prompt(`Enter reason for suspending ${shopCode}:`) || "Policy violation";
    }
    try {
      await adminFetch(`/admin/shops/${shopCode}/status`, {
        method: "PATCH",
        body: JSON.stringify({ status, reason }),
      });
      load();
    } catch (err) {
      alert(err.message);
    }
  };

  const badgeClass = (status) => {
    if (status === "ACTIVE") return "pill pill-green";
    if (status === "SUSPENDED") return "pill pill-red";
    if (status === "PENDING_APPROVAL") return "pill pill-amber";
    return "pill pill-gray";
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1>Shop Management</h1>
          <p>{isFullAdmin ? "Approve, activate, or suspend registered print shops." : "Read-only directory of registered print shops."}</p>
        </div>
        <div style={{ display: "flex", gap: "0.5rem" }}>
          <input
            className="input"
            placeholder="Search shop name, code, email..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && load()}
          />
          <select className="select" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <option value="ALL">All Statuses</option>
            <option value="ACTIVE">Active</option>
            <option value="PENDING_APPROVAL">Pending Approval</option>
            <option value="SUSPENDED">Suspended</option>
          </select>
          <button type="button" className="btn" onClick={load} disabled={loading}>
            <RefreshCw size={15} /> Refresh
          </button>
        </div>
      </div>

      {error && <div className="card" style={{ color: "#dc2626", marginBottom: "1rem" }}>{error}</div>}

      <div className="card table-wrap" style={{ padding: 0 }}>
        <table>
          <thead>
            <tr>
              <th>Shop</th>
              <th>Code</th>
              <th>Owner</th>
              <th>Status</th>
              <th>Agents</th>
              <th>Paid Orders</th>
              {isFullAdmin && <th>Customer GMV</th>}
              {isFullAdmin && <th>Plan</th>}
              {isFullAdmin && <th>Actions</th>}
            </tr>
          </thead>
          <tbody>
            {shops.length === 0 ? (
              <tr><td colSpan={isFullAdmin ? 9 : 6} style={{ textAlign: "center", color: "#64748b", padding: "2rem" }}>No shops found</td></tr>
            ) : (
              shops.map((s) => (
                <tr key={s._id}>
                  <td><strong>{s.shopName}</strong></td>
                  <td style={{ fontFamily: "monospace", fontWeight: 700 }}>{s.shopCode}</td>
                  <td>
                    <div>{s.ownerName}</div>
                    <div style={{ fontSize: "0.75rem", color: "#64748b" }}>{s.email}</div>
                  </td>
                  <td><span className={badgeClass(s.status)}>{s.status}</span></td>
                  <td>{s.onlineAgentsCount} / {s.agentsCount} online</td>
                  <td>{s.paidOrdersCount}</td>
                  {isFullAdmin && <td>{formatPaise(s.customerGmvPaise || 0)}</td>}
                  {isFullAdmin && (
                    <td>
                      {s.subscription ? (
                        <span className="pill pill-blue">{s.subscription.plan}</span>
                      ) : (
                        <span className="pill pill-gray">None</span>
                      )}
                    </td>
                  )}
                  {isFullAdmin && (
                    <td>
                      <div style={{ display: "flex", gap: "0.4rem" }}>
                        {s.status !== "ACTIVE" && (
                          <button type="button" className="btn btn-sm btn-success" onClick={() => changeStatus(s.shopCode, "ACTIVE")}>
                            <CheckCircle size={13} /> Activate
                          </button>
                        )}
                        {s.status !== "SUSPENDED" && (
                          <button type="button" className="btn btn-sm btn-danger" onClick={() => changeStatus(s.shopCode, "SUSPENDED")}>
                            <Ban size={13} /> Suspend
                          </button>
                        )}
                      </div>
                    </td>
                  )}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};

export default ShopManagement;
