# casu-shell-toy

web terminal for casu-shell at https://casu-shell.toys.casuconsulto.click/
— oz wants to feel what using it is like (2026-12-29).

javascript server (node/bun, no deps): http + minimal websocket.
each session gets a seeded fake home (README, notes, data, scripts,
sample git repo) and a real casu-shell process. structured output:
json-producing pipelines render table/json/text toggle in the ui.

## sandbox

privileged helper (root, unix socket) spawns each shell via
systemd-run with fixed props it constructs itself: RootDirectory jail
(/usr read-only, session home at /home/guest, nothing else mounted),
PrivateNetwork, DynamicUser, no capabilities, MemoryMax 256M,
CPUQuota 50%, TasksMax 64, RuntimeMaxSec 1800, LimitFSIZE 64M.
server is unprivileged and never builds argv. env scrubbed; state
file seeds doctor=ok tx=open so state-changing classes are valid
transitions in the toy. friction builtin writes the session
DOGFOOD.md. js extensions not loaded in toy (no bun in jail).

bounds: 20 sessions, 10 creates/hour/ip, 15m idle, 1mb output cap,
8k input frames. session dirs deleted on idle reap.

## deploy

driver service channel (deploy-budget registry `casu-shell-toy`)
syncs to /srv/casu-shell-toy on cloudzy and restarts units.
install.sh is box setup (user/dirs/rootfs/units/caddy), idempotent.
casu-shell binary at /usr/local/bin/casu-shell on the box.

local dev: `HELPER_SOCK=none SESSIONS_DIR=/tmp/cst PORT=8029 node server.js`
(direct spawn, no jail — dev only).
