# 1. Contexte et problématique

## 1.1 Le besoin

Un recruteur qui reçoit un diplôme en PDF ne peut pas savoir, en le regardant, s'il est authentique. Il doit contacter l'établissement et attendre une réponse. Or un PDF se modifie en quelques minutes : changer une mention ou un nom ne laisse aucune trace visible.

Deux questions se posent à chaque vérification. **Intégrité** : ce fichier est-il exactement celui que l'université a produit ? **Authenticité** : l'université l'a-t-elle bien émis, et ne l'a-t-elle pas révoqué depuis ?

## 1.2 L'idée étudiée

L'université calcule l'empreinte SHA-256 du diplôme et l'inscrit dans un smart contract, sur une blockchain Ethereum privée que partagent trois acteurs : l'Université, le Ministère et un Vérificateur. Le recruteur recalcule l'empreinte du fichier reçu et interroge son propre noeud. Si un seul bit du fichier a changé, l'empreinte diffère et le registre ne la connaît pas.

## 1.3 Questions de faisabilité

1. Le registre distingue-t-il correctement un diplôme valide, révoqué ou inconnu ?
2. Quel consensus convient à ce réseau : preuve de travail (PoW) ou preuve d'autorité (PoA Clique) ?
3. Combien coûte l'émission d'une promotion, et que gagne-t-on avec un arbre de Merkle ?
4. Que se passe-t-il quand un noeud tombe ou que le réseau se coupe en deux ?

## 1.4 Principaux résultats

<div class="key">

- Les **8 scénarios de validation** passent sur le réseau Clique, dans l'application réelle, et les **23 tests** du contrat réussissent.
- Un lot de 100 diplômes coûte **{{f(g(100).batchTotal)}} gas**, contre **{{f(g(100).individualTotal)}} gas** pour 100 émissions individuelles, soit **{{f(g(100).individualTotal/g(100).batchTotal)}} fois moins**.
- Clique produit un bloc toutes les **{{f(poa.blockTime.mean,1)}} s** (écart-type {{f(poa.blockTime.sd,1)}} s) avec moins de {{f(Math.ceil(Math.max(...poa.cpu.map(c=>c.cpu.mean))))}} % d'un coeur par noeud. Le PoW occupe un coeur entier par mineur, pour des blocs espacés de **{{f(pow.blockTime.mean,1)}} s** en moyenne et très irréguliers (écart-type {{f(pow.blockTime.sd,1)}} s).
- En PoW, une partition de 45 s a **effacé un diplôme déjà confirmé**, avec {{R("pow","T4").result.reorg.ministere.droppedBlocks}} blocs. En Clique, le dernier bloc peut lui aussi être remplacé, même sans panne. L'application attend donc plusieurs confirmations.

</div>

Notre conclusion : la solution est faisable avec Clique, à condition d'attendre plus d'une confirmation avant de remettre un diplôme et de protéger sérieusement la clé de l'émetteur. Le PoW ne convient pas à un réseau de cette taille.

# 2. État de l'art

{{biblio}}

# 3. Architecture de la solution

## 3.1 Les acteurs et leurs noeuds

{{archi}}

<p class="cap">Figure 1. Architecture. Les trois noeuds sont reliés deux à deux ; le recruteur ne dépend que du sien.</p>

| Noeud | Compte de scellement | Autre compte | Rôle dans le contrat | En PoW | En PoA |
|---|---|---|---|---|---|
| Université | sealer1 | issuer | ISSUER | Mine | Signe |
| Ministère | sealer2 | admin | ADMIN (déployeur) | Mine | Signe |
| Vérificateur | sealer3 | aucun | aucun | Suit la chaîne | Signe |

## 3.2 Séparation des pouvoirs

Le sujet attribue le rôle ADMIN au compte déployeur et le rôle ISSUER au compte de l'Université. Nous avons confié le déploiement au Ministère. Aucun acteur ne cumule ainsi les deux rôles : si la clé de l'Université est volée, le Ministère peut lui retirer son droit d'émettre.

Nous avons aussi séparé la clé qui **scelle les blocs** de celle qui **émet les diplômes**. Clique impose de garder le compte de scellement déverrouillé dans le noeud. Si ce compte avait aussi le rôle ISSUER, toute personne ayant accès au RPC local pourrait émettre un diplôme. Ici, ce compte n'a aucun droit dans le contrat.

