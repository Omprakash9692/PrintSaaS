const normalizeApiBase = (raw) => {
  if (!raw) return "http://localhost:5000/api";
  const clean = raw.trim().replace(/\/+$/, "");
  return clean.endsWith("/api") ? clean : `${clean}/api`;
};

const ADMIN_API_URL = normalizeApiBase(import.meta.env.VITE_API_URL);

export const getAdminToken = () => localStorage.getItem("admin_token");
export const getAdminUser = () => {
  try {
    return JSON.parse(localStorage.getItem("admin_user") || "null");
  } catch {
    return null;
  }
};

export const adminFetch = async (endpoint, options = {}) => {
  const token = getAdminToken();
  const res = await fetch(`${ADMIN_API_URL}${endpoint}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers || {}),
    },
  });

  const data = await res.json().catch(() => ({}));
  if (res.status === 401) {
    localStorage.removeItem("admin_token");
    localStorage.removeItem("admin_user");
    if (window.location.pathname !== "/login") {
      window.location.href = "/login";
    }
  }
  if (!res.ok) {
    throw new Error(data.message || `Request failed (${res.status})`);
  }
  return data;
};

export const formatPaise = (paise = 0) =>
  `₹${(Number(paise || 0) / 100).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

export default ADMIN_API_URL;
