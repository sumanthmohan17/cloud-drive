import { useState, useEffect, useCallback } from "react";

const API = process.env.REACT_APP_API_URL || "http://localhost:5000";

function App() {
  const [token, setToken] = useState(() => localStorage.getItem("cd_token"));
  const [userEmail, setUserEmail] = useState("");
  const [mode, setMode] = useState("login"); // "login" | "register"
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [authError, setAuthError] = useState("");

  const [file, setFile] = useState(null);
  const [files, setFiles] = useState([]);
  const [usage, setUsage] = useState({ used: 0, limit: 1, percent: 0 });

  const neonColors = {
    glow: "shadow-[0_0_15px_#0ff,0_0_30px_#f0f,0_0_45px_#0ff]",
    card: "bg-black/40 backdrop-blur-lg border border-[#0ff]/20 shadow-[0_0_10px_#0ff]",
  };

  const logout = useCallback(() => {
    localStorage.removeItem("cd_token");
    setToken(null);
    setUserEmail("");
    setFiles([]);
    setUsage({ used: 0, limit: 1, percent: 0 });
  }, []);

  // fetch wrapper that attaches the JWT and logs out on 401
  const authFetch = useCallback(
    async (path, options = {}) => {
      const res = await fetch(`${API}${path}`, {
        ...options,
        headers: { ...(options.headers || {}), Authorization: `Bearer ${token}` },
      });
      if (res.status === 401) {
        logout();
        throw new Error("Session expired. Please log in again.");
      }
      return res;
    },
    [token, logout]
  );

  // 🔐 Register / Login
  const submitAuth = async (e) => {
    e.preventDefault();
    setAuthError("");
    try {
      const res = await fetch(`${API}/auth/${mode}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json();
      if (!res.ok) return setAuthError(data.error || "Something went wrong");
      localStorage.setItem("cd_token", data.token);
      setToken(data.token);
      setUserEmail(data.user.email);
      setPassword("");
    } catch {
      setAuthError("Could not reach the server");
    }
  };

  // 📌 Fetch storage usage
  const fetchUsage = useCallback(async () => {
    try {
      const res = await authFetch("/usage");
      if (!res.ok) return;
      const data = await res.json();
      setUsage({ used: data.used, limit: data.limit, percent: data.percent });
    } catch {}
  }, [authFetch]);

  // 📌 Fetch Files
  const fetchFiles = useCallback(async () => {
    try {
      const res = await authFetch("/files");
      if (!res.ok) return;
      setFiles(await res.json());
    } catch {}
  }, [authFetch]);

  // 📌 Upload File
  const uploadFile = async () => {
    if (!file) return alert("Select a file!");

    const formData = new FormData();
    formData.append("file", file);

    try {
      const res = await authFetch("/upload", { method: "POST", body: formData });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        return alert(`Upload failed: ${data.error || res.status}`);
      }
      setFile(null);
      fetchFiles();
      fetchUsage();
      alert("⚡ Upload Complete!");
    } catch (err) {
      alert(err.message);
    }
  };

  // 📌 Delete File
  const deleteFile = async (id) => {
    try {
      const res = await authFetch(`/files/${id}`, { method: "DELETE" });
      if (!res.ok) return alert("Delete failed");
      fetchFiles();
      fetchUsage();
      alert("🗑 Deleted!");
    } catch (err) {
      alert(err.message);
    }
  };

  // On load / after login: confirm the token is still valid, then load data
  useEffect(() => {
    if (!token) return;
    (async () => {
      try {
        const res = await authFetch("/auth/me");
        if (res.ok) setUserEmail((await res.json()).email);
      } catch {}
    })();
    fetchFiles();
    fetchUsage();
  }, [token, authFetch, fetchFiles, fetchUsage]);

  // ===================== LOGIN / REGISTER SCREEN =====================
  if (!token) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-black via-gray-900 to-black text-white flex items-center justify-center p-6 font-poppins">
        <form
          onSubmit={submitAuth}
          className={`w-full max-w-sm p-8 rounded-2xl ${neonColors.card}`}
        >
          <h1 className="text-3xl font-extrabold text-[#00e5ff] drop-shadow-[0_0_10px_#00e5ff] text-center mb-6">
            ☁ Cloud Drive
          </h1>

          <input
            type="email"
            required
            placeholder="Email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="w-full p-3 mb-3 bg-black/40 border border-[#0ff]/40 text-cyan-300 rounded-xl focus:border-[#f0f] outline-none"
          />
          <input
            type="password"
            required
            minLength={8}
            placeholder="Password (min 8 characters)"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="w-full p-3 mb-3 bg-black/40 border border-[#0ff]/40 text-cyan-300 rounded-xl focus:border-[#f0f] outline-none"
          />

          {authError && <p className="text-[#ff1744] text-sm mb-3">{authError}</p>}

          <button
            type="submit"
            className="px-6 py-3 w-full text-[#0ff] font-semibold rounded-xl bg-[#00141a]/60 border border-[#0ff] shadow-[0_0_10px_#0ff] hover:text-pink-400 active:scale-95 transition duration-300"
          >
            {mode === "login" ? "🔐 Log In" : "✨ Create Account"}
          </button>

          <button
            type="button"
            onClick={() => {
              setMode(mode === "login" ? "register" : "login");
              setAuthError("");
            }}
            className="w-full mt-4 text-sm text-gray-400 hover:text-[#0ff]"
          >
            {mode === "login" ? "No account? Register" : "Have an account? Log in"}
          </button>
        </form>
      </div>
    );
  }

  // ===================== MAIN APP =====================
  return (
    <div className="min-h-screen bg-gradient-to-br from-black via-gray-900 to-black text-white p-10 font-poppins">

      {/* Header */}
      <div className="flex justify-between items-center mb-10">
        <h1 className="text-4xl font-extrabold text-[#00e5ff] drop-shadow-[0_0_10px_#00e5ff]">
          ☁ Cloud Drive
        </h1>
        <div className="text-gray-400 font-semibold flex items-center gap-4">
          <span>{userEmail}</span>
          <button
            onClick={logout}
            className="px-4 py-1 text-sm text-[#0ff] border border-[#0ff]/40 rounded-lg hover:text-pink-400 hover:border-[#f0f] transition"
          >
            Log out
          </button>
        </div>
      </div>

      {/* 📊 Storage Progress Bar */}
      <div className="max-w-2xl mx-auto mb-6">
        <div className="flex justify-between text-cyan-300 text-sm mb-1">
          <span>Storage Used</span>
          <span>{((usage.used / (1024 * 1024)).toFixed(2))} MB / {(usage.limit / (1024 * 1024)).toFixed(0)} MB</span>
        </div>

        <div className="w-full bg-black/40 border border-[#0ff]/30 rounded-xl overflow-hidden shadow-[0_0_15px_#00e5ff80]">
          <div
            className="h-3 bg-gradient-to-r from-[#00e5ff] to-[#f0f] shadow-[0_0_15px_#00e5ff,inset_0_0_10px_#f0f] transition-all duration-700"
            style={{ width: `${Math.min(100, usage.percent)}%` }}
          ></div>
        </div>
      </div>

      {/* Upload Box */}
      <div className={`max-w-2xl mx-auto p-6 rounded-2xl ${neonColors.card}`}>
        <input
          type="file"
          className="w-full p-2 bg-black/40 border border-[#0ff]/40 text-cyan-300 rounded-xl hover:border-[#f0f] transition duration-300 cursor-pointer"
          onChange={(e) => setFile(e.target.files[0])}
        />

        <button
          onClick={uploadFile}
          className="px-6 py-3 mt-4 w-full text-[#0ff] font-semibold rounded-xl
          bg-[#00141a]/60 border border-[#0ff] 
          shadow-[0_0_10px_#0ff,0_0_20px_#0ff]
          hover:text-pink-400
          hover:shadow-[0_0_20px_#00e5ff,inset_0_0_10px_#003b44]
          active:scale-95 transition duration-300"
        >
          ⚡ Upload File
        </button>
      </div>

      {/* File List Title */}
      <h2 className="text-3xl mt-12 text-center font-bold text-[#0ff] tracking-wider drop-shadow-[0_0_10px_#0ff]">
        📁 Stored Files
      </h2>

      {/* File List */}
      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6 mt-8 place-items-center">
        {files.map((f) => (
          <div
            key={f._id}
            className="bg-gray-900 bg-opacity-60 backdrop-blur-md p-5 rounded-xl border border-[#00e5ff50] shadow-lg shadow-[#00e5ff20] hover:shadow-[#00e5ff60] hover:scale-105 transition duration-300"
          >
            <div>
              <a
                href={f.url}
                target="_blank"
                rel="noreferrer"
                className="text-[#0ff] font-medium hover:text-[#f0f] underline underline-offset-2"
              >
                🔗 {f.name}
              </a>
              <p className="text-gray-400 text-sm">{(f.size / 1024).toFixed(2)} KB</p>
            </div>

            <button
              onClick={() => deleteFile(f._id)}
              className="text-[#ff1744] hover:text-[#ff616f] font-bold text-xl ml-4 drop-shadow-[0_0_6px_#ff1744]"
            >
              ✖
            </button>
          </div>
        ))}
      </div>

      {files.length === 0 && (
        <p className="text-gray-500 text-center mt-16 tracking-wide">
          🕶 No files uploaded yet
        </p>
      )}
    </div>
  );
}

export default App;
