import React from 'react'
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { WalletProvider } from './context/WalletContext'
import { RoleProvider } from './context/RoleContext'
import { AuthProvider } from './context/AuthContext'
import { ROLE } from './utils/contracts'
import RoleGate from './components/RoleGate'

import Dashboard from './pages/Dashboard'
import Identity from './pages/Identity'
import Assets from './pages/Assets'
import MyAssets from './pages/MyAssets'
import AccessControl from './pages/AccessControl'
import Audit from './pages/Audit'
import Profile from './pages/Profile'
import Vault from './pages/Vault'
import Verify from './pages/Verify'
import Credentials from './pages/Credentials'
import Login from './pages/Login'

const ANY_ROLE = [ROLE.ADMIN, ROLE.MANAGER, ROLE.AUDITOR, ROLE.USER]

// Routes follow the permission matrix in the architecture. The first screen (/) is the
// role-first login page: pick a role, pick the account for it in MetaMask, sign in with its
// DID. Every other page needs that session, except the public /verify pages, which need no
// wallet at all. A new user registers a DID on the login page itself (F13); a signed-in
// wallet with no role (NONE) can open Dashboard, Profile and Identity.
export default function App() {
  return (
    <WalletProvider>
      <RoleProvider>
        <AuthProvider>
          <BrowserRouter>
            <Routes>
              <Route path="/" element={<Login />} />
              <Route path="/login" element={<Navigate to="/" replace />} />
              <Route path="/verify" element={<Verify />} />
              <Route path="/verify/vc" element={<Verify mode="vc" />} />
              <Route path="/verify/vc/:hash" element={<Verify mode="vc" />} />
              <Route path="/verify/:tokenId" element={<Verify />} />
              <Route path="/dashboard" element={<RoleGate allowedRoles={[...ANY_ROLE, ROLE.NONE]}><Dashboard /></RoleGate>} />
              <Route path="/profile" element={<RoleGate allowedRoles={[...ANY_ROLE, ROLE.NONE]}><Profile /></RoleGate>} />
              <Route path="/identity" element={<RoleGate allowedRoles={[...ANY_ROLE, ROLE.NONE]}><Identity /></RoleGate>} />
              <Route path="/assets" element={
                <RoleGate allowedRoles={[ROLE.ADMIN, ROLE.MANAGER]}><Assets /></RoleGate>
              } />
              <Route path="/my-assets" element={
                <RoleGate allowedRoles={ANY_ROLE}><MyAssets /></RoleGate>
              } />
              <Route path="/access-control" element={
                <RoleGate allowedRoles={[ROLE.ADMIN, ROLE.MANAGER]}><AccessControl /></RoleGate>
              } />
              <Route path="/credentials" element={
                <RoleGate allowedRoles={ANY_ROLE}><Credentials /></RoleGate>
              } />
              <Route path="/audit" element={
                <RoleGate allowedRoles={[ROLE.ADMIN, ROLE.AUDITOR]}><Audit /></RoleGate>
              } />
              <Route path="/vault" element={
                <RoleGate allowedRoles={[ROLE.ADMIN, ROLE.MANAGER, ROLE.USER]}><Vault /></RoleGate>
              } />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </BrowserRouter>
        </AuthProvider>
      </RoleProvider>
    </WalletProvider>
  )
}
