// Tests de résilience. Usage : node scripts/experiments/resilience.mjs <pow|poa> [T1 T2 T3 T4 T5]
import { getNet } from "../network/config.mjs";
import * as c from "../network/control.mjs";
import { provider, registry, signer } from "../../lib/registry.mjs";
import { conditions, randomHash, save, sleep } from "./common.mjs";

const net = getNet(process.argv[2]);
const only = process.argv.slice(3);
const [U, M, V] = net.nodes;
const STATUS = ["Inconnu", "Valide", "Révoqué"];
const report = [];
let cur, t0;

const short = (h) => h && `${h.slice(0, 10)}…${h.slice(-6)}`;
function log(msg, data) {
  const t = ((Date.now() - t0) / 1000).toFixed(1);
  cur.events.push({ t: Number(t), msg, ...(data ? { data } : {}) });
  console.log(`  [+${t.padStart(6)} s] ${msg}`);
}
async function snap(label) {
  const h = await c.heads(net);
  log(`${label} : ` + h.map((x) => (x.up ? `${x.node} #${x.number} ${short(x.hash)} (pairs ${x.peers}, attente ${x.pending})` : `${x.node} ARRÊTÉ`)).join(" | "), h);
  return h;
}
const num = async (n) => Number(await c.ipc(n, "eth_blockNumber"));
async function waitBlocks(node, k, timeout = 180000) {
  const target = (await num(node)) + k, end = Date.now() + timeout;
  while ((await num(node)) < target) { if (Date.now() > end) throw new Error("Production de blocs trop lente"); await sleep(200); }
}
const statusOn = async (node, h) => STATUS[Number((await registry(net, provider(net, node)).verifyCertificate(h)).status)];
const issueOn = async (node, h) => (await registry(net, signer(net, node, "issuer")).issueCertificate(h, { gasLimit: 120000 })).hash;
const receipt = (node, h) => c.ipc(node, "eth_getTransactionReceipt", [h]);
async function waitReceipt(node, h, timeout = 120000) {
  const end = Date.now() + timeout; let r;
  while (!(r = await receipt(node, h))) { if (Date.now() > end) return null; await sleep(200); }
  return r;
}
async function resync(label) {
  const s = Date.now();
  await c.waitSync(net, 150000);
  log(`${label} : têtes identiques après ${((Date.now() - s) / 1000).toFixed(1)} s`);
  return (Date.now() - s) / 1000;
}
async function test(id, title, commands, fn) {
  if (only.length && !only.includes(id)) return;
  cur = { id, title, commands, events: [], result: {} }; t0 = Date.now();
  console.log(`\n${id} - ${title}`);
  await c.waitSync(net);
  await snap("État initial");
  await fn(cur.result);
  await snap("État final");
  report.push(cur);
  save(`resilience-${net.id}-${id}.json`, { conditions: conditions(net), ...cur });
}

for (const [id, crash] of [["T1", false], ["T2", true]])
  await test(id, crash ? "Panne brutale du Vérificateur, puis redémarrage" : "Arrêt propre du Vérificateur, puis redémarrage",
    [crash ? "kill -9 <pid geth verificateur>" : "Ctrl+C sur geth (verificateur)", "geth … (même datadir)", "admin.addPeer(enode U) ; admin.addPeer(enode M)"], async (res) => {
      const before = await num(V);
      await c.stopNode(V, { crash });
      log("Vérificateur arrêté");
      const h = randomHash();
      const tx = await issueOn(U, h);
      const r = await waitReceipt(U, tx);
      log(`Diplôme ${short(h)} émis pendant l'arrêt, bloc #${Number(r.blockNumber)}`);
      await waitBlocks(U, 4);
      await snap("Pendant l'arrêt");
      await c.startNode(net, V);
      const local = await num(V);
      log(`Vérificateur redémarré, tête locale #${local} (avant arrêt #${before})`);
      await c.mesh(net);
      res.resyncSeconds = await resync("Resynchronisation");
      res.headBefore = before; res.headAfterRestart = local;
      res.status = await statusOn(V, h);
      log(`Diplôme émis pendant l'arrêt, lu sur le Vérificateur : ${res.status}`);
    });

await test("T3", "Déconnexion temporaire du Vérificateur (processus actif)",
  ["admin.removePeer(enode) sur les deux extrémités", "admin.addPeer(enode)"], async (res) => {
    await c.partition([V], [U, M]);
    log("Vérificateur isolé");
    const h = randomHash();
    await waitReceipt(U, await issueOn(U, h));
    await waitBlocks(U, 3);
    await snap("Pendant la déconnexion");
    res.statusIsolated = await statusOn(V, h);
    log(`Diplôme émis pendant la coupure, lu sur le Vérificateur isolé : ${res.statusIsolated} (réponse périmée)`);
    await c.link(V, U); await c.link(V, M);
    res.resyncSeconds = await resync("Reconnexion");
    res.statusAfter = await statusOn(V, h);
    log(`Même diplôme après reconnexion : ${res.statusAfter}`);
  });

