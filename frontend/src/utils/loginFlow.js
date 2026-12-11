/**
 * The role-first login flow, kept free of React so it can be unit-tested
 * (test/frontend/LoginFlow.test.js).
 *
 * The person first says which role they want to log in as, then picks an account in
 * MetaMask. The choice only decides what the login page offers: whether sign-in is allowed
 * is decided by the account's role and DID as read from the chain, and the backend reads
 * the role from the chain again on every request. The UI choice is never used to authorize.
 */

// Same numbers as ROLE in utils/contracts.js and RBACManager.Role on chain.
export const ROLE = { ADMIN: 0, MANAGER: 1, AUDITOR: 2, USER: 3, NONE: 4 }
const ROLE_LABEL = { 0: 'Admin', 1: 'Manager', 2: 'Auditor', 3: 'User', 4: 'no role' }

/** The choices on the first screen, in the order they are shown. */
export const LOGIN_CHOICES = [
  { key: 'ADMIN', role: ROLE.ADMIN, title: 'Admin', icon: '👑', desc: 'Grants and revokes roles, manages the platform' },
  { key: 'MANAGER', role: ROLE.MANAGER, title: 'Manager', icon: '🗂️', desc: 'Mints assets, issues credentials, manages access' },
  { key: 'AUDITOR', role: ROLE.AUDITOR, title: 'Auditor', icon: '🔎', desc: 'Reads the on-chain audit trail' },
  { key: 'USER', role: ROLE.USER, title: 'User', icon: '🙋', desc: 'Holds assets, credentials and a private vault' },
  { key: 'NEW', role: ROLE.NONE, title: 'New user', icon: '✨', desc: 'A wallet with no DID yet: register one, then sign in' },
]

export const choiceByKey = key => LOGIN_CHOICES.find(c => c.key === key) || null

export const roleLabel = role => ROLE_LABEL[role] ?? 'unknown role'

const short = a => (a ? `${a.slice(0, 6)}…${a.slice(-4)}` : 'This account')

/**
 * Compares the chosen role with what the chain says about the picked account.
 *   match      the account holds the chosen role and may sign in
 *   register   "New user" was chosen and the account has no DID: register one first
 *   no-did     the account holds the chosen role but has no active DID, so it cannot sign in
 *   mismatch   the account holds another role
 * `message` explains the result in plain words; `actual` is the account's on-chain role.
 */
export function checkRoleChoice({ choice, role, hasDID, account }) {
  const who = short(account)
  const actual = role
  const canSignIn = hasDID || role === ROLE.ADMIN

  if (choice.key === 'NEW') {
    if (role === ROLE.NONE && !hasDID) {
      return { status: 'register', actual, message: `${who} has no DID yet. Register one below (one transaction), then sign in.` }
    }
    if (role === ROLE.NONE && hasDID) {
      return { status: 'match', actual, message: `${who} has a DID and no role yet. You can sign in; an Admin can give it a role later.` }
    }
    return {
      status: 'mismatch', actual,
      message: `${who} is not a new user: it holds the ${roleLabel(role)} role. Pick another account, or go back and choose ${roleLabel(role)}.`,
    }
  }

  if (role === choice.role) {
    if (canSignIn) return { status: 'match', actual, message: `${who} holds the ${choice.title} role.` }
    return { status: 'no-did', actual, message: `${who} holds the ${choice.title} role but has no active DID, so it cannot sign in. Pick another account.` }
  }

  if (role === ROLE.NONE) {
    return {
      status: 'mismatch', actual,
      message: hasDID
        ? `${who} holds no role yet, not ${choice.title}. Pick another account, or go back and choose New user.`
        : `${who} has no DID and no role, so it is not a ${choice.title} account. Pick another account, or go back and choose New user to register it.`,
    }
  }
  return {
    status: 'mismatch', actual,
    message: `${who} holds the ${roleLabel(role)} role, not ${choice.title}. Pick another account, or go back and choose ${roleLabel(role)}.`,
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
    return { kind: 'rejected', message: 'You closed MetaMask without choosing an account. Click Try again to open the account picker.' }
  }
  return { kind: 'other', message: e?.shortMessage || text || 'MetaMask could not connect.' }
}
