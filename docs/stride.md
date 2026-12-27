# Analyse des menaces (STRIDE)

**Actifs à protéger** : la clé ISSUER, la clé ADMIN, les clés de scellement, l'état du registre, les PDF des diplômés.

**Frontières de confiance** : navigateur du recruteur / noeud Vérificateur ; navigateur de l'Université / service de délivrance ; application / RPC du noeud ; noeud / noeud (P2P).

La colonne « Risque » croise vraisemblance et impact *après* prise en compte des protections existantes. C'est une appréciation des auteurs, pas une mesure.

| N° | Menace | STRIDE | Conséquences | Protections existantes | Améliorations | Risque |
|---|---|---|---|---|---|---|
| M1 | **Falsification d'un diplôme** : PDF inventé, ou preuve JSON désignant un faux contrat | S, T | Un recruteur embauche sur la foi d'un faux | L'empreinte n'existe pas dans le registre : « Inconnu ». L'adresse du contrat et le chainId viennent de la configuration du vérificateur, jamais de la preuve. La feuille à double hachage empêche de présenter un noeud interne comme un diplôme | Publier l'adresse officielle du contrat par un canal authentifié (site du ministère) | Faible |
| M2 | **Modification d'un PDF** authentique | T | Mention ou nom altérés | SHA-256 : un seul bit modifié change l'empreinte (scénario 2) | Afficher au recruteur les champs signés pour l'aider à comparer | Faible |
| M3 | **Vol de la clé de l'émetteur** | S, E | L'attaquant émet et révoque au nom de l'Université | Keystore chiffré, mot de passe saisi à chaque session, clé distincte de celle qui scelle les blocs, retrait du rôle par l'ADMIN (testé) ; journal de chaque émission en supervision | Module matériel (HSM), signature à plusieurs, double validation, notification active à chaque émission | **Élevé** |
| M4 | **Émission frauduleuse** par un agent légitime | S, R, E | Diplôme indu mais « Valide » | Rôle ISSUER obligatoire ; événements signés, horodatés et visibles des trois acteurs : l'émetteur ne peut pas nier ; journal lu sur le noeud du Ministère, avec alerte sur tout rôle accordé après le déploiement | Validation à deux personnes ; rapprochement avec la scolarité ; révocation d'un lot entier | **Élevé** |
| M5 | **Révocation non autorisée** | T, D, E | Un diplômé perd injustement la preuve de son titre | `onlyRole(ISSUER_ROLE)`, motif obligatoire, événement `CertificateRevoked`, émission préalable exigée | Délai de contestation ; réactivation par décision conjointe ADMIN + ISSUER | Moyen |
| M6 | **Indisponibilité d'un noeud** | D | Vérification impossible ou blocs ralentis | Trois copies de la chaîne ; Clique tolère un signataire sur trois ; resynchronisation testée ; l'interface distingue « Vérification impossible » de « Inconnu » | Plus de signataires, second noeud pour le vérificateur, supervision avec alerte | Moyen |
| M7 | **Désynchronisation ou partition** | T, D | Le recruteur lit un état ancien : une révocation récente manque ; une transaction confirmée peut disparaître | L'émission n'est annoncée qu'après 2 blocs (PoA) ou 6 (PoW) ; le bloc de lecture est affiché ; avertissement si le dernier bloc a plus de 2 minutes ; identifiants de lot indépendants de l'ordre des blocs ; réponse comparée à celle du noeud Ministère, divergence signalée | Revérifier chaque émission après quelques minutes ; consensus à finalité immédiate (QBFT) | Moyen |
| M8 | **Accès non autorisé aux RPC** | I, S, E | Pilotage du noeud, usage d'un compte déverrouillé | RPC sur 127.0.0.1, modules `eth,net,web3` seulement ; `admin`, `clique` et `txpool` par IPC ; le compte déverrouillé pour Clique n'a aucun rôle dans le contrat | Mandataire TLS avec authentification, pare-feu, signataire externe (Clef) à la place de `--unlock` | Moyen |
| M9 | **Accès aux données personnelles** | I | Fuite d'informations sur les diplômés | PDF jamais envoyés, même au serveur local ; aucune donnée nominative sur la chaîne | Ajouter un sel aléatoire au PDF : sans lui, qui connaît le modèle exact et les données peut tester une hypothèse. Contrôler le texte libre du motif | Moyen |
| M10 | **Requête forgée** vers le service de délivrance depuis un autre site | S, E | Émission à l'insu de l'agent | Service local, jeton de session, contrôle des en-têtes `Origin` et `Host`, politique CSP | Expiration de la session, confirmation par diplôme | Faible |
| M11 | **Signataires malveillants ou réseau PoW faible** | T, D | Réécriture de l'historique récent | PoA : il faut une majorité des signataires, sauf si l'attaquant contrôle aussi le réseau [10]. PoW : aucune protection réelle à deux mineurs | Abandonner le PoW ; diversifier les signataires ; surveiller les réorganisations | Moyen (PoA), **élevé** (PoW) |

## Lecture des résultats

La blockchain traite bien M1 et M2 : ce sont les menaces pour lesquelles elle a été choisie. Les risques les plus forts, M3 et M4, se situent **avant** la chaîne. Un registre infalsifiable conserve fidèlement une émission frauduleuse. La priorité d'un déploiement réel serait donc la protection de la clé et la double validation, et non un consensus plus élaboré.

M7 est propre à l'architecture distribuée : un noeud isolé répond encore, avec de bonnes performances et une réponse périmée. Nos essais T3 et T4 le reproduisent.

Le prototype utilise une phrase de récupération **publique** afin que le genesis soit reproductible. Toutes ses clés sont donc connues. Ce choix de TP serait rédhibitoire en production.
