import React from 'react'

export default function TxStatus({ status, error, txHash }) {
  if (!status && !error) return null
  return (
    <div className={`mt-3 p-3 rounded-lg text-sm ${
      error ? 'bg-red-900/40 border border-red-700 text-red-300' :
      status === 'pending' ? 'bg-yellow-900/40 border border-yellow-700 text-yellow-300' :
      'bg-green-900/40 border border-green-700 text-green-300'
    }`}>
      {error && <span>Error: {error}</span>}
      {!error && status === 'pending' && <span>⏳ Transaction pending…</span>}
      {!error && status === 'success' && (
        <span>✅ Success! {txHash && <span className="font-mono text-xs ml-1">{txHash.slice(0,20)}…</span>}</span>
      )}
    </div>
  )
}
