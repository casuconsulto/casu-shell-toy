// casu-shell toys terminal: javascript (node/bun) http + websocket.
// each session: seeded fake home + real casu-shell process via the
// privileged helper (systemd RootDirectory jail). local dev without
// helper: HELPER_SOCK=none spawns the binary directly (no jail, dev only).
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import net from "node:net";
import crypto from "node:crypto";
import { spawn, execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 8029);
const SESSIONS = process.env.SESSIONS_DIR || "/var/lib/casu-shell-toy/sessions";
const HELPER_SOCK = process.env.HELPER_SOCK || "/run/casu-shell-toy/helper.sock";
const SHELL_BIN = process.env.SHELL_BIN || "/usr/local/bin/casu-shell";
const IDLE_MS = 15 * 60 * 1000;
const MAX_SESSIONS = 20;

const sessions = new Map(); // id -> {token, ws, last, local}
const createsByIp = new Map();

function seed(id) {
  const dir = path.join(SESSIONS, id);
  fs.cpSync(path.join(HERE, "seed"), dir, { recursive: true });
  fs.writeFileSync(path.join(dir, ".casu-state.json"), JSON.stringify({ doctor: "ok", tx: "open" }));
  // pre-create history world-writable: shell appends as dynamic uid,
  // server (different uid) reads it for the recording viewer.
  fs.writeFileSync(path.join(dir, ".history.jsonl"), "");
  // sample git repo with history
  const repo = path.join(dir, "repo");
  try {
    const env = { ...process.env, GIT_AUTHOR_NAME: "guest", GIT_AUTHOR_EMAIL: "guest@toys", GIT_COMMITTER_NAME: "guest", GIT_COMMITTER_EMAIL: "guest@toys" };
    execFileSync("git", ["init", "-q", "-b", "main"], { cwd: repo, env });
    execFileSync("git", ["add", "-A"], { cwd: repo, env });
    execFileSync("git", ["commit", "-qm", "seed repo"], { cwd: repo, env });
    fs.appendFileSync(path.join(repo, "main.txt"), "second line\n");
    execFileSync("git", ["commit", "-qam", "second line"], { cwd: repo, env });
    // bare remote so git push succeeds and discharges a feature tx
    execFileSync("git", ["init", "-q", "--bare", path.join(dir, "remote.git")], { env });
    execFileSync("git", ["remote", "add", "origin", path.join(dir, "remote.git")], { cwd: repo, env });
    execFileSync("git", ["push", "-q", "-u", "origin", "main"], { cwd: repo, env });
    // jail home is /home/guest, host path would not resolve inside
    execFileSync("git", ["remote", "set-url", "origin", "../remote.git"], { cwd: repo, env });
  } catch {}
  // dynamic uid in the jail must write its home
  const walk = (p) => {
    const st = fs.statSync(p);
    fs.chmodSync(p, st.isDirectory() || p.includes("/bin/") ? 0o777 : 0o666);
    if (st.isDirectory()) for (const e of fs.readdirSync(p)) walk(path.join(p, e));
  };
  walk(dir);
  return dir;
}

// ---- helper link ----
let helper = null, helperBuf = "";
function helperSend(obj) {
  if (HELPER_SOCK === "none") return localHandle(obj);
  if (!helper || helper.destroyed) connectHelper();
  helper?.write(JSON.stringify(obj) + "\n");
}
function connectHelper() {
  helper = net.connect(HELPER_SOCK);
  helper.on("data", (d) => {
    helperBuf += d.toString("utf8");
    let i;
    while ((i = helperBuf.indexOf("\n")) >= 0) {
      const line = helperBuf.slice(0, i); helperBuf = helperBuf.slice(i + 1);
      let msg; try { msg = JSON.parse(line); } catch { continue; }
      const s = sessions.get(msg.session);
      if (s?.ws) wsSend(s.ws, msg);
      if (msg.type === "exit") sessions.delete(msg.session);
    }
  });
  helper.on("error", () => { helper = null; });
}
if (HELPER_SOCK !== "none") connectHelper();

// local dev fallback: direct spawn, no jail. never in prod unit.
function localHandle(obj) {
  const s = sessions.get(obj.session);
  if (!s) return;
  if (obj.op === "start" && !s.local) {
    const dir = path.join(SESSIONS, obj.session);
    s.local = spawn(SHELL_BIN, ["-i"], {
      cwd: dir,
      env: { HOME: dir, USER: "guest", PATH: path.join(dir, "bin") + ":" + process.env.PATH, SHELL: SHELL_BIN, TERM: "xterm-256color",
        CASU_SHELL_STATE_FILE: path.join(dir, ".casu-state.json"),
        CASU_SHELL_CONVENTIONS_FILE: path.join(dir, "conventions.json"),
        CASU_SHELL_DOGFOOD: path.join(dir, "DOGFOOD.md"),
        CASU_SHELL_LOG: path.join(dir, ".history.jsonl") },
    });
    for (const [stream, name] of [[s.local.stdout, "stdout"], [s.local.stderr, "stderr"]])
      stream.on("data", (d) => s.ws && wsSend(s.ws, { type: "output", stream: name, data: d.toString("utf8") }));
    s.local.on("exit", (code) => { s.ws && wsSend(s.ws, { type: "exit", code }); sessions.delete(obj.session); });
    s.ws && wsSend(s.ws, { type: "ready" });
  } else if (obj.op === "input") s.local?.stdin.write(obj.data);
  else if (obj.op === "kill") s.local?.kill("SIGKILL");
}

