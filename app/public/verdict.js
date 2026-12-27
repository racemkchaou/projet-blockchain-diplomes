// Compare la réponse du noeud Vérificateur (statut local) à celle d'un noeud témoin, le Ministère.
// Statuts du contrat : 0 inconnu, 1 valide, 2 révoqué ; null si le témoin n'a pas répondu.
const NAMES = ["Inconnu", "Valide", "Révoqué"];

export function crossCheck(local, witness) {
  // Le recruteur ne dépend que de son propre noeud : un témoin muet n'empêche pas de conclure.
  if (witness === null) return { note: "non effectuée, le noeud du Ministère ne répond pas" };
  const [l, w] = [Number(local), Number(witness)];
  if (l === w) return { note: "même réponse du noeud du Ministère" };
  const note = `réponse différente du noeud du Ministère (${NAMES[w]})`;
  // Une révocation est définitive : si notre noeud la connaît, c'est le témoin qui est en retard.
  if (l === 2) return { note };
  if (w === 2) return { note, conflict: "Le noeud du Ministère indique que ce diplôme est révoqué, ce que votre noeud ignore. N'acceptez pas ce diplôme : votre noeud est sans doute en retard ou isolé." };
  return { note, conflict: `Votre noeud répond « ${NAMES[l]} », celui du Ministère « ${NAMES[w]} ». L'un des deux est en retard ou isolé : réessayez dans quelques secondes avant de conclure.` };
}
