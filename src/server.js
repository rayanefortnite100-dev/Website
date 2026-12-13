#!/usr/bin/env node
"use strict";

const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const crypto = require("node:crypto");
const { spawn } = require("node:child_process");
const { Readable } = require("node:stream");

const ROOT = path.join(__dirname, "..", "web");
const PORT = Number(process.env.PORT || 5000);
const HOST = process.env.HOST || (process.env.PORT ? "0.0.0.0" : "127.0.0.1");
const ROUTES = { "/catalog": "catalog.html", "/direct": "direct.html", "/home": "home.html" };
const ALLOWED_HOSTS = (process.env.ALLOWED_MEDIA_HOSTS || "free.finepulfe.xyz")
  .split(",").map(value => value.trim().toLowerCase()).filter(Boolean);
const jobs = new Map();
const MIME = {
  ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8", ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg", ".ico": "image/x-icon", ".txt": "text/plain; charset=utf-8"
};

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, "..", "data");
const USERS_FILE = path.join(DATA_DIR, "users.json");
const SESSIONS_FILE = path.join(DATA_DIR, "sessions.json");
const ADMIN_IPS = (process.env.ADMIN_IPS || "90.29.151.43")
  .split(",").map(v => v.trim()).filter(Boolean);

const ACTIVITY_FILE = path.join(DATA_DIR, "activity.log");
const RESUME_FILE = path.join(DATA_DIR, "resume.json");
const NORTHLIVE_KEY = process.env.NORTHLIVE_API_KEY || "ff_31cbac3fabe624f150f9f1edaa85dc2802f48b102b200b6082e98fd3203761dd";
const NORTHLIVE_PT = process.env.NORTHLIVE_PT || "Nzd8dGYxLWZoZC1ifDE3OTU5MTMxMjF8MTY0OTQzNmRjYTJkZTNjMTZhNjFjZWZjNGIwNjVkZjlmMzMzMGY0ZmRiNTE2MWI1YzQ2MjY2ZWZjMzI5YjFiYQ";
const liveSessions = new Map();

function liveProxyUrl(id, u) {
  return `/api/live/proxy?id=${encodeURIComponent(id)}&u=${encodeURIComponent(u)}`;
}
const ACTIVITY_MAX = 500;
const activity = [];

const GH_TOKEN = process.env.GITHUB_TOKEN || "";
const GH_REPO = process.env.GITHUB_REPO || "rayanefortnite100-dev/raykostream-github";
const GH_BRANCH = process.env.GITHUB_BRANCH || "main";
const GH_FILE = process.env.GITHUB_FILE || "data/store.json";
const GH_API = `https://api.github.com/repos/${GH_REPO}/contents/${GH_FILE}`;

const store = { users: [], sessions: {}, resume: {} };
let ghSha = null;
let syncTimer = null;
let syncing = false;

async function ghLoad() {
  if (!GH_TOKEN) return;
  try {
    const res = await fetch(`${GH_API}?ref=${GH_BRANCH}`, {
      headers: { Authorization: `Bearer ${GH_TOKEN}`, "User-Agent": "raykostream", Accept: "application/vnd.github+json" }
    });
    if (res.ok) {
      const data = await res.json();
      ghSha = data.sha;
      const content = JSON.parse(Buffer.from(data.content, "base64").toString("utf8"));
      if (content && typeof content === "object") Object.assign(store, content);
    }
  } catch (_) {}
}

async function ghPush() {
  if (!GH_TOKEN || syncing) return;
  syncing = true;
  try {
    const body = { message: "sync store", branch: GH_BRANCH, content: Buffer.from(JSON.stringify(store, null, 2)).toString("base64") };
    if (ghSha) body.sha = ghSha;
    const res = await fetch(GH_API, {
      method: "PUT",
      headers: { Authorization: `Bearer ${GH_TOKEN}`, "User-Agent": "raykostream", Accept: "application/vnd.github+json", "Content-Type": "application/json" },
      body: JSON.stringify(body)
    });
    if (res.ok) { const d = await res.json(); ghSha = d.content?.sha || ghSha; }
  } catch (_) {}
  syncing = false;
}

function scheduleSync() {
  if (syncTimer) clearTimeout(syncTimer);
  syncTimer = setTimeout(ghPush, 1500);
}

function syncNow() {
  if (syncTimer) { clearTimeout(syncTimer); syncTimer = null; }
  ghPush();
}

