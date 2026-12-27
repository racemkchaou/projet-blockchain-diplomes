// Reconstruit ou contrôle les preuves de Merkle d'un lot à partir des PDF.
// Usage :
//   node scripts/proofs.mjs rebuild <pow|poa> <lot> <dossier> [--racine 0x…] [--ordre liste.txt] [--sortie dossier]
//   node scripts/proofs.mjs check <diplome.pdf> <preuve.json>
// rebuild lit la racine dans le contrat (noeud Université), ou la reçoit par --racine sans aucun noeud.
// Rien n'est écrit si l'arbre recalculé ne redonne pas exactement cette racine.
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { parseArgs } from "node:util";
import { ZeroHash, encodeBytes32String, isHexString } from "ethers";
import { getNet } from "./network/config.mjs";
import { deployment, provider, registry } from "../lib/registry.mjs";
import { LABEL, batchProofs, byName, matchOrder, proofError, proofName } from "../lib/proofs.mjs";

const USAGE = "Usage : proofs.mjs rebuild <pow|poa> <lot> <dossier> [--racine 0x…] [--ordre liste.txt] [--sortie dossier]\n        proofs.mjs check <diplome.pdf> <preuve.json>";

function hashPdf(file) {
  const bytes = fs.readFileSync(file);
  if (bytes.subarray(0, 5).toString("latin1") !== "%PDF-") throw new Error(`${file} n'est pas un PDF`);
  return "0x" + createHash("sha256").update(bytes).digest("hex");
}

/** Racine et taille inscrites dans le contrat. */
async function onChain(net, label) {
  const b = await registry(net, provider(net, net.nodes[0])).getBatch(encodeBytes32String(label));
  if (b.merkleRoot === ZeroHash) throw new Error(`Aucun lot « ${label} » dans le registre ${net.id}`);
  return { root: b.merkleRoot, size: Number(b.size) };
}

/** Noms des PDF du dossier, dans l'ordre de la liste fournie ou par ordre alphabétique. */
function listPdfs(dir, orderFile) {
  const found = fs.readdirSync(dir).filter((f) => /\.pdf$/i.test(f)).map((name) => ({ name })).sort(byName).map((f) => f.name);
  if (!found.length) throw new Error(`Aucun PDF dans ${dir}`);
  if (!orderFile) return found;
  const wanted = fs.readFileSync(orderFile, "utf8").replace(/^\uFEFF/, "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const missing = wanted.filter((n) => !found.includes(n)), extra = found.filter((n) => !wanted.includes(n));
  if (missing.length || extra.length)
    throw new Error(`La liste et le dossier diffèrent. Absents du dossier : ${missing.join(", ") || "aucun"} ; absents de la liste : ${extra.join(", ") || "aucun"}`);
  return wanted;
}

async function rebuild([netId, label, dir], opts) {
  if (!netId || !label || !dir) throw new Error(USAGE);
  const net = getNet(netId), info = deployment(net);
  if (!LABEL.test(label)) throw new Error("Identifiant de lot : 1 à 31 caractères (lettres sans accent, chiffres, - ou _)");
  if (opts.racine && !isHexString(opts.racine, 32)) throw new Error("--racine attend 0x suivi de 64 chiffres hexadécimaux");
  const files = listPdfs(dir, opts.ordre).map((name) => ({ name, sha256: hashPdf(path.join(dir, name)) }));
  const { root, size } = opts.racine ? { root: opts.racine } : await onChain(net, label);
  if (size !== undefined && size !== files.length) throw new Error(`Le lot compte ${size} diplômes, le dossier en contient ${files.length}`);
  const ordered = matchOrder(files, root);
  if (!ordered) throw new Error("Racine différente : un PDF a changé, il en manque un, ou l'ordre d'émission était autre (voir --ordre). Aucun fichier écrit.");

  const out = opts.sortie || path.join(dir, "preuves");
  fs.mkdirSync(out, { recursive: true });
  const { proofs } = batchProofs(label, ordered.map((f) => f.sha256), info);
  ordered.forEach((f, i) => fs.writeFileSync(path.join(out, proofName(f.name)), JSON.stringify(proofs[i], null, 2)));
  console.log(`${proofs.length} preuves dans ${out}\nRacine ${root} : ${opts.racine ? "égale à celle fournie (registre non consulté)" : "égale à celle du registre"}`);
}

function check([pdf, proofFile]) {
  if (!pdf || !proofFile) throw new Error(USAGE);
  let p; try { p = JSON.parse(fs.readFileSync(proofFile, "utf8")); } catch (e) { throw new Error(`Preuve illisible : ${e.message}`); }
  const error = proofError(hashPdf(pdf), p);
  if (error) throw new Error(error);
  // Une preuve cohérente ne dit rien de l'émission : n'importe qui peut construire un arbre.
  console.log(`Preuve cohérente avec la racine ${p.merkleRoot}.\nCe contrôle ne consulte pas le registre : ni l'émission ni l'absence de révocation ne sont établies.`);
}

try {
  const { values, positionals: [command, ...args] } = parseArgs({
    allowPositionals: true, options: { racine: { type: "string" }, ordre: { type: "string" }, sortie: { type: "string" } },
  });
  if (command === "rebuild") await rebuild(args, values);
  else if (command === "check") check(args);
  else throw new Error(USAGE);
  process.exit(0);
} catch (e) {
  console.error(e.shortMessage || e.message);
  process.exit(1);
}
