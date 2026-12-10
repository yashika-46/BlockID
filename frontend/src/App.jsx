import React from 'react'
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { WalletProvider } from './context/WalletContext'
import { RoleProvider } from './context/RoleContext'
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

export default function App() {
  return (
    <WalletProvider>
      <RoleProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/" element={<Landing />} />
            <Route path="/dashboard" element={<Dashboard />} />
            <Route path="/profile" element={<Profile />} />
            <Route path="/identity" element={
              <RoleGate allowedRoles={[ROLE.ADMIN, ROLE.MANAGER, ROLE.AUDITOR, ROLE.USER]}><Identity /></RoleGate>
            } />
            <Route path="/assets" element={
              <RoleGate allowedRoles={[ROLE.ADMIN, ROLE.MANAGER]}><Assets /></RoleGate>
            } />
            <Route path="/my-assets" element={
              <RoleGate allowedRoles={[ROLE.USER, ROLE.AUDITOR, ROLE.MANAGER]}><MyAssets /></RoleGate>
            } />
            <Route path="/access-control" element={
              <RoleGate allowedRoles={[ROLE.ADMIN, ROLE.MANAGER]}><AccessControl /></RoleGate>
            } />
            <Route path="/audit" element={
              <RoleGate allowedRoles={[ROLE.ADMIN, ROLE.AUDITOR]}><Audit /></RoleGate>
            } />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </BrowserRouter>
      </RoleProvider>
    </WalletProvider>
  )
}
