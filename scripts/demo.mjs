// Déroule et VÉRIFIE les 8 scénarios de validation dans l'application réelle (Chrome ou Edge).
// Prérequis : réseau démarré, contrat déployé, application lancée, « npm run diplomas 14 ».
// Usage : node scripts/demo.mjs <pow|poa> [--video]
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { getNet, DATA, ROOT, ACCOUNTS, CONFIRMATIONS } from "./network/config.mjs";
import * as c from "./network/control.mjs";
import { provider, registry, signer } from "../lib/registry.mjs";
import { randomHash, save } from "./experiments/common.mjs";

const net = getNet(process.argv[2]);
const video = process.argv.includes("--video");
const pause = (ms) => (video ? c.sleep(ms) : c.sleep(50));
const work = path.join(DATA, "demo");
fs.rmSync(work, { recursive: true, force: true }); fs.mkdirSync(work, { recursive: true });
const pwd = fs.readFileSync(path.join(DATA, "password.sec"), "utf8");
const [U, M, V] = net.nodes;

// Chaque exécution utilise des diplômes neufs : un suffixe après %%EOF change l'empreinte, pas le contenu.
const run = Date.now().toString(36);
const pdfs = Array.from({ length: 13 }, (_, i) => {
  const name = `diplome-${String(i + 1).padStart(3, "0")}.pdf`, f = path.join(work, name);
  fs.writeFileSync(f, Buffer.concat([fs.readFileSync(path.join(DATA, "diplomes", name)), Buffer.from(`\n% ${run}\n`)]));
  return f;
});

const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || "chrome", headless: true });
const size = { width: 1280, height: 720 };
const ctx = await browser.newContext({ viewport: size, locale: "fr-FR", acceptDownloads: true, ...(video ? { recordVideo: { dir: work, size } } : {}) });
const page = await ctx.newPage();
const problems = [];
page.on("pageerror", (e) => problems.push(e.message));
page.on("console", (m) => m.type() === "error" && problems.push(m.text()));

const results = [];
const ok = (n, label, proof) => { results.push({ scenario: n, label, proof, ok: true }); console.log(`✔ ${n}. ${label} - ${proof}`); };
const shot = async (name, sel = "body") => { if (!video) await page.locator(sel).screenshot({ path: path.join(ROOT, "docs", "figures", `${name}.png`) }); };
fs.mkdirSync(path.join(ROOT, "docs", "figures"), { recursive: true });
let caption = "";
async function paint() {
  if (video) await page.evaluate((t) => {
    let d = document.getElementById("cap");
    if (!d) { d = document.createElement("div"); d.id = "cap"; Object.assign(d.style, { position: "fixed", left: 0, right: 0, bottom: 0, padding: "14px 28px", background: "#17212b", color: "#fff", font: "600 20px Segoe UI", zIndex: 9, whiteSpace: "pre-line" }); document.body.append(d); document.body.style.paddingBottom = "110px"; }
    d.textContent = t;
  }, caption);
}
async function say(t, ms = 3500) { caption = t; await paint(); await pause(ms); }
async function open(port) { await page.goto(`http://localhost:${port}`); await page.waitForFunction(() => /0x|Noeud|chainId/.test(document.getElementById("net").textContent)); await paint(); }
async function login() { await page.fill("#pw", pwd); await page.click("#login button"); await page.waitForSelector("#work:not([hidden])", { timeout: 60000 }); }
async function submit(id, re) {
  await page.click(`#${id} button`);
  await page.waitForFunction((i) => !document.querySelector(`#${i} button`).disabled, id, { timeout: 310000 });
  const t = await page.textContent(`#${id} .msg`);
  assert.match(t, re);
  await page.locator(`#${id} .msg`).scrollIntoViewIfNeeded();
  return t;
}
async function check(pdf, proof, expected) {
  await page.setInputFiles("#pdf", pdf);
  await page.setInputFiles("#proof", proof || []);
  await pause(1200);
  await page.click("#form button");
  await page.waitForFunction(() => !document.querySelector("#form button").disabled && !document.getElementById("result").hidden);
  assert.equal(await page.textContent("#status"), expected);
  await page.locator("#result").scrollIntoViewIfNeeded();
  await pause(4500);
  return page.textContent("#why");
}

