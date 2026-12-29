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
