import { $, getConfig, NET_NAME } from "/common.js";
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
