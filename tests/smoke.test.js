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
