# BlockID Phase 5: security evidence

All eight attack demos work against the original code (commit `e40dd55`) and fail, or are contained, against the hardened contracts on this branch. Seven of the eight are fully blocked. The eighth, front-running a role revocation, still lands one transaction on the fixed code. No contract can prevent that, but the rogue token it creates is revoked and frozen. Two static analysers (Slither and Mythril), a linter (Solhint), solidity-coverage and Foundry fuzz and invariant tests found no exploitable bug in the hardened contracts. The Phase 5 review found one design flaw: pausing the platform also blocked the Admin from revoking a compromised key. It is fixed (P5-1).

Everything below runs locally with free, open-source tools. No public network, paid service or API key is needed. The raw output of every tool is in [`tool-output/`](tool-output/).

## Results at a glance

| Evidence | Result | Raw output |
| --- | --- | --- |
| Hardhat unit, integration and attack tests | 194 passing, 0 failing | [`hardhat-test.txt`](tool-output/hardhat-test.txt) |
| Attack demos (original code vs fixed code) | 8 of 8 exploited on the original; 7 blocked and 1 contained on the fixed | [`attack-results.md`](attack-results.md), [`attack-results.json`](attack-results.json) |
| Slither 0.11.6 (102 detectors) | 65 results: 0 High, 7 Medium, 58 Low; all triaged, none exploitable | [`slither.txt`](tool-output/slither.txt), [`slither.json`](tool-output/slither.json) |
| Mythril 0.24.8 (symbolic execution) | 0 issues in all five contracts | `tool-output/mythril-*.json`, [`mythril-runtime.txt`](tool-output/mythril-runtime.txt) |
| Solhint 6.2.5 (recommended rules) | 0 errors, 28 gas-style warnings | [`solhint.txt`](tool-output/solhint.txt) |
| solidity-coverage | 98.9% statements, 89.1% branches, 100% functions, 100% lines | [`coverage.txt`](tool-output/coverage.txt) |
| Foundry property fuzzing | 7 properties x 1,000 random inputs each, all hold | [`forge-test.txt`](tool-output/forge-test.txt) |
| Foundry invariant testing | 7 invariants x 256 runs x 64 calls (16,384 calls each), all hold | [`forge-test.txt`](tool-output/forge-test.txt), [`invariant-depth.txt`](tool-output/invariant-depth.txt) |
| Planted-bug check of the invariants | 6 of 6 planted bugs caught; 1 redundant check correctly survives | [`mutation-check.txt`](tool-output/mutation-check.txt) |
| Gas per operation | 26 operations measured | [`gas-report.md`](gas-report.md) |

## How the evidence was produced

Every number in this document can be reproduced with one command: `npm run security` (`scripts/phase5/run-security-tools.sh`). Add `MYTHRIL=1` to include Mythril, which takes about 10 minutes per contract. GitHub Actions runs the same tools on every push (`.github/workflows/security.yml`).

| Tool | Version | What it checks | Settings |
| --- | --- | --- | --- |
| Hardhat + Mocha/Chai | 2.x, ethers 6 | Behaviour, permission matrix, audit entries, attack demos | Solidity 0.8.28, optimizer 200, viaIR, EVM cancun |
| Slither | 0.11.6 | Static analysis: 102 detectors for known bug patterns | `slither.config.json`; attack lab and tests excluded |
| Mythril | 0.24.8 | Symbolic execution of each contract's bytecode | 2 transactions deep, 600 s per contract |
| Solhint | 6.2.5 | Style and security lint | `solhint:recommended`; NatSpec, naming and revert-string-length rules off (see below) |
| solidity-coverage | 0.8.x (Hardhat toolbox) | Which lines and branches the tests execute | Attack lab excluded |
| Foundry (forge) | 1.5.1 | Property fuzzing and stateful invariant testing | 1,000 fuzz runs; 256 x 64 invariant calls; seed `0x5eed` |

The architecture names Foundry for fuzzing rather than Echidna [P17]. Both follow the same property-based approach; Foundry was chosen because its invariant tests are written in Solidity beside the contracts and need no separate harness.

## Static analysis

### Slither on the hardened contracts

Slither reported 65 results and no High-impact finding. Each result was checked by hand. None is exploitable; one earlier optimisation finding was fixed.

