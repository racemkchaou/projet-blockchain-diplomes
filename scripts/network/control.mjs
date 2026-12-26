// Pilotage des noeuds : IPC, démarrage, arrêt, liaison et partition.
import net from "node:net";
import fs from "node:fs";
import path from "node:path";
import { spawn, spawnSync, execFileSync } from "node:child_process";
import { GETH, DATA } from "./config.mjs";

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Appel JSON-RPC par IPC : admin/clique/txpool ne sont jamais exposés en HTTP. */
export async function ipc(node, method, params = [], timeout = 8000) {
  // Sous Windows, le canal nommé est brièvement absent entre deux connexions (ENOENT/EBUSY).
  // Rien n'a encore été envoyé : réessayer est sans danger.
  for (let i = 0; ; i++) {
    try { return await ipcOnce(node, method, params, timeout); }
    catch (e) { if (i >= 5 || !["ENOENT", "EBUSY", "ECONNREFUSED"].includes(e.code)) throw e; await sleep(40); }
  }
}
function ipcOnce(node, method, params, timeout) {
  return new Promise((resolve, reject) => {
    const s = net.connect(node.ipc);
    let buf = "";
    const done = (fn, v) => { clearTimeout(t); s.destroy(); fn(v); };
    const t = setTimeout(() => done(reject, new Error(`IPC ${node.name} ${method} : délai dépassé`)), timeout);
    s.on("connect", () => s.write(JSON.stringify({ jsonrpc: "2.0", id: 1, method, params })));
    s.on("data", (d) => {
      buf += d;
      let m; try { m = JSON.parse(buf); } catch { return; }
      m.error ? done(reject, new Error(`${method} : ${m.error.message}`)) : done(resolve, m.result);
    });
    s.on("error", (e) => done(reject, e));
  });
}

export function alivePid(node) {
  if (!fs.existsSync(node.pidFile)) return null;
  const pid = Number(fs.readFileSync(node.pidFile, "utf8"));
  try {
    process.kill(pid, 0);
    if (process.platform === "win32") {
      const out = execFileSync("tasklist", ["/FI", `PID eq ${pid}`, "/FO", "CSV", "/NH"], { encoding: "utf8" });
      if (!/geth/i.test(out)) return null; // PID réutilisé par un autre programme
    }
    return pid;
  } catch { return null; }
}

export function gethArgs(netw, node) {
  const a = [
    "--identity", node.name, "--networkid", String(netw.chainId), "--datadir", node.datadir,
    "--nodiscover", "--nodekey", path.join(node.datadir, "nodekey"), "--port", String(node.p2p), "--nat", "none",
    "--netrestrict", "127.0.0.0/8", "--syncmode", "full", "--gcmode", "archive", "--cache", "64", "--maxpeers", "5",
    "--http", "--http.addr", "127.0.0.1", "--http.port", String(node.http), "--http.api", "eth,net,web3",
    "--http.corsdomain", "http://localhost:3002,http://127.0.0.1:3002",
    "--authrpc.port", String(node.http + 500), "--ipcpath", node.ipc, "--log.file", node.log, "--verbosity", "3",
  ];
  if (netw.id === "pow") a.push("--ethash.dagdir", path.join(DATA, "ethash"), "--ethash.dagsinmem", "1", "--ethash.cachesinmem", "1");
  if (node.produces) {
    a.push("--mine", "--miner.etherbase", node.coinbase, "--miner.gasprice", "1");
    // Clique exige un compte de scellement déverrouillé. Il n'a AUCUN rôle dans le contrat.
    if (netw.id === "poa") a.push("--unlock", node.coinbase, "--password", path.join(DATA, "password.sec"), "--allow-insecure-unlock");
    else a.push("--miner.threads", "1");
  }
  return a;
}

const psQuote = (s) => `'${String(s).replace(/'/g, "''")}'`;

export async function startNode(netw, node, { mine = true } = {}) {
  if (alivePid(node)) return;
  let args = gethArgs(netw, node);
  if (!mine) args = args.filter((x) => x !== "--mine");
  let pid;
  if (process.platform === "win32") {
    // Console cachée propre à chaque noeud : permet un vrai Ctrl+C à l'arrêt.
    const line = args.map((x) => (/[\s,]/.test(x) ? `"${x}"` : x)).join(" ");
    pid = Number(execFileSync("powershell", ["-NoProfile", "-Command",
      `(Start-Process -FilePath ${psQuote(GETH)} -ArgumentList ${psQuote(line)} -WindowStyle Hidden -PassThru).Id`], { encoding: "utf8" }));
  } else {
    const c = spawn(GETH, args, { detached: true, stdio: "ignore" });
    c.unref();
    pid = c.pid;
  }
  fs.writeFileSync(node.pidFile, String(pid));
  for (let i = 0; i < 80; i++) {
    try { await ipc(node, "eth_chainId"); return; } catch { await sleep(500); }
    if (i % 6 === 5 && !alivePid(node)) break;
  }
  throw new Error(`${node.name} n'a pas démarré, voir ${node.log}`);
}

