import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { adminFetch } from "../services/api";

const AuditLogs = () => {
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    try {
      const res = await adminFetch("/admin/audit-logs?limit=150");
      setLogs(res.logs || []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  return (
    <div>
      <div className="page-header">
        <div>
          <h1>Admin Audit Logs</h1>
          <p>Immutable trail of all privileged administrative actions.</p>
        </div>
        <button type="button" className="btn" onClick={load} disabled={loading}>
          <RefreshCw size={15} /> Refresh
        </button>
      </div>

      <div className="card table-wrap" style={{ padding: 0 }}>
        <table>
          <thead>
            <tr>
              <th>Timestamp</th>
              <th>Administrator</th>
              <th>Action</th>
              <th>Target</th>
              <th>Details</th>
            </tr>
          </thead>
          <tbody>
            {logs.length === 0 ? (
              <tr><td colSpan={5} style={{ textAlign: "center", color: "#64748b", padding: "2rem" }}>No audit events recorded</td></tr>
            ) : (
              logs.map((l) => (
                <tr key={l._id}>
                  <td style={{ fontSize: "0.78rem", color: "#64748b", whiteSpace: "nowrap" }}>
                    {new Date(l.timestamp).toLocaleString()}
                  </td>
                  <td>
                    <div style={{ fontWeight: 600 }}>{l.adminEmail}</div>
                    <div style={{ fontSize: "0.72rem", color: "#64748b" }}>{l.adminRole}</div>
                  </td>
                  <td><span className="pill pill-blue">{l.action}</span></td>
                  <td style={{ fontFamily: "monospace", fontSize: "0.78rem" }}>{l.targetType}:{l.targetId}</td>
                  <td style={{ fontSize: "0.74rem", color: "#475569", maxWidth: 280, wordBreak: "break-word" }}>
                    {JSON.stringify(l.details || {})}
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

export default AuditLogs;
