import { Contract, JsonRpcProvider } from "ethers";
import { rootFromProof } from "/merkle.mjs";
import { crossCheck } from "/verdict.js";
import { $, sha256, isPdf, getConfig, NET_NAME } from "/common.js";

const cfg = await getConfig();
$("net").textContent = `Noeud Vérificateur ${cfg.rpc} - ${NET_NAME[cfg.network]}`;
// Lecture directe du noeud Vérificateur (eth_call) : ni clé, ni transaction, ni serveur de l'Université.
const connect = (rpc) => new JsonRpcProvider(rpc, cfg.chainId, { staticNetwork: true, cacheTimeout: -1 });
const provider = connect(cfg.rpc);
const reg = new Contract(cfg.address, cfg.abi, provider);
// Témoin facultatif : un noeud isolé ignore qu'il l'est, un second noeud peut le révéler.
const witness = new Contract(cfg.address, cfg.abi, connect(cfg.witness));
/** Statut lu sur le témoin, ou null s'il ne répond pas en 4 s. */
const askWitness = (read) => Promise.race([
  read(witness).then((r) => r.status, () => null),
  new Promise((resolve) => setTimeout(resolve, 4000, null)),
]);
const HASH = /^0x[0-9a-f]{64}$/i;
const date = (s) => new Date(Number(s) * 1000).toLocaleString("fr-FR");

function parseProof(text) {
  let p; try { p = JSON.parse(text); } catch { return { error: "Le fichier de preuve n'est pas un JSON valide." }; }
  if (!p || !HASH.test(p.batchId) || !HASH.test(p.sha256) || !HASH.test(p.merkleRoot) || !Array.isArray(p.proof) || !p.proof.every((h) => HASH.test(h)))
    return { error: "Le fichier de preuve est incomplet ou mal formé." };
  // L'adresse vient de NOTRE configuration : une preuve ne peut pas désigner un autre contrat.
  if (String(p.contract).toLowerCase() !== cfg.address.toLowerCase() || Number(p.chainId) !== cfg.chainId)
    return { error: "La preuve désigne un autre contrat ou un autre réseau que le registre officiel." };
  return p;
}

async function verify(file, proofFile) {
  if (!(await isPdf(file))) return { status: "Inconnu", why: "Ce fichier n'est pas un PDF." };
  const h = await sha256(file), d = { "Empreinte SHA-256": h };
  const unknown = (why) => ({ status: "Inconnu", why, d });
  let read, mode, missing;
  if (proofFile) {
    const p = parseProof(await proofFile.text());
    if (p.error) return unknown(p.error);
    if (p.sha256.toLowerCase() !== h) return unknown("Le PDF ne correspond pas à l'empreinte de la preuve : il a été modifié, ou la preuve est celle d'un autre diplôme.");
    if (rootFromProof(h, p.proof) !== p.merkleRoot.toLowerCase()) return unknown("La preuve de Merkle est incorrecte.");
    read = (c) => c.verifyInBatch(p.batchId, h, p.proof);
    missing = "La preuve ne correspond à aucun lot enregistré sur la blockchain.";
    mode = "Par lot (preuve de Merkle)"; d["Racine de Merkle"] = p.merkleRoot;
  } else {
    read = (c) => c.verifyCertificate(h);
    missing = "Aucun diplôme enregistré ne correspond à ce fichier. S'il a été émis par lot, ajoutez sa preuve JSON.";
    mode = "Individuelle";
  }
  const r = await read(reg);
  const { note, conflict } = crossCheck(r.status, await askWitness(read));
  d["Contre-vérification"] = note;
  if (r.status === 0n && !conflict) return unknown(missing);
  if (r.issuedAt > 0n) Object.assign(d, { Émission: mode, "Émis le": date(r.issuedAt), Émetteur: r.issuer });
  const block = await provider.getBlock("latest");
  d["Lu au bloc"] = `${block.number} (${date(block.timestamp)})`;
  if (conflict) return { status: "Divergence", why: conflict, d };
  if (r.status === 2n) {
    const rev = await reg.getRevocation(h);
    return { status: "Révoqué", why: `Motif : ${rev.reason}`, d: { ...d, "Révoqué le": date(rev.revokedAt) } };
  }
  // Un noeud isolé répond avec un état ancien : le signaler plutôt que de rassurer à tort.
  const age = Date.now() / 1000 - block.timestamp;
  return { status: "Valide", why: age > 120 ? `Attention : ce noeud n'a pas reçu de bloc depuis ${Math.round(age / 60)} min. Une révocation récente peut manquer.` : "Le fichier est identique au diplôme enregistré et n'est pas révoqué.", d };
}

$("form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const btn = e.target.querySelector("button"), box = $("result");
  btn.disabled = true;
  let out;
  try { out = await verify($("pdf").files[0], $("proof").files[0]); }
  catch (err) { console.error(err); out = { status: "Erreur", why: "Le noeud Vérificateur ne répond pas : aucune conclusion sur ce diplôme. Vérifiez qu'il est démarré.", d: {} }; }
  box.hidden = false; box.className = `result ${out.status}`;
  $("status").textContent = { Inconnu: "Inconnu ou invalide", Erreur: "Vérification impossible", Divergence: "Réponses divergentes" }[out.status] || out.status;
  $("why").textContent = out.why;
  $("details").replaceChildren(...Object.entries(out.d || {}).flatMap(([k, v]) => {
    const dt = document.createElement("dt"), dd = document.createElement("dd");
    dt.textContent = k; dd.textContent = v; if (/^0x/.test(v)) dd.className = "mono";
    return [dt, dd];
  }));
  btn.disabled = false;
});