| Detector | Impact | Count | Verdict | Reason |
| --- | --- | ---: | --- | --- |
| `reentrancy-no-eth` | Medium | 1 | False positive | `PlatformCore.onboardUser` writes the audit counter after calling DIDRegistry and RBACManager. Both are BlockID's own contracts, fixed at deploy (`immutable`), and neither calls back. |
| `incorrect-equality` | Medium | 2 | False positive | Strict equality on an enum (`role == Role.X`) and on a zero sentinel (`createdAt == 0`). The detector targets balance and timestamp comparisons that an attacker can nudge; these values cannot be nudged. |
| `unused-return` | Medium | 4 | Accepted | `EnumerableSet.add/remove` return whether the set changed; a no-op is intended. `assetNFT.approveTransfer` returns `(from, to)`, which PlatformCore already read before the call. |
| `reentrancy-benign`, `reentrancy-events` | Low | 43 | False positive | Same cause as above: every external call goes to a trusted, immutable BlockID contract. No `_safeMint`, no ETH transfer, no call to a user-supplied address. |
| `timestamp` | Low | 15 | Accepted | `block.timestamp` is used for the admin handover delay (1 hour or more) and for record-keeping. A validator can shift it by seconds, which does not matter at that scale. |
| `immutable-states` | Optimisation | 1 | **Fixed** | `DIDRegistry.owner` is now `immutable` (it is set once in the constructor). |

### What the tools did not find: Slither on the original code

As a control, Slither was also run on the original code kept in the attack lab. It reported 32 results (3 Medium `incorrect-equality`, 1 Medium `reentrancy-no-eth`, 25 Low, 1 informational, 2 optimisation). **None of them is one of the eight vulnerabilities the demos exploit.** Slither did not flag the unprotected `setOrchestrator` (A1), the direct-call audit bypass (A2), the `_safeMint` callback before the record is written (A3), the inherited `transferFrom` on revoked tokens (A5, A6), the missing content hash (A7) or the facade transfer with no owner check (A8). Mythril, given the same budget, found no issue in the original `V0AssetNFT` either.

These are access-control and design flaws: the code does exactly what it says, but what it says is wrong for this system. Pattern-based tools cannot know that `setOrchestrator` should belong to the deployer, or that every write must leave an audit entry. That gap is the reason the architecture asks for two analysers *and* property tests *and* attack demos [P16, P18], and why threats are ranked below by impact rather than by flag count [P21].

### Mythril

Mythril reported no issue in any of the five contracts. Its limits matter when reading that result:

- It analyses each contract alone. Calls to the other BlockID contracts are treated as calls to unknown code, so it cannot reason about the facade wiring.
- Transaction depth was 2. A bug that needs three or more calls in sequence would be missed; the Foundry invariant runs (64 calls deep) cover that ground.
- PlatformCore, DIDRegistry and RBACManager used their full 600-second budget, so their state space was not explored exhaustively. "No issue" means "none found within the budget". AssetNFT finished in 317 seconds and CredentialRegistry in 33.

Run times are in `tool-output/mythril-runtime.txt`.

### Solhint

With `solhint:recommended`, the contracts have 0 errors. Under the full default set there are 455 warnings, of which 362 are missing NatSpec tags (the contracts use `@dev` comments), 56 are revert strings over 32 bytes and 9 are immutable variables not in UPPER_CASE. Those three rules are turned off in `.solhint.json`: the long revert strings are deliberate (they make failed transactions readable for users and in the attack-demo report), and renaming the immutables would change the public ABI the frontend and backend use. The 28 remaining warnings are gas suggestions: `++i` instead of `i++` (16), indexing more event fields (10) and `>` instead of `>=` (2). Each saves a few gas and none affects security.

## Test coverage

| Contract | Statements | Branches | Functions | Lines |
| --- | ---: | ---: | ---: | ---: |
| AssetNFT | 100% | 87.9% | 100% | 100% |
| CredentialRegistry | 100% | 100% | 100% | 100% |
| DIDRegistry | 97.8% | 86.3% | 100% | 100% |
| PlatformCore | 100% | 95.0% | 100% | 100% |
| RBACManager | 97.9% | 85.2% | 100% | 100% |
| **All** | **98.9%** | **89.1%** | **100%** | **100%** |

