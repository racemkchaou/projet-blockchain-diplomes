// Gas : N émissions individuelles contre un lot de N. Usage : node scripts/experiments/gas.mjs <pow|poa>
import { encodeBytes32String } from "ethers";
import { getNet } from "../network/config.mjs";
import { deployment, registry, signer } from "../../lib/registry.mjs";
import { buildTree } from "../../lib/merkle.mjs";
import { conditions, randomHash, save, stats } from "./common.mjs";

const net = getNet(process.argv[2]);
const SIZES = [1, 10, 50, 100];
const reg = registry(net, signer(net, net.nodes[0], "issuer"));
const run = Date.now().toString(36);
const rows = [];
let last;
for (const n of SIZES) {
  const hashes = Array.from({ length: n }, randomHash);
  const t0 = Date.now();
  const sent = [];
  for (const h of hashes) sent.push(await reg.issueCertificate(h, { gasLimit: 120000 }));
  const receipts = await Promise.all(sent.map((t) => t.wait()));
  const tInd = (Date.now() - t0) / 1000;
  const gas = receipts.map((r) => Number(r.gasUsed));

  const batch = Array.from({ length: n }, randomHash), tree = buildTree(batch);
  const t1 = Date.now();
  const id = encodeBytes32String(`GAS-${n}-${run}`);
  const r = await (await reg.issueBatch(id, tree.root, n)).wait();
  last = { id, batch, tree };
  rows.push({ n, individualTotal: gas.reduce((a, b) => a + b, 0), perCertificate: stats(gas), individualBlocks: new Set(receipts.map((x) => x.blockNumber)).size, individualSeconds: tInd,
    batchTotal: Number(r.gasUsed), batchPerCertificate: Number(r.gasUsed) / n, batchSeconds: (Date.now() - t1) / 1000, proofLength: Math.max(...tree.proofs.map((p) => p.length)) });
  console.log(rows.at(-1));
}
const h = randomHash();
await (await reg.issueCertificate(h)).wait();
const revokeSingle = Number((await (await reg.revokeCertificate(h, "Erreur administrative")).wait()).gasUsed);
const revokeBatch = Number((await (await reg.revokeFromBatch(last.id, last.batch[0], last.tree.proofs[0], "Erreur administrative")).wait()).gasUsed);
save(`gas-${net.id}.json`, { conditions: conditions(net), deployment: deployment(net).gasUsed, rows, revokeSingle, revokeBatch100: revokeBatch });
console.log({ revokeSingle, revokeBatch });
process.exit(0);