// ---- websocket (minimal rfc6455 text frames) ----
function wsSend(ws, obj) {
  const payload = Buffer.from(JSON.stringify(obj));
  let head;
  if (payload.length < 126) head = Buffer.from([0x81, payload.length]);
  else if (payload.length < 65536) { head = Buffer.alloc(4); head[0] = 0x81; head[1] = 126; head.writeUInt16BE(payload.length, 2); }
  else { head = Buffer.alloc(10); head[0] = 0x81; head[1] = 127; head.writeBigUInt64BE(BigInt(payload.length), 2); }
  try { ws.write(Buffer.concat([head, payload])); } catch {}
}
function wsFrames(ws, onMsg) {
  let buf = Buffer.alloc(0);
  ws.on("data", (d) => {
    buf = Buffer.concat([buf, d]);
    if (buf.length > 65536) { ws.destroy(); return; }
    while (buf.length >= 2) {
      const op = buf[0] & 0x0f;
      let len = buf[1] & 0x7f, off = 2;
      if (len === 126) { if (buf.length < 4) return; len = buf.readUInt16BE(2); off = 4; }
      else if (len === 127) { if (buf.length < 10) return; len = Number(buf.readBigUInt64BE(2)); off = 10; }
      if (len > 8192) { ws.destroy(); return; }
      if (buf.length < off + 4 + len) return;
      const mask = buf.subarray(off, off + 4);
      const payload = Buffer.from(buf.subarray(off + 4, off + 4 + len));
      for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i % 4];
      buf = buf.subarray(off + 4 + len);
      if (op === 8) { ws.end(); return; }
      if (op === 9) { ws.write(Buffer.from([0x8a, 0])); continue; }
      if (op === 1) onMsg(payload.toString("utf8"));
    }
  });
}