Coverage counts only the hardened contracts; the attack lab is excluded in `.solcover.js`. Before Phase 5 three view functions were never executed (97.4% statements, 97.5% functions); the tests added in `test/Phase5Coverage.test.js` bring functions and lines to 100%. The remaining gap is in branches: the `false` side of some `require` checks has no test of its own.

## Fuzzing and invariant testing

### Properties (stateless fuzzing)

Each property is checked against 1,000 random inputs (`test/foundry/AccessFuzz.t.sol`). All hold.

| Property | Random inputs |
| --- | --- |
| Nobody but the Admin or a Manager can mint, to any recipient | caller, token type, CID, hash |
| No address, including the deployer, can write to a base contract directly | caller, subject |
| The one-time PlatformCore wiring can never be changed | caller, new address |
| A Manager can never grant Admin, Manager or Auditor, or revoke another Manager | role |
| A credential never moves, by any path, to any recipient | recipient |
| A revoked Manager cannot mint in the next transaction | hash |
| Pause stops minting for everyone, including the Admin | caller, hash |

### Invariants (stateful fuzzing)

Foundry calls random sequences of 19 actions (`test/foundry/PlatformHandler.sol`) from seven addresses: the Admin, a Manager, an Auditor, two Users, an outsider and a spare key. The actions include registering, revoking and rotating DIDs, granting and revoking roles, minting, transfer requests and approvals, token revocation, pause, admin handover, and two kinds of pure attack: direct writes to every base contract and standard ERC-721 transfers. After every call, the seven invariants are checked.

| Invariant | Source | Result |
| --- | --- | --- |
| No non-minter ever mints | Architecture Phase 5 | Holds |
| An address without an active DID (never registered, revoked or rotated away) never receives a token | Architecture Phase 5 | Holds |
| The admin count never reaches zero: exactly one admin seat, always held, usable or reclaimable | Architecture Phase 5 | Holds |
| No direct write to a base contract succeeds, and no call moves a token without an AuditEntry | Facade rule (F4) | Holds |
| A credential never leaves its first holder | Soulbound rule (F5) | Holds |
| Revoked tokens never move; no one approves their own transfer; no pausable write succeeds while paused | Threat model | Holds |
| Token supply equals the number of audited mints | Audit completeness | Holds |

An invariant test is only as good as the states it reaches. Each run logs its successful calls to `cache-forge/invariant-depth.csv`. Across the 1,799 runs (7 invariants x 256 runs, plus one setup run each), the fuzzer made about 4,500 successful mints, 880 approved transfers, 1,700 token revocations, 1,500 role grants, 1,100 role revocations, 860 key rotations and role moves, 2,700 DID revocations, 60 admin handovers and 740 pauses. Exact counts are in `invariant-depth.txt`; they vary by a handful between runs because the seven invariant tests run in parallel.

### Do the invariants catch real bugs?

`scripts/phase5/mutation-check.sh` plants one known bug at a time in a copy of the contracts and reruns the matching invariant. A suite that passes on buggy code proves nothing.

| Planted bug | Caught by |
| --- | --- |
| M1: `mintAsset` loses its Manager check | No non-minter mints |
| M2: minting no longer requires the recipient's DID | No token to an address without an active DID |
| M3: AssetNFT accepts transfers that do not come from PlatformCore | Every write goes through the audited facade |
| M4: the admin handover leaves the old admin's role in place | Admin count is exactly one |
| M5: an owner can approve their own transfer | Revocation and pause hold |
| M6: `mintCredential` works while paused | Revocation and pause hold |
| M7: AssetNFT drops its `locked()` check in `_update` | Survives, as expected: `_requireTransferable` and the closed ERC-721 paths still stop every credential move |

M7 surviving is the expected result: the soulbound rule is enforced in three places, so removing one leaves the other two. It is evidence of defence in depth, not a gap in the tests.

## Findings and fixes

