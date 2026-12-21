import { useEffect, useState } from "react";
import { RefreshCw, Send } from "lucide-react";
import { adminFetch } from "../services/api";

const SupportManager = () => {
  const [tickets, setTickets] = useState([]);
  const [replyText, setReplyText] = useState({});
  const [statusFilter, setStatusFilter] = useState("ALL");

  const load = async () => {
    const res = await adminFetch(`/admin/support?status=${statusFilter}`);
    setTickets(res.tickets || []);
  };

  useEffect(() => { load(); }, [statusFilter]);

  const updateTicket = async (ticketId, payload) => {
    try {
      await adminFetch(`/admin/support/${ticketId}`, {
        method: "PATCH",
        body: JSON.stringify(payload),
      });
      setReplyText((prev) => ({ ...prev, [ticketId]: "" }));
      load();
    } catch (err) {
      alert(err.message);
    }
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1>Support Desk</h1>
          <p>Respond to and resolve shop owner technical and account tickets.</p>
        </div>
        <div style={{ display: "flex", gap: "0.5rem" }}>
          <select className="select" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <option value="ALL">All Tickets</option>
            <option value="OPEN">Open</option>
            <option value="IN_PROGRESS">In Progress</option>
            <option value="RESOLVED">Resolved</option>
          </select>
          <button type="button" className="btn" onClick={load}><RefreshCw size={15} /> Refresh</button>
        </div>
      </div>

      {tickets.length === 0 ? (
        <div className="card" style={{ textAlign: "center", color: "#64748b", padding: "2rem" }}>
          No support tickets in this view.
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
          {tickets.map((t) => (
            <div className="card" key={t.ticketId}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.5rem", flexWrap: "wrap", gap: "0.5rem" }}>
                <div>
                  <span style={{ fontFamily: "monospace", fontWeight: 700, marginRight: "0.5rem" }}>{t.ticketId}</span>
                  <strong>{t.subject}</strong>
                  <div style={{ fontSize: "0.78rem", color: "#64748b" }}>
                    {t.shopName} ({t.shopCode}) • {t.contactEmail} • {t.category}
                  </div>
                </div>
                <div style={{ display: "flex", gap: "0.4rem" }}>
                  <span className="pill pill-blue">{t.priority}</span>
                  <span className={t.status === "RESOLVED" ? "pill pill-green" : "pill pill-amber"}>{t.status}</span>
                </div>
              </div>

              <div style={{ background: "#f8fafc", borderRadius: 8, padding: "0.75rem", marginBottom: "0.75rem", display: "flex", flexDirection: "column", gap: "0.5rem" }}>
                {(t.messages || []).map((m, idx) => (
                  <div key={idx} style={{ fontSize: "0.82rem" }}>
                    <strong>{m.senderRole}</strong> ({m.sender}): {m.message}
                  </div>
                ))}
              </div>

              <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
                <input
                  className="input"
                  style={{ flex: 1, minWidth: 220 }}
                  placeholder="Write a reply..."
                  value={replyText[t.ticketId] || ""}
                  onChange={(e) => setReplyText({ ...replyText, [t.ticketId]: e.target.value })}
                />
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => updateTicket(t.ticketId, { reply: replyText[t.ticketId] || "" })}
                >
                  <Send size={13} /> Reply
                </button>
                {t.status !== "RESOLVED" && (
                  <button
                    type="button"
                    className="btn btn-success btn-sm"
                    onClick={() => updateTicket(t.ticketId, { status: "RESOLVED" })}
                  >
                    Mark Resolved
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default SupportManager;
