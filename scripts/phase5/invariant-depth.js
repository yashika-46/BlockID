// Sums cache-forge/invariant-depth.csv (written by PlatformInvariants.afterInvariant) into
// one line per action: how many successful calls the fuzzer made across all runs, and in
// how many runs that action happened at least once.
const fs = require("fs");
const path = require("path");
const file = path.join(__dirname, "../../cache-forge/invariant-depth.csv");
const names = ["mints", "approved transfers", "token revocations", "role grants", "role revocations", "key rotations and role moves", "DID revocations", "admin handovers", "pauses"];
const rows = fs.readFileSync(file, "utf8").trim().split("\n").map((l) => l.split(",").map(Number));
console.log(`${rows.length} invariant runs`);
names.forEach((n, i) => {
  const col = rows.map((r) => r[i]);
  console.log(`${n}: ${col.reduce((a, b) => a + b, 0)} successful calls, in ${col.filter(Boolean).length} runs`);
});
