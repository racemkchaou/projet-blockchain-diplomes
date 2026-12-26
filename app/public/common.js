export const $ = (id) => document.getElementById(id);
/** SHA-256 calculé dans le navigateur : le PDF n'est jamais envoyé. */
export async function sha256(file) {
  const d = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  return "0x" + [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
export async function isPdf(file) {
  return new TextDecoder().decode(await file.slice(0, 5).arrayBuffer()) === "%PDF-";
}
export function show(el, text, kind = "") { el.textContent = text; el.className = `msg ${kind}`; }
export const getConfig = async () => (await fetch("/api/config")).json();
export const NET_NAME = { pow: "Preuve de travail (PoW)", poa: "Preuve d'autorité (Clique)" };
