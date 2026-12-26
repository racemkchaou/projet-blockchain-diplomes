// Preuves de synchronisation : admin.peers, eth.blockNumber et hash du même bloc sur chaque noeud.
// Usage : node scripts/network/status.mjs <pow|poa>
import { getNet } from "./config.mjs";
import { ipc, heads } from "./control.mjs";
const net = getNet(process.argv[2]);
const hs = await heads(net);
const common = Math.min(...hs.filter((h) => h.up).map((h) => h.number));
console.log(`Réseau ${net.id} (chainId ${net.chainId}) - ${new Date().toISOString()}`);
for (const n of net.nodes) {
  console.log(`\n--- ${n.label} (${n.rpc})`);
  try {
    const peers = await ipc(n, "admin_peers");
    console.log("> admin.peers");
    for (const p of peers) console.log(`  ${p.name}\n    id ${p.id}\n    ${p.network.localAddress} -> ${p.network.remoteAddress}  statique=${p.network.static}`);
    console.log(`> eth.blockNumber\n  ${Number(await ipc(n, "eth_blockNumber"))}`);
    const b = await ipc(n, "eth_getBlockByNumber", ["0x" + common.toString(16), false]);
    console.log(`> eth.getBlock(${common}).hash\n  ${b.hash}`);
    if (net.id === "poa") console.log(`> clique.getSigners()\n  ${(await ipc(n, "clique_getSigners")).join("\n  ")}`);
  } catch (e) { console.log(`  indisponible : ${e.message}`); }
}