function getResumeStore() { return store.resume || {}; }
function writeResumeStore(s, immediate = false) { store.resume = s; writeJSON(RESUME_FILE, s); if (immediate) syncNow(); else scheduleSync(); }

function activityLabel(ip, user) {
  if (user && user.username) return `${user.username} (${user.role || "member"})`;
  return `Utilisateur non connecté (${ip || "IP inconnue"})`;
}
function logActivity(ip, user, type, detail) {
  const time = new Date().toLocaleTimeString("fr-FR", { hour12: false });
  const line = `[${time}] ${activityLabel(ip, user)} ${String(type || "").trim()} ${String(detail || "").trim()}`.trim();
  activity.push(line);
  if (activity.length > ACTIVITY_MAX) activity.splice(0, activity.length - ACTIVITY_MAX);
  try { fs.appendFileSync(ACTIVITY_FILE, line + "\n"); } catch (_) {}
}

function ensureDataDir() { try { fs.mkdirSync(DATA_DIR, { recursive: true }); } catch (_) {} }
function readJSON(file, fallback) { try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch (_) { return fallback; } }
function writeJSON(file, data) { try { fs.writeFileSync(file, JSON.stringify(data, null, 2)); } catch (_) {} }
function getUsers() { return Array.isArray(store.users) ? store.users : (store.users = []); }
function writeUsers(u) { store.users = u; writeJSON(USERS_FILE, u); scheduleSync(); }
function getSessions() { return store.sessions || (store.sessions = {}); }
function writeSessions(s) { store.sessions = s; writeJSON(SESSIONS_FILE, s); scheduleSync(); }
function hashPassword(password, salt = crypto.randomBytes(16).toString("hex")) {
  return { salt, hash: crypto.scryptSync(password, salt, 64).toString("hex") };
}
function verifyPassword(password, salt, hash) {
  try {
    const h = crypto.scryptSync(password, salt, 64);
    const b = Buffer.from(hash, "hex");
    return h.length === b.length && crypto.timingSafeEqual(h, b);
  } catch (_) { return false; }
}
function getClientIp(req) {
  const xff = req.headers["x-forwarded-for"];
  if (xff) return String(xff).split(",")[0].trim();
  return (req.socket && req.socket.remoteAddress) || "";
}
function getToken(req) {
  const h = req.headers["authorization"] || "";
  return h.startsWith("Bearer ") ? h.slice(7).trim() : "";
}
function currentUser(req) {
  const token = getToken(req);
  if (!token) return null;
  const username = getSessions()[token];
  if (!username) return null;
  return getUsers().find(u => u.username === username) || null;
}
function isAdmin(req, user) {
  if (user && user.username === "admin") return true;
  if (user && user.role === "admin") return true;
  return ADMIN_IPS.includes(getClientIp(req));
}
ensureDataDir();

