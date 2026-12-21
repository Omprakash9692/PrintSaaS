import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { adminFetch, formatPaise } from "../services/api";

const OrderStreamMonitor = () => {
  const [orders, setOrders] = useState([]);
  const [status, setStatus] = useState("ALL");
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    try {
      const res = await adminFetch(`/admin/orders?status=${status}&limit=100`);
      setOrders(res.orders || []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, [status]);

  const statusPill = (s) => {
    if (s === "COMPLETED") return "pill pill-green";
    if (s === "PRINT_FAILED") return "pill pill-red";
    if (s === "PRINTING") return "pill pill-blue";
    return "pill pill-amber";
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1>Platform Order Stream</h1>
          <p>Live cross-shop print order monitoring and document diagnostics.</p>
        </div>
        <div style={{ display: "flex", gap: "0.5rem" }}>
          <select className="select" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="ALL">All Statuses</option>
            <option value="PENDING">Pending</option>
            <option value="PRINTING">Printing</option>
            <option value="COMPLETED">Completed</option>
            <option value="PRINT_FAILED">Print Failed</option>
          </select>
          <button type="button" className="btn" onClick={load} disabled={loading}>
            <RefreshCw size={15} /> Refresh
          </button>
        </div>
      </div>

      <div className="card table-wrap" style={{ padding: 0 }}>
        <table>
          <thead>
            <tr>
              <th>Order ID</th>
              <th>Shop</th>
              <th>Documents</th>
              <th>Specs</th>
              <th>Payment</th>
              <th>Status</th>
              <th>Created</th>
            </tr>
          </thead>
          <tbody>
            {orders.length === 0 ? (
              <tr><td colSpan={7} style={{ textAlign: "center", color: "#64748b", padding: "2rem" }}>No orders match this filter</td></tr>
            ) : (
              orders.map((o) => (
                <tr key={o.orderId}>
                  <td style={{ fontFamily: "monospace", fontWeight: 700 }}>{o.orderId}</td>
                  <td style={{ fontFamily: "monospace" }}>{o.shopCode}</td>
                  <td>
                    {o.documents?.length > 1
                      ? `${o.documents.length} PDFs`
                      : (o.documents?.[0]?.filename || o.document?.filename || "document.pdf")}
                  </td>
                  <td style={{ fontSize: "0.78rem", color: "#475569" }}>
                    {o.colorMode} • {o.paperSize} • {o.sides} • {o.copies}x
                  </td>
                  <td>
                    <span className={o.paymentStatus === "PAID" ? "pill pill-green" : "pill pill-amber"}>
                      {o.paymentStatus} {formatPaise(o.pricing?.totalAmountPaise || 0)}
                    </span>
                  </td>
                  <td><span className={statusPill(o.status)}>{o.status}</span></td>
                  <td style={{ fontSize: "0.78rem", color: "#64748b" }}>
                    {new Date(o.createdAt).toLocaleString()}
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

export default OrderStreamMonitor;
