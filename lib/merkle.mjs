// Arbre de Merkle : même convention que contracts/CertificateRegistry.sol.
// Dépend uniquement de keccak256, fourni par ethers dans Node et dans le navigateur.
import { keccak256, concat } from "ethers";

const isHash = (h) => /^0x[0-9a-f]{64}$/i.test(h);

/** feuille = keccak256(keccak256(sha256)) */
export function leafOf(certHash) {
  if (!isHash(certHash)) throw new Error(`Empreinte invalide : ${certHash}`);
  return keccak256(keccak256(certHash));
}

/** noeud = keccak256(min || max) */
export function hashPair(a, b) {
  const [x, y] = [a.toLowerCase(), b.toLowerCase()].sort();
  return keccak256(concat([x, y]));
}

/** Construit l'arbre ; renvoie la racine et une preuve par diplôme (ordre d'entrée). */
export function buildTree(certHashes) {
  if (!certHashes.length) throw new Error("Promotion vide");
  const norm = certHashes.map((h) => h.toLowerCase());
  if (new Set(norm).size !== norm.length) throw new Error("Empreintes en double dans la promotion");
  const layers = [norm.map(leafOf)];
  while (layers.at(-1).length > 1) {
    const cur = layers.at(-1), next = [];
    for (let i = 0; i < cur.length; i += 2) next.push(i + 1 < cur.length ? hashPair(cur[i], cur[i + 1]) : cur[i]);
    layers.push(next);
  }
  const proofs = norm.map((_, idx) => {
    const proof = [];
    for (const layer of layers.slice(0, -1)) {
      const sibling = layer[idx ^ 1];
      if (sibling) proof.push(sibling);
      idx >>= 1;
    }
    return proof;
  });
  return { root: layers.at(-1)[0], layers, proofs };
}

export const rootFromProof = (certHash, proof) => proof.reduce(hashPair, leafOf(certHash));
export const verifyProof = (certHash, proof, root) => rootFromProof(certHash, proof) === root.toLowerCase();
