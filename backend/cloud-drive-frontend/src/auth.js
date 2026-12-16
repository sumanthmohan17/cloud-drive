import React, { useEffect, useState } from "react";

const API = (process.env.REACT_APP_API_URL || "http://localhost:5000").replace(/\/+$/, "");
const TOKEN_KEY = "cd_token";

const nativeFetch = window.fetch.bind(window);

function readToken() {
  try { return localStorage.getItem(TOKEN_KEY); } catch { return null; }
}
function writeToken(t) {
  try { localStorage.setItem(TOKEN_KEY, t); } catch {}
}
function dropToken() {
  try { localStorage.removeItem(TOKEN_KEY); } catch {}
}

/*
  Sends the login token with every request to OUR backend, so Home.js and
  SharePage.js need no changes. The token is never sent to other hosts
  (Supabase file URLs, fonts, ...). Public routes simply ignore the header.
  If the backend answers 401, the saved token is dropped and the gate below
  shows the login screen again.
*/
const PUBLIC_AUTH_PATHS = [`${API}/auth/login`, `${API}/auth/register`];

window.fetch = async (input, init = {}) => {
  const url = typeof input === "string" ? input : (input && input.url) || "";
  const token = readToken();
  const isOurApi = url === API || url.startsWith(API + "/");
  if (!isOurApi || !token || PUBLIC_AUTH_PATHS.includes(url)) {
    return nativeFetch(input, init);
  }
  const headers = new Headers(init.headers || (typeof input !== "string" ? input.headers : undefined));
  headers.set("Authorization", `Bearer ${token}`);
  const res = await nativeFetch(input, { ...init, headers });
  if (res.status === 401) {
    dropToken();
    window.dispatchEvent(new Event("cd-auth-expired"));
  }
  return res;
};

const s = {
  page: { minHeight: "100vh", background: "#0a0a0a", color: "#fafaf9", display: "flex", alignItems: "center", justifyContent: "center", padding: 24, fontFamily: "'DM Sans', system-ui, sans-serif" },
  card: { width: "100%", maxWidth: 380, background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.08)", borderRadius: 18, padding: 28 },
  input: { width: "100%", padding: "12px 14px", borderRadius: 12, border: "1px solid rgba(255,255,255,0.12)", background: "rgba(255,255,255,0.05)", color: "#fff", fontSize: 14, marginBottom: 12, outline: "none", fontFamily: "inherit" },
  primary: { width: "100%", padding: 12, borderRadius: 12, border: "none", color: "#111", fontSize: 14, fontWeight: 700, fontFamily: "inherit" },
  link: { width: "100%", marginTop: 14, padding: 8, background: "none", border: "none", color: "rgba(255,255,255,0.4)", fontSize: 12, cursor: "pointer", fontFamily: "inherit" },
  pill: { position: "fixed", right: 16, bottom: 16, zIndex: 1100, display: "flex", alignItems: "center", gap: 10, padding: "6px 8px 6px 14px", borderRadius: 99, background: "rgba(10,10,10,0.92)", border: "1px solid rgba(255,255,255,0.12)", backdropFilter: "blur(12px)", fontSize: 12, color: "rgba(255,255,255,0.5)", fontFamily: "'DM Sans', system-ui, sans-serif" },
  pillBtn: { padding: "5px 12px", borderRadius: 99, border: "1px solid rgba(255,255,255,0.14)", background: "rgba(255,255,255,0.06)", color: "#fff", fontSize: 12, fontWeight: 600, cursor: "pointer", fontFamily: "inherit" },
};

export function AuthGate({ children }) {
  const [token, setToken] = useState(readToken);
  const [me, setMe] = useState("");
  const [mode, setMode] = useState("login"); // "login" | "register"
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const onExpired = () => { setToken(null); setMe(""); };
    window.addEventListener("cd-auth-expired", onExpired);
    return () => window.removeEventListener("cd-auth-expired", onExpired);
  }, []);

  useEffect(() => {
    if (!token) return;
    let alive = true;
    fetch(`${API}/auth/me`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (alive && d) setMe(d.email); })
      .catch(() => {});
    return () => { alive = false; };
  }, [token]);

  const submit = async (e) => {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const res = await nativeFetch(`${API}/auth/${mode}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { setError(data.error || "Something went wrong"); return; }
      writeToken(data.token);
      setMe((data.user && data.user.email) || email);
      setPassword("");
      setToken(data.token);
    } catch {
      setError("Could not reach the server. If it was idle, wait a few seconds and try again.");
    } finally {
      setBusy(false);
    }
  };

  const logout = () => { dropToken(); setToken(null); setMe(""); };

  if (token) {
    return (
      <>
        {children}
        <div style={s.pill}>
          {me && <span>{me}</span>}
          <button onClick={logout} style={s.pillBtn}>Log out</button>
        </div>
      </>
    );
  }

  return (
    <div style={s.page}>
      <form onSubmit={submit} style={s.card}>
        <div style={{ fontSize: 22, fontWeight: 700, textAlign: "center", marginBottom: 4 }}>☁️ Cloud Drive</div>
        <div style={{ fontSize: 13, color: "rgba(255,255,255,0.4)", textAlign: "center", marginBottom: 22 }}>
          {mode === "login" ? "Log in to see your files" : "Create an account to get started"}
        </div>

        <input type="email" required autoComplete="email" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} style={s.input} />
        <input type="password" required minLength={8} autoComplete={mode === "login" ? "current-password" : "new-password"} placeholder="Password (min 8 characters)" value={password} onChange={(e) => setPassword(e.target.value)} style={s.input} />

        {error && <div style={{ fontSize: 12, color: "#f87171", marginBottom: 12 }}>{error}</div>}

        <button type="submit" disabled={busy} style={{ ...s.primary, background: busy ? "rgba(255,255,255,0.15)" : "#fff", cursor: busy ? "not-allowed" : "pointer" }}>
          {busy ? "Please wait..." : mode === "login" ? "Log In" : "Create Account"}
        </button>

        <button type="button" style={s.link} onClick={() => { setMode(mode === "login" ? "register" : "login"); setError(""); }}>
          {mode === "login" ? "No account? Register" : "Have an account? Log in"}
        </button>
      </form>
    </div>
  );
}