// ---- http ----
const indexHtml = () => fs.readFileSync(path.join(HERE, "public", "index.html"));
const server = http.createServer((req, res) => {
  const url = new URL(req.url, "http://x");
  const json = (code, obj) => { res.writeHead(code, { "content-type": "application/json", "x-robots-tag": "noindex, nofollow" }); res.end(JSON.stringify(obj)); };
  if (url.pathname === "/" || url.pathname === "/index.html") {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8", "x-robots-tag": "noindex, nofollow", "cache-control": "no-cache" });
    return res.end(indexHtml());
  }
  if (url.pathname === "/.deploy-token") {
    try { res.writeHead(200, { "content-type": "text/plain" }); return res.end(fs.readFileSync(path.join(HERE, ".deploy-token"))); }
    catch { res.writeHead(404); return res.end("no token"); }
  }
  if (url.pathname === "/healthz") return json(200, { ok: true, sessions: sessions.size });
  if (url.pathname === "/lifecycle.json") {
    try { res.writeHead(200, { "content-type": "application/json", "cache-control": "no-cache" });
      return res.end(fs.readFileSync(path.join(HERE, "public", "lifecycle.json"))); }
    catch { return json(404, { error: "lifecycle registries not deployed" }); }
  }
  if (url.pathname === "/transitions.json") {
    try {
      res.writeHead(200, { "content-type": "application/json", "cache-control": "no-cache" });
      return res.end(fs.readFileSync(path.join(HERE, "public", "transitions.json")));
    } catch { return json(404, { error: "transitions table not deployed" }); }
  }
  // scenario controls: flip seeded casu state (doctor/tx) for one
  // session. shell re-reads the state file before each line, clears
  // surfaced conventions, announces the change in-terminal.
  if (url.pathname === "/api/session/state" && req.method === "POST") {
    let body = "";
    req.on("data", (d) => { body += d; if (body.length > 4096) req.destroy(); });
    req.on("end", () => {
      let m; try { m = JSON.parse(body); } catch { return json(400, { error: "bad json" }); }
      const s = sessions.get(m.id);
      if (!s || s.token !== m.token) return json(403, { error: "bad session" });
      if (!["ok", "red", "unknown"].includes(m.doctor) || !["open", "closed"].includes(m.tx))
        return json(400, { error: "doctor ok|red|unknown, tx open|closed" });
      const state = { doctor: m.doctor, tx: m.tx, doctor_red_kinds: m.doctor === "red" ? ["toy/doctor-red-demo"] : [] };
      const file = path.join(SESSIONS, m.id, ".casu-state.json");
      fs.writeFileSync(file, JSON.stringify(state));
      fs.chmodSync(file, 0o666);
      s.last = Date.now();
      return json(200, { ok: true, state });
    });
    return;
  }
  // command recording viewer: tail of the session history jsonl the
  // shell appends per command (class, verdict, exit, output hash).
  if (url.pathname === "/api/session/records" && req.method === "GET") {
    const id = url.searchParams.get("id") || "", token = url.searchParams.get("token") || "";
    const s = sessions.get(id);
    if (!s || s.token !== token) return json(403, { error: "bad session" });
    const dir = path.join(SESSIONS, id);
    let records = [], state = null;
    try {
      records = fs.readFileSync(path.join(dir, ".history.jsonl"), "utf8").trim().split("\n").filter(Boolean)
        .slice(-50).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
    } catch {}
    try { state = JSON.parse(fs.readFileSync(path.join(dir, ".casu-state.json"), "utf8")); } catch {}
    let lifecycle = null;
    try {
      const toy = JSON.parse(fs.readFileSync(path.join(dir, ".casu-toy.json"), "utf8"));
      const repo = path.join(dir, "repo");
      const g = (a) => { try { return execFileSync("git", a, { cwd: repo, encoding: "utf8" }).trim(); } catch { return "?"; } };
      let tests = false;
      try { execFileSync("/bin/sh", ["test.sh"], { cwd: repo }); tests = true; } catch {}
      lifecycle = { txs: toy.txs || [], firings: (toy.firings || []).slice(-20), orient: toy.orient || null,
        conditions: { "git.clean": g(["status", "--porcelain"]) === "",
          "git.pushed": g(["rev-list", "--count", "@{u}..HEAD"]) === "0",
          "tests.green": tests, "doctor.ok": state?.doctor === "ok", "orient.receipt": !!toy.orient } };
    } catch {}
    return json(200, { ok: true, state, records, lifecycle });
  }
  if (url.pathname === "/api/session" && req.method === "POST") {
    const ip = req.headers["x-forwarded-for"]?.split(",")[0] || req.socket.remoteAddress || "?";
    const now = Date.now();
    const list = (createsByIp.get(ip) || []).filter((t) => now - t < 3600e3);
    if (list.length >= 10) return json(429, { error: "session create rate limit (10/hour)" });
    if (sessions.size >= MAX_SESSIONS) return json(503, { error: "session cap reached" });
    list.push(now); createsByIp.set(ip, list);
    const id = crypto.randomBytes(16).toString("hex");
    const token = crypto.randomBytes(16).toString("hex");
    try { seed(id); } catch (e) { return json(500, { error: "seed failed: " + e.message }); }
    sessions.set(id, { token, ws: null, last: now });
    return json(200, { id, token, limits: { idleMinutes: 15, lifetimeMinutes: 30, outputCapMb: 1, memoryMb: 256 } });
  }
  res.writeHead(404, { "x-robots-tag": "noindex, nofollow" }); res.end("not found");
});

server.on("upgrade", (req, socket) => {
  const url = new URL(req.url, "http://x");
  const id = url.searchParams.get("id") || "", token = url.searchParams.get("token") || "";
  const s = sessions.get(id);
  if (url.pathname !== "/ws" || !s || s.token !== token || !req.headers["sec-websocket-key"]) {
    socket.write("HTTP/1.1 403 Forbidden\r\n\r\n"); socket.destroy(); return;
  }
  const accept = crypto.createHash("sha1")
    .update(req.headers["sec-websocket-key"] + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").digest("base64");
  socket.write("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: " + accept + "\r\n\r\n");
  s.ws = socket; s.last = Date.now();
  helperSend({ op: "start", session: id });
  wsFrames(socket, (text) => {
    let msg; try { msg = JSON.parse(text); } catch { return; }
    s.last = Date.now();
    if (msg.type === "input" && typeof msg.data === "string" && msg.data.length <= 8192)
      helperSend({ op: "input", session: id, data: msg.data });
    if (msg.type === "kill") helperSend({ op: "kill", session: id });
  });
  socket.on("close", () => { if (s.ws === socket) s.ws = null; });
  socket.on("error", () => {});
});

// idle reaper + session dir cleanup
setInterval(() => {
  const now = Date.now();
  for (const [id, s] of sessions) {
    if (now - s.last > IDLE_MS) {
      helperSend({ op: "kill", session: id });
      sessions.delete(id);
      fs.rmSync(path.join(SESSIONS, id), { recursive: true, force: true });
    }
  }
}, 60e3).unref();

server.listen(PORT, "127.0.0.1", () => console.log("casu-shell-toy listening", PORT));
