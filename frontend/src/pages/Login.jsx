import React, { useCallback, useEffect, useState } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { useWallet } from '../context/WalletContext'
import { useRole } from '../context/RoleContext'
import { useAuth } from '../context/AuthContext'
import { ROLE, ROLE_BADGE, ROLE_NAME } from '../utils/contracts'
import { normaliseDidInput, checkDidLogin, shortAddress } from '../utils/loginFlow'
import { readChain, resolveDid } from '../utils/didResolver'
import DemoAccounts, { demoAccountOf } from '../components/DemoAccounts'
import RegisterDID from '../components/RegisterDID'

/**
 * The first screen of the app, and the only one besides the public /verify page that works
 * before sign-in. Every user holds a unique DID, and that DID is the login name:
 *
 *   1. The person types their DID (did:ethr:0x7a69:0x… on the local chain).
 *   2. The page resolves it on-chain and shows its role and the account that controls it.
 *   3. It compares that account with the one selected in MetaMask. If they differ, it says so
 *      and asks the person to switch accounts in MetaMask; the page follows the switch.
 *   4. "Sign in" asks MetaMask to sign a login message that names the DID (no gas). The
 *      backend checks the signature, resolves the DID on-chain again and requires its
 *      controller to be the signer. Roles always come from the chain, never from this page.
 *
 * New users register a DID here first ("New user? Register a DID").
 */
export default function Login() {
  const wallet = useWallet()
  const { account, connect, chooseAccount, syncSelected, loading: walletBusy, error: walletError, errorKind, clearError } = wallet
  const { hasDID } = useRole()
  const { signedIn, checking, signIn, signingIn, signOut, error: authError, backendDown } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const from = location.state?.from && location.state.from !== '/' ? location.state.from : '/dashboard'

  const [mode, setMode] = useState('did') // did | register
  const [chain, setChain] = useState(null) // { provider, chainId, prefix }
  const [chainError, setChainError] = useState(null)
  const [didInput, setDidInput] = useState('')
  const [inputError, setInputError] = useState(null)
  const [resolved, setResolved] = useState(null) // { did, active, controller, role }
  const [resolving, setResolving] = useState(false)
  const [started, setStarted] = useState(false) // a DID was entered on this visit

  const loadChain = useCallback(async () => {
    try {
      setChain(await readChain())
      setChainError(null)
    } catch (e) {
      setChain(null)
      setChainError(e.message)
    }
  }, [])

  useEffect(() => {
    loadChain()
    if (!window.ethereum) return
    const onChain = () => { setResolved(null); loadChain() }
    window.ethereum.on('chainChanged', onChain)
    return () => window.ethereum.removeListener('chainChanged', onChain)
  }, [loadChain])

  useEffect(() => { if (signedIn && started) navigate(from, { replace: true }) }, [signedIn, started, from, navigate])

  // Already signed in (for example the logo was clicked): go to the app instead.
  if (signedIn && !started) return <Navigate to="/dashboard" replace />

  async function lookUp(text) {
    setInputError(null)
    setResolved(null)
    const { did, error } = normaliseDidInput(text, chain?.prefix)
    if (error) { setInputError(error); return }
    setDidInput(did)
    setStarted(true)
    // Drop any earlier session, so only a fresh signature for this DID signs in.
    await signOut()
    setResolving(true)
    try {
      const c = chain || await readChain()
      // If this site is already connected, compare with the account MetaMask has selected now.
      if (!account) await syncSelected()
      setResolved(await resolveDid(c.provider, did))
    } catch (e) {
      setInputError(e.message || 'Could not read the DID from the chain.')
    } finally {
      setResolving(false)
    }
  }

  function pickDid(did) {
    setMode('did')
    clearError()
    lookUp(did)
  }

  return (
    <div className="min-h-screen bg-gray-950 flex flex-col items-center px-4 py-12">
      <div className="w-full max-w-2xl">
        <div className="text-center mb-8">
          <div className="text-5xl mb-3">🔐</div>
          <h1 className="text-3xl font-bold text-white">BlockID</h1>
          <p className="text-gray-400 text-sm mt-1">Identity, access control and digital assets on the blockchain</p>
        </div>

        {chainError && <p className="card border-yellow-800 text-yellow-300 text-sm mb-4" role="alert">{chainError}</p>}

        {mode === 'did' ? (
          <DidStep
            prefix={chain?.prefix} didInput={didInput} setDidInput={v => { setDidInput(v); setInputError(null) }}
            inputError={inputError} resolving={resolving} resolved={resolved}
            account={account} chainId={chain?.chainId} walletBusy={walletBusy}
            walletError={walletError} errorKind={errorKind}
            authError={authError} backendDown={backendDown} checking={checking} signingIn={signingIn}
            onLookUp={() => lookUp(didInput)}
            onConnect={connect} onPick={chooseAccount}
            onSignIn={() => signIn({ did: resolved.did })}
            onRegister={() => { clearError(); setMode('register') }}
          />
        ) : (
          <RegisterStep
            account={account} walletBusy={walletBusy} walletError={walletError} errorKind={errorKind}
            onPick={chooseAccount} onBack={() => { clearError(); setMode('did') }} onUseDid={pickDid}
          />
        )}

        {chain?.chainId === 31337 && (
          <div className="card mt-6"><DemoAccounts provider={chain.provider} chainId={chain.chainId} account={account} onUse={pickDid} refresh={`${mode}:${hasDID}:${resolved?.did}`} /></div>
        )}

        <p className="text-center text-sm text-gray-500 mt-8">
          Checking someone's credential? <Link to="/verify" className="text-brand-400 hover:underline">Verify a token</Link> without signing in.
        </p>
      </div>
    </div>
  )
}