/** Arrêt propre (Ctrl+C) ou brutal (crash=true, simule une panne). */
export async function stopNode(node, { crash = false } = {}) {
  const pid = alivePid(node);
  if (!pid) return;
  if (crash) process.kill(pid, "SIGKILL");
  else if (process.platform === "win32") {
    // Ctrl+Break envoyé à la console cachée du noeud ; Go le traite comme SIGINT.
    // (Ctrl+C peut être ignoré par héritage selon le terminal de lancement.)
    const code = "$s='[DllImport(\"kernel32.dll\")]public static extern bool AttachConsole(uint p);[DllImport(\"kernel32.dll\")]public static extern bool FreeConsole();[DllImport(\"kernel32.dll\")]public static extern bool GenerateConsoleCtrlEvent(uint e,uint g);';"
      + `$k=Add-Type -MemberDefinition $s -Name K -Namespace W -PassThru;[void]$k::FreeConsole();if(-not $k::AttachConsole(${pid})){exit 3};[void]$k::GenerateConsoleCtrlEvent(1,0);Start-Sleep 1`;
    const enc = Buffer.from(code, "utf16le").toString("base64");
    const r = spawnSync("powershell", ["-NoProfile", "-EncodedCommand", enc], { stdio: "ignore" });
    if (r.status === 3) throw new Error(`Console de ${node.name} inaccessible`); // sinon le Ctrl+Break termine aussi l'assistant
  } else process.kill(pid, "SIGINT");
  for (let i = 0; i < 60; i++) { if (!alivePid(node)) { fs.rmSync(node.pidFile, { force: true }); return; } await sleep(500); }
  throw new Error(`${node.name} (pid ${pid}) ne s'arrête pas`);
}

export async function link(a, b) {
  await ipc(a, "admin_addPeer", [b.enode]);
  await ipc(b, "admin_addPeer", [a.enode]);
}
export async function unlink(a, b) {
  await ipc(a, "admin_removePeer", [b.enode]);
  await ipc(b, "admin_removePeer", [a.enode]);
}
/**
 * Sépare deux groupes et ne rend la main qu'après 4 s sans aucun lien entre eux.
 * Un seul passage ne suffit pas : B peut recomposer vers A entre les deux removePeer.
 */
export async function partition(groupA, groupB) {
  for (let stable = 0, i = 0; stable < 8; i++) {
    if (i > 80) throw new Error("Partition impossible à établir");
    if (await connected(groupA, groupB)) {
      stable = 0;
      for (const a of groupA) for (const b of groupB) await unlink(a, b);
    } else stable++;
    await sleep(500);
  }
}
/** Vrai s'il reste au moins un lien P2P entre les deux groupes. */
export async function connected(groupA, groupB) {
  for (const [x, y] of [[groupA, groupB], [groupB, groupA]])
    for (const a of x) for (const p of await ipc(a, "admin_peers")) if (y.some((b) => p.enode.slice(8, 136) === b.enode.slice(8, 136))) return true;
  return false;
}
/** Relie tous les noeuds actifs (maillage complet). */
export async function mesh(netw) {
  const up = netw.nodes.filter(alivePid);
  for (let i = 0; i < up.length; i++) for (let j = i + 1; j < up.length; j++) await link(up[i], up[j]);
}
export async function waitPeers(node, n, timeout = 60000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    if (Number(await ipc(node, "net_peerCount")) === n) return Date.now() - t0;
    await sleep(250);
  }
  throw new Error(`${node.name} : ${n} pair(s) attendu(s) après ${timeout} ms`);
}

export async function head(node, tag = "latest") {
  try {
    const b = await ipc(node, "eth_getBlockByNumber", [tag, false], 5000);
    if (!b) return { node: node.name, up: true, number: null };
    const pool = await ipc(node, "txpool_status");
    return { node: node.name, up: true, number: Number(b.number), hash: b.hash, td: BigInt(b.totalDifficulty).toString(),
      peers: Number(await ipc(node, "net_peerCount")), pending: Number(pool.pending), queued: Number(pool.queued) };
  } catch { return { node: node.name, up: false }; }
}
export const heads = (netw) => Promise.all(netw.nodes.map((n) => head(n)));

/** Attend que tous les noeuds en marche partagent la même tête. Un noeud muet n'est jamais ignoré. */
export async function waitSync(netw, timeout = 90000) {
  const t0 = Date.now();
  const running = new Set(netw.nodes.filter(alivePid).map((n) => n.name));
  while (Date.now() - t0 < timeout) {
    const h = (await heads(netw)).filter((x) => running.has(x.node));
    if (h.length && h.every((x) => x.hash && x.hash === h[0].hash)) return { ms: Date.now() - t0, head: h[0] };
    await sleep(200);
  }
  throw new Error("Synchronisation non atteinte");
}
