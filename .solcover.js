// solidity-coverage settings. The attack lab holds deliberately vulnerable copies of the
// original code and attacker contracts for the Phase 5 demos; they are not part of the
// deployed system, so they are left out of the coverage figures.
module.exports = {
  skipFiles: ["attack-lab/"],
  configureYulOptimizer: true
};
