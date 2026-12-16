import express from "express";
import mongoose from "mongoose";
import dotenv from "dotenv";
import cors from "cors";
import multer from "multer";
import crypto from "node:crypto";
import rateLimit from "express-rate-limit";

import File from "./models/File.js";
import { supabase } from "./supabase.js";
import authRoutes from "./routes/auth.js";
import { requireAuth } from "./middleware/auth.js";

dotenv.config();

if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
  console.error("❌ JWT_SECRET is missing or shorter than 32 characters");
  process.exit(1);
}

const app = express();

// Render sits behind a proxy; trust one hop so rate limits see the real client IP
app.set("trust proxy", 1);

// ===================== MIDDLEWARE =====================
// CORS: set ALLOWED_ORIGINS to a comma-separated list, e.g.
//   https://your-app.vercel.app,http://localhost:3000
// If it is not set, every origin is allowed (the old behaviour) and a warning is logged.
const allowedOrigins = (process.env.ALLOWED_ORIGINS || "")
  .split(",")
  .map((o) => o.trim().replace(/\/+$/, ""))
  .filter(Boolean);

if (allowedOrigins.length === 0) {
  console.warn("⚠️  ALLOWED_ORIGINS is not set - allowing requests from any origin");
}

app.use(
  cors({
    origin: (origin, cb) => {
      // No Origin header means curl or server-to-server; browsers always send one
      if (!origin || allowedOrigins.length === 0 || allowedOrigins.includes(origin)) {
        return cb(null, true);
      }
      cb(null, false);
    },
  })
);
app.use(express.json());

// ===================== RATE LIMITS =====================
const limiter = (windowMs, limit, message, extra = {}) =>
  rateLimit({
    windowMs,
    limit,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    message: { error: message },
    ...extra,
  });

// Only failed logins count, so normal use never hits the limit
const loginLimiter = limiter(15 * 60 * 1000, 10, "Too many failed login attempts. Try again in 15 minutes.", {
  skipSuccessfulRequests: true,
});
const registerLimiter = limiter(60 * 60 * 1000, 10, "Too many sign-ups from this network. Try again later.");
const receiveLimiter = limiter(15 * 60 * 1000, 30, "Too many attempts. Try again in a few minutes.");

// ===================== MULTER =====================
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024 },
});

// ===================== MONGODB =====================
mongoose.connect(process.env.MONGO_URI)
  .then(() => console.log("🌟 MongoDB Connected"))
  .catch((err) => console.log("❌ MongoDB Error:", err));

// ===================== TRANSFER CODE STORE =====================
// In-memory store: { code: { fileId, expiresAt } }
const transferCodes = new Map();

function generateCode() {
  // crypto.randomInt is cryptographically secure (Math.random is not)
  return crypto.randomInt(100000, 1000000).toString();
}

// ===================== ROOT =====================
app.get("/", (req, res) => res.send("🚀 Backend Running..."));

// ===================== AUTH (register / login / me) =====================
app.use("/auth/login", loginLimiter);
app.use("/auth/register", registerLimiter);
app.use("/auth", authRoutes);

// ===================== UPLOAD =====================
app.post("/upload", requireAuth, upload.single("file"), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: "No file uploaded" });

    const file = req.file;
    const fileName = `${Date.now()}-${file.originalname}`;

    const { error } = await supabase.storage
      .from(process.env.SUPABASE_BUCKET)
      .upload(fileName, file.buffer, { contentType: file.mimetype });

    if (error) return res.status(500).json({ error: error.message });

    const { data } = supabase.storage
      .from(process.env.SUPABASE_BUCKET)
      .getPublicUrl(fileName);

    const saved = await File.create({
      owner: req.userId,
      name: file.originalname,
      path: fileName,
      url: data.publicUrl,
      size: file.size,
      type: file.mimetype,
    });

    res.json(saved);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ===================== GET FILES (own files only) =====================
app.get("/files", requireAuth, async (req, res) => {
  try {
    const files = await File.find({ owner: req.userId }).lean();
    res.json(files);
  } catch {
    res.json([]);
  }
});

// ===================== GET SINGLE FILE (public share link) =====================
// Intentionally public: it powers the /share/:id pages, which anyone with the
// link can open. The owner field is not exposed.
app.get("/file/:id", async (req, res) => {
  try {
    const found = await File.findById(req.params.id).lean();
    if (!found) return res.status(404).json({ error: "Not found" });
    await File.updateOne({ _id: found._id }, { $inc: { views: 1 } });
    const { owner, ...file } = found;
    res.json({ ...file, views: (file.views || 0) + 1 });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ===================== USAGE (per user) =====================
app.get("/usage", requireAuth, async (req, res) => {
  const files = await File.find({ owner: req.userId });
  const used = files.reduce((a, f) => a + (f.size || 0), 0);
  res.json({
    used,
    limit: 1024 * 1024 * 1024,
    percent: ((used / (1024 * 1024 * 1024)) * 100).toFixed(2),
  });
});

// ===================== DELETE (own files only) =====================
app.delete("/files/:id", requireAuth, async (req, res) => {
  try {
    const file = await File.findOne({ _id: req.params.id, owner: req.userId });
    if (!file) return res.status(404).json({ error: "Not found" });
    await supabase.storage.from(process.env.SUPABASE_BUCKET).remove([file.path]);
    await File.deleteOne({ _id: file._id });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ===================== FILE TRANSFER - GENERATE CODE =====================
// Logged-in users upload a file and get a 6-digit code (valid 15 minutes)
app.post("/transfer/send", requireAuth, upload.single("file"), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: "No file uploaded" });

    const file = req.file;
    const fileName = `transfer/${Date.now()}-${file.originalname}`;

    const { error } = await supabase.storage
      .from(process.env.SUPABASE_BUCKET)
      .upload(fileName, file.buffer, { contentType: file.mimetype });

    if (error) return res.status(500).json({ error: error.message });

    const { data } = supabase.storage
      .from(process.env.SUPABASE_BUCKET)
      .getPublicUrl(fileName);

    // Generate unique 6-digit code
    let code;
    do { code = generateCode(); } while (transferCodes.has(code));

    const expiresAt = Date.now() + 15 * 60 * 1000; //15 mins

    transferCodes.set(code, {
      name: file.originalname,
      url: data.publicUrl,
      size: file.size,
      type: file.mimetype,
      path: fileName,
      expiresAt,
    });

    // Auto-cleanup after 15 minutes
    setTimeout(() => {
      const entry = transferCodes.get(code);
      if (entry) {
        supabase.storage.from(process.env.SUPABASE_BUCKET).remove([entry.path]);
        transferCodes.delete(code);
      }
    }, 15 * 60 * 1000);

    res.json({ code, expiresAt, name: file.originalname, size: file.size });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ===================== FILE TRANSFER - RECEIVE BY CODE =====================
// Intentionally public: the receiver doesn't need an account, only the code.
app.get("/transfer/receive/:code", receiveLimiter, (req, res) => {
  const entry = transferCodes.get(req.params.code);

  // Same answer for "never existed" and "expired" so codes can't be probed
  if (!entry || Date.now() > entry.expiresAt) {
    if (entry) transferCodes.delete(req.params.code);
    return res.status(404).json({ error: "Code not found or expired" });
  }

  res.json({
    name: entry.name,
    url: entry.url,
    size: entry.size,
    type: entry.type,
    expiresAt: entry.expiresAt,
  });
});

// ===================== START =====================
const PORT = process.env.PORT || 5000;
app.listen(PORT, () => console.log(`🔥 Server running on http://localhost:${PORT}`));
