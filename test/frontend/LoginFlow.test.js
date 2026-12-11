/**
 * DID login (frontend/src/utils/loginFlow.js and utils/siwe.js): the DID typed on the login
 * page is normalised, the page only offers Sign in when the account selected in MetaMask
 * controls the DID, MetaMask errors get a plain explanation, and the signed login message
 * names the DID in a form the backend's `siwe` parser accepts.
 */
const { expect } = require("chai");
const path = require("path");
const { pathToFileURL } = require("url");
const { SiweMessage } = require("siwe");

const PREFIX = "did:ethr:0x7a69:";
const OWNER = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8";
const OTHER = "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266";
const DID = `${PREFIX}${OWNER.toLowerCase()}`;

describe("Frontend: DID login flow", function () {
  let flow, siwe;
  before(async function () {
    const src = (f) => pathToFileURL(path.join(__dirname, "../../frontend/src/utils", f)).href;
    flow = await import(src("loginFlow.js"));
    siwe = await import(src("siwe.js"));
  });
  const ROLE = { ADMIN: 0, MANAGER: 1, AUDITOR: 2, USER: 3, NONE: 4 };
  const resolved = (over = {}) => ({ did: DID, active: true, controller: OWNER, role: ROLE.MANAGER, ...over });

  it("uses the same role numbers as the contracts", function () {
    const contracts = require("fs").readFileSync(path.join(__dirname, "../../frontend/src/utils/contracts.js"), "utf8");
    expect(contracts).to.include("export const ROLE = { ADMIN: 0, MANAGER: 1, AUDITOR: 2, USER: 3, NONE: 4 }");
    expect(flow.ROLE).to.deep.equal(ROLE);
  });

  describe("normaliseDidInput", function () {
    it("accepts a full DID in any letter case and with spaces around it", function () {
      expect(flow.normaliseDidInput(`  ${PREFIX}${OWNER}  `, PREFIX)).to.deep.equal({ did: DID });
      expect(flow.normaliseDidInput(DID.toUpperCase(), PREFIX)).to.deep.equal({ did: DID });
    });

    it("adds this deployment's network to did:ethr:0x<address>", function () {
      expect(flow.normaliseDidInput(`did:ethr:${OWNER}`, PREFIX)).to.deep.equal({ did: DID });
    });

    it("refuses a DID for another network", function () {
      const r = flow.normaliseDidInput(`did:ethr:sepolia:${OWNER}`, PREFIX);
      expect(r.error).to.match(/another network \(sepolia\)/);
    });

    it("refuses an empty box, a bare address and anything that is not a DID", function () {
      expect(flow.normaliseDidInput("", PREFIX).error).to.match(/Enter your DID/);
      expect(flow.normaliseDidInput(OWNER, PREFIX).error).to.match(/wallet address, not a DID/);
      expect(flow.normaliseDidInput("did:web:example.com", PREFIX).error).to.match(/not a DID/);
      expect(flow.normaliseDidInput(`${PREFIX}0x1234`, PREFIX).error).to.match(/not a DID/);
    });
  });

  describe("checkDidLogin", function () {
    it("allows sign-in only when MetaMask's account controls the DID", function () {
      const r = flow.checkDidLogin({ resolved: resolved(), account: OWNER });
      expect(r.status).to.equal("match");
      expect(r.message).to.match(/holds the Manager role/);
      // MetaMask reports addresses in any case.
      expect(flow.checkDidLogin({ resolved: resolved(), account: OWNER.toLowerCase() }).status).to.equal("match");
    });

    it("asks to switch accounts when MetaMask has another account selected (no default Admin login)", function () {
      const r = flow.checkDidLogin({ resolved: resolved(), account: OTHER });
      expect(r.status).to.equal("switch");
      expect(r.message).to.match(/MetaMask has 0xf39F…2266 selected, but this DID is controlled by 0x7099…79C8/);
      expect(r.message).to.match(/switch to the account/);
    });

    it("asks to connect MetaMask when no account is connected", function () {
      expect(flow.checkDidLogin({ resolved: resolved(), account: null }).status).to.equal("connect");
    });

    it("refuses a DID that does not resolve (typo, never registered or revoked)", function () {
      const r = flow.checkDidLogin({ resolved: { did: DID, active: false }, account: OWNER });
      expect(r.status).to.equal("not-found");
      expect(r.message).to.match(/no active DID/);
    });

    it("lets a DID with no role sign in, and says so", function () {
      const r = flow.checkDidLogin({ resolved: resolved({ role: ROLE.NONE }), account: OWNER });
      expect(r.status).to.equal("match");
      expect(r.message).to.match(/no role yet/);
    });
  });

  it("builds a login message that names the DID and that the backend's parser accepts", function () {
    const text = siwe.buildSiweMessage({
      domain: "localhost:3000", address: OWNER.toLowerCase(),
      statement: `Sign in to BlockID with ${DID}. This is not a transaction and costs no gas.`,
      uri: "http://localhost:3000", chainId: 31337, nonce: "abcdefgh12345678",
      issuedAt: new Date().toISOString(), expirationTime: new Date(Date.now() + 60000).toISOString(),
      resources: [DID],
    });
    const parsed = new SiweMessage(text);
    expect(parsed.resources).to.deep.equal([DID]);
    expect(parsed.address).to.equal(OWNER);
    expect(parsed.statement).to.include(DID);
  });

  it("explains MetaMask's 'already pending' error (-32002), also when wrapped", function () {
    const raw = flow.explainWalletError({ code: -32002, message: "Request of type 'wallet_requestPermissions' already pending for origin http://localhost:3000. Please wait." });
    expect(raw.kind).to.equal("pending");
    expect(raw.message).to.match(/MetaMask already has a request waiting/);
    expect(flow.explainWalletError({ error: { code: -32002 } }).kind).to.equal("pending");
    expect(flow.explainWalletError({ message: "Already pending" }).kind).to.equal("pending");
  });

  it("explains a closed MetaMask window, missing MetaMask and other errors", function () {
    expect(flow.explainWalletError({ code: 4001, message: "User rejected the request." }).kind).to.equal("rejected");
    expect(flow.explainWalletError("missing").kind).to.equal("missing");
    expect(flow.explainWalletError(new Error("boom"))).to.deep.equal({ kind: "other", message: "boom" });
  });
});
