// Capacitor CLI 6 calls tar through a default export. tar 8, the first line without known
// advisories, has none, so `cap add` and `cap sync` would fail without this one-line patch.
// Drop it, and the tar override in package.json, when moving to a newer Capacitor.
const fs = require("node:fs");

const file = require.resolve("@capacitor/cli/dist/util/template.js");
const before = "tar_1.default.extract(";
const after = "(tar_1.default ?? tar_1).extract(";
const source = fs.readFileSync(file, "utf8");

if (!source.includes(after)) {
  if (!source.includes(before)) throw new Error(`Expected tar call not found in ${file}`);
  fs.writeFileSync(file, source.replace(before, after));
}
