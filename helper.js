// privileged helper: runs as root, unix socket only. validates session
// ids, constructs the systemd-run argv itself (fixed sandbox props),
// spawns the real casu-shell binary per session in a RootDirectory jail:
// /usr read-only, session home bind-mounted at /home/guest, private
// network, dynamic uid, no capabilities. server never builds argv.
import net from "node:net";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";

const SOCK = process.env.HELPER_SOCK || "/run/casu-shell-toy/helper.sock";
const SESSIONS = process.env.SESSIONS_DIR || "/var/lib/casu-shell-toy/sessions";
const ROOTFS = process.env.ROOTFS_DIR || "/var/lib/casu-shell-toy/rootfs";
const SHELL_BIN = process.env.SHELL_BIN || "/usr/local/bin/casu-shell";
const MAX_SESSIONS = 20;
const MAX_OUTPUT = 1024 * 1024;
const ID_RE = /^[a-f0-9]{32}$/;

const procs = new Map(); // id -> {child, out, client}

function send(client, obj) {
  try { client.write(JSON.stringify(obj) + "\n"); } catch {}
}

function start(id, client) {
  if (!ID_RE.test(id)) return send(client, { type: "error", session: id, message: "bad session id" });
  if (procs.has(id)) return send(client, { type: "ready", session: id });
  if (procs.size >= MAX_SESSIONS) return send(client, { type: "error", session: id, message: "session cap reached" });
  const home = path.join(SESSIONS, id);
  if (!fs.existsSync(home)) return send(client, { type: "error", session: id, message: "no such session" });
  const args = [
    "--wait", "--pipe", "--collect", "--quiet",
    "-p", "DynamicUser=yes",
    "-p", "PrivateNetwork=yes",
    "-p", "PrivateDevices=yes",
    "-p", "ProtectProc=invisible",
    "-p", "NoNewPrivileges=yes",
    "-p", "CapabilityBoundingSet=",
    "-p", "MemoryMax=256M",
    "-p", "CPUQuota=50%",
    "-p", "TasksMax=64",
    "-p", "RuntimeMaxSec=1800",
    "-p", "LimitFSIZE=67108864",
    "-p", `RootDirectory=${ROOTFS}`,
    "-p", "BindReadOnlyPaths=/usr",
    "-p", `BindReadOnlyPaths=${SHELL_BIN}:/usr/local/bin/casu-shell`,
    "-p", `BindPaths=${home}:/home/guest`,
    "-p", "TemporaryFileSystem=/tmp:rw,size=67108864",
    "-p", "WorkingDirectory=/home/guest",
    "-E", "HOME=/home/guest",
    "-E", "USER=guest",
    "-E", "PATH=/home/guest/bin:/usr/local/bin:/usr/bin:/bin",
    "-E", "SHELL=/usr/local/bin/casu-shell",
    "-E", "TERM=xterm-256color",
    "-E", "CASU_SHELL_STATE_FILE=/home/guest/.casu-state.json",
    "-E", "CASU_SHELL_CONVENTIONS_FILE=/home/guest/conventions.json",
    "-E", "CASU_SHELL_DOGFOOD=/home/guest/DOGFOOD.md",
    "-E", "CASU_SHELL_LOG=/home/guest/.history.jsonl",
    "/usr/local/bin/casu-shell", "-i",
  ];
  const child = spawn("/usr/bin/systemd-run", args, { stdio: ["pipe", "pipe", "pipe"] });
  const rec = { child, out: 0, client };
  procs.set(id, rec);
  for (const [stream, name] of [[child.stdout, "stdout"], [child.stderr, "stderr"]]) {
    stream.on("data", (d) => {
      rec.out += d.length;
      if (rec.out > MAX_OUTPUT) {
        send(rec.client, { type: "error", session: id, message: "output cap reached, session killed" });
        child.kill("SIGKILL");
        return;
      }
      send(rec.client, { type: "output", session: id, stream: name, data: d.toString("utf8") });
    });
  }
  child.on("exit", (code) => {
    procs.delete(id);
    send(rec.client, { type: "exit", session: id, code });
  });
  child.on("error", (e) => send(client, { type: "error", session: id, message: String(e.message || e) }));
  send(client, { type: "ready", session: id });
}

fs.mkdirSync(path.dirname(SOCK), { recursive: true });
try { fs.unlinkSync(SOCK); } catch {}
const server = net.createServer((client) => {
  let buf = "";
  client.on("data", (d) => {
    buf += d.toString("utf8");
    if (buf.length > 65536) { client.destroy(); return; }
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i); buf = buf.slice(i + 1);
      let msg; try { msg = JSON.parse(line); } catch { continue; }
      const id = String(msg.session || "");
      if (msg.op === "start") start(id, client);
      else if (msg.op === "input") {
        const rec = procs.get(id);
        if (rec && typeof msg.data === "string" && msg.data.length <= 8192) {
          rec.client = client;
          rec.child.stdin.write(msg.data);
        }
      } else if (msg.op === "kill") {
        const rec = procs.get(id);
        if (rec) rec.child.kill("SIGKILL");
      }
    }
  });
  client.on("error", () => {});
});
server.listen(SOCK, () => {
  fs.chmodSync(SOCK, 0o660);
  console.log("helper listening", SOCK);
});
