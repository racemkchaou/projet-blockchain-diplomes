// Construit docs/rapport.pdf à partir de docs/rapport.md et de results/.
// Usage : node scripts/report/build.mjs   (Python + matplotlib et Chrome ou Edge requis)
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { marked } from "marked";
import { chromium } from "playwright-core";
import { ROOT, DATA } from "../network/config.mjs";

const read = (...p) => fs.readFileSync(path.join(ROOT, ...p), "utf8");
const json = (f) => JSON.parse(read("results", f));
execFileSync(process.platform === "win32" ? "python" : "python3", [path.join(ROOT, "scripts/report/charts.py")], { stdio: "inherit" });

const pow = json("consensus-pow.json"), poa = json("consensus-poa.json"), gas = json("gas-poa.json"), gasPow = json("gas-pow.json");
const dpow = JSON.parse(read("network/deployment-pow.json")), dpoa = JSON.parse(read("network/deployment-poa.json"));
const f = (x, d = 0) => x.toLocaleString("fr-FR", { minimumFractionDigits: d, maximumFractionDigits: d });
const ms = (s) => `${f(s.mean, 2)} ± ${f(s.sd, 2)} s`;
const pc = (s) => `${f(s.mean, 1)} ± ${f(s.sd, 1)} %`;
const g = (n) => gas.rows.find((r) => r.n === n);
const NAMES = ["universite", "ministere", "verificateur"];
const prod = (r) => NAMES.map((n) => r.producers[n] || 0).join(" / ");
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;");
const pre = (s) => `<pre><code>${esc(s)}</code></pre>`;

const gasRows = gas.rows.map((r) => `| ${r.n} | ${f(r.individualTotal)} | ${f(r.perCertificate.mean)} | ${f(r.batchTotal)} | ${f(r.batchPerCertificate)} | ${f(r.individualTotal / r.batchTotal, 1)} | ${r.proofLength} |`).join("\n");
const maxGap = Math.max(...gas.rows.map((r, i) => Math.abs(r.batchTotal - gasPow.rows[i].batchTotal) / r.batchTotal), ...gas.rows.map((r, i) => Math.abs(r.individualTotal - gasPow.rows[i].individualTotal) / r.individualTotal));
const gasSame = ` Le même essai sur le réseau PoW donne des totaux identiques à moins de ${f(Math.ceil(maxGap * 1000) / 10, 1)} % près : le gas dépend du contrat et des données, pas du consensus.`;