await open(3003);
await say(`Diplômes sur blockchain privée - réseau ${net.id === "poa" ? "PoA Clique" : "PoW"}\nTrois noeuds Geth : Université, Ministère, Vérificateur`, 7000);

await open(3001);
await say("Université : ouverture du compte émetteur, dont la clé est chiffrée", 2000);
await login();
await say("Émission individuelle : seule l'empreinte SHA-256 est publiée", 1500);
await page.setInputFiles("#f1", pdfs[0]);
await submit("single", /Diplôme émis/);
await pause(4000);
await say("Émission d'une promotion de 12 diplômes en une seule transaction", 1500);
await page.fill("#bid", `INSAT-GL-${run}`);
await page.setInputFiles("#f2", pdfs.slice(1));
await submit("batch", /Lot de 12 diplômes/);
await pause(3000);
const proofs = [];
for (const a of await page.locator("#proofs a").all()) {
  const [dl] = await Promise.all([page.waitForEvent("download"), a.click()]);
  const f = path.join(work, dl.suggestedFilename()); await dl.saveAs(f); proofs.push(f);
  await c.sleep(300); // Chrome ignore le 11e téléchargement s'ils se suivent en rafale
}
assert.equal(proofs.length, 12);
await shot("issue", "#batch");
await c.waitSync(net);

await open(3002);
await say("Scénario 1 - Diplôme émis par l'Université, vérifié sur le noeud Vérificateur", 1500);
ok(1, "Diplôme émis par l'Université, vérifié depuis le Vérificateur", `Valide : ${await check(pdfs[0], null, "Valide")}`);

const forged = path.join(work, "diplome-001-modifie.pdf"), bytes = fs.readFileSync(pdfs[0]);
bytes[bytes.length - 3] ^= 1; fs.writeFileSync(forged, bytes);
await open(3002); // efface le résultat précédent
await say("Scénario 2 - Un seul bit du PDF a été modifié", 1500);
ok(2, "PDF modifié rejeté", `Inconnu ou invalide : ${await check(forged, null, "Inconnu ou invalide")}`);

await open(3002); // efface le résultat précédent
await say("Scénario 5 - Diplôme émis par lot, vérifié avec sa preuve de Merkle", 1500);
ok(5, "Diplôme émis par lot vérifié par sa preuve", `Valide : ${await check(pdfs[4], proofs[3], "Valide")}`);

await shot("verify");
const p = JSON.parse(fs.readFileSync(proofs[3], "utf8"));
p.proof[0] = p.proof[0].slice(0, -1) + (p.proof[0].endsWith("0") ? "1" : "0");
const badProof = path.join(work, "preuve-modifiee.json"); fs.writeFileSync(badProof, JSON.stringify(p));
await open(3002); // efface le résultat précédent
await say("Scénario 6 - Même diplôme, mais un hash de la preuve a été modifié", 1500);
ok(6, "Preuve de Merkle modifiée rejetée", `Inconnu ou invalide : ${await check(pdfs[4], badProof, "Inconnu ou invalide")}`);
// Contrôle côté contrat : le rejet ne doit pas dépendre de l'interface
assert.equal((await registry(net, provider(net, V)).verifyInBatch(p.batchId, p.sha256, p.proof)).status, 0n);

await open(3001);
await say("Scénario 3 - L'Université révoque le premier diplôme", 1000);
await login();
await page.setInputFiles("#f3", pdfs[0]); await page.fill("#why", "Erreur administrative");
await submit("revoke", /Diplôme révoqué/);
await pause(2500);
await say("Scénario 3 - Puis un seul diplôme du lot, avec sa preuve de Merkle", 500);
await page.setInputFiles("#f3", pdfs[4]); await page.setInputFiles("#p3", proofs[3]); await page.fill("#why", "Fraude constatée");
await submit("revoke", /Diplôme révoqué/);
await c.waitSync(net);
await open(3002);
await say("Scénario 3 - Le recruteur voit la révocation et son motif", 1000);
const why = await check(pdfs[0], null, "Révoqué");
assert.match(why, /Erreur administrative/);
await shot("revoked");
assert.match(await check(pdfs[4], proofs[3], "Révoqué"), /Fraude constatée/);
await check(pdfs[5], proofs[4], "Valide"); // les autres diplômes du lot restent valides
ok(3, "Diplôme révoqué identifié comme révoqué (individuel et par lot)", why);

