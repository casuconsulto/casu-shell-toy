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

## casu integration, visible

oz couldn't see what casu surfaces, when, or how (2026-12-29), so the
ui carries panels beside the terminal:

- scenario controls: doctor ok/red/unknown, tx open/closed, per
  session (`POST /api/session/state` writes the seeded state file;
  shell re-reads before each line, announces the flip in-terminal,
  clears surfaced conventions). live shell reads the same shape from
  `casu shell-state`.
- conventions: state-changing classes surface casu gate entries
  in-terminal before execution, once per class, again after a state
  flip. jail has no casu checkout, so `seed/conventions.json` is a
  snapshot of `casu conventions <type> --minimal` gate lines
  (2026-12-29); live shell queries the casu cli.
- transition table panel: `public/transitions.json` mirrors casu
  `transitions.json`; class × doctor/tx valid/invalid + doc, current
  scenario column highlighted. refusal demo button sets doctor=red
  and runs `git -C repo push`: conventions surface, then refusal
  exit 126, doc named, command never runs.
- recording viewer: `GET /api/session/records` tails the session
  history jsonl — class, verdict, exit, output sha256, state.

## deploy

driver service channel (deploy-budget registry `casu-shell-toy`)
syncs to /srv/casu-shell-toy on cloudzy and restarts units.
install.sh is box setup (user/dirs/rootfs/units/caddy), idempotent.
casu-shell binary at /usr/local/bin/casu-shell on the box.

local dev: `HELPER_SOCK=none SESSIONS_DIR=/tmp/cst PORT=8029 node server.js`
(direct spawn, no jail — dev only).


## tx lifecycle eyeball + seeded casu subset

ui: feature tx open, verbose hooks toggle, demo orient -> tx ->
commit -> push, conditions checklist computed from session repo,
tx list with seal summary, hook firings, registries panel
(public/lifecycle.json snapshot of casu lifecycle list).

jail seeded casu subset (seed/bin/casu, javascript, session state):
orient, tx open/turn/close/abort/list/show, conventions, doctor,
lifecycle list/check/stale/latency/jobs, friction, registry list,
kb search. seed/bin/git wraps real git: push discharges open feature
tx, prints seal-summary. bare remote.git seeded so push succeeds.
panels read same state files terminal writes.
