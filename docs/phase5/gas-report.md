# Gas per operation

Measured by `scripts/phase5/gas-report.js` on 2026-12-10: Solidity 0.8.28, optimizer 200 runs, viaIR, EVM cancun, on the local Hardhat chain. Gas units match Sepolia for the same call and state, within a few hundred gas where a DID string (which names the network) is stored. ETH cost = gas x price; the two prices are examples, not quotes.

| Group | Operation | Gas | ETH at 2 gwei | ETH at 20 gwei |
| --- | --- | ---: | ---: | ---: |
| Deploy | deploy DIDRegistry | 2,111,404 | 0.004223 | 0.042228 |
| Deploy | deploy RBACManager | 2,287,884 | 0.004576 | 0.045758 |
| Deploy | deploy AssetNFT | 1,784,764 | 0.003570 | 0.035695 |
| Deploy | deploy CredentialRegistry | 586,700 | 0.001173 | 0.011734 |
| Deploy | deploy PlatformCore | 3,535,211 | 0.007070 | 0.070704 |
| Identity | registerIdentity (self-register a DID) | 381,567 | 0.000763 | 0.007631 |
| Identity | updateIdentity | 113,875 | 0.000228 | 0.002278 |
| Roles | assignRole (grant Manager) | 239,801 | 0.000480 | 0.004796 |
| Roles | assignRole (Manager grants User) | 246,799 | 0.000494 | 0.004936 |
| Roles | onboardUser (new DID + role in one tx) | 482,268 | 0.000965 | 0.009645 |
| Roles | revokeRole | 104,338 | 0.000209 | 0.002087 |
| Tokens | mintCredential (soulbound) | 309,910 | 0.000620 | 0.006198 |
| Tokens | mintAsset | 294,482 | 0.000589 | 0.005890 |
| Tokens | requestTransfer (owner) | 113,584 | 0.000227 | 0.002272 |
| Tokens | approveTransfer (Manager; token moves) | 147,370 | 0.000295 | 0.002947 |
| Tokens | revokeToken | 109,514 | 0.000219 | 0.002190 |
| Verifiable Credentials | anchorCredential | 218,624 | 0.000437 | 0.004372 |
| Verifiable Credentials | revokeCredential | 152,887 | 0.000306 | 0.003058 |
| Recovery | setGuardians (3 guardians) | 189,531 | 0.000379 | 0.003791 |
| Recovery | approveRecovery (1st guardian) | 127,552 | 0.000255 | 0.002551 |
| Recovery | approveRecovery (2nd guardian; recovery runs) | 176,852 | 0.000354 | 0.003537 |
| Recovery | rotateKey | 130,418 | 0.000261 | 0.002608 |
| Governance | pause | 101,215 | 0.000202 | 0.002024 |
| Governance | unpause | 78,947 | 0.000158 | 0.001579 |
| Governance | beginAdminTransfer | 127,216 | 0.000254 | 0.002544 |
| Governance | acceptAdminTransfer | 198,741 | 0.000397 | 0.003975 |

Deploying all five contracts costs 10,305,963 gas, plus four setCore wiring calls.
