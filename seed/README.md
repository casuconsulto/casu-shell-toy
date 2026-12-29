# guest home

a seeded sandbox for trying casu-shell, the structured-object shell.

try:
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
