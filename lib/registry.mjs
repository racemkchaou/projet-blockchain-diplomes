// Accès au contrat : artefact, adresse déployée et signataires.
import fs from "node:fs";
import path from "node:path";
import { Contract, JsonRpcProvider, NonceManager, Wallet } from "ethers";
import { ROOT, DATA, ACCOUNTS } from "../scripts/network/config.mjs";

export const deploymentFile = (net) => path.join(ROOT, "network", `deployment-${net.id}.json`);

export function artifact() {
  const f = path.join(ROOT, "artifacts/contracts/CertificateRegistry.sol/CertificateRegistry.json");
  if (!fs.existsSync(f)) throw new Error("Contrat non compilé : lancez « npm run compile »");
  return JSON.parse(fs.readFileSync(f, "utf8"));
}
export function deployment(net) {
  const f = deploymentFile(net);
  if (!fs.existsSync(f)) throw new Error(`Contrat non déployé sur ${net.id} : lancez « npm run deploy ${net.id} »`);
  return JSON.parse(fs.readFileSync(f, "utf8"));
}
export const provider = (net, node) =>
  new JsonRpcProvider(node.rpc, net.chainId, { staticNetwork: true, pollingInterval: 200, cacheTimeout: -1 });

/** Signataire local : la clé reste dans le processus, le noeud ne reçoit que des transactions signées. */
export const signer = (net, node, account) =>
  new NonceManager(new Wallet(ACCOUNTS[account].privateKey, provider(net, node)));

export const registry = (net, runner) => new Contract(deployment(net).address, artifact().abi, runner);

/** Keystore chiffré du compte ISSUER, dans le répertoire du noeud Université. */
export const issuerKeystore = (net) => fs.readFileSync(path.join(net.nodes[0].datadir, "keystore", "issuer.json"), "utf8");
export const DATA_DIR = DATA;