## 3.3 Ce qui est sur la chaîne et ce qui n'y est pas

| Sur la chaîne | Hors chaîne |
|---|---|
| Empreinte SHA-256 (émission individuelle) | Le PDF |
| Racine de Merkle, identifiant et taille du lot | La liste des empreintes du lot |
| Adresse de l'émetteur, date du bloc | Le nom et le numéro du diplômé |
| Révocation : empreinte, date, motif | Le fichier de preuve JSON, remis au diplômé |

Le motif de révocation est un texte libre et public. L'interface rappelle qu'il ne doit contenir aucune donnée personnelle, mais le contrat ne peut pas le vérifier. Cette limite est reprise au chapitre 9.

## 3.4 Parcours d'un diplôme

1. L'agent de l'Université ouvre sa session avec le mot de passe du keystore, puis choisit un ou plusieurs PDF.
2. Le navigateur calcule les empreintes. Seules celles-ci sont envoyées au service local.
3. Pour une promotion, le service construit l'arbre de Merkle, enregistre la racine et produit une preuve JSON par diplôme.
4. L'Université remet au diplômé son PDF et, le cas échéant, sa preuve.
5. Le recruteur dépose le PDF et la preuve dans l'application de vérification. Son navigateur interroge directement le noeud Vérificateur par `eth_call`.

# 4. Choix techniques

| Choix | Retenu | Raison |
|---|---|---|
| Client Ethereum | Geth 1.11.6 | Accepte Ethash et Clique dans un même binaire. Ethash disparaît en 1.12 et Clique en 1.14 |
| Contrat | Solidity 0.8.28, `evmVersion: "paris"` | Nos réseaux ne connaissent pas `PUSH0`, introduit par Shanghai |
| Bibliothèques | OpenZeppelin 5.1.0 (`AccessControl`, `MerkleProof`) | Code audité, imposé par le sujet |
| Tests | Hardhat 2 | Demandé par le sujet ; réseau local en mémoire |
| Application | HTML et JavaScript, ethers 6, serveur Node sans framework | Voir ci-dessous |
| Scripts | Node.js | Un seul langage pour le réseau, les mesures et l'application ; fonctionne sous Windows et Linux |

**Pourquoi JavaScript plutôt que Python ?** Le recruteur ne doit rien installer. Avec ethers.js, le calcul de l'empreinte, le contrôle de la preuve et la lecture de la chaîne se font dans son navigateur. Le PDF ne sort donc pas de son ordinateur. De plus, le même fichier `lib/merkle.mjs` sert au serveur, au navigateur et aux tests : il n'existe qu'une seule version de la convention de Merkle côté application.

**Pourquoi un service local pour l'émission ?** La clé ISSUER ne doit pas se trouver dans une page web. Elle reste chiffrée dans le keystore de l'Université. Un service qui n'écoute que sur 127.0.0.1 la déchiffre à l'ouverture de session, signe les transactions et n'envoie au noeud que des transactions déjà signées.

## 4.1 Écarts avec les TP précédents

- **`static-nodes.json` est ignoré par Geth 1.11.** Le TP 3 utilisait ce fichier. Nous relions les noeuds avec `admin.addPeer`, émis par nos scripts.
- **`admin` et `personal` ne sont plus exposés en HTTP**, alors que le TP 2 les ouvrait. Nos scripts passent par le canal IPC, accessible seulement depuis la machine.
- **Trois noeuds au lieu de deux**, et un identifiant de réseau distinct par configuration (4242 et 4243) pour qu'une transaction signée pour l'un ne soit pas rejouable sur l'autre.

# 5. Conception et implémentation

## 5.1 Réseau PoW

Le genesis fixe une difficulté initiale de {{f(pow.conditions.genesisDifficulty)}}. Nous l'avons ajustée à la puissance de la machine : un premier essai à 2 000 000 donnait des blocs trop espacés. L'objectif était de viser environ 5 s, soit la période choisie pour Clique, afin que la comparaison porte sur des réseaux de cadence voisine.

Deux noeuds minent, avec un seul thread chacun. Le Vérificateur suit la chaîne sans miner. Il faut au moins deux mineurs pour observer une divergence lors d'une partition.

