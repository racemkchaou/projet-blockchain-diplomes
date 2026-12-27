// Trois services locaux distincts, un par acteur :
//   3001 Délivrance (Université) - signe les transactions, protégé par mot de passe
//   3002 Vérification (recruteur) - fichiers statiques uniquement ; le navigateur interroge
//        directement le noeud Vérificateur par eth_call, et le noeud Ministère comme témoin
//   3003 Supervision - lecture seule de l'état des trois noeuds et du journal du registre
// Usage : node app/server.mjs <pow|poa>
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { Wallet, NonceManager, isHexString } from "ethers";
import { ROOT, CONFIRMATIONS, getNet } from "../scripts/network/config.mjs";
import { heads } from "../scripts/network/control.mjs";
import { artifact, deployment, issuerKeystore, provider, registry } from "../lib/registry.mjs";
import { readJournal } from "../lib/journal.mjs";
import { LABEL, batchProofs } from "../lib/proofs.mjs";

const net = getNet(process.argv[2]);
const info = deployment(net);
const PUBLIC = path.join(ROOT, "app", "public");
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css" };
const SHARED = {
  "/ethers.js": path.join(ROOT, "node_modules/ethers/dist/ethers.min.js"),
  "/merkle.mjs": path.join(ROOT, "lib/merkle.mjs"),
};

const send = (res, code, body) => { res.writeHead(code, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }); res.end(JSON.stringify(body)); };
class Refus extends Error { constructor(code, m) { super(m); this.code = code; } }

function serve(port, home, routes) {
  const origins = [`http://localhost:${port}`, `http://127.0.0.1:${port}`];
  http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, origins[0]);
      // Contre le « DNS rebinding » et les requêtes d'autres sites ouverts dans le navigateur
      if (!origins.some((o) => o.endsWith("//" + req.headers.host))) throw new Refus(403, "Hôte refusé");
      if (url.pathname === "/favicon.ico") return res.writeHead(204).end();
      const route = routes[`${req.method} ${url.pathname}`];
      if (route) {
        let body;
        if (req.method === "POST") {
          if (!origins.includes(req.headers.origin)) throw new Refus(403, "Origine refusée");
          let raw = "";
          for await (const c of req) { raw += c; if (raw.length > 2e6) throw new Refus(413, "Requête trop volumineuse"); }
          try { body = JSON.parse(raw); } catch { throw new Refus(400, "JSON invalide"); }
        }
        return send(res, 200, await route(body, req));
      }
      const file = SHARED[url.pathname] || path.join(PUBLIC, path.basename(url.pathname === "/" ? home : url.pathname));
      if (req.method !== "GET" || !fs.existsSync(file) || !fs.statSync(file).isFile()) throw new Refus(404, "Introuvable");
      res.writeHead(200, {
        "Content-Type": `${TYPES[path.extname(file)] || "application/octet-stream"}; charset=utf-8`, "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": `default-src 'self'; script-src 'self' 'sha256-${importMapHash}'; connect-src 'self' ${net.nodes[2].rpc} ${net.nodes[1].rpc}; frame-ancestors 'none'`,
      });
      res.end(fs.readFileSync(file));
    } catch (e) {
      if (!(e instanceof Refus)) console.error(e.shortMessage || e.message);
      send(res, e.code >= 400 && e.code < 600 ? e.code : 500, { error: explain(e) });
    }
  }).listen(port, "127.0.0.1", () => console.log(`http://localhost:${port}  ${home}`));
}

// La carte d'import en ligne est autorisée par son empreinte (voir CSP ci-dessus).
import { createHash } from "node:crypto";
const importMap = /<script type="importmap">([\s\S]*?)<\/script>/.exec(fs.readFileSync(path.join(PUBLIC, "verify.html"), "utf8"))[1];
const importMapHash = createHash("sha256").update(importMap).digest("base64");

const config = async () => ({ network: net.id, chainId: net.chainId, address: info.address, rpc: net.nodes[2].rpc, witness: net.nodes[1].rpc, abi: artifact().abi });