| ID | Severity | Finding | Fix | Evidence |
| --- | --- | --- | --- | --- |
| P5-1 | Medium | Pause blocked containment. `revokeRole`, `revokeToken` and `revokeCredential` were `whenNotPaused`, so an Admin who paused the platform after a key theft could not revoke the stolen key's role or its rogue tokens. The Admin had to unpause first, which reopened a window for the attacker. | New `whenNotPausedOrAdmin` modifier: while paused, only the Admin may revoke; Managers still cannot. Revocation only removes privilege, so allowing it during a pause is safe. | `test/PlatformCore.test.js` "P5-1", `test/CredentialRegistry.test.js`, demo A5 |
| P5-2 | Informational | `DIDRegistry.owner` could be `immutable` (Slither). | Made `immutable`; the ABI is unchanged. | `tool-output/slither.txt` |
| P5-3 | Low | Three view functions were never executed by a test (coverage). | Tests added. | `test/Phase5Coverage.test.js` |

No other result from any tool needed a code change.

## Attack demos

Each demo runs on a fresh local chain, first against the original code and then against the fixed code. The original code is the verbatim commit `e40dd55`, compiled from `contracts/attack-lab/v0/` with its contract names prefixed `V0`; it is never deployed. Each step is a real transaction. Failed attempts are mined too, so they have a hash and a failed receipt. The full step-by-step tables, with every hash, are in [`attack-results.md`](attack-results.md). Run `npm run attacks` to regenerate them; on a fresh Hardhat chain the hashes come out identical every time, because accounts, nonces and fees are deterministic. `test/Phase5Attacks.test.js` fails the build if any attack stops working on the original code or starts working on the fixed code.

| ID | Attack | On the original code | On the fixed code | Decisive transaction (original → fixed) |
| --- | --- | --- | --- | --- |
| A1 | Unauthorized mint by front-running the wiring call (F1) | The attacker outbids the deployer's `setOrchestrator`, becomes the permanent minter and mints with no role or DID | The front-run `setCore` reverts even though it is mined first; direct and facade mints revert | `0x88152bd9…415c61` → `0xae7cb926…799a9a` |
| A2 | Audit bypass by direct calls (F4) | A role grant and a mint with 0 AuditEntry events | All direct writes revert, even from the Admin; the facade writes exactly 1 entry | `0x151a0f1a…ae403d` → `0x77d96ea0…8ed2ed` |
| A3 | Reentrancy through the ERC-721 receive callback [P14] | Inside `onERC721Received` the attacker's contract re-enters `transferAsset` and hands the token to an address with no DID; the mint then records the wrong owner DID | `_mint` makes no callback (0 calls), so there is nothing to re-enter; later transfers revert | `0xf0f27f6a…6e1066` → `0x51d77c9a…fb73c7` |
| A4 | SIWE signature replay [P7] | A captured login replayed from another client gets a Manager session (HTTP 200) | Rejected, nonce already used (HTTP 401) | off-chain |
| A5 | Compromised Manager key, contained by revocation | Role revocation stops new mints, but there is no pause and the revoked rogue token still moves with `transferFrom` | Pause, then revoke role and both rogue tokens while paused (P5-1); every later attempt reverts | `0xd07062a2…4e62ec` → `0xb9841abb…a3a965` |
| A6 | Front-running a role revocation [P15] | The mint is ordered before the revocation in the same block, and the token keeps moving after it is revoked | **The front-run still lands** (residual risk); the audit trail shows the mint by the revoked key and the Admin freezes the token | `0x1a004723…940f4c` → `0xee3cd1b8…a6ebd9` |
| A7 | Tampered IPFS metadata | Only a free-text URI is stored, so an edited file is shown as genuine | The public verifier reports "verified" before the edit and "tampered" after | `0x86002646…c65c37` → `0xf1129c9f…9599c0` |
| A8 | Moving someone else's token through the facade (F2, F3) | With the original tests' configuration, anyone moves anyone's token | Request, approval and `transferFrom` paths all revert | `0xef782da8…f1971e` → `0x8fb3da1e…08adfd` |

How each demo was staged, and what that means for the claims:

