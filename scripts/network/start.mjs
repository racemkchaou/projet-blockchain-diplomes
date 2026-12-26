// Usage : node scripts/network/start.mjs <pow|poa>
import { getNet } from "./config.mjs";
import { startNode, mesh, waitPeers, heads } from "./control.mjs";
const net = getNet(process.argv[2]);
for (const n of net.nodes) { await startNode(net, n); console.log(`${n.label.padEnd(13)} RPC ${n.rpc}  P2P ${n.p2p}${n.produces ? "  (produit des blocs)" : ""}`); }
await mesh(net);
for (const n of net.nodes) await waitPeers(n, net.nodes.length - 1);
console.table(await heads(net));
