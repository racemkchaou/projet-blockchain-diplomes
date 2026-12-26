// Temps de bloc, délai de confirmation, CPU. Usage : node scripts/experiments/consensus.mjs <pow|poa> [intervalles] [transactions]
import { getNet } from "../network/config.mjs";
import { heads, ipc } from "../network/control.mjs";
import { provider, registry, signer } from "../../lib/registry.mjs";
import { conditions, cpuSampler, randomHash, save, sleep, stats } from "./common.mjs";

const net = getNet(process.argv[2]);
const WANT_BLOCKS = Number(process.argv[3] || (net.id === "pow" ? 40 : 20));
const WANT_TX = Number(process.argv[4] || 15);
const [university, , verifier] = net.nodes;
const vp = provider(net, verifier);
const reg = registry(net, signer(net, university, "issuer"));

const start = await vp.getBlockNumber();
const stopCpu = cpuSampler(net);
const arrivals = [];
let watching = true;
const watcher = (async () => { // horodatage d'arrivée sur le noeud Vérificateur (résolution ~50 ms)
  let last = start;
  while (watching) {
    const n = Number(await ipc(verifier, "eth_blockNumber"));
    if (n > last) { arrivals.push({ n, t: performance.now() }); last = n; }
    await sleep(50);
  }
})();

const txs = [];
for (let i = 0; i < WANT_TX; i++) {
  await sleep(Math.random() * 5000); // évite de se caler juste après un bloc
  const t0 = performance.now();
  const tx = await reg.issueCertificate(randomHash());
  let r;
  while (!(r = await vp.getTransactionReceipt(tx.hash))) await sleep(50);
  txs.push({ hash: tx.hash, block: r.blockNumber, delay: (performance.now() - t0) / 1000 });
}
while ((await vp.getBlockNumber()) - start < WANT_BLOCKS + 1) await sleep(500);
watching = false; await watcher;
const cpu = stopCpu();

const end = await vp.getBlockNumber();
const blocks = [];
for (let n = start + 1; n <= end; n++) {
  const b = await ipc(verifier, "eth_getBlockByNumber", ["0x" + n.toString(16), false]);
  const sealer = net.id === "poa" ? await ipc(verifier, "clique_getSigner", [b.hash]) : b.miner;
  blocks.push({ n, ts: Number(b.timestamp), difficulty: Number(b.difficulty), uncles: b.uncles.length, producer: net.nodes.find((x) => x.coinbase.toLowerCase() === sealer.toLowerCase())?.name });
}
const intervals = blocks.slice(1).map((b, i) => b.ts - blocks[i].ts);
const count = (k) => blocks.reduce((a, b) => ({ ...a, [b[k]]: (a[b[k]] || 0) + 1 }), {});
const out = {
  conditions: conditions(net), blockRange: [start + 1, end],
  blockTime: stats(intervals), confirmation: stats(txs.map((t) => t.delay)), cpu,
  producers: count("producer"), uncles: blocks.reduce((a, b) => a + b.uncles, 0),
  difficulty: { first: blocks[0].difficulty, last: blocks.at(-1).difficulty, distribution: net.id === "poa" ? count("difficulty") : undefined },
  raw: { intervals, delays: txs.map((t) => +t.delay.toFixed(3)), txs, arrivalIntervals: arrivals.slice(1).filter((a, i) => a.n === arrivals[i].n + 1).length },
  heads: await heads(net),
};
save(`consensus-${net.id}.json`, out);
console.log(JSON.stringify({ blockTime: out.blockTime, confirmation: out.confirmation, cpu: cpu.map((c) => [c.node, c.cpu, c.rssMB]), producers: out.producers, uncles: out.uncles }, null, 1));
process.exit(0);
