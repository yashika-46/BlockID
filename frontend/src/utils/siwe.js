/**
 * Builds an EIP-4361 (Sign-In with Ethereum) message. Written out here instead of using
 * the `siwe` package in the browser, which needs Node's Buffer. The backend parses and
 * checks it with the `siwe` package, so any format mistake fails login, never passes it.
 * https://eips.ethereum.org/EIPS/eip-4361
 */
import { ethers } from 'ethers'

export function buildSiweMessage({ domain, address, statement, uri, chainId, nonce, issuedAt, expirationTime, resources }) {
  const lines = [
    `${domain} wants you to sign in with your Ethereum account:`,
    ethers.getAddress(address),
    '',
    statement,
    '',
    `URI: ${uri}`,
    'Version: 1',
    `Chain ID: ${chainId}`,
    `Nonce: ${nonce}`,
    `Issued At: ${issuedAt}`,
  ]
  if (expirationTime) lines.push(`Expiration Time: ${expirationTime}`)
  if (resources?.length) lines.push('Resources:', ...resources.map(r => `- ${r}`))
  return lines.join('\n')
}