function send(res, status, data) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(data));
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = "";
    req.on("data", chunk => {
      body += chunk;
      if (body.length > 32 * 1024) {
        reject(new Error("Requête trop volumineuse."));
        req.destroy();
      }
    });
    req.on("end", () => {
      try { resolve(JSON.parse(body || "{}")); } catch { reject(new Error("JSON invalide.")); }
    });
    req.on("error", reject);
  });
}
function validateUrl(value) {
  let url;
  try { url = new URL(value); } catch { throw new Error("URL vidéo invalide."); }
  if (url.protocol !== "https:" || !ALLOWED_HOSTS.includes(url.hostname.toLowerCase())) {
    throw new Error("Hôte vidéo non autorisé par le serveur.");
  }
  return url.href;
}
function safeName(value) {
  return path.basename(String(value || "rayko-video.mp4"))
    .replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 120) || "rayko-video.mp4";
}
function cleanJob(id) {
  const job = jobs.get(id);
  if (!job) return;
  job.state = "cancelled";
  if (job.process && !job.process.killed) job.process.kill("SIGTERM");
  if (job.file) fs.rm(job.file, { force: true }, () => {});
  jobs.delete(id);
}
function startJob(url, filename) {
  const id = crypto.randomUUID();
  const file = path.join(os.tmpdir(), `rayko-${id}.mp4`);
  const job = { id, file, filename, state: "working", percent: 0, message: "Analyse de la vidéo…", error: null, process: null, duration: 0 };
  jobs.set(id, job);

  const ffprobe = spawn(process.env.FFPROBE_PATH || "ffprobe", [
    "-v", "error",
    "-user_agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36",
    "-show_entries", "format=duration",
    "-of", "default=noprint_wrappers=1:nokey=1", url
  ], { stdio: ["ignore", "pipe", "ignore"] });

  let probeOutput = "";
  ffprobe.stdout.on("data", chunk => { probeOutput += chunk.toString(); });
  ffprobe.on("close", () => {
    const duration = Number.parseFloat(probeOutput.trim());
    if (Number.isFinite(duration) && duration > 0) job.duration = duration;
    if (job.state === "cancelled") return;

    job.message = job.duration ? "Conversion MP4 en cours…" : "Conversion MP4 en cours… (progression estimée)";
    const args = [
      "-y", "-hide_banner", "-loglevel", "error",
      "-user_agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36",
      "-i", url,
      "-map", "0:v:0?", "-map", "0:a:0?",
      "-c:v", "libx264", "-preset", "veryfast", "-crf", "23",
      "-c:a", "aac", "-b:a", "128k",
      "-movflags", "+faststart", "-progress", "pipe:1", "-nostats",
      file
    ];
    const child = spawn(process.env.FFMPEG_PATH || "ffmpeg", args, { stdio: ["ignore", "pipe", "pipe"] });
    job.process = child;
    let stderr = "";
    let progressBuffer = "";
    child.stdout.on("data", chunk => {
      progressBuffer += chunk.toString();
      const lines = progressBuffer.split(/\r?\n/);
      progressBuffer = lines.pop() || "";
      for (const line of lines) {
        const match = line.match(/^out_time_ms=(\d+)/);
        if (match && job.duration) {
          const seconds = Number(match[1]) / 1_000_000;
          job.percent = Math.min(99, Math.max(0, seconds / job.duration * 100));
        }
        if (line === "progress=end") {
          job.percent = 100;
          job.message = "Conversion terminée, préparation du fichier…";
        }
      }
    });
    child.stderr.on("data", chunk => { stderr = (stderr + chunk.toString()).slice(-4000); });
    child.on("error", error => {
      job.state = "error";
      job.error = error.message.includes("ENOENT") ? "FFmpeg est introuvable. Installe FFmpeg puis relance le serveur." : error.message;
    });
    child.on("close", code => {
      job.process = null;
      if (job.state === "error" || job.state === "cancelled") return;
      if (code === 0 && fs.existsSync(file) && fs.statSync(file).size > 0) {
        job.state = "done"; job.percent = 100; job.message = "MP4 prêt.";
      } else {
        job.state = "error";
        job.error = stderr.trim() || `FFmpeg a échoué (code ${code}). Vérifie la source et ses autorisations.`;
      }
    });
  });
  ffprobe.on("error", () => {
    // ffprobe est facultatif : FFmpeg peut toujours convertir sans pourcentage précis.
    if (job.state !== "working" || job.process) return;
    job.message = "Conversion MP4 en cours… (progression estimée)";
    const args = [
      "-y", "-hide_banner", "-loglevel", "error", "-i", url,
      "-user_agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36",
      "-map", "0:v:0?", "-map", "0:a:0?",
      "-c:v", "libx264", "-preset", "veryfast", "-crf", "23",
      "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart",
      "-progress", "pipe:1", "-nostats", file
    ];
    const child = spawn(process.env.FFMPEG_PATH || "ffmpeg", args, { stdio: ["ignore", "pipe", "pipe"] });
    job.process = child;
    let stderr = "";
    child.stderr.on("data", chunk => { stderr = (stderr + chunk.toString()).slice(-4000); });
    child.on("error", error => { job.state = "error"; job.error = error.message; });
    child.on("close", code => {
      job.process = null;
      if (job.state === "error" || job.state === "cancelled") return;
      if (code === 0 && fs.existsSync(file) && fs.statSync(file).size > 0) {
        job.state = "done"; job.percent = 100; job.message = "MP4 prêt.";
      } else {
        job.state = "error"; job.error = stderr.trim() || `FFmpeg a échoué (code ${code}).`;
      }
    });
  });
  return job;
}

const pendingPayments = new Set();

