const { expect } = require("chai");
const hre = require("hardhat");
const { createLab } = require("../scripts/phase5/attackLab");

/**
 * Phase 5 gate: every attack demo works against the original code (commit e40dd55, kept
 * in contracts/attack-lab/v0) and fails, or is contained, against the fixed code. The
 * same functions produce docs/phase5/attack-results.{json,md}.
 */
describe("Phase 5 attack demos", function () {
  this.timeout(120000);
  const lab = createLab(hre);

  const cases = [
    ["A1 unauthorized mint by front-running the wiring call", "a1UnauthorizedMint"],
    ["A2 audit bypass by direct calls", "a2AuditBypass"],
    ["A3 reentrancy through the ERC-721 receive callback", "a3Reentrancy"],
    ["A4 SIWE signature replay", "a4SiweReplay"],
    ["A5 compromised Manager key contained by revocation", "a5CompromisedManager"],
    ["A6 front-running a role revocation", "a6FrontRunRevocation"],
    ["A7 tampered metadata caught by the on-chain hash", "a7TamperedMetadata"],
    ["A8 moving someone else's token through the facade", "a8FacadeTheft"]
  ];

  for (const [name, fn] of cases) {
    it(`${name}: works on the original code, blocked on the fixed code`, async function () {
      const d = await lab[fn]();
      expect(d.vulnerable.attackSucceeded, "attack should work on the original code").to.equal(true);
      expect(d.fixed.attackSucceeded, "attack should fail on the fixed code").to.equal(false);
    });
  }

  it("A6 is honest about the residual risk: the front-run still lands on the fixed code", async function () {
    const d = await lab.a6FrontRunRevocation();
    expect(d.fixed.frontRunLanded).to.equal(true);
  });

  it("A3: the fixed contracts never call onERC721Received", async function () {
    const d = await lab.a3Reentrancy();
    expect(d.vulnerable.callbacks).to.equal(1);
    expect(d.fixed.callbacks).to.equal(0);
  });
});
