#!/usr/bin/env node
// Helper for start-local.bat / stop-local.bat (and usable from any OS).
// Only Node built-ins, so it works before `npm install`.
//
//   node scripts/local-launcher.js status <hardhat|backend|frontend>
//       exit 0 = BlockID's service answers (frontend: prints its port)
//       exit 1 = nothing listens on the port
//       exit 2 = the port is taken by some other program
//   node scripts/local-launcher.js wait <hardhat|backend|frontend> [seconds]
//       waits until the service answers; exit 0 (frontend: prints its port) or 1 on timeout
//   node scripts/local-launcher.js deployed
//       exit 0 if the contracts in frontend/src/abis/addresses.json exist on the local chain
//   node scripts/local-launcher.js stop
//       stops BlockID's node processes listening on 8545, 4000 and 3000-3010 (Windows only;
//       only node.exe processes whose command line points into this project)

const fs = require("fs");
const http = require("http");
const net = require("net");
const path = require("path");
const { execFileSync } = require("child_process");

const ROOT = path.resolve(__dirname, "..");
const HOSTS = ["127.0.0.1", "::1"];
const FRONTEND_PORTS = Array.from({ length: 11 }, (_, i) => 3000 + i); // Vite moves to 3001, 3002... when busy
const PORTS = { hardhat: 8545, backend: 4000 };

function portOpen(port, host) {
  return new Promise((resolve) => {
    const socket = net.connect({ port, host });
    const done = (open) => { socket.destroy(); resolve(open); };
    socket.setTimeout(1000, () => done(false));
    socket.once("connect", () => done(true));
    socket.once("error", () => done(false));
  });
}

async function anyHostOpen(port) {
  for (const host of HOSTS) if (await portOpen(port, host)) return host;
  return null;
}

function request(host, port, { method = "GET", path: urlPath = "/", body } = {}) {
  return new Promise((resolve) => {
    const req = http.request(
      { host, port, method, path: urlPath, timeout: 3000, headers: body ? { "content-type": "application/json" } : {} },
      (res) => {
        let data = "";
        res.setEncoding("utf8");
        res.on("data", (c) => { if (data.length < 200000) data += c; });
        res.on("end", () => resolve({ status: res.statusCode, body: data }));
      }
    );
    req.on("timeout", () => req.destroy());
    req.on("error", () => resolve(null));
    if (body) req.write(body);
    req.end();
  });
}

async function rpc(method, params = []) {
  const host = await anyHostOpen(PORTS.hardhat);
  if (!host) return null;
  const res = await request(host, PORTS.hardhat, {
    method: "POST",
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  try { return JSON.parse(res.body).result; } catch { return null; }
}

// Returns { state: "ours" | "free" | "other", port }
async function status(service) {
  if (service === "hardhat") {
    if (!(await anyHostOpen(PORTS.hardhat))) return { state: "free", port: PORTS.hardhat };
    const chainId = await rpc("eth_chainId");
    return { state: chainId === "0x7a69" ? "ours" : "other", port: PORTS.hardhat };
  }
  if (service === "backend") {
    const host = await anyHostOpen(PORTS.backend);
    if (!host) return { state: "free", port: PORTS.backend };
    const res = await request(host, PORTS.backend, { path: "/api/health" });
    let ok = false;
    try { ok = res && res.status === 200 && JSON.parse(res.body).ok === true; } catch {}
    return { state: ok ? "ours" : "other", port: PORTS.backend };
  }
  if (service === "frontend") {
    let firstBusy = null;
    for (const port of FRONTEND_PORTS) {
      const host = await anyHostOpen(port);
      if (!host) continue;
      const res = await request(host, port, { path: "/" });
      if (res && res.status === 200 && res.body.includes("<title>BlockID")) return { state: "ours", port };
      if (port === 3000) firstBusy = port;
    }
    return { state: firstBusy ? "other" : "free", port: firstBusy || 3000 };
  }
  throw new Error(`unknown service: ${service}`);
}

async function deployed() {
  const file = path.join(ROOT, "frontend", "src", "abis", "addresses.json");
  if (!fs.existsSync(file)) return false;
  let addresses;
  try { addresses = JSON.parse(fs.readFileSync(file, "utf8")); } catch { return false; }
  if (!addresses.PlatformCore) return false;
  const code = await rpc("eth_getCode", [addresses.PlatformCore, "latest"]);
  return typeof code === "string" && code !== "0x";
}

function stopWindows() {
  if (process.platform !== "win32") {
    console.log("stop only runs on Windows; close the BlockID terminals instead.");
    return;
  }
  // Which PIDs listen on our ports? PowerShell's Get-NetTCPConnection is locale-independent.
  const ports = [PORTS.hardhat, PORTS.backend, ...FRONTEND_PORTS].join(",");
  const ps = (cmd) => execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", cmd], { encoding: "utf8" });
  let rows = [];
  try {
    const out = ps(
      `Get-NetTCPConnection -State Listen -LocalPort ${ports} -ErrorAction SilentlyContinue | ` +
      `ForEach-Object { $p = Get-CimInstance Win32_Process -Filter "ProcessId=$($_.OwningProcess)"; ` +
      `if ($p) { [pscustomobject]@{ port = $_.LocalPort; pid = $p.ProcessId; name = $p.Name; cmd = $p.CommandLine } } } | ` +
      `ConvertTo-Json -Compress`
    ).trim();
    if (out) rows = [].concat(JSON.parse(out));
  } catch (e) {
    console.log("Could not list listening ports:", e.message);
    return;
  }
  const root = ROOT.toLowerCase();
  const seen = new Set();
  for (const r of rows) {
    if (seen.has(r.pid)) continue;
    seen.add(r.pid);
    const cmd = String(r.cmd || "").toLowerCase();
    const ours =
      String(r.name).toLowerCase() === "node.exe" &&
      (cmd.includes(root) || /backend[\\/]src[\\/]server\.js/.test(cmd));
    if (!ours) {
      console.log(`  port ${r.port}: left alone (${r.name} is not part of this project)`);
      continue;
    }
    try {
      process.kill(r.pid);
      console.log(`  port ${r.port}: stopped ${r.name} (pid ${r.pid})`);
    } catch (e) {
      console.log(`  port ${r.port}: could not stop pid ${r.pid}: ${e.message}`);
    }
  }
}

async function main() {
  const [cmd, arg, secs] = process.argv.slice(2);
  if (cmd === "status") {
    const s = await status(arg);
    if (s.state === "ours" && arg === "frontend") console.log(s.port);
    process.exit(s.state === "ours" ? 0 : s.state === "free" ? 1 : 2);
  }
  if (cmd === "wait") {
    const deadline = Date.now() + Number(secs || 60) * 1000;
    while (Date.now() < deadline) {
      const s = await status(arg);
      if (s.state === "ours") {
        if (arg === "frontend") console.log(s.port);
        process.exit(0);
      }
      await new Promise((r) => setTimeout(r, 1000));
    }
    process.exit(1);
  }
  if (cmd === "deployed") process.exit((await deployed()) ? 0 : 1);
  if (cmd === "stop") { stopWindows(); process.exit(0); }
  console.error("usage: node scripts/local-launcher.js status|wait <hardhat|backend|frontend> [seconds] | deployed | stop");
  process.exit(64);
}

main().catch((e) => { console.error(e.message); process.exit(70); });
