import { $, sha256, isPdf, show, getConfig, NET_NAME } from "/common.js";
let token = "";
const cfg = await getConfig();
$("net").textContent = `Université - ${NET_NAME[cfg.network]} - contrat ${cfg.address}`;

async function post(url, body) {
  const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error);
  return j;
}
async function hashPdf(file) {
  if (!(await isPdf(file))) throw new Error(`${file.name} n'est pas un PDF.`);
  return sha256(file);
}
function form(id, busy, fn) {
  const box = $(id), msg = box.querySelector(".msg"), btn = box.querySelector("button");
  box.querySelector("form").addEventListener("submit", async (e) => {
    e.preventDefault(); btn.disabled = true; show(msg, busy);
    try { show(msg, await fn(), "ok"); } catch (err) { show(msg, err.message, "err"); }
    btn.disabled = false;
  });
}
const mined = (r) => `Bloc ${r.block} (${r.confirmations} confirmations), gas ${r.gasUsed.toLocaleString("fr-FR")}\nTransaction ${r.tx}`;

form("login", "Déchiffrement du keystore…", async () => {
  const r = await post("/api/login", { password: $("pw").value });
  token = r.token; $("pw").value = ""; $("work").hidden = false;
  return `Compte ouvert : ${r.account}`;
});
form("single", "Enregistrement en cours, en attente de confirmations…", async () => {
  const h = await hashPdf($("f1").files[0]);
  return `Diplôme émis.\nSHA-256 ${h}\n${mined(await post("/api/issue", { certHash: h }))}`;
});
form("batch", "Construction de l'arbre et enregistrement de la racine…", async () => {
  $("proofs").replaceChildren();
  // Tri par nom : l'ordre du sélecteur de fichiers varie, or il détermine la racine.
  // Avec les mêmes PDF, scripts/proofs.mjs peut ainsi reconstruire des preuves perdues.
  const files = [...$("f2").files].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)), hashes = [];
  for (const f of files) hashes.push(await hashPdf(f));
  const r = await post("/api/batch", { label: $("bid").value, hashes });
  const table = document.createElement("table");
  table.innerHTML = "<thead><tr><th>Diplôme</th><th>Preuve à remettre au diplômé</th></tr></thead><tbody></tbody>";
  files.forEach((f, i) => {
    const a = document.createElement("a"), name = f.name.replace(/\.pdf$/i, "") + ".preuve.json";
    a.href = URL.createObjectURL(new Blob([JSON.stringify(r.proofs[i], null, 2)], { type: "application/json" }));
    a.download = name; a.textContent = name;
    const row = table.tBodies[0].insertRow();
    row.insertCell().textContent = f.name; row.insertCell().append(a);
  });
  $("proofs").append(table);
  return `Lot de ${files.length} diplômes émis en une transaction.\nRacine ${r.root}\n${mined(r)}`;
});
form("revoke", "Révocation en cours, en attente de confirmations…", async () => {
  const h = await hashPdf($("f3").files[0]);
  const pf = $("p3").files[0];
  let proof = null;
  if (pf) try { proof = JSON.parse(await pf.text()); } catch { throw new Error("Le fichier de preuve n'est pas un JSON valide."); }
  return `Diplôme révoqué.\n${mined(await post("/api/revoke", { certHash: h, reason: $("why").value, proof }))}`;
});