// ------------------------------------------------------------------ Délivrance
let session = null; // { token, reg, lock }
const reader = registry(net, provider(net, net.nodes[0]));
const MESSAGES = {
  AlreadyIssued: "Ce diplôme est déjà enregistré (double émission rejetée).", AlreadyRevoked: "Ce diplôme est déjà révoqué.",
  UnknownCertificate: "Diplôme inconnu, ou preuve de Merkle incorrecte.", BatchAlreadyExists: "Cet identifiant de lot existe déjà.",
  RootAlreadyRegistered: "Cette promotion est déjà enregistrée.", InvalidReason: "Le motif doit compter entre 1 et 128 octets.",
  AccessControlUnauthorizedAccount: "Compte non autorisé : rôle ISSUER requis.",
};
function explain(e) {
  if (e instanceof Refus) return e.message;
  const data = e.data ?? e.info?.error?.data;
  const name = e.revert?.name ?? (data ? reader.interface.parseError(data)?.name : null);
  return MESSAGES[name] || e.shortMessage || e.message;
}
const hash = (h) => { if (!isHexString(h, 32)) throw new Refus(400, "Empreinte invalide"); return h.toLowerCase(); };
function auth(req) {
  if (!session || req.headers.authorization !== `Bearer ${session.token}`) throw new Refus(401, "Session requise : saisissez le mot de passe.");
  return session;
}
/** Simule puis envoie ; une transaction à la fois pour garder un nonce cohérent. */
function transact(s, method, args) {
  const job = s.lock.then(async () => {
    await s.reg[method].staticCall(...args);
    const tx = await s.reg[method](...args);
    const r = await tx.wait(CONFIRMATIONS[net.id], 300000);
    return { tx: tx.hash, block: r.blockNumber, gasUsed: Number(r.gasUsed), confirmations: CONFIRMATIONS[net.id] };
  });
  s.lock = job.catch(() => s.signer.reset());
  return job;
}

serve(3001, "issue.html", {
  "GET /api/config": config,
  "POST /api/login": async ({ password }) => {
    let w;
    try { w = await Wallet.fromEncryptedJson(issuerKeystore(net), String(password)); } catch { throw new Refus(401, "Mot de passe incorrect"); }
    const s = new NonceManager(w.connect(provider(net, net.nodes[0])));
    session = { token: randomBytes(32).toString("hex"), signer: s, reg: registry(net, s), lock: Promise.resolve() };
    return { token: session.token, account: w.address };
  },
  "POST /api/issue": async ({ certHash }, req) => transact(auth(req), "issueCertificate", [hash(certHash)]),
  "POST /api/batch": async ({ label, hashes }, req) => {
    const s = auth(req);
    if (!LABEL.test(label || "")) throw new Refus(400, "Identifiant de lot : 1 à 31 caractères (lettres sans accent, chiffres, - ou _).");
    if (!Array.isArray(hashes) || !hashes.length || hashes.length > 5000) throw new Refus(400, "Entre 1 et 5000 diplômes par lot.");
    const hs = hashes.map(hash);
    if (new Set(hs).size !== hs.length) throw new Refus(400, "Deux fichiers identiques dans la promotion.");
    const { batchId, root, proofs } = batchProofs(label, hs, { address: info.address, chainId: net.chainId });
    const receipt = await transact(s, "issueBatch", [batchId, root, hs.length]);
    return { ...receipt, root, proofs };
  },
  "POST /api/revoke": async ({ certHash, reason, proof }, req) => {
    const s = auth(req), h = hash(certHash);
    if (proof && !Array.isArray(proof.proof)) throw new Refus(400, "Le fichier de preuve est incomplet ou mal formé.");
    return proof ? transact(s, "revokeFromBatch", [hash(proof.batchId), h, proof.proof.map(hash), String(reason)])
      : transact(s, "revokeCertificate", [h, String(reason)]);
  },
});
serve(3002, "verify.html", { "GET /api/config": config });
// Lu sur le noeud du Ministère : le contrôle de l'émetteur ne doit pas dépendre du noeud de l'émetteur.
const watcher = registry(net, provider(net, net.nodes[1]));
serve(3003, "monitor.html", {
  "GET /api/journal": async () => {
    try { return { up: true, ...(await readJournal(watcher, info.transaction)) }; }
    catch (e) { if (e.code !== "ECONNREFUSED") console.error(e.shortMessage || e.message); return { up: false }; }
  },
  "GET /api/config": config,
  "GET /api/heads": async () => (await heads(net)).map((h, i) => ({ ...h, label: net.nodes[i].label, produces: net.nodes[i].produces })),
});
