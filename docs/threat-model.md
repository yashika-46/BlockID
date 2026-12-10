# BlockID threat model (STRIDE)

This is the STRIDE threat model for each BlockID component, as of Phase 1. Each row names a threat, how the current code handles it, and where the evidence is. "Open" rows say which later phase closes them.

STRIDE: **S**poofing, **T**ampering, **R**epudiation, **I**nformation disclosure, **D**enial of service, **E**levation of privilege.

## System boundary and trust

- **Trusted on-chain:** PlatformCore is the only writer of DIDRegistry, RBACManager, AssetNFT and CredentialRegistry (`onlyCore`, set once at deploy by the deployer). The base contracts trust the caller address that PlatformCore passes in, and nothing else.
- **Trusted keys:** the Admin seat (a Safe 2-of-3 after the Phase 2 handover), each Manager key, and each user's DID controller key.
- **Untrusted:** every other address, the frontend, the browser, the RPC endpoint and off-chain metadata files.
- **Out of scope until Phase 3:** the backend, SIWE login, the indexer and the encrypted vault, which do not exist yet.

## PlatformCore (facade and audit trail)

| STRIDE | Threat | Mitigation | Evidence |
| --- | --- | --- | --- |
| S | An attacker acts as another user by calling a base contract with a forged caller argument. | Base contracts accept writes only from PlatformCore, which always passes `msg.sender`. | `test/BypassGate.test.js` |
| T | A token, role or DID is changed without going through the facade. | `onlyCore` on every state-changing function of the base contracts; ERC-721 transfer and approval paths revert. | `test/BypassGate.test.js`, `test/AssetNFT.test.js` |
| R | An admin or manager denies having made a change. | Every PlatformCore action emits exactly one `AuditEntry` with the signer as `actor`; the gate test checks every write function. | `test/BypassGate.test.js` |
| I | Audit entries leak personal data. | Entries carry addresses, DIDs, token IDs and CIDs only; names live off-chain. | `contracts/PlatformCore.sol` |
| D | A compromised Manager mints or revokes at scale. | Admin can `pause()`; pause does not block admin handover or key recovery, so the platform can be recovered while paused. | `test/PlatformCore.test.js` "pause" |
| E | The facade itself gains standing privileges. | PlatformCore holds no role and no DID; the deploy script fails if it does. | `scripts/lib/deployPlatform.js`, wiring tests |

## DIDRegistry (identity)

| STRIDE | Threat | Mitigation | Evidence |
| --- | --- | --- | --- |
| S | Someone registers or updates a DID for another address. | Registration for another address happens only inside `onboardUser`, which requires a caller who can grant the role; updates, revocation and rotation act only on the caller's own DID. | `test/PlatformCore.test.js` "identity" |
| S | A stolen old key keeps acting after rotation or recovery. | The old controller is retired for good; roles held by retired keys stop counting at once. | `test/DIDRegistry.test.js`, `test/RBACManager.test.js` |
| T | A single guardian, or guardians voting for different wallets, take over a DID. | 2 of 3 guardians must approve the same new controller in the same round; changing guardians resets the round. | `test/DIDRegistry.test.js` |
| R | A key change cannot be attributed. | `KEY_ROTATED`, `GUARDIANS_SET`, `RECOVERY_APPROVED` and `DID_RECOVERED` audit entries. | `test/PlatformCore.test.js` |
| I | The public key string or service endpoint exposes personal data. | Open: the document still stores a free-text key and endpoint. Phase 3 replaces them with a document hash (F14). | — |
| D | An attacker blocks a user's recovery. | Only the controller can change guardians; a revoked DID cannot be recovered by design. | `test/DIDRegistry.test.js` |
| E | A revoked DID keeps its role. | Roles other than the admin seat count only while the holder controls an active DID (F8). | `test/PlatformCore.test.js` "F8" |

## RBACManager (roles)

| STRIDE | Threat | Mitigation | Evidence |
| --- | --- | --- | --- |
| S | A non-admin key claims the admin seat. | ADMIN cannot be granted through `assignRole`; it moves only through the delayed two-step handover. | `test/RBACManager.test.js`, `test/Governance.test.js` |
| T | A Manager demotes another Manager or an Auditor, or promotes someone. | Permission matrix: a Manager may only grant or revoke USER, and only on accounts that hold no role or USER. | `test/PlatformCore.test.js` "permission matrix" |
| R | Role changes are not traceable. | `ROLE_ASSIGNED`, `ROLE_REVOKED`, `ROLE_MOVED` and admin-handover audit entries. | `test/BypassGate.test.js` |
| I | Role membership is public. | Accepted: roles are public by design so that anyone can verify who issued a credential. | — |
| D | The admin seat is left empty (lockout). | The admin cannot be revoked or demoted, and cannot revoke its own DID (F6). | `test/RBACManager.test.js`, `test/PlatformCore.test.js` |
| E | A single compromised deployer key controls everything. | The admin seat moves to a Safe 2-of-3 (Phase 2). | `test/Governance.test.js` |

## AssetNFT (credentials and assets)

