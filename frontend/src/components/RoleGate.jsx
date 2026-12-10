import React from 'react'
import { Navigate } from 'react-router-dom'
import { useRole } from '../context/RoleContext'
import { ROLE } from '../utils/contracts'

export default function RoleGate({ allowedRoles, children }) {
  const { role, roleLoading } = useRole()
  if (roleLoading) return <div className="flex justify-center py-20 text-gray-400">Loading…</div>
  if (role === ROLE.NONE || !allowedRoles.includes(role)) {
    return <Navigate to="/dashboard" replace />
  }
  return children
}
