// Configuration commune des deux réseaux privés (PoW et PoA/Clique).
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { HDNodeWallet, SigningKey } from "ethers";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
export const DATA = path.join(ROOT, ".data");
const EXE = process.platform === "win32" ? "geth.exe" : "geth";
const LOCAL_GETH = path.join(DATA, "bin", EXE);
export const GETH = process.env.GETH_BIN || (fs.existsSync(LOCAL_GETH) ? LOCAL_GETH : EXE);
export const GETH_VERSION = "1.11.6";

// Phrase PUBLIQUE de démonstration (celle de Hardhat). Elle rend le genesis
// reproductible ; elle ne protège rien et ne doit JAMAIS servir hors du TP.
const MNEMONIC = process.env.MNEMONIC || "test test test test test test test test test test test junk";
const derive = (i) => HDNodeWallet.fromPhrase(MNEMONIC, undefined, `m/44'/60'/0'/0/${i}`);

export const ACCOUNTS = {
  admin: derive(0), //        déployeur, rôle ADMIN (tenu par le Ministère)
  issuer: derive(1), //       compte du noeud Université, rôle ISSUER
  sealer1: derive(2), //      scellement des blocs - Université
  sealer2: derive(3), //      scellement des blocs - Ministère
  sealer3: derive(4), //      scellement des blocs - Vérificateur
  unauthorized: derive(5), // compte sans rôle (scénario 4)
};

export const CLIQUE_PERIOD = 5;
export const POW_DIFFICULTY = Number(process.env.POW_DIFFICULTY || 600_000);

// Blocs attendus avant d'annoncer une opération comme acquise. Un seul ne suffit pas, même en
// Clique : un bloc hors tour (difficulté 1) peut être remplacé par le bloc du signataire de tour.
export const CONFIRMATIONS = { pow: 6, poa: 2 };

const ACTORS = [
  { name: "universite", label: "Université", sealer: "sealer1", keys: ["sealer1", "issuer"] },
  { name: "ministere", label: "Ministère", sealer: "sealer2", keys: ["sealer2", "admin"] },
  { name: "verificateur", label: "Vérificateur", sealer: "sealer3", keys: ["sealer3"] },
];

function buildNet(id, chainId, httpBase, p2pBase) {
  const dir = path.join(DATA, id);
  return {
    id, chainId, dir,
    genesis: path.join(ROOT, "network", `genesis-${id}.json`),
    nodes: ACTORS.map((a, i) => {
      const nodeKey = derive(10 + i).privateKey;
      const pub = SigningKey.computePublicKey(nodeKey, false).slice(4);
      const datadir = path.join(dir, a.name);
      return {
        ...a, index: i, datadir, nodeKey,
        coinbase: ACCOUNTS[a.sealer].address,
        http: httpBase + i,
        p2p: p2pBase + i,
        rpc: `http://127.0.0.1:${httpBase + i}`,
        ipc: process.platform === "win32" ? `\\\\.\\pipe\\certreg-${id}-${a.name}` : path.join(datadir, "geth.ipc"),
        enode: `enode://${pub}@127.0.0.1:${p2pBase + i}?discport=0`,
        // PoW : l'Université et le Ministère minent, le Vérificateur suit la chaîne.
        // PoA : les trois noeuds sont signataires Clique.
        produces: id === "poa" || i < 2,
        pidFile: path.join(datadir, "geth.pid"),
        log: path.join(datadir, "geth.log"),
      };
    }),
  };
}

export const NETS = {
  pow: buildNet("pow", 4242, 8042, 30303),
  poa: buildNet("poa", 4243, 8142, 30313),
};

export function getNet(id) {
  if (!NETS[id]) throw new Error(`Réseau inconnu « ${id ?? ""} » : utilisez pow ou poa`);
  return NETS[id];
}
