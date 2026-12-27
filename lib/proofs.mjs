// Fichiers de preuve d'un lot : création, reconstruction et contrôle hors chaîne.
// Partagé par le service de délivrance et par scripts/proofs.mjs, pour un format unique.
import { encodeBytes32String, isHexString } from "ethers";
import { buildTree, rootFromProof } from "./merkle.mjs";

export const LABEL = /^[A-Za-z0-9_-]{1,31}$/;
export const PROOF_SUFFIX = ".preuve.json";
export const proofName = (pdf) => pdf.replace(/\.pdf$/i, "") + PROOF_SUFFIX;

/** Une preuve JSON par empreinte, dans l'ordre d'entrée. L'ordre détermine la racine. */
export function batchProofs(label, hashes, { address, chainId }) {
  const tree = buildTree(hashes), batchId = encodeBytes32String(label);
  const proofs = hashes.map((sha256, i) => ({
    version: 1, batchId, batchLabel: label, sha256, proof: tree.proofs[i], merkleRoot: tree.root, contract: address, chainId,
    convention: "feuille=keccak256(keccak256(sha256)) ; noeud=keccak256(min||max)",
  }));
  return { batchId, root: tree.root, proofs };
}

/** Ordre des caractères, indépendant de la langue du poste. Même règle dans app/public/issue.js. */
export const byName = (a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
/** Ordre de l'explorateur Windows : « d2 » avant « d10 ». Utile aux lots émis avant le tri par nom. */
const natural = new Intl.Collator("fr", { numeric: true });
const byNaturalName = (a, b) => natural.compare(a.name, b.name);

/** Cherche l'ordre des fichiers { name, sha256 } qui redonne la racine ; null si aucun ne convient. */
export function matchOrder(files, root) {
  for (const candidate of [files, [...files].sort(byName), [...files].sort(byNaturalName)])
    if (buildTree(candidate.map((f) => f.sha256)).root === root.toLowerCase()) return candidate;
  return null;
}

/** Contrôle arithmétique d'une preuve. Renvoie null si elle est cohérente, sinon l'explication. */
export function proofError(sha256, p) {
  if (!p || ![p.sha256, p.merkleRoot, p.batchId].every((h) => isHexString(h, 32)) || !Array.isArray(p.proof) || !p.proof.every((h) => isHexString(h, 32)))
    return "Le fichier de preuve est incomplet ou mal formé.";
  if (p.sha256.toLowerCase() !== sha256.toLowerCase()) return "Le PDF ne correspond pas à l'empreinte de la preuve.";
  if (rootFromProof(sha256, p.proof) !== p.merkleRoot.toLowerCase()) return "La preuve de Merkle est incorrecte.";
  return null;
}