const server = http.createServer(async (req, res) => {
  const parsed = new URL(req.url, `http://${req.headers.host || "localhost"}`);
  const pathname = decodeURIComponent(parsed.pathname);

  if (pathname.startsWith("/api/auth/") || pathname.startsWith("/api/admin/") || pathname.startsWith("/api/payment/")) {
    try {
      if (req.method === "POST" && pathname === "/api/auth/register") {
        const body = await readBody(req);
        const username = String(body.username || "").trim();
        const password = String(body.password || "");
        if (!/^[a-zA-Z0-9_]{3,20}$/.test(username)) return send(res, 400, { error: "Nom invalide (3-20 : lettres, chiffres, _)." });
        if (password.length < 4) return send(res, 400, { error: "Mot de passe trop court (min 4)." });
        const users = getUsers();
        if (users.some(u => u.username.toLowerCase() === username.toLowerCase())) return send(res, 409, { error: "Ce nom existe déjà." });
        const { salt, hash } = hashPassword(password);
        const role = (isAdmin(req, null) || users.length === 0) ? "admin" : "member";
        users.push({ username, salt, hash, role, createdAt: new Date().toISOString(), paid: false });
        writeUsers(users);
        const token = crypto.randomBytes(24).toString("hex");
        const sessions = getSessions(); sessions[token] = username; writeSessions(sessions);
        logActivity(getClientIp(req), { username, role }, "inscription", "");
        return send(res, 200, { token, username, role });
      }
      if (req.method === "POST" && pathname === "/api/auth/login") {
        const body = await readBody(req);
        const username = String(body.username || "").trim();
        const password = String(body.password || "");
        const users = getUsers();
        const u = users.find(x => x.username.toLowerCase() === username.toLowerCase());
        if (!u || !verifyPassword(password, u.salt, u.hash)) return send(res, 401, { error: "Identifiants incorrects." });
        const token = crypto.randomBytes(24).toString("hex");
        const sessions = getSessions(); sessions[token] = u.username; writeSessions(sessions);
        const role = isAdmin(req, u) ? "admin" : u.role;
        logActivity(getClientIp(req), { username: u.username, role }, "connexion", "");
        return send(res, 200, { token, username: u.username, role });
      }
      if (req.method === "POST" && pathname === "/api/auth/logout") {
        const token = getToken(req);
        const user = currentUser(req);
        if (token) { const s = getSessions(); delete s[token]; writeSessions(s); }
        logActivity(getClientIp(req), user, "déconnexion", "");
        return send(res, 200, { ok: true });
      }
      if (req.method === "GET" && pathname === "/api/auth/me") {
        console.log("[Auth/me] Authorization header:", req.headers["authorization"]);
        const token = getToken(req);
        console.log("[Auth/me] Parsed token:", token ? token.substring(0, 10) + "..." : "none");
        const user = currentUser(req);
        console.log("[Auth/me] Current user:", user?.username, "role:", user?.role);
        const admin = isAdmin(req, user);
        const ip = getClientIp(req);
        if (!user) return send(res, 200, { authenticated: false, username: null, role: admin ? "admin" : "member", ip });
        // Force admin role for username "admin"
        const role = user.username === "admin" ? "admin" : (admin ? "admin" : user.role);
        return send(res, 200, { authenticated: true, username: user.username, role, ip, adminIps: ADMIN_IPS, paid: !!user.paid });
      }
      if (req.method === "GET" && pathname === "/api/admin/users") {
        console.log("[Admin/users] Authorization header:", req.headers["authorization"]);
        const token = getToken(req);
        console.log("[Admin/users] Parsed token:", token ? token.substring(0, 10) + "..." : "none");
        const user = currentUser(req);
        console.log("[Admin/users] Current user:", user?.username, "role:", user?.role);
        if (!isAdmin(req, user)) return send(res, 403, { error: "Accès refusé." });
        return send(res, 200, { users: getUsers().map(u => ({ username: u.username, role: u.role, createdAt: u.createdAt })) });
      }
      if (req.method === "POST" && pathname === "/api/admin/role") {
        console.log("[Admin] Authorization header:", req.headers["authorization"]);
        const token = getToken(req);
        console.log("[Admin] Parsed token:", token ? token.substring(0, 10) + "..." : "none");
        const user = currentUser(req);
        console.log("[Admin] Current user:", user?.username, "role:", user?.role);
        if (!isAdmin(req, user)) return send(res, 403, { error: "Accès refusé." });
        const body = await readBody(req);
        const username = String(body.username || "");
        const role = String(body.role || "");
        if (!["member", "vip", "admin"].includes(role)) return send(res, 400, { error: "Rôle invalide." });
        const users = getUsers();
        const u = users.find(x => x.username === username);
        if (!u) return send(res, 404, { error: "Utilisateur introuvable." });
        u.role = role; writeUsers(users);
        return send(res, 200, { ok: true, username, role });
      }
      if (req.method === "POST" && pathname === "/api/payment/checkout") {
        const user = currentUser(req);
        if (!user) return send(res, 401, { error: "Non connecté." });
        if (user.role === "vip" || user.role === "admin" || user.paid) return send(res, 200, { alreadyPaid: true });
        const clientId = process.env.PAYPAL_CLIENT_ID;
        const clientSecret = process.env.PAYPAL_CLIENT_SECRET;
        if (!clientId || !clientSecret) return send(res, 500, { error: "Paiement non configuré (PAYPAL_CLIENT_ID/SECRET manquants)." });
        const mode = (process.env.PAYPAL_MODE || "sandbox").toLowerCase() === "live" ? "live" : "sandbox";
        const base = mode === "live" ? "https://api-m.paypal.com" : "https://api-m.sandbox.paypal.com";
        const origin = `${req.headers["x-forwarded-proto"] || "https"}://${req.headers.host || "localhost"}`;
        try {
          const tokenRes = await fetch(base + "/v1/oauth2/token", {
            method: "POST",
            headers: { "Authorization": "Basic " + Buffer.from(clientId + ":" + clientSecret).toString("base64"), "Content-Type": "application/x-www-form-urlencoded" },
            body: "grant_type=client_credentials"
          });
          const tokenData = await tokenRes.json();
          if (!tokenRes.ok) return send(res, 500, { error: tokenData.error_description || "Erreur PayPal auth." });
          const accessToken = tokenData.access_token;
          const orderRes = await fetch(base + "/v2/checkout/orders", {
            method: "POST",
            headers: { "Authorization": "Bearer " + accessToken, "Content-Type": "application/json" },
            body: JSON.stringify({
              intent: "CAPTURE",
              purchase_units: [{ amount: { currency_code: "EUR", value: "2.00" }, custom_id: user.username, description: "Accès direct RaykoStream (à vie)" }],
              application_context: { return_url: origin + "/?payment=success", cancel_url: origin + "/?payment=cancel" }
            })
          });
          const order = await orderRes.json();
          if (!orderRes.ok) return send(res, 500, { error: order.message || "Erreur PayPal order." });
          const approveLink = (order.links || []).find(l => l.rel === "approve");
          return send(res, 200, { url: approveLink ? approveLink.href : null, orderId: order.id });
        } catch (e) { return send(res, 500, { error: "Erreur réseau PayPal." }); }
      }
      if (req.method === "GET" && pathname === "/api/payment/verify") {
        const user = currentUser(req);
        if (!user) return send(res, 401, { error: "Non connecté." });
        const orderId = parsed.searchParams.get("order_id");
        if (!orderId) return send(res, 400, { error: "order_id manquant." });
        const clientId = process.env.PAYPAL_CLIENT_ID;
        const clientSecret = process.env.PAYPAL_CLIENT_SECRET;
        if (!clientId || !clientSecret) return send(res, 500, { error: "Paiement non configuré." });
        const mode = (process.env.PAYPAL_MODE || "sandbox").toLowerCase() === "live" ? "live" : "sandbox";
        const base = mode === "live" ? "https://api-m.paypal.com" : "https://api-m.sandbox.paypal.com";
        try {
          const tokenRes = await fetch(base + "/v1/oauth2/token", {
            method: "POST",
            headers: { "Authorization": "Basic " + Buffer.from(clientId + ":" + clientSecret).toString("base64"), "Content-Type": "application/x-www-form-urlencoded" },
            body: "grant_type=client_credentials"
          });
          const tokenData = await tokenRes.json();
          if (!tokenRes.ok) return send(res, 500, { error: tokenData.error_description || "Erreur PayPal auth." });
          const accessToken = tokenData.access_token;
          const capRes = await fetch(base + "/v2/checkout/orders/" + encodeURIComponent(orderId) + "/capture", {
            method: "POST",
            headers: { "Authorization": "Bearer " + accessToken, "Content-Type": "application/json" }
          });
          const cap = await capRes.json();
          if (cap.status === "COMPLETED") {
            const users = getUsers();
            const u = users.find(x => x.username === user.username);
            if (u) { u.paid = true; u.role = "vip"; writeUsers(users); }
            return send(res, 200, { paid: true });
          }
          return send(res, 200, { paid: false, status: cap.status });
        } catch (e) { return send(res, 500, { error: "Erreur réseau PayPal." }); }
      }
      if (req.method === "POST" && pathname === "/api/payment/approve") {
        const secret = req.headers["x-bot-secret"] || "";
        if (!process.env.BOT_SECRET || secret !== process.env.BOT_SECRET) return send(res, 403, { error: "Accès refusé." });
        const body = await readBody(req);
        const username = String(body.username || "");
        const users = getUsers();
        const u = users.find(x => x.username === username);
        if (!u) return send(res, 404, { error: "Utilisateur introuvable." });
        u.paid = true; u.role = "vip"; writeUsers(users);
        return send(res, 200, { ok: true, username });
      }
      if (req.method === "POST" && pathname === "/api/payment/notify") {
        const user = currentUser(req);
        if (!user) return send(res, 401, { error: "Non connecté." });
        pendingPayments.add(user.username);
        return send(res, 200, { ok: true });
      }
      if (req.method === "GET" && pathname === "/api/payment/pending") {
        const secret = req.headers["x-bot-secret"] || "";
        if (!process.env.BOT_SECRET || secret !== process.env.BOT_SECRET) return send(res, 403, { error: "Accès refusé." });
        const list = Array.from(pendingPayments);
        pendingPayments.clear();
        return send(res, 200, { pending: list });
      }
      return send(res, 404, { error: "Route inconnue." });
    } catch (error) {
      return send(res, 400, { error: error.message });
    }
  }

  if (pathname === "/api/ping") {
    return send(res, 200, { ok: true, ts: Date.now() });
  }

  if (pathname === "/api/live/proxy") {
    try {
      const id = String(parsed.searchParams.get("id") || "");
      const target = parsed.searchParams.get("u") || "";
      const session = liveSessions.get(id);
      if (!session || !target) { res.writeHead(404); return res.end("Not Found"); }
      const upstream = await fetch(target, {
        headers: {
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36",
          Accept: "*/*",
          "Accept-Language": "fr-FR,fr;q=0.9,en;q=0.8",
          Referer: "https://northlive.lol/",
          Origin: "https://northlive.lol",
          Cookie: session.cookie,
          "sec-ch-ua": '"Chromium";v="120", "Not:A-Brand";v="99"',
          "sec-fetch-dest": "empty",
          "sec-fetch-mode": "cors",
          "sec-fetch-site": "cross-site",
          ...(session.streamAuth ? { "X-Nl-Stream-Auth": session.streamAuth } : {})
        }
      });
      const ct = upstream.headers.get("content-type") || "";
      const isM3U8 = ct.includes("mpegurl") || /\.m3u8(\?|$)/i.test(target);
      if (isM3U8) {
        let text = await upstream.text();
        const base = upstream.url || target;
        text = text.split(/\r?\n/).map(line => {
          if (!line) return line;
          if (line.startsWith("#")) {
            return line.replace(/URI="([^"]+)"/g, (_m, p1) => `URI="${liveProxyUrl(id, new URL(p1, base).toString())}"`);
          }
          return liveProxyUrl(id, new URL(line, base).toString());
        }).join("\n");
        res.writeHead(200, { "Content-Type": "application/vnd.apple.mpegurl", "Access-Control-Allow-Origin": "*", "Cache-Control": "no-store" });
        return res.end(text);
      }
      res.writeHead(upstream.status, {
        "Content-Type": ct || "application/octet-stream",
        "Access-Control-Allow-Origin": "*",
        "Cache-Control": "no-store"
      });
      Readable.fromWeb(upstream.body).pipe(res);
      return;
    } catch (error) {
      res.writeHead(502); return res.end(String(error.message || "Erreur proxy."));
    }
  }

  if (pathname === "/api/live") {
    try {
      const route = String(parsed.searchParams.get("route") || "").trim().toLowerCase();
      const server = String(parsed.searchParams.get("server") || "").trim();
      if (!route) return send(res, 400, { error: "Route manquante." });
      const slug = route.replace(/^tv\//, "").replace(/\/player$/, "");
      const baseHeaders = {
        Authorization: `Bearer ${NORTHLIVE_KEY}`,
        Referer: "https://northlive.lol/",
        Origin: "https://northlive.lol",
        "User-Agent": "Mozilla/5.0"
      };

      // 1. Ouvrir le player embed (établit la session/cookie + PLAY_TOKEN)
      const playerRes = await fetch(
        `https://northlive.lol/api/v1/index.php?route=tv/${encodeURIComponent(slug)}/player&api_key=${encodeURIComponent(NORTHLIVE_KEY)}`,
        { headers: baseHeaders }
      );
      const playerHtml = await playerRes.text();
      const setCookie = playerRes.headers.getSetCookie?.() || [playerRes.headers.get("set-cookie")].filter(Boolean);
      const cookie = setCookie.map(c => String(c).split(";")[0]).join("; ");
      const playToken = (playerHtml.match(/PLAY_TOKEN\s*=\s*"([^"]+)"/) || [])[1] || "";

      const jsonHeaders = { ...baseHeaders, "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) };

      // 2. stream_auth (nouveau flux northlive)
      let streamAuth = "";
      if (playToken) {
        try {
          const saRes = await fetch("https://northlive.lol/api/v1/index.php?route=stream_auth", {
            method: "POST", headers: jsonHeaders, body: JSON.stringify({ play_token: playToken })
          });
          const saData = await saRes.json();
          if (saData && saData.success) streamAuth = saData.stream_auth || "";
        } catch (_) {}
      }

      // 3. Demander l'URL du flux
      const r = await fetch("https://northlive.lol/api/v1/index.php?route=play_url", {
        method: "POST",
        headers: jsonHeaders,
        body: JSON.stringify(playToken ? { slug, play_token: playToken, server } : { slug, api_key: NORTHLIVE_KEY, server })
      });
      const data = await r.json();
      if (!data || !data.success || !data.url) {
        return send(res, 502, { error: data?.error || "Flux indisponible." });
      }
      const id = crypto.randomUUID();
      let streamUrl = data.url;
      // northlive renvoie parfois "&pt=" au lieu de "?pt=" -> normaliser
      if (!streamUrl.includes("?")) streamUrl = streamUrl.replace(/&pt=/, "?pt=");
      if (!/[?&]pt=/.test(streamUrl)) streamUrl += (streamUrl.includes("?") ? "&" : "?") + "pt=" + encodeURIComponent(NORTHLIVE_PT);
      liveSessions.set(id, { cookie, stream: streamUrl, auth: streamAuth, streamAuth });
      if (liveSessions.size > 200) liveSessions.delete(liveSessions.keys().next().value);
      return send(res, 200, { url: liveProxyUrl(id, streamUrl), direct: false, server });
    } catch (error) {
      return send(res, 502, { error: error.message });
    }
  }

  if (pathname === "/api/live/servers") {
    try {
      const route = String(parsed.searchParams.get("route") || "").trim().toLowerCase();
      if (!route) return send(res, 400, { error: "Route manquante." });
      const slug = route.replace(/^tv\//, "").replace(/\/player$/, "");
      const baseHeaders = {
        Authorization: `Bearer ${NORTHLIVE_KEY}`,
        Referer: "https://northlive.lol/",
        Origin: "https://northlive.lol",
        "User-Agent": "Mozilla/5.0"
      };

      const playerRes = await fetch(
        `https://northlive.lol/api/v1/index.php?route=tv/${encodeURIComponent(slug)}/player&api_key=${encodeURIComponent(NORTHLIVE_KEY)}`,
        { headers: baseHeaders }
      );
      const playerHtml = await playerRes.text();
      const setCookie = playerRes.headers.getSetCookie?.() || [playerRes.headers.get("set-cookie")].filter(Boolean);
      const cookie = setCookie.map(c => String(c).split(";")[0]).join("; ");
      const playToken = (playerHtml.match(/PLAY_TOKEN\s*=\s*"([^"]+)"/) || [])[1] || "";

      const jsonHeaders = { ...baseHeaders, "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) };

      const r = await fetch("https://northlive.lol/api/v1/index.php?route=play_url", {
        method: "POST",
        headers: jsonHeaders,
        body: JSON.stringify(playToken ? { slug, play_token: playToken } : { slug, api_key: NORTHLIVE_KEY })
      });
      const data = await r.json();
      if (!data || !data.success) {
        return send(res, 502, { error: data?.error || "Impossible de récupérer les serveurs." });
      }
      const servers = Array.isArray(data.servers) ? data.servers : [];
      return send(res, 200, { servers });
    } catch (error) {
      return send(res, 502, { error: error.message });
    }
  }

  if (pathname === "/api/resume") {
    const user = currentUser(req);
    if (!user) return send(res, 401, { error: "Connexion requise." });
    if (req.method === "GET") {
      const store = getResumeStore();
      return send(res, 200, { entries: Array.isArray(store[user.username]) ? store[user.username] : [] });
    }
    if (req.method === "POST") {
      try {
        const body = await readBody(req);
        const entries = Array.isArray(body.entries) ? body.entries.slice(0, 100) : [];
        const immediate = body.immediate === true;
        const store = getResumeStore();
        store[user.username] = entries;
        writeResumeStore(store, immediate);
        return send(res, 200, { ok: true });
      } catch (error) {
        return send(res, 400, { error: error.message });
      }
    }
    return send(res, 405, { error: "Méthode non autorisée." });
  }

  if (pathname === "/api/activity") {
    if (req.method === "POST") {
      try {
        const body = await readBody(req);
        const user = currentUser(req);
        const type = String(body.type || "").trim().slice(0, 40);
        const detail = String(body.detail || "").trim().slice(0, 200);
        if (!type) return send(res, 400, { error: "Type manquant." });
        logActivity(getClientIp(req), user, type, detail);
        return send(res, 200, { ok: true });
      } catch (error) {
        return send(res, 400, { error: error.message });
      }
    }
    if (req.method === "GET") {
      if (!isAdmin(req, currentUser(req))) return send(res, 403, { error: "Accès refusé." });
      return send(res, 200, { activity: activity.slice(-200) });
    }
    return send(res, 405, { error: "Méthode non autorisée." });
  }

  if (req.method === "POST" && pathname === "/api/download") {
    try {
      const body = await readBody(req);
      const url = validateUrl(body.url);
      const filename = safeName(body.filename);
      const job = startJob(url, filename);
      return send(res, 202, { id: job.id });
    } catch (error) {
      return send(res, 400, { error: error.message });
    }
  }

  const match = pathname.match(/^\/api\/download\/([a-f0-9-]+)(?:\/(status|file))?$/i);
  if (match) {
    const [, id, action] = match;
    const job = jobs.get(id);
    if (!job) return send(res, 404, { error: "Téléchargement introuvable ou expiré." });

    if (req.method === "GET" && action === "status") {
      return send(res, 200, {
        state: job.state, percent: job.percent, message: job.message, error: job.error
      });
    }
    if (req.method === "GET" && action === "file") {
      if (job.state !== "done") return send(res, 409, { error: "Le MP4 n'est pas prêt." });
      res.writeHead(200, {
        "Content-Type": "video/mp4",
        "Content-Length": fs.statSync(job.file).size,
        "Content-Disposition": `attachment; filename="${job.filename}"`,
        "Cache-Control": "no-store"
      });
      const stream = fs.createReadStream(job.file);
      stream.pipe(res);
      stream.on("close", () => setTimeout(() => cleanJob(id), 60_000));
      return;
    }
    if (req.method === "DELETE") {
      cleanJob(id);
      return send(res, 200, { ok: true });
    }
    return send(res, 405, { error: "Méthode non autorisée." });
  }

  if (req.method !== "GET" && req.method !== "HEAD") {
    res.writeHead(405); return res.end("Method Not Allowed");
  }
  const PROTECTED_FILES = new Set(["/script.js", "/style.css", "/video.js"]);
  if (PROTECTED_FILES.has(pathname)) {
    const referer = req.headers["referer"] || "";
    let sameOrigin = false;
    try { sameOrigin = new URL(referer).host === (req.headers.host || ""); } catch (_) {}
    if (!sameOrigin) { res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" }); return res.end("Accès refusé."); }
  }

  const route = ROUTES[pathname];
  const rel = (pathname === "/direct" || pathname.startsWith("/direct/"))
    ? "/direct.html"
    : route ? "/" + route : (pathname === "/" ? "/index.html" : pathname);
  let filePath = path.resolve(ROOT, "." + rel);
  if (!filePath.startsWith(ROOT + path.sep) && filePath !== path.join(ROOT, "index.html")) {
    res.writeHead(403); return res.end("Forbidden");
  }
  fs.stat(filePath, (error, stat) => {
    if (error || !stat.isFile()) { res.writeHead(404); return res.end("Not Found"); }
    res.writeHead(200, { "Content-Type": MIME[path.extname(filePath).toLowerCase()] || "application/octet-stream" });
    if (req.method === "HEAD") return res.end();
    fs.createReadStream(filePath).pipe(res);
  });
});

ghLoad().then(() => {
  server.listen(PORT, HOST, () => {
    console.log(`Rayko Stream : http://${HOST}:${PORT}`);
    console.log(`Hôtes vidéo autorisés : ${ALLOWED_HOSTS.join(", ")}`);
    console.log("FFmpeg doit être installé et accessible dans le PATH.");
    if (GH_TOKEN) console.log(`Stockage persistant GitHub: ${GH_REPO} (${GH_FILE})`);
  });
});
