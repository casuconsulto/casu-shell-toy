# guest home

a seeded sandbox for trying casu-shell, the structured-object shell.

seeded git repo is repo/; home itself is not a git repo.
cd repo before git add/commit, or use git -C repo <cmd>.

try:
  casu orient
  ls
  ls | count
  ls | json
  cat data/people.json | json
  git -C repo status
  git -C repo log --oneline
  friction count
  friction <note about friction you notice>

pipelines carry objects when the producer is enrichable (ls, git status,
json); unknown output stays text with an envelope. every command is
classified and checked against enumerated transitions in casu; invalid
transitions refuse and name the doc.

casu integration, visible in the web ui panels:
  scenario controls flip doctor (ok/red/unknown) and tx (open/closed);
  the shell re-reads state before each command and announces changes.
  state-changing commands surface casu gate conventions before running.
  invalid transitions (e.g. git push while doctor=red) refuse, exit 126.
  every command is recorded: class, verdict, exit, output hash.
