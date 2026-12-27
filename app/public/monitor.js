import { $, show, getConfig, NET_NAME } from "/common.js";
const cfg = await getConfig();
$("net").textContent = `${NET_NAME[cfg.network]} - chainId ${cfg.chainId}`;
async function refresh() {
  try {
    const hs = await (await fetch("/api/heads")).json(), up = hs.filter((h) => h.up);
    $("rows").replaceChildren(...hs.map((h) => {
      const tr = document.createElement("tr");
      for (const v of h.up ? [h.label, h.number, h.hash, h.peers, h.pending] : [h.label, "arrêté", "", "", ""]) { const td = tr.insertCell(); td.textContent = v; if (/^0x/.test(v)) td.className = "mono"; if (v === "arrêté") td.className = "off"; }
      return tr;
    }));
    const same = up.length > 0 && up.every((h) => h.hash === up[0].hash);
    $("sync").textContent = up.length < hs.length ? `${up.length} noeud(s) sur ${hs.length} en marche` : up.some((h) => h.peers < hs.length - 1) ? "Réseau partitionné" : same ? "Les trois noeuds ont la même tête" : "Propagation d'un bloc en cours";
  } catch { $("sync").textContent = "Service de supervision injoignable"; }
  setTimeout(refresh, 500);
}
refresh();

// Journal : événements du contrat lus sur le noeud du Ministère. Les alertes portent sur les rôles.
async function refreshJournal() {
  try {
    const j = await (await fetch("/api/journal")).json();
    if (!j.up) show($("journal-state"), "Noeud Ministère injoignable : le journal affiché n'est plus à jour.", "err");
    else {
      show($("journal-state"), `${j.total} opérations. ${j.alerts ? `${j.alerts} alerte(s) sur les rôles : à vérifier auprès de l'ADMIN.` : "Aucune alerte sur les rôles."}`, j.alerts ? "err" : "ok");
      $("journal").replaceChildren(...j.rows.map((r) => {
        const tr = document.createElement("tr");
        if (r.alert) tr.className = "alert";
        for (const v of [r.time ? new Date(r.time * 1000).toLocaleString("fr-FR") : "", r.block, r.alert ? `${r.operation} - ${r.alert}` : r.operation, r.account, r.detail]) tr.insertCell().textContent = v;
        tr.cells[3].className = tr.cells[4].className = "mono";
        return tr;
      }));
    }
  } catch { show($("journal-state"), "Service de supervision injoignable", "err"); }
  setTimeout(refreshJournal, 5000);
}
refreshJournal();
