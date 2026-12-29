import { test } from "node:test";
import assert from "node:assert";
import fs from "node:fs";
test("seed + ui present", () => {
  assert.ok(fs.existsSync(new URL("../seed/README.md", import.meta.url)));
  assert.ok(fs.readFileSync(new URL("../public/index.html", import.meta.url), "utf8").includes("casu-shell"));
});
test("helper validates session ids", () => {
  const src = fs.readFileSync(new URL("../helper.js", import.meta.url), "utf8");
  assert.ok(src.includes("ID_RE"));
  assert.ok(src.includes("RootDirectory"));
  assert.ok(src.includes("PrivateNetwork"));
});
test("casu integration panels + endpoints present", () => {
  const html = fs.readFileSync(new URL("../public/index.html", import.meta.url), "utf8");
  for (const s of ["data-doctor", "data-tx", "demo-refusal", "transitions", "records", "/api/session/state", "/api/session/records"])
    assert.ok(html.includes(s), s);
  const server = fs.readFileSync(new URL("../server.js", import.meta.url), "utf8");
  assert.ok(server.includes("/api/session/state") && server.includes("/api/session/records"));
  const table = JSON.parse(fs.readFileSync(new URL("../public/transitions.json", import.meta.url), "utf8"));
  assert.ok(table.classes["git-push"].doc.includes("conventions-git-ssh"));
  const conv = JSON.parse(fs.readFileSync(new URL("../seed/conventions.json", import.meta.url), "utf8"));
  assert.ok(conv.types.git[0].includes("[gate]"));
});

test("lifecycle eyeball + seeded casu subset", () => {
  const html = fs.readFileSync(new URL("../public/index.html", import.meta.url), "utf8");
  for (const s of ["tx-open", "verbose", "demo-lifecycle", "conditions", "registries", "/lifecycle.json"])
    assert.ok(html.includes(s), s);
  const lc = JSON.parse(fs.readFileSync(new URL("../public/lifecycle.json", import.meta.url), "utf8"));
  assert.ok(lc.hooks.includes("exec.post") && lc.conditions.includes("git.pushed"));
  assert.ok(lc.actions.includes("seal-summary") && lc.types.feature);
  const casu = fs.readFileSync(new URL("../seed/bin/casu", import.meta.url), "utf8");
  for (const s of ["orient", "conventions", "doctor", "lifecycle", "registry"])
    assert.ok(casu.includes(s), s);
  const git = fs.readFileSync(new URL("../seed/bin/git", import.meta.url), "utf8");
  assert.ok(git.includes("push-discharges") && git.includes("seal-summary"));
});

test("toy guidance + close warning", () => {
  const casu = fs.readFileSync(new URL("../seed/bin/casu", import.meta.url), "utf8");
  assert.ok(casu.includes("home is not a repo") && casu.includes("warning: closing with unmet conditions"));
  const git = fs.readFileSync(new URL("../seed/bin/git", import.meta.url), "utf8");
  assert.ok(git.includes("seeded repo is repo/"));
  const readme = fs.readFileSync(new URL("../seed/README.md", import.meta.url), "utf8");
  assert.ok(readme.includes("cd repo before git add/commit"));
});