await test("T4", "Partition {Université} | {Ministère, Vérificateur}, puis reconnexion",
  ["admin.removePeer entre U et M, U et V", "émission de H1 côté U et H2 côté M avec le même nonce", "admin.addPeer"], async (res) => {
    const fork = await num(U);
    await c.partition([U], [M, V]);
    log("Partition établie");
    const h1 = randomHash(), h2 = randomHash();
    const tx1 = await issueOn(U, h1), tx2 = await issueOn(M, h2);
    log(`Transactions concurrentes (même compte, même nonce) : H1 côté Université, H2 côté Ministère`);
    await sleep(45000);
    if (await c.connected([U], [M, V])) throw new Error("La partition n'a pas tenu : essai invalide");
    const h = await snap("Partition après 45 s");
    const r1 = await receipt(U, tx1), r2 = await receipt(M, tx2);
    res.minedIsolated = { H1: r1 && Number(r1.blockNumber), H2: r2 && Number(r2.blockNumber) };
    res.verifierDuring = { H1: await statusOn(V, h1), H2: await statusOn(V, h2) };
    res.universityDuring = { H1: await statusOn(U, h1), H2: await statusOn(U, h2) };
    log(`H1 : ${r1 ? `minée côté U, bloc #${Number(r1.blockNumber)}` : "non incluse côté U"} ; H2 : ${r2 ? `minée côté M, bloc #${Number(r2.blockNumber)}` : "non incluse côté M"}`);
    log(`Lecture U : H1 ${res.universityDuring.H1}, H2 ${res.universityDuring.H2} ; lecture V : H1 ${res.verifierDuring.H1}, H2 ${res.verifierDuring.H2}`);
    const chains = {};
    for (const n of [U, M]) {
      chains[n.name] = [];
      for (let i = Math.max(1, fork - 1); i <= (await num(n)); i++) chains[n.name].push([i, (await c.ipc(n, "eth_getBlockByNumber", ["0x" + i.toString(16), false])).hash]);
    }
    await c.link(U, M); await c.link(U, V);
    log(`Reconnexion ; difficulté totale U ${h[0].td}, M ${h[1].td}`);
    res.resyncSeconds = await resync("Convergence");
    await waitBlocks(U, 1);
    res.reorg = {};
    for (const n of [U, M]) {
      const dropped = [];
      for (const [i, hash] of chains[n.name]) if ((await c.ipc(n, "eth_getBlockByNumber", ["0x" + i.toString(16), false]))?.hash !== hash) dropped.push([i, hash]);
      res.reorg[n.name] = { droppedBlocks: dropped.length, blocks: dropped };
      log(`${n.label} : ${dropped.length} bloc(s) abandonné(s)${dropped.length ? ` (#${dropped[0][0]} à #${dropped.at(-1)[0]})` : ""}`);
    }
    res.final = { H1: await statusOn(V, h1), H2: await statusOn(V, h2) };
    log(`Après convergence : H1 ${res.final.H1}, H2 ${res.final.H2}`);
    res.chains = chains;
  });

await test("T5", net.id === "poa" ? "Arrêt d'un signataire Clique, puis d'un second" : "Arrêt d'un mineur sur deux",
  ["Ctrl+C sur geth (ministere)", ...(net.id === "poa" ? ["Ctrl+C sur geth (verificateur)"] : []), "redémarrage puis admin.addPeer"], async (res) => {
    const rate = async (label) => {
      const a = await num(U), s = Date.now();
      await sleep(40000);
      const n = (await num(U)) - a, dt = (Date.now() - s) / 1000;
      log(`${label} : ${n} bloc(s) en ${dt.toFixed(0)} s`);
      return { blocks: n, seconds: +dt.toFixed(1) };
    };
    res.all = await rate("Tous les producteurs actifs");
    await c.stopNode(M);
    log("Ministère arrêté");
    res.oneStopped = await rate("Un producteur arrêté");
    await snap("Un producteur arrêté");
    if (net.id === "poa") {
      await c.stopNode(V);
      log("Vérificateur arrêté : 1 signataire sur 3");
      const h = randomHash(), tx = await issueOn(U, h);
      res.twoStopped = await rate("Deux signataires arrêtés");
      await snap("Deux signataires arrêtés");
      res.txPending = !(await receipt(U, tx));
      log(`Transaction soumise : ${res.txPending ? "toujours en attente" : "incluse"}`);
      await c.startNode(net, V); await c.startNode(net, M); await c.mesh(net);
      const r = await waitReceipt(U, tx);
      res.txRecovered = !!r;
      log(`Signataires redémarrés : transaction ${r ? `incluse au bloc #${Number(r.blockNumber)}` : "NON incluse"}`);
    } else { await c.startNode(net, M); await c.mesh(net); }
    res.resyncSeconds = await resync("Reprise");
  });
process.exit(0);
