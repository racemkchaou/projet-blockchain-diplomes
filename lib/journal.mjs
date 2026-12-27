// Journal des opérations du registre, reconstitué à partir des événements du contrat.
// Signale ce que le contrat autorise mais que personne ne doit ignorer : une attribution de
// rôle postérieure au déploiement, et surtout le cumul ADMIN + ISSUER.
import { ZeroHash, decodeBytes32String, id } from "ethers";

const ROLES = { [ZeroHash]: "ADMIN", [id("ISSUER_ROLE")]: "ISSUER" };
const label = (b32) => { try { return decodeBytes32String(b32) || b32; } catch { return b32; } };

/**
 * Traduit les événements, fournis dans l'ordre de la chaîne : { name, args, tx, ... }.
 * deployTx distingue les rôles accordés par le constructeur de ceux accordés ensuite.
 */
export function toRows(events, deployTx) {
  const roles = new Map(); // compte -> rôles détenus à ce point de la chaîne
  return events.map(({ name, args, ...where }) => {
    const row = (operation, account, detail, alert = null) => ({ ...where, operation, account, detail, alert });
    switch (name) {
      case "CertificateIssued": return row("Émission", args.issuer, args.certHash);
      case "BatchIssued": return row("Émission d'un lot", args.issuer, `${label(args.batchId)} (${args.size} diplômes déclarés)`);
      case "CertificateRevoked":
        return row("Révocation", args.revoker, `${args.certHash}${args.batchId === ZeroHash ? "" : `, lot ${label(args.batchId)}`} - motif : ${args.reason}`);
      case "RoleGranted": {
        const role = ROLES[args.role] ?? args.role, held = (roles.get(args.account) ?? new Set()).add(role);
        roles.set(args.account, held);
        const alert = held.has("ADMIN") && held.has("ISSUER") ? "Cumul des rôles ADMIN et ISSUER"
          : where.tx !== deployTx ? "Rôle accordé après le déploiement" : null;
        return row("Rôle accordé", args.sender, `${role} à ${args.account}`, alert);
      }
      case "RoleRevoked": {
        const role = ROLES[args.role] ?? args.role;
        roles.get(args.account)?.delete(role);
        return row("Rôle retiré", args.sender, `${role} à ${args.account}`);
      }
      default: return row(name, "", "");
    }
  });
}

/** Lit le journal, le plus récent d'abord : les `limit` dernières opérations et toutes les alertes. */
export async function readJournal(reg, deployTx, limit = 50) {
  const provider = reg.runner.provider;
  // Depuis le bloc 0 : une réorganisation peut déplacer le bloc de déploiement noté dans network/.
  const logs = await provider.getLogs({ address: await reg.getAddress(), fromBlock: 0, toBlock: "latest" });
  const events = logs.flatMap((l) => {
    const e = reg.interface.parseLog(l);
    return e ? [{ name: e.name, args: e.args, tx: l.transactionHash, block: l.blockNumber, blockHash: l.blockHash }] : [];
  });
  const all = toRows(events, deployTx);
  const shown = all.filter((r, i) => r.alert || i >= all.length - limit).reverse();
  const times = new Map(); // un seul appel par bloc
  for (const { blockHash } of shown) if (!times.has(blockHash)) times.set(blockHash, provider.getBlock(blockHash));
  const rows = await Promise.all(shown.map(async ({ blockHash, ...r }) => ({ ...r, time: (await times.get(blockHash))?.timestamp ?? null })));
  return { total: all.length, alerts: all.filter((r) => r.alert).length, rows };
}
