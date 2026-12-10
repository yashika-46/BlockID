# BlockID - one-click local launcher
# Right-click this file -> "Run with PowerShell".
# Keeps Hardhat, the backend and Vite in their own windows so they survive editor/agent restarts.

$root = $PSScriptRoot
$frontend = Join-Path $root 'frontend'
$addressFile = Join-Path $root 'frontend\src\abis\addresses.json'

function Test-Port([int]$port) {
    $client = New-Object System.Net.Sockets.TcpClient
    try {
        $client.Connect('127.0.0.1', $port)
        return $true
    } catch {
        return $false
    } finally {
        $client.Close()
    }
}

function Wait-Port([int]$port, [int]$attempts = 60) {
    for ($i = 0; $i -lt $attempts; $i++) {
        if (Test-Port $port) { return $true }
        Start-Sleep -Milliseconds 500
    }
    return $false
}

if (-not (Test-Port 8545)) {
    Write-Host 'Starting Hardhat node in a new window...'
    Start-Process powershell.exe -ArgumentList '-NoExit', '-Command', 'npx hardhat node' -WorkingDirectory $root
    if (-not (Wait-Port 8545)) { Write-Error 'Hardhat node failed to start'; exit 1 }
} else {
    Write-Host 'Hardhat node is already running.'
}

# Check whether the contracts in addresses.json actually exist on this chain.
$needsDeploy = $true
if (Test-Path $addressFile) {
    $addresses = Get-Content $addressFile -Raw | ConvertFrom-Json
    $bodyObj = @{
        jsonrpc = '2.0'
        method  = 'eth_getCode'
        params  = @($addresses.PlatformCore, 'latest')
        id      = 1
    } | ConvertTo-Json -Compress
    try {
        $response = Invoke-RestMethod -Uri 'http://127.0.0.1:8545' -Method Post -Body $bodyObj -ContentType 'application/json' -TimeoutSec 5
        if ($response.result -and $response.result -ne '0x') { $needsDeploy = $false }
    } catch {}
}

if ($needsDeploy) {
    Write-Host 'Deploying and seeding contracts...'
    Push-Location $root
    npx hardhat run scripts/deploy.js --network localhost
    npx hardhat run scripts/seed.js --network localhost
    Pop-Location
} else {
    Write-Host 'Contracts already deployed - skipping deploy/seed.'
}

if (-not (Test-Port 4000)) {
    Write-Host 'Starting backend in a new window...'
    Start-Process powershell.exe -ArgumentList '-NoExit', '-Command', 'npm run backend' -WorkingDirectory $root
    if (-not (Wait-Port 4000)) { Write-Warning 'Backend did not start: sign-in, vault and credentials will not work' }
} else {
    Write-Host 'Backend is already running.'
}

if (-not (Test-Port 3000)) {
    Write-Host 'Starting frontend in a new window...'
    Start-Process powershell.exe -ArgumentList '-NoExit', '-Command', 'npm run dev' -WorkingDirectory $frontend
    [void](Wait-Port 3000)
} else {
    Write-Host 'Frontend is already running.'
}

Write-Host ''
Write-Host 'BlockID is ready:'
Write-Host '  RPC      : http://127.0.0.1:8545  (chain ID 31337)'
Write-Host '  Backend  : http://127.0.0.1:4000'
Write-Host '  Frontend : http://localhost:3000'
Write-Host ''
Write-Host 'In Edge: MetaMask -> Hardhat Local -> Account #0 (Admin) -> Connect.'
Write-Host 'If the role shows NONE, press Ctrl+Shift+R and reselect Hardhat Local.'
