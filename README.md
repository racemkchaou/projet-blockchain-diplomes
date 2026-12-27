# CertificateRegistry : diplômes vérifiables sur blockchain privée

Projet TP Blockchain, INSAT GL5, 2026-2027. Groupe : Racem Kchaou, Adem Trabelsi, Mohamed Ala Ben Ayed.

Le registre conserve l'empreinte SHA-256 des diplômes (ou la racine de Merkle d'une promotion) sur un réseau Ethereum privé à trois noeuds : Université, Ministère, Vérificateur. Les PDF restent hors chaîne.

## Prérequis

| Outil | Version utilisée |
|---|---|
| Geth | **1.11.6** (dernière branche acceptant à la fois Ethash et Clique) |
| Node.js | 22.14 (20 minimum) |
| Chrome ou Edge | pour `scripts/demo.mjs` uniquement |
| Espace disque / RAM | 3 Go / 2 Go libres pour le PoW (DAG Ethash) |

Placez l'exécutable Geth dans `.data/bin/`, ou indiquez son chemin dans la variable `GETH_BIN`.
Windows : <https://gethstore.blob.core.windows.net/builds/geth-windows-amd64-1.11.6-ea9e62ca.zip>

```sh
npm ci
npm run compile
npm test
```

Ces trois commandes ne demandent pas Geth. GitHub les exécute aussi à chaque envoi (`.github/workflows/tests.yml`, onglet Actions).

## Lancer un réseau

```sh
npm run setup                 # genesis, keystores, initialisation des 3 noeuds (pow et poa)
npm run net:start poa         # ou pow ; démarre et relie les noeuds par admin.addPeer
npm run net:status poa        # admin.peers, eth.blockNumber, hash d'un même bloc sur chaque noeud
npm run deploy poa            # adresse écrite dans network/deployment-poa.json
npm run net:stop poa
```

Avant le premier lancement du PoW, générez les DAG (environ 1 minute chacun). Sinon les mineurs s'en chargent au démarrage et faussent les mesures :

```sh
.data/bin/geth makedag 0 .data/ethash
.data/bin/geth makedag 30000 .data/ethash
```

Ne lancez qu'un réseau à la fois sur une machine de 8 Go. Pour repartir de zéro : `npm run setup -- poa --reset`.

| | PoW | PoA (Clique) |
|---|---|---|
| chainId / networkid | 4242 | 4243 |
| RPC HTTP (Université, Ministère, Vérificateur) | 8042, 8043, 8044 | 8142, 8143, 8144 |
| P2P | 30303 à 30305 | 30313 à 30315 |
| Production des blocs | Université et Ministère minent | les trois noeuds signent, période 5 s |

## Application

```sh
npm run diplomas 14           # diplômes PDF fictifs dans .data/diplomes
npm run app poa
```

- <http://localhost:3001> : délivrance (Université). Mot de passe de démonstration : `demo-insat-gl5`
- <http://localhost:3002> : vérification (recruteur), par `eth_call` direct vers le noeud Vérificateur. Le noeud Ministère sert de témoin : si les réponses diffèrent, la page affiche « Réponses divergentes » ; s'il est arrêté, la vérification reste possible
- <http://localhost:3003> : supervision des trois noeuds et journal du registre (émissions, révocations, rôles)

Les 8 scénarios de validation, exécutés et vérifiés dans le navigateur :

```sh
node scripts/demo.mjs poa             # ajoutez --video pour enregistrer .data/demo.webm
```

### Preuves perdues

Les preuves d'un lot se reconstruisent à partir des PDF d'origine. L'outil recalcule l'arbre, le compare à la racine inscrite dans le contrat et n'écrit rien si elle diffère :

```sh
node scripts/proofs.mjs rebuild poa INSAT-GL-2026 chemin/des/pdf     # écrit dans chemin/des/pdf/preuves
node scripts/proofs.mjs check diplome-002.pdf diplome-002.preuve.json   # contrôle de Merkle seul, sans noeud
```

- `--racine 0x…` : racine déjà connue (affichée à l'émission), pour travailler sans noeud
- `--ordre liste.txt` : ordre d'émission, un nom de fichier par ligne. L'application trie désormais les PDF par nom ; cette option ne sert qu'aux lots plus anciens ou aux fichiers renommés

## Expérimentations

Réseau démarré et contrat déployé. Les résultats sont écrits dans `results/`.

```sh
node scripts/experiments/consensus.mjs poa    # temps de bloc, confirmation, CPU
node scripts/experiments/gas.mjs poa          # individuel contre lot
node scripts/experiments/resilience.mjs poa   # T1 à T5 ; « … poa T4 » pour un seul test
node scripts/report/build.mjs                 # graphiques et rapport PDF
```

Raccourcis équivalents : `npm run demo poa`, `npm run exp:consensus poa`, `npm run exp:gas poa`, `npm run exp:resilience poa`, `npm run report`.

Le rapport demande aussi Python avec matplotlib.

## Organisation du dépôt

```
contracts/            CertificateRegistry.sol
test/                 tests Hardhat (les huit cas demandés sont numérotés [1] à [8] dans CertificateRegistry.test.mjs)
lib/merkle.mjs        arbre et preuves de Merkle, partagés par le serveur et le navigateur
lib/journal.mjs       journal des événements du contrat et alertes sur les rôles
lib/proofs.mjs        fichiers de preuve JSON : création, reconstruction, contrôle
network/              genesis et adresses déployées
scripts/network/      configuration, démarrage, arrêt, état des noeuds
scripts/experiments/  mesures
app/                  délivrance, vérification, supervision
results/              données brutes et exemples de preuves JSON
docs/                 note bibliographique, STRIDE, rapport
```

## Convention de Merkle

- feuille = `keccak256(keccak256(sha256(pdf)))`
- noeud = `keccak256(min(a,b) || max(a,b))`
- un noeud sans voisin remonte tel quel

## Sécurité

Les comptes viennent de la phrase publique `test test … junk`, pour que le genesis soit reproductible. **Ces clés sont connues de tous : ne les utilisez jamais hors de ce TP.** Les variables `MNEMONIC` et `KEYSTORE_PASSWORD` permettent d'en choisir d'autres avant `npm run setup`.

Limites à connaître :

- **Rôles.** Au déploiement, aucun compte ne cumule ADMIN et ISSUER. Le contrat n'interdit pas pour autant à l'ADMIN de s'attribuer ensuite le rôle ISSUER avec `grantRole` ; l'opération laisse une trace publique (événement `RoleGranted`), que la supervision signale en alerte. L'alerte informe, elle n'empêche rien.
- **Preuves de lot.** Le service ne conserve pas les fichiers JSON. Téléchargez-les dès l'émission et gardez les PDF sous leur nom d'origine : `scripts/proofs.mjs` peut alors les reconstruire (voir « Preuves perdues »). Sans les PDF, elles sont définitivement perdues.

Différences volontaires avec le TP 2 : `admin` et `personal` ne sont pas exposés en HTTP, et `static-nodes.json` est remplacé par `admin.addPeer`, car Geth 1.11 ignore ce fichier.