Ethash demande un fichier d'environ 1 Go par époque (le DAG). Les deux mineurs partagent le même fichier. Nous générons à l'avance les époques 0 et 1 : sinon Geth prépare l'époque suivante en arrière-plan et fausse la mesure du CPU.

## 5.2 Réseau PoA Clique

Avec Clique, des signataires connus se relaient. Le champ `extraData` du genesis contient leurs adresses. Deux paramètres comptent :

- `period: 5` : un bloc toutes les 5 secondes au minimum ;
- `epoch: 30000` : intervalle entre deux points de contrôle.

Un signataire ne peut sceller qu'un bloc sur `floor(N/2) + 1` blocs consécutifs [11]. Avec trois signataires, cela fait un bloc sur deux. Il en faut donc **deux actifs** pour que la chaîne avance. C'est la raison pour laquelle nous avons fait signer les trois noeuds : avec deux signataires seulement, un seul arrêt aurait bloqué le réseau.

Le signataire dont c'est le tour produit un bloc de difficulté 2, les autres un bloc de difficulté 1. En cas de divergence, la branche de plus forte difficulté cumulée l'emporte.

## 5.3 Synchronisation

Les noeuds démarrent avec `--nodiscover` : ils ne se cherchent pas. Nos scripts relient chaque paire dans les deux sens. Voici un extrait de la preuve pour chaque réseau ; les sorties complètes sont dans `results/preuves-sync-pow.txt` et `results/preuves-sync-poa.txt`.

**Réseau PoW**

{{sync:pow}}

**Réseau PoA Clique**

{{sync:poa}}

Dans les deux cas, chaque noeud compte deux pairs, et les trois noeuds donnent **le même hash pour le même numéro de bloc**. Le hash est la vraie preuve : deux noeuds peuvent afficher le même numéro sur des branches différentes, ce que nous observerons au chapitre 7.

## 5.4 Smart contract CertificateRegistry

### Données

```solidity
struct Certificate { address issuer; uint64 issuedAt; }
struct Batch       { bytes32 merkleRoot; address issuer; uint64 issuedAt; uint32 size; }
struct Revocation  { address revoker; uint64 revokedAt; string reason; }

mapping(bytes32 certHash => Certificate) private _certificates;
mapping(bytes32 batchId  => Batch)       private _batches;
mapping(bytes32 merkleRoot => bytes32 batchId) public batchOfRoot;
mapping(bytes32 certHash => Revocation)  private _revocations;
```

