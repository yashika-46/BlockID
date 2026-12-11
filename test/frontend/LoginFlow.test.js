/**
 * Role-first login (frontend/src/utils/loginFlow.js): the chosen role only decides what the
 * login page offers; sign-in is allowed only when the chain agrees, and MetaMask errors get
 * a plain explanation.
 */
const { expect } = require("chai");
const path = require("path");
const { pathToFileURL } = require("url");

const A = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8";

describe("Frontend: role-first login flow", function () {
  let flow;
  before(async function () {
    flow = await import(pathToFileURL(path.join(__dirname, "../../frontend/src/utils/loginFlow.js")).href);
  });
  const choice = key => flow.choiceByKey(key);
  const { ROLE } = { ROLE: { ADMIN: 0, MANAGER: 1, AUDITOR: 2, USER: 3, NONE: 4 } };

  it("offers the four roles and New user, in that order", function () {
    expect(flow.LOGIN_CHOICES.map(c => c.key)).to.deep.equal(["ADMIN", "MANAGER", "AUDITOR", "USER", "NEW"]);
  });

  it("uses the same role numbers as the contracts", function () {
    const contracts = require("fs").readFileSync(path.join(__dirname, "../../frontend/src/utils/contracts.js"), "utf8");
    expect(contracts).to.include("export const ROLE = { ADMIN: 0, MANAGER: 1, AUDITOR: 2, USER: 3, NONE: 4 }");
    expect(flow.ROLE).to.deep.equal(ROLE);
  });

  it("allows sign-in when the account holds the chosen role and has a DID", function () {
    for (const key of ["MANAGER", "AUDITOR", "USER"]) {
      const c = choice(key);
      const r = flow.checkRoleChoice({ choice: c, role: c.role, hasDID: true, account: A });
      expect(r.status, key).to.equal("match");
    }
  });

  it("allows the Admin without a DID (the backend does too)", function () {
    expect(flow.checkRoleChoice({ choice: choice("ADMIN"), role: ROLE.ADMIN, hasDID: false, account: A }).status).to.equal("match");
  });

  it("refuses when the account holds another role, and names it", function () {
    const r = flow.checkRoleChoice({ choice: choice("AUDITOR"), role: ROLE.MANAGER, hasDID: true, account: A });
    expect(r.status).to.equal("mismatch");
    expect(r.actual).to.equal(ROLE.MANAGER);
    expect(r.message).to.match(/holds the Manager role, not Auditor/);
    expect(r.message).to.match(/Pick another account/);
  });

  it("refuses the Admin account when another role was chosen (no default Admin login)", function () {
    for (const key of ["MANAGER", "AUDITOR", "USER", "NEW"]) {
      const r = flow.checkRoleChoice({ choice: choice(key), role: ROLE.ADMIN, hasDID: true, account: A });
      expect(r.status, key).to.equal("mismatch");
      expect(r.message, key).to.match(/Admin role/);
    }
  });

  it("refuses a role account with no active DID", function () {
    const r = flow.checkRoleChoice({ choice: choice("USER"), role: ROLE.USER, hasDID: false, account: A });
    expect(r.status).to.equal("no-did");
  });

  it("New user: a wallet with no DID is sent to register, one with a DID may sign in", function () {
    expect(flow.checkRoleChoice({ choice: choice("NEW"), role: ROLE.NONE, hasDID: false, account: A }).status).to.equal("register");
    expect(flow.checkRoleChoice({ choice: choice("NEW"), role: ROLE.NONE, hasDID: true, account: A }).status).to.equal("match");
  });

  it("a wallet with no role chosen as User is pointed to New user", function () {
    const r = flow.checkRoleChoice({ choice: choice("USER"), role: ROLE.NONE, hasDID: false, account: A });
    expect(r.status).to.equal("mismatch");
    expect(r.message).to.match(/New user/);
  });

  it("explains MetaMask's 'already pending' error (-32002), also when wrapped", function () {
    const raw = flow.explainWalletError({ code: -32002, message: "Request of type 'wallet_requestPermissions' already pending for origin http://localhost:3000. Please wait." });
    expect(raw.kind).to.equal("pending");
    expect(raw.message).to.match(/MetaMask already has a request waiting/);
    expect(raw.message).to.match(/Try again/);
    expect(flow.explainWalletError({ error: { code: -32002 } }).kind).to.equal("pending");
    expect(flow.explainWalletError({ message: "Already pending" }).kind).to.equal("pending");
  });

  it("explains a closed picker, missing MetaMask and other errors", function () {
    expect(flow.explainWalletError({ code: 4001, message: "User rejected the request." }).kind).to.equal("rejected");
    expect(flow.explainWalletError("missing").kind).to.equal("missing");
    const other = flow.explainWalletError(new Error("boom"));
    expect(other).to.deep.equal({ kind: "other", message: "boom" });
  });
});
