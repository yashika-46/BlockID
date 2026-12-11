/**
 * The DID login flow, kept free of React so it can be unit-tested
 * (test/frontend/LoginFlow.test.js).
 *
 * The person types their DID. The page resolves it on-chain, shows the DID's role, and checks
 * that the account selected in MetaMask is the DID's current controller. Only then can they
 * sign in: MetaMask signs a login message that names the DID, and the backend checks the
 * signature and resolves the DID on-chain again. Nothing typed here authorizes anything: the
 * role always comes from the chain, at sign-in and on every request.
 */

// Same numbers as ROLE in utils/contracts.js and RBACManager.Role on chain.
export const ROLE = { ADMIN: 0, MANAGER: 1, AUDITOR: 2, USER: 3, NONE: 4 }
const ROLE_LABEL = { 0: 'Admin', 1: 'Manager', 2: 'Auditor', 3: 'User', 4: 'no role' }

export const roleLabel = role => ROLE_LABEL[role] ?? 'unknown role'

export const shortAddress = a => (a ? `${a.slice(0, 6)}…${a.slice(-4)}` : '')

const ADDRESS = /^0x[0-9a-f]{40}$/
const DID_ETHR = /^did:ethr:(?:([^:]+):)?(0x[0-9a-f]{40})$/

/**
 * Turns what the person typed into the DID string stored on-chain, or explains what is wrong.
 * `prefix` is this deployment's "did:ethr:<network>:" (DIDRegistry.didPrefix()).
 *   - letter case and surrounding spaces do not matter (DIDs are stored in lowercase)
 *   - "did:ethr:0x<address>" without a network gets this deployment's network
 *   - a DID for another network, a bare address, or anything else is refused with a reason
 * Returns { did } or { error }.
 */
export function normaliseDidInput(input, prefix) {
  const text = String(input ?? '').trim().toLowerCase()
  const example = `${prefix || 'did:ethr:'}0x…`
  if (!text) return { error: 'Enter your DID.' }
  if (ADDRESS.test(text)) {
    return { error: `That is a wallet address, not a DID. Enter your DID; it looks like ${example}` }
  }
  const m = DID_ETHR.exec(text)
  if (!m) return { error: `That is not a DID. A BlockID DID looks like ${example}` }
  const [, network, address] = m
  const did = network ? text : `${prefix || 'did:ethr:'}${address}`
  if (prefix && !did.startsWith(prefix)) {
    return { error: `That DID belongs to another network (${network || 'mainnet'}). This app uses DIDs that start with ${prefix}` }
  }
  return { did }
}

/**
 * Decides what the login page offers once the DID is resolved.
 *   resolved  { did, active, controller, role } read from the chain
 *   account   the account selected in MetaMask, or null when MetaMask is not connected
 * Returns { status, message }:
 *   not-found  no active DID with that name (typo, never registered, or revoked)
 *   connect    MetaMask is not connected yet: connect the DID's account
 *   switch     MetaMask has another account selected: switch to the DID's controller
 *   match      the selected account controls the DID: Sign in is allowed
 */
export function checkDidLogin({ resolved, account }) {
  if (!resolved?.active) {
    return {
      status: 'not-found',
      message: `There is no active DID ${resolved?.did || 'with that name'} on this chain. Check it for typos, or register a new DID.`,
    }
  }
  const owner = shortAddress(resolved.controller)
  if (!account) {
    return { status: 'connect', message: `Connect MetaMask with the account that controls this DID (${owner}).` }
  }
  if (account.toLowerCase() !== resolved.controller.toLowerCase()) {
    return {
      status: 'switch',
      message: `MetaMask has ${shortAddress(account)} selected, but this DID is controlled by ${owner}. ` +
        `Open MetaMask and switch to the account ${owner}; this page updates by itself. ` +
        'If that account is not in your MetaMask, you cannot sign in with this DID.',
    }
  }
  const role = Number(resolved.role)
  return {
    status: 'match',
    message: role === ROLE.NONE
      ? `${owner} controls this DID. It has no role yet: you can sign in, and an Admin or Manager can give it one.`
      : `${owner} controls this DID and holds the ${roleLabel(role)} role.`,
  }
}

/** EIP-1193 / MetaMask error code of an error, also when ethers wrapped it. */
function codeOf(e) {
  return e?.code ?? e?.error?.code ?? e?.info?.error?.code ?? e?.data?.originalError?.code
}

/**
 * Turns a failed MetaMask request into { kind, message }.
 *   pending    MetaMask already has a request open (code -32002)
 *   rejected   the person closed or rejected the request (code 4001)
 *   missing    no MetaMask in this browser
 *   other      anything else
 */
export function explainWalletError(e) {
  if (e === 'missing' || e?.kind === 'missing') {
    return { kind: 'missing', message: 'MetaMask was not found in this browser. Install the MetaMask extension, then reload this page.' }
  }
  const code = codeOf(e)
  const text = String(e?.message || '')
  if (code === -32002 || /already pending/i.test(text)) {
    return {
      kind: 'pending',
      message: 'MetaMask already has a request waiting. Click the 🦊 MetaMask icon in the browser toolbar, ' +
        'finish or cancel the request there, then click Try again.',
    }
  }
  if (code === 4001 || code === 'ACTION_REJECTED' || /user rejected/i.test(text)) {
    return { kind: 'rejected', message: 'You closed MetaMask without connecting an account. Click Try again.' }
  }
  return { kind: 'other', message: e?.shortMessage || text || 'MetaMask could not connect.' }
}
