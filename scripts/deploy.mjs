// Déploie CertificateRegistry. Déployeur = ADMIN (Ministère), ISSUER = compte de l'Université.
// Usage : node scripts/deploy.mjs <pow|poa>
import fs from "node:fs";
import { ContractFactory } from "ethers";
import { getNet, ACCOUNTS } from "./network/config.mjs";
import { artifact, signer, provider, registry, deploymentFile } from "../lib/registry.mjs";

const net = getNet(process.argv[2]);
const { abi, bytecode } = artifact();
const ministry = net.nodes[1];
const contract = await new ContractFactory(abi, bytecode, signer(net, ministry, "admin")).deploy(ACCOUNTS.issuer.address);
const receipt = await contract.deploymentTransaction().wait();
const info = {
  network: net.id, chainId: net.chainId, address: await contract.getAddress(), transaction: receipt.hash,
  block: receipt.blockNumber, gasUsed: Number(receipt.gasUsed), admin: ACCOUNTS.admin.address, issuer: ACCOUNTS.issuer.address,
};
fs.writeFileSync(deploymentFile(net), JSON.stringify(info, null, 2) + "\n");
const r = registry(net, provider(net, ministry));
if (!(await r.hasRole(await r.ISSUER_ROLE(), info.issuer)) || !(await r.hasRole(await r.DEFAULT_ADMIN_ROLE(), info.admin)))
  throw new Error("Rôles incorrects après déploiement");
console.log(info);
process.exit(0);