const h = randomHash(), intrus = registry(net, signer(net, U, "unauthorized"));
let denied = "";
try { await intrus.issueCertificate.staticCall(h); } catch (e) { denied = e.revert?.name || e.message; }
assert.equal(denied, "AccessControlUnauthorizedAccount");
const tx = await intrus.issueCertificate(h, { gasLimit: 120000 }); // envoi forcé, sans simulation préalable
let rc; while (!(rc = await c.ipc(U, "eth_getTransactionReceipt", [tx.hash]))) await c.sleep(300);
assert.equal(Number(rc.status), 0);
assert.equal((await registry(net, provider(net, U)).verifyCertificate(h)).status, 0n);
await open(3003);
await say(`Scénario 4 - Le compte ${ACCOUNTS.unauthorized.address.slice(0, 12)}… sans rôle tente d'émettre\nBloc ${Number(rc.blockNumber)} : transaction annulée (status 0), ${denied}`, 8000);
ok(4, "Compte non autorisé rejeté", `${denied}, reçu status=0 au bloc ${Number(rc.blockNumber)}`);

await say("Scénario 7 - Arrêt du noeud Vérificateur", 1500);
await c.waitSync(net);
await c.stopNode(V); await page.waitForSelector(".off"); await paint();
const h7 = randomHash();
await (await registry(net, signer(net, U, "issuer")).issueCertificate(h7)).wait(CONFIRMATIONS[net.id]);
await say("Scénario 7 - Un diplôme est émis pendant l'arrêt, le réseau continue", 5000);
await c.startNode(net, V); await c.mesh(net); await c.waitSync(net);
assert.equal((await registry(net, provider(net, V)).verifyCertificate(h7)).status, 1n);
await say("Scénario 7 - Vérificateur redémarré : chaîne resynchronisée, nouveau diplôme valide", 7000);
ok(7, "Noeud redémarré resynchronisé", "diplôme émis pendant l'arrêt lu « Valide » après redémarrage");

await c.partition([U], [M, V]);
await say("Scénario 8 - Partition : l'Université est isolée des deux autres noeuds", 1000);
let a, b;
const end = Date.now() + 120000;
do { await c.sleep(1000); [a, , b] = await c.heads(net); } while ((!a.up || !b.up || a.hash === b.hash || Math.min(a.number, b.number) < 1 || b.number - a.number < (net.id === "poa" ? 3 : 0)) && Date.now() < end);
assert.notEqual(a.hash, b.hash);
await say(`Scénario 8 - Deux branches : Université bloc ${a.number}, Ministère et Vérificateur bloc ${b.number}`, 7000);
await c.link(U, M); await c.link(U, V);
await say("Scénario 8 - Reconnexion des noeuds", 1000);
await c.waitSync(net, 150000);
const at = async (n, k) => (await c.ipc(n, "eth_getBlockByNumber", ["0x" + k.toString(16), false]))?.hash;
const lost = [(await at(U, a.number)) !== a.hash && "Université", (await at(V, b.number)) !== b.hash && "Ministère/Vérificateur"].filter(Boolean);
await say(`Scénario 8 - Réseau réuni, une seule chaîne${lost.length ? `\nBranche abandonnée après réorganisation : ${lost.join(", ")}` : ""}`, 8000);
ok(8, "Partition puis reconnexion", `têtes ${a.number}/${b.number} divergentes, puis identiques ; branche réorganisée : ${lost.join(", ") || "aucune"}`);

assert.deepEqual(problems, [], "Erreurs dans le navigateur");
await ctx.close();
if (video) fs.copyFileSync(await page.video().path(), path.join(DATA, "demo.webm"));
await browser.close();
results.sort((x, y) => x.scenario - y.scenario);
save(`scenarios-${net.id}.json`, { date: new Date().toISOString(), network: net.id, results });
for (const [i, f] of proofs.entries()) { const d = path.join(ROOT, "results", "preuves-exemple"); fs.mkdirSync(d, { recursive: true }); if (i < 12) fs.copyFileSync(f, path.join(d, path.basename(f))); }
console.log(`${results.length}/8 scénarios validés`);
process.exit(0);
