import React, { useEffect, useState } from 'react'
import { useWallet } from '../context/WalletContext'
import { getContract, ROLE, ROLE_NAME, ROLE_BADGE, shortenAddress } from '../utils/contracts'

// Hardhat's default accounts and the roles scripts/seed.js gives them. Shown only on the
// local chain, as a guide to which MetaMask account to pick; the role column is read live.
export const DEMO_ACCOUNTS = [
  { n: 0, label: 'Admin', address: '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266' },
  { n: 1, label: 'Manager', address: '0x70997970C51812dc3A010C7d01b50e0d17dc79C8' },
  { n: 2, label: 'Auditor', address: '0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC' },
  { n: 3, label: 'User1', address: '0x90F79bf6EB2c4f870365E785982E1f101E93b906' },
  { n: 4, label: 'User2', address: '0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65' },
  { n: 5, label: 'New user (no role)', address: '0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc' },
]

export const demoAccountOf = address =>
  DEMO_ACCOUNTS.find(a => address && a.address.toLowerCase() === address.toLowerCase())

/** Table of the local demo accounts with their live roles; the selected one is highlighted. */
export default function DemoAccounts() {
  const { account, chainId, signer, contractsReady } = useWallet()
  const [roles, setRoles] = useState({})

  useEffect(() => {
    if (chainId !== 31337 || !signer || !contractsReady) return
    let cancelled = false
    ;(async () => {
      try {
        const rbac = getContract('RBACManager', signer)
        const found = await Promise.all(DEMO_ACCOUNTS.map(a => rbac.getRole(a.address).then(Number).catch(() => ROLE.NONE)))
        if (!cancelled) setRoles(Object.fromEntries(DEMO_ACCOUNTS.map((a, i) => [a.address.toLowerCase(), found[i]])))
      } catch {}
    })()
    return () => { cancelled = true }
  }, [chainId, signer, contractsReady])

  if (chainId !== 31337) return null
  return (
    <div>
      <div className="text-xs text-gray-500 mb-2">
        Demo accounts on this local chain. To sign in as one, click Switch account and pick it in MetaMask
        (import its key first, README Step 7).
      </div>
      <table className="w-full text-xs">
        <tbody>
          {DEMO_ACCOUNTS.map(a => {
            const current = account && a.address.toLowerCase() === account.toLowerCase()
            const r = roles[a.address.toLowerCase()]
            return (
              <tr key={a.n} className={current ? 'text-white bg-gray-800' : 'text-gray-400'}>
                <td className="py-1 px-2">#{a.n}</td>
                <td className="py-1 px-2">{a.label}</td>
                <td className="py-1 px-2 font-mono">{shortenAddress(a.address)}</td>
                <td className="py-1 px-2">{r === undefined ? '' : <span className={ROLE_BADGE[r]}>{ROLE_NAME[r]}</span>}</td>
                <td className="py-1 px-2 text-right">{current ? 'connected' : ''}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