function DidStep({
  prefix, didInput, setDidInput, inputError, resolving, resolved, account, chainId, walletBusy,
  walletError, errorKind, authError, backendDown, checking, signingIn,
  onLookUp, onConnect, onPick, onSignIn, onRegister,
}) {
  const check = resolved ? checkDidLogin({ resolved, account }) : null
  const owner = resolved?.controller
  const demo = chainId === 31337 && owner && demoAccountOf(owner)
  const busy = walletBusy || signingIn
  const signLabel = resolved && resolved.role !== ROLE.NONE ? `Sign in as ${ROLE_NAME[resolved.role]}` : 'Sign in'

  return (
    <div>
      <form className="card mb-4" onSubmit={e => { e.preventDefault(); onLookUp() }}>
        <h2 className="text-xl font-semibold text-white mb-1">Sign in with your DID</h2>
        <p className="text-gray-400 text-sm mb-4">
          Your DID is your login name. Enter it, then confirm with the MetaMask account that controls it.
        </p>
        <label htmlFor="did" className="text-xs text-gray-400 mb-1 block">Your DID</label>
        <div className="flex gap-2">
          <input id="did" name="did" className="input font-mono text-sm flex-1" autoComplete="username" spellCheck={false}
            placeholder={`${prefix || 'did:ethr:'}0x…`} value={didInput} onChange={e => setDidInput(e.target.value)} disabled={resolving || busy} />
          <button type="submit" className="btn-primary whitespace-nowrap disabled:opacity-50" disabled={resolving || busy || !didInput.trim()}>
            {resolving ? 'Looking up…' : 'Continue'}
          </button>
        </div>
        {inputError && <p className="text-red-400 text-sm mt-2" role="alert">{inputError}</p>}
        <p className="text-xs text-gray-500 mt-3">
          New user? <button type="button" onClick={onRegister} className="text-brand-400 hover:underline">Register a DID</button> first.
        </p>
      </form>

      {resolved && (
        <div className="card mb-4" data-testid="did-details">
          <div className="grid grid-cols-[8rem_1fr] gap-y-2 text-sm">
            <div className="text-gray-500">DID</div>
            <div className="font-mono text-xs break-all text-brand-300">{resolved.did}</div>
            <div className="text-gray-500">Status</div>
            <div>{resolved.active ? <span className="text-green-400">active</span> : <span className="text-yellow-400">not found or revoked</span>}</div>
            {resolved.active && <>
              <div className="text-gray-500">Controlled by</div>
              <div className="font-mono text-xs break-all text-white">
                {owner}{demo && <span className="font-sans text-gray-500"> (Hardhat account #{demo.n}, {demo.label})</span>}
              </div>
              <div className="text-gray-500">On-chain role</div>
              <div><span className={ROLE_BADGE[resolved.role]}>{ROLE_NAME[resolved.role]}</span></div>
              <div className="text-gray-500">In MetaMask</div>
              <div className="font-mono text-xs break-all" data-testid="metamask-account">
                {account || <span className="font-sans text-gray-400">not connected</span>}
              </div>
            </>}
          </div>
        </div>
      )}

      {check && (
        <div className={`card mb-4 ${check.status === 'match' ? 'border-green-800' : 'border-yellow-800'}`} role="status" data-testid="did-check">
          <p className={`text-sm ${check.status === 'match' ? 'text-green-300' : 'text-yellow-300'}`}>
            {check.status === 'match' ? '✅ ' : '⚠️ '}{check.message}
          </p>
        </div>
      )}

      {check && (
        <div className="flex flex-wrap gap-3 mb-3">
          {check.status === 'match' && (
            <button onClick={onSignIn} disabled={busy || checking} className="btn-primary text-base px-6 py-2.5 disabled:opacity-50">
              {signingIn ? 'Confirm in MetaMask…' : signLabel}
            </button>
          )}
          {check.status === 'connect' && (
            <button onClick={onConnect} disabled={busy} className="btn-primary text-base px-6 py-2.5 disabled:opacity-50">
              {walletBusy ? 'MetaMask is open…' : '🦊 Connect MetaMask'}
            </button>
          )}
          {check.status === 'switch' && (
            <button onClick={onPick} disabled={busy} className="btn-secondary disabled:opacity-50"
              title="Opens MetaMask's account picker, for an account not yet connected to this site">
              {walletBusy ? 'MetaMask is open…' : `🦊 Connect ${shortAddress(owner)} in MetaMask`}
            </button>
          )}
          {check.status === 'not-found' && (
            <button onClick={onRegister} className="btn-secondary">Register a new DID</button>
          )}
        </div>
      )}
      {check?.status === 'match' && (
        <p className="text-xs text-gray-500 mb-3">
          MetaMask will ask you to sign a login message naming this DID. It is not a transaction and costs no gas.
        </p>
      )}

      {walletError && <WalletError message={walletError} kind={errorKind} />}
      {authError && <p className="text-red-400 text-sm mb-3" role="alert">{authError}</p>}
      {backendDown && !authError && (
        <p className="text-yellow-400 text-sm mb-3">The backend is not running. In a new terminal run <code className="font-mono">npm run backend</code>.</p>
      )}
    </div>
  )
}

function RegisterStep({ account, walletBusy, walletError, errorKind, onPick, onBack, onUseDid }) {
  const { hasDID, didDoc, roleLoading } = useRole()
  return (
    <div>
      <div className="flex items-center justify-between mb-4">
        <h2 className="text-xl font-semibold text-white">Register a new DID</h2>
        <button onClick={onBack} disabled={walletBusy} className="text-sm text-brand-400 hover:underline disabled:opacity-50">← Back to sign in</button>
      </div>
      <div className="card">
        {!account ? (
          <>
            <p className="text-gray-300 text-sm">
              {walletBusy
                ? '🦊 MetaMask is open. Pick the account that should own the new DID and click Connect.'
                : 'Choose the MetaMask account that should own your new DID. It must not have a DID yet.'}
            </p>
            {!walletBusy && <button onClick={onPick} className="btn-primary mt-4">🦊 {walletError ? 'Try again' : 'Choose account in MetaMask'}</button>}
          </>
        ) : (
          <>
            <div className="text-xs text-gray-500 mb-1">Account in MetaMask</div>
            <div className="font-mono text-sm text-white break-all mb-4">{account}</div>
            {roleLoading ? <p className="text-gray-400 text-sm">Reading from chain…</p>
              : hasDID ? (
                <div>
                  <p className="text-green-300 text-sm mb-1">✅ This account's DID (keep it, it is your login name):</p>
                  <p className="font-mono text-xs text-brand-300 break-all mb-4" data-testid="own-did">{didDoc?.did}</p>
                  <button onClick={() => onUseDid(didDoc.did)} className="btn-primary">Sign in with this DID</button>
                </div>
              ) : <RegisterDID />}
            <button onClick={onPick} disabled={walletBusy} className="btn-secondary mt-4 disabled:opacity-50">🦊 Choose another account</button>
          </>
        )}
        {walletError && <WalletError message={walletError} kind={errorKind} />}
      </div>
    </div>
  )
}

function WalletError({ message, kind }) {
  return (
    <p className={`text-sm mt-4 ${kind === 'pending' ? 'text-yellow-300' : 'text-red-400'}`} role="alert">{message}</p>
  )
}
