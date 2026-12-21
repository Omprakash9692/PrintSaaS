import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { adminFetch, formatPaise } from "../services/api";

const PaymentAudit = () => {
  const [summary, setSummary] = useState(null);
  const [transactions, setTransactions] = useState([]);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    try {
      const res = await adminFetch("/admin/payments?paymentStatus=ALL&limit=100");
      setSummary(res.summary);
      setTransactions(res.transactions || []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  return (
    <div>
      <div className="page-header">
        <div>
          <h1>Payment Transactions (Customer GMV)</h1>
          <p>Audit of customer-to-shop printing transactions.</p>
        </div>
        <button type="button" className="btn" onClick={load} disabled={loading}>
          <RefreshCw size={15} /> Refresh
        </button>
      </div>

      <div className="notice-banner">
        <strong>Classification:</strong> These transactions are <strong>customer printing GMV</strong> belonging to print shops. They are strictly separated from PrintSaaS platform subscription revenue.
      </div>

      {summary && (
        <div className="kpi-grid">
          <div className="card">
            <div className="kpi-label">Verified Paid Orders</div>
            <div className="kpi-value">{summary.totalPaidOrders}</div>
          </div>
          <div className="card">
            <div className="kpi-label">Total Customer Printing GMV</div>
            <div className="kpi-value" style={{ color: "#059669" }}>{formatPaise(summary.totalCustomerGmvPaise)}</div>
          </div>
        </div>
      )}

      <div className="card table-wrap" style={{ padding: 0 }}>
        <table>
          <thead>
            <tr>
              <th>Order ID</th>
              <th>Shop</th>
              <th>Amount</th>
              <th>Status</th>
              <th>Settlement Mode</th>
              <th>Gateway Order ID</th>
              <th>Paid At</th>
            </tr>
          </thead>
          <tbody>
            {transactions.length === 0 ? (
              <tr><td colSpan={7} style={{ textAlign: "center", color: "#64748b", padding: "2rem" }}>No transactions found</td></tr>
            ) : (
              transactions.map((t) => (
                <tr key={t.orderId}>
                  <td style={{ fontFamily: "monospace", fontWeight: 700 }}>{t.orderId}</td>
                  <td style={{ fontFamily: "monospace" }}>{t.shopCode}</td>
                  <td style={{ fontWeight: 700 }}>{formatPaise(t.amountPaise)}</td>
                  <td>
                    <span className={t.paymentStatus === "PAID" ? "pill pill-green" : "pill pill-amber"}>
                      {t.paymentStatus}
                    </span>
                  </td>
                  <td><span className="pill pill-blue">{t.settlementMode}</span></td>
                  <td style={{ fontFamily: "monospace", fontSize: "0.75rem" }}>{t.razorpayOrderId || "—"}</td>
                  <td style={{ fontSize: "0.78rem", color: "#64748b" }}>
                    {t.paidAt ? new Date(t.paidAt).toLocaleString() : "—"}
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

export default PaymentAudit;
