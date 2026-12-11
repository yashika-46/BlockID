#!/usr/bin/env bash
# Sanity check for the invariant suite: plant one known bug at a time in a copy of the
# contracts and confirm the Foundry invariants catch it. A suite that passes on a buggy
# contract proves nothing, so this is the evidence that the invariants have teeth.
#
# Usage: npm run test:mutants   (needs forge on PATH; restores contracts/ when done)
set -uo pipefail
cd "$(dirname "$0")/../.."

backup=$(mktemp -d)
cp -r contracts "$backup/"
restore() { rm -rf contracts && cp -r "$backup/contracts" contracts; }
trap restore EXIT

# id | file | perl substitution | invariant expected to fail | "equivalent" if the planted
# change is covered by another layer and should survive (defence in depth, not a gap)
mutants=(
  "M1|PlatformCore.sol|s/whenNotPaused\n        onlyManager\n        returns \(uint256 tokenId\)\n    \{\n        tokenId = _mint\(to, AssetNFT.TokenType.ASSET/whenNotPaused\n        returns (uint256 tokenId)\n    {\n        tokenId = _mint(to, AssetNFT.TokenType.ASSET/|invariant_noNonMinterMints"
  "M2|PlatformCore.sol|s/require\(didRegistry.hasDID\(to\), \"PlatformCore: recipient must have a DID\"\);\n        return assetNFT.mint/return assetNFT.mint/|invariant_revokedDidNeverReceivesToken"
  "M3|AssetNFT.sol|s/require\(_coreTransfer, \"AssetNFT: transfers only through PlatformCore\"\);//|invariant_everyWriteGoesThroughTheAuditedFacade"
  "M4|RBACManager.sol|s/_clearRole\(previous\);\n        emit RoleRevoked/emit RoleRevoked/|invariant_adminCountNeverZero"
  "M5|PlatformCore.sol|s/require\(assetNFT.ownerOf\(tokenId\) != msg.sender, \"PlatformCore: cannot approve own transfer\"\);//|invariant_revocationAndPauseHold"
  "M6|PlatformCore.sol|s/function mintCredential\(address to, string calldata cid, bytes32 contentHash\)\n        external\n        whenNotPaused/function mintCredential(address to, string calldata cid, bytes32 contentHash)\n        external/|invariant_revocationAndPauseHold"
  "M7|AssetNFT.sol|s/require\(!locked\(tokenId\), \"AssetNFT: token is locked\"\);//|invariant_credentialsNeverMove|equivalent"
)

caught=0
expected=0
for m in "${mutants[@]}"; do
  IFS='|' read -r id file expr inv kind <<<"$m"
  [ "${kind:-}" = "equivalent" ] || expected=$((expected + 1))
  restore
  perl -0pi -e "$expr" "contracts/$file"
  if diff -q "$backup/contracts/$file" "contracts/$file" >/dev/null; then
    echo "$id: mutation did not apply (pattern out of date)"; continue
  fi
  if forge test --mc PlatformInvariants --mt "$inv" >/tmp/mutant-$id.log 2>&1; then
    if [ "${kind:-}" = "equivalent" ]; then
      echo "$id ($file): survived as expected; another check still blocks the same attack"
    else
      echo "$id ($file): NOT caught by $inv"
    fi
  else
    echo "$id ($file): caught by $inv"
    [ "${kind:-}" = "equivalent" ] || caught=$((caught + 1))
  fi
done
echo "caught $caught of $expected planted bugs"
[ "$caught" -eq "$expected" ]
