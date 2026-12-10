#!/usr/bin/env bash
# Runs every Phase 5 security tool and saves its raw output under docs/phase5/tool-output/,
# so the numbers in docs/phase5/security-evidence.md can be checked and reproduced.
#
# Needs (all free): Node 20+, Python 3.10+ with `pip install slither-analyzer mythril
# "setuptools<81"`, and Foundry (forge). Mythril is slow (about 10 minutes per contract with
# the budget below) and is skipped unless MYTHRIL=1. Runs on Linux, macOS or Git Bash.
set -uo pipefail
cd "$(dirname "$0")/../.."
OUT=docs/phase5/tool-output
mkdir -p "$OUT"
status=0

echo "== Hardhat compile and tests"
npx hardhat test > "$OUT/hardhat-test.txt" 2>&1 || status=1
tail -3 "$OUT/hardhat-test.txt"

echo "== Solhint"
npx solhint "contracts/**/*.sol" > "$OUT/solhint.txt" 2>&1 || status=1
tail -2 "$OUT/solhint.txt"

echo "== Slither"
slither . --json "$OUT/slither.json" > "$OUT/slither.txt" 2>&1
node scripts/phase5/compact-slither.js "$OUT/slither.json"
tail -1 "$OUT/slither.txt"

echo "== Slither on the original code (attack lab), for comparison"
slither . --filter-paths "node_modules|contracts/[A-Z]|attackers|test/foundry|lib/" --json "$OUT/slither-original-code.json" \
  > "$OUT/slither-original-code.txt" 2>&1
node scripts/phase5/compact-slither.js "$OUT/slither-original-code.json"
tail -1 "$OUT/slither-original-code.txt"

echo "== solidity-coverage"
npx hardhat coverage > "$OUT/coverage.txt" 2>&1 || status=1
grep -A12 "^File " "$OUT/coverage.txt" | head -14

echo "== Foundry fuzz and invariant tests"
[ -d lib/forge-std ] || bash scripts/phase5/setup-forge.sh
rm -f cache-forge/invariant-depth.csv
forge test > "$OUT/forge-test.txt" 2>&1 || status=1
grep -E "^\[(PASS|FAIL)" "$OUT/forge-test.txt"
node scripts/phase5/invariant-depth.js > "$OUT/invariant-depth.txt" && cat "$OUT/invariant-depth.txt"

echo "== Planted-bug check for the invariants"
bash scripts/phase5/mutation-check.sh > "$OUT/mutation-check.txt" 2>&1 || status=1
cat "$OUT/mutation-check.txt"

if [ "${MYTHRIL:-0}" = "1" ]; then
  echo "== Mythril (symbolic execution, 2 transactions deep, 600 s per contract)"
  : > "$OUT/mythril-runtime.txt"
  echo '{"remappings":["@openzeppelin/=node_modules/@openzeppelin/"],"optimizer":{"enabled":true,"runs":200},"viaIR":true,"evmVersion":"cancun"}' > /tmp/blockid-myth.json
  for c in AssetNFT CredentialRegistry DIDRegistry PlatformCore RBACManager; do
    start=$(date +%s)
    myth analyze "contracts/$c.sol:$c" --solc-json /tmp/blockid-myth.json --execution-timeout 600 -t 2 -o jsonv2 \
      > "$OUT/mythril-$c.json" 2> /dev/null
    echo "$c: exit $?, $(( $(date +%s) - start )) s" | tee -a "$OUT/mythril-runtime.txt"
    node scripts/phase5/compact-mythril.js "$OUT/mythril-$c.json" "$c"
  done
fi

echo "== Attack demos and gas report"
npx hardhat run scripts/phase5/attack-demos.js || status=1
npx hardhat run scripts/phase5/gas-report.js > /dev/null || status=1

exit $status
