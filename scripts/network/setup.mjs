// Génère les genesis, les keystores et initialise les trois noeuds.
// Usage : node scripts/network/setup.mjs [pow|poa] [--reset]
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { ACCOUNTS, CLIQUE_PERIOD, POW_DIFFICULTY, GETH, GETH_VERSION, NETS, DATA, getNet } from "./config.mjs";
import { alivePid } from "./control.mjs";

const args = process.argv.slice(2);
const reset = args.includes("--reset");
const ids = args.filter((a) => !a.startsWith("--"));
const targets = ids.length ? ids.map(getNet) : Object.values(NETS);

const version = execFileSync(GETH, ["version"], { encoding: "utf8" });
if (!version.includes(`Version: ${GETH_VERSION}`)) throw new Error(`Geth ${GETH_VERSION} requis, trouvé :\n${version}`);

function genesis(net) {
  const forks = Object.fromEntries(
    ["homestead", "eip150", "eip155", "eip158", "byzantium", "constantinople", "petersburg", "istanbul", "berlin", "london"].map((f) => [`${f}Block`, 0]));
  const alloc = Object.fromEntries(Object.values(ACCOUNTS).map((w) => [w.address, { balance: (10n ** 21n).toString() }]));
  const base = { config: { chainId: net.chainId, ...forks }, nonce: "0x0", timestamp: "0x0", gasLimit: "0x1c9c380", alloc };
  if (net.id === "pow") {
    base.config.ethash = {};
    return { ...base, difficulty: "0x" + POW_DIFFICULTY.toString(16), extraData: "0x" };
  }
  base.config.clique = { period: CLIQUE_PERIOD, epoch: 30000 };
  // extraData Clique = 32 octets libres + adresses des signataires triées + 65 octets de sceau
  const signers = net.nodes.map((n) => n.coinbase.toLowerCase().slice(2)).sort().join("");
  return { ...base, difficulty: "0x1", extraData: "0x" + "00".repeat(32) + signers + "00".repeat(65) };
}

const password = process.env.KEYSTORE_PASSWORD || "demo-insat-gl5";
fs.mkdirSync(DATA, { recursive: true });
const passwordFile = path.join(DATA, "password.sec");
fs.writeFileSync(passwordFile, password, { mode: 0o600 });

const keystore = {};
for (const [name, w] of Object.entries(ACCOUNTS)) {
  const cache = path.join(DATA, "keystore", `${name}.json`);
  if (!fs.existsSync(cache) || reset) {
    fs.mkdirSync(path.dirname(cache), { recursive: true });
    fs.writeFileSync(cache, await w.encrypt(password), { mode: 0o600 });
  }
  keystore[name] = cache;
}

for (const net of targets) {
  if (net.nodes.some(alivePid)) throw new Error(`Le réseau ${net.id} tourne : arrêtez-le d'abord.`);
  if (reset) fs.rmSync(net.dir, { recursive: true, force: true });
  fs.mkdirSync(path.dirname(net.genesis), { recursive: true });
  fs.writeFileSync(net.genesis, JSON.stringify(genesis(net), null, 2) + "\n");
  for (const n of net.nodes) {
    if (fs.existsSync(path.join(n.datadir, "geth", "chaindata"))) { console.log(`[${net.id}] ${n.name} : déjà initialisé`); continue; }
    fs.mkdirSync(path.join(n.datadir, "keystore"), { recursive: true });
    for (const k of n.keys) fs.copyFileSync(keystore[k], path.join(n.datadir, "keystore", `${k}.json`));
    fs.writeFileSync(path.join(n.datadir, "nodekey"), n.nodeKey.slice(2), { mode: 0o600 });
    execFileSync(GETH, ["--datadir", n.datadir, "init", net.genesis], { stdio: "pipe" });
    console.log(`[${net.id}] ${n.name} : initialisé`);
  }
}