- **A1 and A6 are real mempool races.** Automatic mining is switched off, the honest transaction goes into the mempool with a 1 gwei tip, the attacker reads it from the pending block and sends its own with a 50 gwei tip, and one block is mined. Hardhat orders pending transactions by tip, as public block builders typically do. The recorded block positions show the attacker's transaction first.
- **A3 uses an attacker contract** (`contracts/attack-lab/attackers/ReentrantHolder.sol`) that registers its own DID, so a Manager has a reason to issue it a token.
- **A4 has no original-code version.** The original code had no login at all, so the vulnerable variant is the real Phase 3 backend with one condition removed from the nonce SQL (`AND used_at IS NULL`). The fixed run uses the backend unchanged.
- **A7 on the original code is a structural result.** The original contract stores name, description, type, owner DID, mint time, minter and revoked flag, but no hash, so there is nothing to compare a file with. The fixed run uses the real public verifier API and edits the stored file in place.
- **A8 uses the configuration the original tests used** to make facade transfers work: PlatformCore given a DID (through bug F2) and the ADMIN role. The original deploy script did not do this; there, facade transfers simply always reverted.

### Residual risk: front-running a revocation

A6 shows a limit that no smart contract can remove: a holder of a valid key can always get one transaction ordered before the transaction that revokes it. BlockID's answer is containment, not prevention. The rogue mint is recorded with the revoked key as `actor` in the same block as the revocation, the Admin can revoke it at once (also while paused), and a revoked token can never move. On a public network, an Admin can also send revocations through a private transaction relay so they never appear in the public mempool. That is an operational control, not part of this code, and it was not tested here.

## Threats ranked by real impact

Ranking by real impact rather than by tool flag count [P21] gives a very different order from Slither's output: the highest-impact threats were all access-control and design flaws that Slither did not report.

| Rank | Threat | Impact if exploited | Likelihood now | Status |
| --- | --- | --- | --- | --- |
| 1 | Admin key compromise | Total: every role and token | Low: Safe 2-of-3 plus a 1-hour delayed handover (Phase 2) | Mitigated |
| 2 | Wiring front-run at deploy (A1) | Total: an attacker becomes a permanent minter | None: deployer-only `setCore`; deploy script verifies the wiring | Closed |
| 3 | Manager key compromise (A5) | High: rogue credentials until detected | Medium: one key, no multisig | Contained by pause and revocation; rogue tokens frozen |
| 4 | Front-running a revocation (A6) | Medium: one or a few rogue tokens | Medium on a public mempool | Residual; contained |
| 5 | Audit bypass (A2) | High: actions with no trail | None: `onlyCore` everywhere | Closed |
| 6 | Token moved without consent (A8, A3) | High | None: owner request + Manager approval; soulbound credentials; no callbacks | Closed |
| 7 | Login replay (A4) | Medium: impersonation in the backend only; on-chain actions still need the wallet | None: single-use nonce | Closed |
| 8 | Tampered off-chain metadata (A7) | Medium: false claims shown | None: on-chain hash checked by the verifier | Closed |
| 9 | Reentrancy (A3) | Medium | None: no `_safeMint`, no external calls to user addresses | Closed |

## What could not be done here

- **No Sepolia run in Phase 5.** The demos and the gas table use a local Hardhat chain, because this phase was built without a funded Sepolia key. The gas units are the same on Sepolia for the same call and state (within a few hundred gas where a DID string, which names the network, is stored). To repeat a demo on Sepolia, the races in A1 and A6 depend on the public mempool and are not guaranteed to order the same way.
- **The GitHub Actions workflow has not run yet.** It is new in this phase and first runs on this branch's pull request. Mythril there runs only on `main`, weekly and on demand, because it takes about 10 minutes per contract.
- **Mythril's budget was limited** (2 transactions, 600 seconds per contract, see above). It ran with all five contracts in parallel on a 4-core machine, so each got less CPU than a dedicated run would.
- **Echidna was not run.** Foundry covers the same kind of property testing, as the architecture specifies.
- **The `.sh` scripts need a Unix shell.** On Windows, use Git Bash or WSL; all the `npx hardhat` commands work in Command Prompt.

## Reproducing

```bash
npm ci
npx hardhat test                    # 194 tests, including the attack demos
npm run attacks                     # regenerates attack-results.{md,json}
npm run gas                         # regenerates gas-report.{md,json}
npm run coverage
npm run lint:sol
pip install slither-analyzer && npm run slither
npm run setup:forge && npm run test:forge && npm run test:mutants   # needs Foundry
MYTHRIL=1 npm run security          # everything, with raw output into docs/phase5/tool-output/
```
