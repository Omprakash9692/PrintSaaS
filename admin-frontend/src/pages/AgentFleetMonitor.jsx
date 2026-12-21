import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { adminFetch } from "../services/api";

const AgentFleetMonitor = () => {
  const [summary, setSummary] = useState(null);
  const [agents, setAgents] = useState([]);
  const [filter, setFilter] = useState("ALL");
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    try {
      const qs = filter !== "ALL" ? `?status=${filter}` : "";
      const res = await adminFetch(`/admin/agents${qs}`);
      setSummary(res.summary);
      setAgents(res.agents || []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, [filter]);

  return (
    <div>
      <div className="page-header">
        <div>
          <h1>Agent Fleet Monitor</h1>
          <p>Online/offline status, software versions, and attached printers across all shops.</p>
        </div>
        <div style={{ display: "flex", gap: "0.5rem" }}>
          <select className="select" value={filter} onChange={(e) => setFilter(e.target.value)}>
            <option value="ALL">All Agents</option>
            <option value="ONLINE">Online Only</option>
            <option value="OFFLINE">Offline Only</option>
          </select>
          <button type="button" className="btn" onClick={load} disabled={loading}>
            <RefreshCw size={15} /> Refresh
          </button>
        </div>
      </div>

      {summary && (
        <div className="kpi-grid">
          <div className="card">
            <div className="kpi-label">Total Agents</div>
            <div className="kpi-value">{summary.total}</div>
          </div>
          <div className="card">
            <div className="kpi-label">Online (Heartbeat ≤ 5m)</div>
            <div className="kpi-value" style={{ color: "#059669" }}>{summary.online}</div>
          </div>
          <div className="card">
            <div className="kpi-label">Offline</div>
            <div className="kpi-value" style={{ color: "#dc2626" }}>{summary.offline}</div>
          </div>
          <div className="card">
            <div className="kpi-label">Versions Active</div>
            <div style={{ marginTop: "0.45rem", display: "flex", gap: "0.35rem", flexWrap: "wrap" }}>
              {Object.entries(summary.versions || {}).map(([ver, cnt]) => (
                <span key={ver} className="pill pill-blue">v{ver}: {cnt}</span>
              ))}
            </div>
          </div>
        </div>
      )}

      <div className="card table-wrap" style={{ padding: 0 }}>
        <table>
          <thead>
            <tr>
              <th>Agent ID</th>
              <th>Name</th>
              <th>Shop</th>
              <th>Status</th>
              <th>Version</th>
              <th>Printers</th>
              <th>Last Seen</th>
            </tr>
          </thead>
          <tbody>
            {agents.length === 0 ? (
              <tr><td colSpan={7} style={{ textAlign: "center", color: "#64748b", padding: "2rem" }}>No agents registered</td></tr>
            ) : (
              agents.map((a) => (
                <tr key={a._id}>
                  <td style={{ fontFamily: "monospace", fontWeight: 700 }}>{a.agentId}</td>
                  <td>{a.name}</td>
                  <td style={{ fontFamily: "monospace" }}>{a.shopCode}</td>
                  <td>
                    <span className={a.isOnline ? "pill pill-green" : "pill pill-red"}>
                      {a.isOnline ? "ONLINE" : "OFFLINE"}
                    </span>
                  </td>
                  <td><span className="pill pill-gray">v{a.agentVersion || "1.0.0"}</span></td>
                  <td>{a.onlinePrintersCount} / {a.printersCount} ready</td>
                  <td style={{ fontSize: "0.78rem", color: "#64748b" }}>
                    {a.lastSeenAt ? new Date(a.lastSeenAt).toLocaleString() : "Never"}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};

export default AgentFleetMonitor;
