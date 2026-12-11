import React from 'react'
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { WalletProvider } from './context/WalletContext'
import { RoleProvider } from './context/RoleContext'
import { AuthProvider } from './context/AuthContext'
import { ROLE } from './utils/contracts'
import RoleGate from './components/RoleGate'

import Landing from './pages/Landing'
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

// Routes follow the permission matrix in the architecture. After connecting MetaMask the
// user lands on /login and signs in with their DID; every gated page needs that session.
// A wallet with no DID yet may open Identity without one, to register it (F13), and a
// wallet with no role (NONE) can open Dashboard, Profile and Identity. /verify needs no
// wallet at all.
export default function App() {
  return (
    <WalletProvider>
      <RoleProvider>
        <AuthProvider>
          <BrowserRouter>
            <Routes>
              <Route path="/" element={<Landing />} />
              <Route path="/login" element={<Login />} />
              <Route path="/verify" element={<Verify />} />
              <Route path="/verify/vc" element={<Verify mode="vc" />} />
              <Route path="/verify/vc/:hash" element={<Verify mode="vc" />} />
              <Route path="/verify/:tokenId" element={<Verify />} />
              <Route path="/dashboard" element={<RoleGate allowedRoles={[...ANY_ROLE, ROLE.NONE]}><Dashboard /></RoleGate>} />
              <Route path="/profile" element={<RoleGate allowedRoles={[...ANY_ROLE, ROLE.NONE]}><Profile /></RoleGate>} />
              <Route path="/identity" element={
                <RoleGate allowedRoles={[...ANY_ROLE, ROLE.NONE]} allowWithoutDID><Identity /></RoleGate>
              } />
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
