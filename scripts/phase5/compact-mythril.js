// Shrinks Mythril's jsonv2 output (which embeds per-instruction coverage) to the issues and
// the analysis time. Usage: node compact-mythril.js <file> <contract>
const fs = require("fs");
const [file, contract] = process.argv.slice(2);
const d = JSON.parse(fs.readFileSync(file, "utf8"));
const ns = d[0]?.meta?.mythril_execution_info?.analysis_duration;
fs.writeFileSync(
  file,
  JSON.stringify(
    {
      contract,
      tool: "mythril",
      settings: { transaction_count: 2, execution_timeout_s: 600 },
      analysis_seconds: ns ? Math.round(ns / 1e8) / 10 : null,
      issues: d.flatMap((r) => r.issues || [])
    },
    null,
    2
  ) + "\n"
);
