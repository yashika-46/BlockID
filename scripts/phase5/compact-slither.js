// Shrinks Slither's --json output (several MB of source mappings) to the fields a reader
// needs: detector, impact, confidence and description. Usage: node compact-slither.js <file>
const fs = require("fs");
const file = process.argv[2];
const d = JSON.parse(fs.readFileSync(file, "utf8"));
const results = (d.results?.detectors || []).map((r) => ({
  check: r.check,
  impact: r.impact,
  confidence: r.confidence,
  description: r.description.trim()
}));
fs.writeFileSync(file, JSON.stringify({ success: d.success, error: d.error, count: results.length, results }, null, 2) + "\n");