function sync(id) {
  const t = read("results", `preuves-sync-${id}.txt`);
  const out = t.split(/\n(?=--- )/).slice(1).map((b) => {
    const get = (re) => (re.exec(b) || [])[1];
    const peers = [...b.matchAll(/^  Geth\/(\w+)\//gm)].map((m) => m[1]);
    return `${b.split("\n")[0]}\n> admin.peers            ${peers.length} pairs : ${peers.join(", ")}\n> eth.blockNumber        ${get(/blockNumber\n\s+(\d+)/)}\n> eth.getBlock(${get(/getBlock\((\d+)\)/)}).hash  ${get(/\.hash\n\s+(0x\w+)/)}`;
  });
  return pre(out.join("\n\n"));
}
const scenarios = "| N° | Scénario | Résultat constaté |\n|---|---|---|\n" + json("scenarios-poa.json").results.map((r) => `| ${r.scenario} | ${r.label} | ✔ ${r.proof} |`).join("\n");
const tests = pre(read("results/tests-hardhat.txt").trim());
const contract = pre(read("contracts/CertificateRegistry.sol"));
const proof = pre(read("results/preuves-exemple/diplome-005.preuve.json"));
const [biblioBody, refsBody] = read("docs/bibliographie.md").split("## Références");
const biblio = biblioBody.replace(/^# .*\n/, "").replace(/^## (\d+)\. /gm, "## 2.$1 ");
const stride = read("docs/stride.md").replace(/^# .*\n/, "").replace("## Lecture des résultats", "## 8.1 Lecture des résultats");
const mime = { svg: "image/svg+xml", png: "image/png" };
const img = (file, cls) => `<img class="${cls}" src="data:${mime[file.split(".").pop()]};base64,${fs.readFileSync(path.join(ROOT, "docs/figures", file)).toString("base64")}" alt="">`;
const archi = `<svg class="archi" viewBox="0 0 720 300" xmlns="http://www.w3.org/2000/svg" font-family="Segoe UI" font-size="13" fill="#191919">
<g fill="none" stroke="#8a97a5" stroke-width="1.5"><path d="M210 150H290M430 150H510M140 185v26H580V185"/></g>
<g fill="#eef4f8" stroke="#0f5a7a"><rect x="70" y="115" width="140" height="70" rx="6"/><rect x="290" y="115" width="140" height="70" rx="6"/><rect x="510" y="115" width="140" height="70" rx="6"/></g>
<g text-anchor="middle"><text x="140" y="140" font-weight="600">Noeud Université</text><text x="140" y="158">compte ISSUER</text><text x="140" y="175" font-size="11" fill="#566473">copie du registre</text>
<text x="360" y="140" font-weight="600">Noeud Ministère</text><text x="360" y="158">compte ADMIN</text><text x="360" y="175" font-size="11" fill="#566473">copie du registre</text>
<text x="580" y="140" font-weight="600">Noeud Vérificateur</text><text x="580" y="158">lecture</text><text x="580" y="175" font-size="11" fill="#566473">copie du registre</text>
<text x="360" y="230" fill="#566473">Liaisons P2P (admin.addPeer) : blocs et transactions</text></g>
<g fill="#fff" stroke="#8a97a5"><rect x="70" y="20" width="140" height="46" rx="6"/><rect x="510" y="20" width="140" height="46" rx="6"/></g>
<g text-anchor="middle"><text x="140" y="48">Service de délivrance</text><text x="580" y="48">Navigateur recruteur</text></g>
<g stroke="#0f5a7a" stroke-width="1.5" fill="none"><path d="M140 66V113M580 66V113"/></g><path d="M135 106h10l-5 9zM575 106h10l-5 9z" fill="#0f5a7a"/>
<text x="150" y="94" font-size="11">transactions signées</text><text x="570" y="94" font-size="11" text-anchor="end">eth_call</text>
<path d="M210 43H510" stroke="#a3251f" stroke-width="1.5" stroke-dasharray="6 4"/><text x="360" y="35" text-anchor="middle" font-size="11">PDF et preuve JSON, remis par le diplômé (hors chaîne)</text>
<text x="360" y="278" text-anchor="middle" font-weight="600">CertificateRegistry : empreintes, racines de Merkle, révocations</text></svg>`;

// ---- Résilience : lecture des journaux, et contrôle que le texte dit bien ce que montrent les données
const R = (n, t) => json(`resilience-${n}-${t}.json`);
const during = (n) => R(n, "T4").events.find((e) => e.msg.startsWith("Partition après")).data;
const side = (n, i) => { const h = during(n)[i]; return `bloc ${h.number}, <code>${h.hash.slice(0, 10)}…</code>, ${h.pending} en attente`; };
const td = (n, i) => during(n)[i].td;
const mined = (n, k) => { const b = R(n, "T4").result.minedIsolated[k]; return b ? `oui, bloc ${b}` : "non"; };
function timeline(t) {
  const row = (n) => { const r = R(n, t), h = r.events.find((e) => e.msg.startsWith("Pendant")).data; return [`bloc ${h[0].number}`, `bloc ${h[2].number}`, r.result.statusIsolated, `${f(r.result.resyncSeconds, 1)} s`, r.result.statusAfter]; };
  const [a, b] = [row("pow"), row("poa")];
  return "| | PoW | PoA Clique |\n|---|---|---|\n" + ["Tête de l'Université pendant la coupure", "Tête du Vérificateur isolé", "Diplôme lu sur le Vérificateur isolé", "Retour à une tête commune", "Même diplôme après reconnexion"].map((l, i) => `| ${l} | ${a[i]} | ${b[i]} |`).join("\n");
}
const must = (c, m) => { if (!c) throw new Error(`Le texte du rapport ne correspond plus aux données : ${m}`); };
{
  const w = R("pow", "T4").result, a = R("poa", "T4").result, t5 = R("poa", "T5").result;
  must(w.reorg.ministere.droppedBlocks > 0 && w.reorg.universite.droppedBlocks === 0 && w.final.H1 === "Valide" && w.final.H2 === "Inconnu" && w.verifierDuring.H2 === "Valide", "T4 PoW");
  must(!a.minedIsolated.H1 && a.minedIsolated.H2 && !a.reorg.universite.droppedBlocks && a.final.H2 === "Valide" && a.final.H1 === "Inconnu", "T4 PoA");
  must(t5.twoStopped.blocks <= 1 && t5.oneStopped.blocks >= 6 && t5.txPending && t5.txRecovered, "T5 PoA");
  must(R("pow", "T5").result.oneStopped.blocks < R("pow", "T5").result.all.blocks, "T5 PoW");
  for (const n of ["pow", "poa"]) must(["T1", "T2"].every((t) => R(n, t).result.status === "Valide" && R(n, t).result.headAfterRestart >= R(n, t).result.headBefore) && R(n, "T3").result.statusIsolated === "Inconnu", `T1-T3 ${n}`);
  must(json("scenarios-poa.json").results.length === 8 && /23 passing/.test(read("results/tests-hardhat.txt")), "tests et scénarios");
}

function fill(md) {
  return md.replace(/\{\{([\s\S]+?)\}\}/g, (_, e) => {
    if (e.startsWith("fig:")) return img(`${e.slice(4)}.svg`, "fig");
    if (e.startsWith("shot:")) return img(`${e.slice(5)}.png`, "shot");
    if (e.startsWith("sync:")) return sync(e.slice(5));
    const v = new Function("ctx", `with(ctx){return (${e})}`)(ctx());
    if (v === undefined || (typeof v === "string" && /NaN|undefined/.test(v))) throw new Error(`Champ vide : ${e}`);
    return v;
  });
}
function ctx() {
  const base = { pow, poa, gas, dpow, dpoa, f, ms, pc, g, prod, gasRows, gasSame, Math, Number, R, side, td, mined, timeline };
  try { Object.assign(base, { biblio, refs: refsBody, stride, archi, scenarios, tests, resilience, contract, proof }); } catch { /* pendant la construction de « resilience » */ }
  return base;
}

const resilience = marked.parse(fill(read("docs/resilience.md")));
const body = fill(read("docs/rapport.md"));
const heads = [];
const renderer = new marked.Renderer();
renderer.heading = function ({ tokens, depth, text }) {
  const id = `s${heads.length}`;
  if (depth <= 2) heads.push({ id, depth, text });
  return `<h${depth} id="${depth <= 2 ? id : ""}">${this.parser.parseInline(tokens)}</h${depth}>`;
};
// Espaces insécables devant la ponctuation double, hors balises et blocs de code
const content = marked.parse(body, { renderer }).split(/(<pre[\s\S]*?<\/pre>|<code[\s\S]*?<\/code>|<svg[\s\S]*?<\/svg>|<[^>]+>)/)
  .map((x, i) => (i % 2 ? x : x.replace(/ ([?:;!%»])/g, "\u00a0$1").replace(/« /g, "«\u00a0"))).join("");
const css = `@page{size:A4;margin:22mm 20mm 20mm}*{box-sizing:border-box}body{font:10.6pt/1.5 "Segoe UI",sans-serif;color:#191919;margin:0}
h1{font-size:20pt;break-before:page;margin:0 0 14pt;color:#0f3f57}h2{font-size:13.5pt;margin:18pt 0 6pt;color:#0f3f57}h3{font-size:11.2pt;margin:13pt 0 4pt}h1,h2,h3{break-after:avoid;line-height:1.25}
p,ul,ol{margin:0 0 8pt}li{margin-bottom:3pt}p,li{orphans:3;widows:3}
table{width:100%;border-collapse:collapse;margin:8pt 0 12pt;font-size:9.2pt;line-height:1.38}th{text-align:left;color:#444;border-bottom:1.2pt solid #0f3f57}th,td{padding:4pt 6pt;vertical-align:top;overflow-wrap:break-word}td{border-bottom:.5pt solid #d5dce3}tr{break-inside:avoid}table{break-inside:avoid}thead{display:table-header-group}
code{font:8.8pt Consolas,monospace;overflow-wrap:anywhere}pre{background:#f4f6f8;border:.5pt solid #d5dce3;border-radius:3pt;padding:7pt 9pt;white-space:pre-wrap;margin:6pt 0 11pt}pre code{font-size:7.9pt;line-height:1.4}
.key{border-left:3pt solid #0f5a7a;padding:2pt 0 2pt 10pt;margin:8pt 0}.fig,.shot,.archi{display:block;width:100%;margin:8pt auto 3pt;break-inside:avoid}.shot{border:.5pt solid #d5dce3;width:auto;max-width:88%;max-height:120mm}.cap{font-size:9pt;color:#566473;break-before:avoid;margin-bottom:12pt}
.cover{height:250mm;display:flex;flex-direction:column}.cover h1{break-before:auto;font-size:27pt;margin:52mm 0 8pt}.cover .sub{font-size:13pt;color:#566473}.cover dl{margin-top:auto;display:grid;grid-template-columns:42mm 1fr;gap:4pt}.cover dt{color:#566473}.cover dd{margin:0}
.toc{break-before:page;line-height:1.36}.toc h1{break-before:auto}.toc a{display:flex;color:inherit;text-decoration:none}.toc a.d1{font-weight:600;margin-top:3.5pt}.toc a.d2{padding-left:14pt;font-size:9.6pt}.toc i{flex:1;border-bottom:.5pt dotted #9aa7b4;margin:0 5pt 4pt}
.stride table{font-size:7.9pt;break-inside:auto}`;
const page = (nums) => `<!doctype html><html lang="fr"><meta charset="utf-8"><title>Rapport de faisabilité - Diplômes sur blockchain privée</title><style>${css}</style><body>
<div class="cover"><div>INSAT · Génie Logiciel, 5e année · Module Blockchain</div><h1>Garantir l'intégrité et l'authenticité des diplômes à l'aide d'une blockchain privée</h1><p class="sub">Rapport de faisabilité</p>
<dl><dt>Groupe</dt><dd>${esc(process.env.GROUPE || "Racem Kchaou, Adem Trabelsi, Mohamed Ala Ben Ayed")}</dd><dt>Chargée de cours</dt><dd>Ilhem Abdelhedi Abdelmoula</dd><dt>Chargée de TP</dt><dd>Jihene Khoualdi</dd><dt>Année universitaire</dt><dd>2026-2027, semestre 1</dd></dl></div>
<div class="toc"><h1>Sommaire</h1>${heads.map((h) => `<a class="d${h.depth}" href="#${h.id}"><span>${marked.parseInline(h.text)}</span><i></i><span>${nums[h.id] || ""}</span></a>`).join("")}</div>
${content.replace(/(<h1 id="\w+">8\. [\s\S]*?)(?=<h1 )/, '<div class="stride">$1</div>')}</body></html>`;

const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || "chrome" });
const tab = await browser.newPage();
const out = path.join(ROOT, "docs/rapport.pdf");
async function render(nums) {
  await tab.setContent(page(nums), { waitUntil: "load" });
  await tab.pdf({ path: out, format: "A4", preferCSSPageSize: true, displayHeaderFooter: true, outline: true, tagged: true, headerTemplate: "<span></span>",
    footerTemplate: '<div style="width:100%;font:8px Segoe UI;color:#666;text-align:center"><span class="pageNumber"></span></div>' });
  return execFileSync("pdftotext", ["-enc", "UTF-8", "-layout", out, "-"], { encoding: "utf8", maxBuffer: 1e8 }).split("\f");
}
// Deux passes : la première situe les titres, la seconde remplit le sommaire.
const norm = (s) => s.replace(/[`*]/g, "").replace(/\s+/g, " ").trim();
let pages = await render({});
const nums = {}; let from = pages.findIndex((p, i) => i > 1 && norm(p).startsWith(norm(heads[0].text)));
for (const h of heads) {
  const k = pages.findIndex((p, i) => i >= from && p.split("\n").map((l) => l.trim().split(/\s{3,}/)[0]).some((l) => norm(l).startsWith(norm(h.text)) || norm(l) && norm(h.text).startsWith(norm(l)) && norm(l).length > Math.min(12, norm(h.text).length - 1)));
  if (k >= 0) { nums[h.id] = k + 1; from = k; } else console.warn("Titre non localisé :", h.text);
}
pages = await render(nums);
await browser.close();
const annex = heads.find((h) => /^(Références|Annexe A)/.test(h.text));
console.log(`${out} : ${pages.length - 1} pages, corps jusqu'à la page ${nums[annex.id] - 1}`);
