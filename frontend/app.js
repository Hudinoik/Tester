// Shared front-end helpers for Exceed Props.
const Store = {
  get token() { return localStorage.getItem("ep_token"); },
  set token(v) { v ? localStorage.setItem("ep_token", v) : localStorage.removeItem("ep_token"); },
  get user() { try { return JSON.parse(localStorage.getItem("ep_user") || "null"); } catch { return null; } },
  set user(v) { v ? localStorage.setItem("ep_user", JSON.stringify(v)) : localStorage.removeItem("ep_user"); },
  clear() { this.token = null; this.user = null; },
};

async function api(path, { method = "GET", body, auth = true } = {}) {
  const headers = { "Content-Type": "application/json" };
  if (auth && Store.token) headers.Authorization = "Bearer " + Store.token;
  const res = await fetch("/api" + path, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  let data = null;
  try { data = await res.json(); } catch { /* some endpoints return non-json */ }
  if (!res.ok) {
    if (res.status === 401 || res.status === 403) {
      // token issues → bounce to landing
      if (auth && Store.token) { Store.clear(); location.href = "/"; }
    }
    throw new Error((data && data.error) || "Something went wrong");
  }
  return data;
}

function toast(msg, isErr = false) {
  let t = document.getElementById("toast");
  if (!t) { t = document.createElement("div"); t.id = "toast"; document.body.appendChild(t); }
  t.textContent = msg;
  t.className = isErr ? "err show" : "show";
  clearTimeout(t._timer);
  t._timer = setTimeout(() => (t.className = ""), 3200);
}

const money = (n) =>
  "R" + Math.round(Number(n) || 0).toLocaleString("en-ZA");

function requireAuth() {
  if (!Store.token) { location.href = "/"; return false; }
  return true;
}

function logout() { Store.clear(); location.href = "/"; }

const escapeHtml = (s) =>
  String(s == null ? "" : s).replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