| STRIDE | Threat | Mitigation | Evidence |
| --- | --- | --- | --- |
| S | Anyone mints a credential. | Minting only through PlatformCore, which requires Admin or an active Manager and a recipient with an active DID. | `test/PlatformCore.test.js` "minting" |
| T | A credential is sold or moved to someone else. | CREDENTIAL tokens are soulbound (ERC-5192 `locked()` true); `_update` refuses any owner change outside `approveTransfer`, which refuses credentials. | `test/AssetNFT.test.js` |
| T | An asset is moved without approval, or a revoked token moves. | Assets move only after the owner's request and a Manager's approval; the approver cannot be the owner; revoked tokens are locked and pending requests are cleared. | `test/PlatformCore.test.js` "workflow 4" |
| T | Off-chain metadata is altered after minting. | The keccak256 of the metadata JSON is stored on-chain; the frontend shows a mismatch. | `test/AssetNFT.test.js` "content hash" |
| R | A transfer happens with no record. | `TRANSFER_REQUESTED`, `TRANSFER_APPROVED`, `TRANSFER_CANCELED` and `TOKEN_REVOKED` entries. | `test/BypassGate.test.js` |
| I | Names or descriptions are readable on-chain (F9). | Only type, CID and hash are stored. | `test/AssetNFT.test.js` "on-chain data" |
| D | A recipient contract re-enters during mint. | `_mint`, not `_safeMint`: no `onERC721Received` callback. | `contracts/AssetNFT.sol` |
| D | `tokensOfOwner` times out as supply grows. | Open: still O(n). Phase 3 indexer (F15). | — |
| E | The setter for PlatformCore is front-run (F1). | `setCore` is deployer-only, one-time, and checked by the deploy script. | `test/AssetNFT.test.js` "setCore" |

## Frontend and off-chain metadata

| STRIDE | Threat | Mitigation | Evidence |
| --- | --- | --- | --- |
| S | The wallet signs as the wrong account after a switch (F10). | Provider and signer are rebuilt on every account change. | `frontend/src/context/WalletContext.jsx` |
| T | A tampered metadata file is shown as genuine. | Every token's JSON is hashed and compared with the on-chain hash before display. | `frontend/src/utils/metadata.js` |
| R | UI actions that bypass the audit trail. | The UI writes only through PlatformCore; the contracts reject anything else. | `test/BypassGate.test.js` |
| I | Metadata is lost when it exists only in one browser. | Open: local demo keeps it in browser storage and `frontend/public/ipfs/`. Phase 3 pins it to IPFS under the same CID. | — |
| D | Audit page fails on large block ranges (F12). | Reads from the deploy block; Phase 3 indexer. | `frontend/src/pages/Audit.jsx` |
| E | Route gating hides pages but is not security. | All checks are on-chain; route gating is convenience only. Users with no role still cannot reach the Identity page (F13, Phase 3). | — |

## CredentialRegistry and Verifiable Credentials (Phase 4)

| | Threat | Control | Evidence |
|---|---|---|---|
| S | Someone issues a credential in a Manager's name. | Anchoring needs the MANAGER or ADMIN role, checked on-chain; the verifier requires the EIP-712 signer to equal the key that anchored the hash, and the issuer DID to match the anchoring identity. | `test/CredentialRegistry.test.js`, `test/backend/Credentials.test.js` |
| T | A holder edits a claim (for example raises a clearance level). | The anchored value is the hash of the canonical document; any change gives a hash that was never anchored. | `test/backend/Credentials.test.js` "a changed claim" |
| T | A signature is replayed onto another deployment or chain. | The EIP-712 domain binds chain ID and CredentialRegistry address; the verifier rejects any other domain. | `test/backend/Credentials.test.js` "another chain or registry" |
| R | An issuer denies issuing or revoking. | `VC_ANCHORED` and `VC_REVOKED` audit entries with the actor; the registry keeps the issuer key. | `test/BypassGate.test.js` |
| I | Claims leak on-chain or through the API. | Only the hash goes on-chain and into the audit entry; stored documents are encrypted per row; staff lists and the public status endpoint carry no claims. | `test/backend/Credentials.test.js` "encrypted", "summary" |
| D | A revoked credential is brought back. | A hash can be anchored only once, revoked or not. | `test/CredentialRegistry.test.js` |
| E | The backend issues on its own. | The backend holds no key and sends no transaction; the Manager signs and anchors from their wallet. | `backend/src/routes/credentials.js` |

Open: a verifier must trust this deployment's registry address (published in `addresses.json`); the backend verifier is a convenience, and anyone can repeat the checks with the chain and any EIP-712 library.

## Open items carried to later phases

- Free-text public key and service endpoint in the DID document (F14 remainder): Phase 3.
- `tokensOfOwner` O(n) scan and audit-log scale (F12, F15): Phase 3 indexer.
- Metadata hosting on IPFS (Pinata) instead of local files: Phase 3.
- Route gating for users with no role (F13): Phase 3.
- Chain ID check against `addresses.json` (F11): not yet done.
- Tool evidence (Slither, Mythril, Foundry invariants) for the claims above: Phase 5.
