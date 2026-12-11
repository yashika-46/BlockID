import React, { useEffect, useState } from 'react'
import { getContract, ROLE_NAME, ROLE_BADGE, shortenAddress } from '../utils/contracts'

// Hardhat's default accounts and the roles scripts/seed.js gives them. Shown only on the
// local chain, so a demo can find each account's DID; the DID and role are read live.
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

/**
 * The local demo accounts with their DIDs and roles read from the chain. "Use" only copies a
 * DID into the login box: signing in still needs that account's signature in MetaMask.
 */
export default function DemoAccounts({ provider, chainId, account, onUse, refresh }) {
  const [rows, setRows] = useState({})

  useEffect(() => {
    if (chainId !== 31337 || !provider) return
    let cancelled = false
    ;(async () => {
      try {
        const rbac = getContract('RBACManager', provider)
        const reg = getContract('DIDRegistry', provider)
        const found = await Promise.all(DEMO_ACCOUNTS.map(async a => {
          const [role, has] = await Promise.all([rbac.getRole(a.address).then(Number), reg.hasDID(a.address)])
          const did = has ? (await reg.getDIDDocument(a.address)).did : null
          return [a.address.toLowerCase(), { role, did }]
        }))
        if (!cancelled) setRows(Object.fromEntries(found))
      } catch {}
    })()
    return () => { cancelled = true }
  }, [chainId, provider, refresh])

  if (chainId !== 31337) return null
  return (
    <div>
      <div className="text-xs text-gray-500 mb-2">
        Demo accounts on this local chain. Each DID only signs in from its own account in MetaMask
        (import the key first, README Step 7).
      </div>
      <table className="w-full text-xs">
        <tbody>
          {DEMO_ACCOUNTS.map(a => {
            const current = account && a.address.toLowerCase() === account.toLowerCase()
            const r = rows[a.address.toLowerCase()]
            return (
              <tr key={a.n} className={current ? 'text-white bg-gray-800' : 'text-gray-400'}>
                <td className="py-1 px-2">#{a.n}</td>
                <td className="py-1 px-2">{a.label}</td>
                <td className="py-1 px-2 font-mono">{shortenAddress(a.address)}</td>
                <td className="py-1 px-2 font-mono break-all">{r ? (r.did || <span className="font-sans text-yellow-400">no DID</span>) : ''}</td>
                <td className="py-1 px-2">{r ? <span className={ROLE_BADGE[r.role]}>{ROLE_NAME[r.role]}</span> : ''}</td>
                <td className="py-1 px-2 text-right whitespace-nowrap">
                  {r?.did && onUse && <button type="button" onClick={() => onUse(r.did)} className="text-brand-400 hover:underline">Use DID</button>}
                  {current && <span className="ml-2">in MetaMask</span>}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