`Certificate` tient dans un seul emplacement de stockage de 32 octets (20 pour l'adresse, 8 pour la date). Les émetteurs et les dates des lots suivent la même logique. C'est ce qui limite le coût d'une émission.

### Fonctions

| Fonction | Accès | Rejets |
|---|---|---|
| `issueCertificate(hash)` | ISSUER | empreinte nulle, déjà émise ou déjà révoquée |
| `issueBatch(id, racine, taille)` | ISSUER | valeur vide, identifiant ou racine déjà utilisés |
| `revokeCertificate(hash, motif)` | ISSUER | diplôme inconnu, déjà révoqué, motif vide ou de plus de 128 octets |
| `revokeFromBatch(id, hash, preuve, motif)` | ISSUER | idem, ou preuve incorrecte |
| `verifyCertificate(hash)` | tous, `view` | aucun : renvoie un statut |
| `verifyInBatch(id, hash, preuve)` | tous, `view` | aucun : une preuve incorrecte donne `Unknown` |
| `grantRole`, `revokeRole` | ADMIN | compte non autorisé |

### Quatre décisions de conception

**Révoquer une empreinte, jamais un lot.** Les deux modes d'émission partagent la même table `_revocations`. Révoquer un diplôme d'une promotion ne touche pas les autres. La fonction `revokeFromBatch` exige la preuve de Merkle : l'émetteur ne peut pas révoquer une empreinte qui n'a jamais été émise.

**Un diplôme révoqué l'est même sans preuve.** `verifyCertificate` consulte d'abord les révocations. Un recruteur qui reçoit un diplôme de lot sans sa preuve obtient « Révoqué », et non « Inconnu ».

**L'identifiant de lot est choisi par l'émetteur.** Un compteur aurait été plus simple. Mais après une réorganisation de la chaîne, deux lots pourraient échanger leurs numéros, et les preuves JSON déjà distribuées désigneraient le mauvais lot. Un identifiant comme `INSAT-GL-2026` ne dépend pas de l'ordre des blocs.

**Les erreurs sont typées.** `AlreadyIssued(hash)` coûte moins cher qu'un message texte, et l'application peut le traduire en français.

### Événements

`CertificateIssued`, `BatchIssued` et `CertificateRevoked` retracent chaque opération avec son auteur. Le motif figure dans `CertificateRevoked`. Les champs utiles à la recherche sont indexés. OpenZeppelin ajoute `RoleGranted` et `RoleRevoked`.

## 5.5 Arbre de Merkle

### Convention

| Élément | Calcul |
|---|---|
| Feuille | `keccak256(keccak256(sha256(pdf)))` |
| Noeud | `keccak256(min(a, b) ‖ max(a, b))` |
| Noeud sans voisin | remonté tel quel au niveau supérieur |

**Pourquoi hacher deux fois la feuille ?** Une empreinte et un noeud interne font tous deux 32 octets. Sans distinction, un attaquant pourrait présenter la valeur d'un noeud interne comme un « diplôme », avec une preuve plus courte et pourtant exacte. Le double hachage sépare les deux domaines. Un test vérifie que cette attaque échoue.

**Pourquoi trier les paires ?** La preuve n'a pas besoin d'indiquer si le voisin est à gauche ou à droite. C'est aussi ce qu'attend `MerkleProof` d'OpenZeppelin.

```js
export function hashPair(a, b) {
  const [x, y] = [a.toLowerCase(), b.toLowerCase()].sort();
  return keccak256(concat([x, y]));
}
```

```solidity
function leafOf(bytes32 certHash) public pure returns (bytes32) {
    return keccak256(bytes.concat(keccak256(abi.encode(certHash))));
}
```

### Contrôle de cohérence

Une différence entre les deux implémentations rendrait toutes les preuves invalides. Nous la testons de trois manières : la feuille calculée en JavaScript est comparée à celle du contrat ; chaque preuve est vérifiée par le contrat pour toutes les tailles de 1 à 17, arbres déséquilibrés compris ; le hachage d'une paire est comparé à celui de la bibliothèque officielle `@openzeppelin/merkle-tree`.

### Fichier de preuve

{{proof}}

<p class="cap">Exemple réel, produit pour une promotion fictive de 12 diplômes. Les douze fichiers sont dans <code>results/preuves-exemple/</code>.</p>

## 5.6 Application

Trois pages correspondent à trois acteurs :

- **Délivrance** (port 3001) : émission individuelle, émission d'une promotion, révocation ;
- **Vérification** (port 3002) : dépôt du PDF et de la preuve, résultat ;
- **Supervision** (port 3003) : bloc, hash, pairs et transactions en attente des trois noeuds.

{{shot:issue}}

<p class="cap">Figure 2. Délivrance : émission d'une promotion et liens vers les preuves.</p>

### Ce que répond la vérification

| Résultat | Conditions |
|---|---|
| **Valide** | Empreinte enregistrée, ou preuve exacte pour un lot enregistré, et aucune révocation |
| **Révoqué** | Diplôme identifié et révocation inscrite ; le motif et la date sont affichés |
| **Inconnu ou invalide** | Aucune correspondance, PDF différent de la preuve, preuve altérée, preuve d'un autre contrat |
| **Vérification impossible** | Le noeud ne répond pas. Ce n'est pas un verdict sur le diplôme |

Le quatrième résultat n'était pas demandé. Sans lui, une panne du noeud ferait passer un vrai diplôme pour un faux.

{{shot:verify}}

<p class="cap">Figure 3. Vérification : un diplôme émis par lot, valide.</p>

{{shot:revoked}}

<p class="cap">Figure 4. Vérification : un diplôme révoqué, avec son motif.</p>

### Quatre précautions

**L'adresse du contrat ne vient jamais de la preuve.** Le fichier JSON contient une adresse, comme le demande le sujet. S'y fier serait une faille : un faussaire déploierait son propre registre et fournirait une preuve qui le désigne. L'application compare cette adresse à la sienne et refuse la preuve si elles diffèrent.

**Le contrat a le dernier mot.** Le navigateur contrôle la preuve pour expliquer l'échec, puis le contrat la vérifie de nouveau.

**Une émission n'est annoncée qu'après plusieurs blocs** (deux en PoA, six en PoW). La section 7.2 explique pourquoi.

**Un état ancien est signalé.** Si le dernier bloc du noeud date de plus de deux minutes, l'application avertit qu'une révocation récente peut manquer.

# 6. Tests fonctionnels

## 6.1 Tests unitaires du contrat

Les huit cas exigés portent un numéro dans la suite de tests. Quinze autres couvrent les rôles, les cas limites et la cohérence de Merkle.

{{tests}}

Les 23 tests réussissent sur le réseau local de Hardhat, configuré avec les règles de Londres comme nos réseaux privés.

## 6.2 Scénarios de validation

Le script `scripts/demo.mjs` pilote l'application dans un vrai navigateur et vérifie chaque résultat. Il a été exécuté sur le réseau Clique, avec le contrat déployé.

{{scenarios}}

Deux contrôles vont plus loin que l'interface. Pour le scénario 6, la preuve altérée est aussi soumise directement au contrat. Pour le scénario 4, la transaction non autorisée est réellement envoyée, sans simulation préalable : elle entre dans un bloc avec le statut 0, et l'empreinte reste inconnue.

# 7. Résultats expérimentaux

## 7.1 Conditions de mesure

| Élément | Valeur |
|---|---|
| Processeur | {{pow.conditions.cpu}} ({{pow.conditions.logicalCores}} coeurs logiques) |
| Mémoire | {{f(pow.conditions.ramGB,1)}} Go, partagée avec les programmes courants du poste |
| Système | Windows 10 |
| Geth | {{pow.conditions.geth}}, trois processus sur la même machine |
| PoW | difficulté initiale {{f(pow.conditions.genesisDifficulty)}}, 2 mineurs, 1 thread chacun |
| PoA | Clique, période {{poa.conditions.cliquePeriod}} s, 3 signataires |

**Méthode.** Le temps de bloc vient des horodatages des en-têtes. Le délai de confirmation va de l'envoi de la transaction à la lecture de son reçu sur le noeud Vérificateur. Une attente aléatoire de 0 à 5 s précède chaque envoi, pour ne pas toujours tomber juste après un bloc. Le CPU est le temps processeur de chaque processus Geth, relevé toutes les 5 s ; 100 % correspond à un coeur logique occupé en permanence. Les écarts-types sont ceux d'un échantillon (n − 1).

## 7.2 Comparaison des consensus

| Mesure | PoW | PoA Clique |
|---|---|---|
| Temps entre deux blocs | {{ms(pow.blockTime)}} | {{ms(poa.blockTime)}} |
| Minimum et maximum | {{f(pow.blockTime.min)}} s et {{f(pow.blockTime.max)}} s | {{f(poa.blockTime.min)}} s et {{f(poa.blockTime.max)}} s |
| Nombre d'intervalles | {{pow.blockTime.n}} | {{poa.blockTime.n}} |
| Délai de confirmation | {{ms(pow.confirmation)}} | {{ms(poa.confirmation)}} |
| Nombre de transactions | {{pow.confirmation.n}} | {{poa.confirmation.n}} |
| CPU Université | {{pc(pow.cpu[0].cpu)}} | {{pc(poa.cpu[0].cpu)}} |
| CPU Ministère | {{pc(pow.cpu[1].cpu)}} | {{pc(poa.cpu[1].cpu)}} |
| CPU Vérificateur | {{pc(pow.cpu[2].cpu)}} | {{pc(poa.cpu[2].cpu)}} |
| Mémoire d'un producteur | {{f(pow.cpu[0].rssMB)}} Mo (DAG partagé compris) | {{f(poa.cpu[0].rssMB)}} Mo |
| Blocs par noeud (U / M / V) | {{prod(pow)}} | {{prod(poa)}} |

<p class="cap">Tableau de comparaison. Moyenne ± écart-type.</p>

### Temps de bloc

{{fig:blocs}}

<p class="cap">Figure 5. Intervalles entre blocs. Chaque point est une mesure ; le trait vertical est la moyenne.</p>

Clique est réglé par une horloge : ses intervalles sont presque tous égaux à la période. En PoW, trouver un bloc est un tirage au sort. La théorie prévoit une loi exponentielle, dont l'écart-type est égal à la moyenne. Nous mesurons {{f(pow.blockTime.sd,1)}} s d'écart-type pour {{f(pow.blockTime.mean,1)}} s de moyenne, ce qui est du même ordre. Un intervalle a même atteint {{f(pow.blockTime.max)}} s.

Avec {{pow.blockTime.n}} intervalles et une telle dispersion, l'incertitude sur la moyenne PoW est d'environ ± {{f(1.96*pow.blockTime.sd/Math.sqrt(pow.blockTime.n),1)}} s (à 95 %). La moyenne exacte dépend surtout de la difficulté et de la machine. C'est l'**irrégularité** qui est propre au PoW.

### Délai de confirmation

{{fig:confirmation}}

<p class="cap">Figure 6. Délai entre l'envoi d'une transaction et son reçu.</p>

En PoA, le délai dépend seulement de l'instant d'envoi par rapport au prochain bloc : il reste entre {{f(poa.confirmation.min,1)}} et {{f(poa.confirmation.max,1)}} s. En PoW, il va de {{f(pow.confirmation.min,1)}} à {{f(pow.confirmation.max,1)}} s. Pour un agent qui émet un diplôme, l'attente en PoA est courte et prévisible.

Ce délai correspond à **une** confirmation. La suite montre qu'elle ne suffit pas.

### Une confirmation ne suffit pas, même en Clique

Pendant les 21 blocs de la mesure Clique, sans aucun incident provoqué, les journaux de Geth signalent **deux réorganisations d'un bloc** (aux hauteurs 164 et 167). Elles sont listées dans `results/reorganisations.txt`. Le mécanisme est normal : un signataire hors tour publie parfois son bloc (difficulté 1) juste avant que celui dont c'est le tour ne publie le sien (difficulté 2). Le second remplace le premier.

Nous l'avons découvert par un échec de test. Au bloc 228, l'Université avait scellé hors tour un bloc contenant un diplôme. Le Vérificateur, qui venait de redémarrer, a scellé à son tour un bloc 228 vide. Le diplôme, dont l'Université avait déjà reçu la confirmation, a alors été lu « Inconnu », puis a été réinscrit au bloc 229.

Notre première version de l'application annonçait « Diplôme émis » dès le premier bloc : c'était une erreur. Elle attend désormais **deux blocs en PoA**, donc deux signataires différents sur trois, et six en PoW. Cela réduit fortement le risque sans l'annuler : Clique n'a pas de finalité au sens strict. L'émission d'un diplôme prend ainsi une dizaine de secondes au lieu de cinq.

### Charge CPU

{{fig:cpu}}

<p class="cap">Figure 7. Charge CPU moyenne par noeud.</p>

Chaque mineur PoW occupe un coeur en permanence, même sans aucune transaction. Ce calcul est le mécanisme de sécurité : l'arrêter reviendrait à arrêter la chaîne. Le Vérificateur, qui ne mine pas, reste à {{f(pow.cpu[2].cpu.mean,1)}} %. La différence vient donc du minage, et non du traitement des blocs. En Clique, sceller un bloc revient à calculer une signature.

Le Vérificateur est interrogé plusieurs fois par seconde par notre script de mesure. Ses valeurs incluent donc cette charge, dans les deux configurations. C'est pourquoi il dépasse légèrement les deux autres noeuds en PoA.

## 7.3 Coût de l'émission

Les valeurs viennent du champ `gasUsed` des reçus, sur le réseau Clique.{{gasSame}}

| Diplômes | Individuel, total | Par diplôme | Lot, total | Par diplôme | Rapport | Taille de preuve |
|---:|---:|---:|---:|---:|---:|---:|
{{gasRows}}

{{fig:gas}}

<p class="cap">Figure 8. Gas total selon la taille de la promotion.</p>

**Émission individuelle.** Le coût est proportionnel au nombre de diplômes : environ {{f(g(100).perCertificate.mean)}} gas chacun. Il se compose surtout du coût fixe d'une transaction (21 000 gas) et de l'écriture d'un nouvel emplacement de stockage (22 100 gas). Les écarts de quelques unités viennent des octets nuls de l'empreinte, facturés 4 gas au lieu de 16.

**Émission par lot.** Le coût est constant, à {{f(g(100).batchTotal)}} gas, car seule la racine est inscrite. Il dépasse celui d'une émission individuelle, puisqu'un lot occupe plus d'emplacements de stockage. **Le lot devient rentable dès deux diplômes** : deux émissions individuelles coûtent environ {{f(2*g(100).perCertificate.mean)}} gas.

**Durée.** Cent émissions individuelles ont occupé {{g(100).individualBlocks}} blocs et {{f(g(100).individualSeconds,0)}} s ; le lot, une transaction et {{f(g(100).batchSeconds,0)}} s. À cette échelle, le temps n'est pas l'argument principal. Sur un réseau privé, le gas n'est pas payé en argent réel non plus. Il mesure la place occupée dans les blocs et la croissance de l'état, que chaque noeud conserve indéfiniment.

**La contrepartie.** Le diplômé doit conserver un second fichier. S'il perd sa preuve, son diplôme ne peut plus être vérifié, sauf si l'Université a gardé la liste des empreintes. La preuve reste courte : {{g(100).proofLength}} hashs au plus pour 100 diplômes, et elle ne croît que comme le logarithme de la promotion.

| Autre opération | Gas |
|---|---:|
| Déploiement du contrat | {{f(gas.deployment)}} |
| Révocation d'un diplôme individuel | {{f(gas.revokeSingle)}} |
| Révocation dans un lot de 100 | {{f(gas.revokeBatch100)}} |
| Vérification (`eth_call`) | 0 pour l'utilisateur |

Révoquer dans un lot coûte un peu plus cher, car la preuve est transmise et recalculée par le contrat.

## 7.4 Tests de résilience

Chaque test suit le même protocole : vérifier que les noeuds ont la même tête, provoquer l'incident, émettre une transaction, relever l'état de chaque noeud, réparer, puis mesurer le temps nécessaire pour retrouver une tête commune. Les journaux complets sont dans `results/resilience-*.json`.

{{resilience}}

## 7.5 Synthèse

| Critère | PoW | PoA Clique |
|---|---|---|
| Régularité des blocs | Faible | Forte |
| Charge CPU | Un coeur par mineur | Négligeable |
| Arrêt d'un producteur | Continue, plus lentement | Continue avec 2 signataires sur 3 |
| Arrêt de deux producteurs | Bloqué ici (2 mineurs) | Bloqué jusqu'au retour d'un signataire |
| Partition | Les deux côtés avancent | Seul le côté majoritaire avance |
| Diplôme effacé par une partition | Possible dans les deux groupes, sur plusieurs blocs | Un bloc au plus, côté minoritaire |
| Remplacement du dernier bloc sans panne | Observé une fois, hors mesure (bloc 74) | Observé : 2 fois en 21 blocs |
| Qui peut réécrire l'histoire ? | Qui a plus de puissance de calcul | Une majorité de signataires connus |

**Clique est le choix adapté.** La sécurité du PoW vient de la puissance de calcul engagée. Sur un réseau de deux mineurs à un thread, elle est presque nulle : un ordinateur un peu plus puissant suffirait à réécrire la chaîne. Clique remplace cette puissance par l'identité des signataires, ce qui correspond à la réalité d'un consortium d'institutions qui se connaissent.

# 8. Analyse des menaces

{{stride}}

# 9. Limites

**Le registre ne juge pas le contenu.** Il prouve qu'un fichier a été émis par un compte autorisé. Il ne prouve pas que le diplôme était mérité. Une émission frauduleuse par un agent habilité sera « Valide ».

**Une révocation peut arriver en retard.** Un noeud isolé répond avec un état ancien. L'application affiche le bloc lu et prévient au-delà de deux minutes, mais elle ne peut pas connaître ce que le noeud ignore.

**Clique n'offre pas de finalité.** Le dernier bloc peut être remplacé en fonctionnement normal, et davantage après une partition. L'application attend deux blocs, ce qui réduit le risque sans le supprimer. En PoW, six blocs ne protègent pas d'une coupure longue.

**Un lot ne se révoque pas en une fois.** Le sujet demande une révocation par diplôme. Si une racine frauduleuse était enregistrée, il faudrait révoquer chaque diplôme un par un, à condition de connaître les empreintes.

**Tout émetteur peut révoquer.** Avec une seule université, cela ne pose pas de problème. Avec plusieurs, il faudrait réserver la révocation à l'établissement d'origine.

**La confidentialité n'est pas totale.** Une empreinte ne révèle pas le contenu, mais permet de tester une hypothèse : qui connaît le modèle exact du document et les données d'une personne pourrait recalculer le fichier.

**Les mesures ont leurs limites.** Les trois noeuds tournent sur un seul ordinateur : la latence du réseau est quasi nulle, et les mineurs se partagent un même processeur. Chaque test de résilience a été exécuté une fois par configuration ; il montre un comportement, pas une statistique. L'issue d'une partition en PoW dépend du hasard.

**Geth 1.11 n'est plus maintenu**, et les versions récentes ne prennent plus en charge Clique. Un déploiement réel devrait changer de client.

# 10. Perspectives d'amélioration

| Priorité | Amélioration | Limite traitée |
|---|---|---|
| 1 | Protéger la clé ISSUER par un module matériel et exiger deux validations par émission | Vol de clé, fraude interne |
| 2 | Passer à un consensus à finalité immédiate, comme QBFT avec Hyperledger Besu, et à quatre validateurs au moins | Réorganisations, fin du support de Clique |
| 3 | Revérifier chaque émission quelques minutes plus tard et réémettre si elle a disparu | Diplôme effacé après une partition |
| 4 | Faire interroger deux noeuds par l'application de vérification et comparer leurs réponses | Réponse périmée |
| 5 | Ajouter un sel aléatoire à chaque PDF | Test d'hypothèse sur l'empreinte |
| 6 | Gérer plusieurs universités, chacune maîtresse de ses diplômes et de ses lots | Passage à l'échelle nationale |
| 7 | Adopter le format Verifiable Credentials du W3C | Compatibilité avec EBSI et Blockcerts v3 |

Pour le point 2, quatre validateurs sont nécessaires pour qu'un protocole de type BFT tolère un validateur défaillant (N ≥ 3f + 1).

# 11. Conclusion

Le prototype répond au besoin initial. Un recruteur vérifie un diplôme en quelques secondes, sans compte, sans frais et sans contacter l'université. Un fichier modifié est rejeté, une révocation est visible avec son motif, et un compte non autorisé ne peut rien émettre.

L'arbre de Merkle ramène le coût d'une promotion à celui d'une seule transaction. Il est rentable dès deux diplômes. En échange, le diplômé doit conserver sa preuve.

La comparaison des consensus est nette. Sur trois noeuds, le PoW coûte un coeur par mineur, produit des blocs irréguliers et a effacé un diplôme confirmé lors d'une simple coupure de 45 secondes. Clique est régulier et économe. Il n'est pas exempt de réorganisations, mais elles restent courtes : deux confirmations suffisent en pratique, là où le PoW n'offre aucune borne.

Le principal enseignement est ailleurs. La blockchain protège ce qui est déjà inscrit ; elle ne contrôle pas ce que l'on y inscrit. La valeur du système dépend donc d'abord de la protection de la clé de l'émetteur et des contrôles humains qui précèdent chaque émission.

# Références

{{refs}}

# Annexe A. Reproduire les résultats

Le fichier `README.md` donne la procédure complète. En résumé :

```sh
npm ci && npm run compile && npm test
npm run setup
npm run net:start poa && npm run deploy poa
npm run diplomas 14 && npm run app poa
node scripts/demo.mjs poa
node scripts/experiments/consensus.mjs poa
node scripts/experiments/gas.mjs poa
node scripts/experiments/resilience.mjs poa
```

# Annexe B. Contrats déployés

| | PoW | PoA |
|---|---|---|
| chainId | {{dpow.chainId}} | {{dpoa.chainId}} |
| Adresse | `{{dpow.address}}` | `{{dpoa.address}}` |
| Bloc | {{dpow.block}} | {{dpoa.block}} |
| ADMIN | `{{dpow.admin}}` | `{{dpoa.admin}}` |
| ISSUER | `{{dpow.issuer}}` | `{{dpoa.issuer}}` |

L'adresse est la même sur les deux réseaux, car elle se calcule à partir du compte déployeur et de son nonce, identiques dans les deux cas. Le chainId évite toute confusion entre les deux.

# Annexe C. Code du smart contract

{{contract}}
