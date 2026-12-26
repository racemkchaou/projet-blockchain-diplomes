# Note bibliographique : vérifier des diplômes avec une blockchain

## 1. Le problème étudié

Un diplôme PDF se copie et se modifie sans trace visible. La signature électronique répond à une partie du besoin : elle prouve qui a signé et que le fichier n'a pas changé. Elle ne donne pas, à elle seule, un registre partagé des émissions et des révocations qui resterait consultable si l'université ne répondait plus. C'est ce registre que les travaux ci-dessous cherchent à construire.

La littérature est abondante mais encore jeune. La revue systématique de Rustemi et al. [1] part de 1 744 études et en retient 34. Trois questions permettent de comparer les solutions : qu'inscrit-on sur la chaîne, comment sait-on que l'émetteur est légitime, et comment révoque-t-on ?

## 2. Blockcerts

Blockcerts est un standard ouvert pour émettre et vérifier des certificats ancrés sur une blockchain publique, à l'origine Bitcoin. L'émetteur hache chaque certificat, construit un arbre de Merkle et n'inscrit que la racine dans une transaction. Chaque diplômé reçoit son certificat accompagné du chemin de Merkle et de l'identifiant de transaction [2]. Le vérificateur recalcule la racine et la compare à celle de la chaîne. La version 3 s'appuie sur le modèle Verifiable Credentials du W3C et sur le format MerkleProof2019.

Deux limites nous intéressent directement :

- **La révocation reste hors chaîne.** Elle passe en général par une liste que l'émetteur héberge. Si ce serveur est indisponible, le statut est inconnu.
- **L'identité de l'émetteur est mal protégée.** Baldi et al. [3] montrent que le profil de l'émetteur est récupéré en ligne sans authentification. Un faussaire peut donc fabriquer un profil et un certificat que la procédure de validation ne distingue pas des originaux.

## 3. EBSI

L'*European Blockchain Services Infrastructure* est une infrastructure publique européenne, à accès contrôlé. Son document d'architecture indique un consensus par preuve d'autorité [4]. Le diplôme y est un *Verifiable Credential* détenu par l'étudiant dans un portefeuille numérique. La chaîne ne contient pas les diplômes : elle sert de registre des émetteurs accrédités et des schémas. Un ministère peut accréditer une université, et le vérificateur contrôle cette accréditation sans contacter l'émetteur [5].

EBSI résout donc la question de confiance que Blockcerts laisse ouverte, au prix d'une gouvernance et d'une gestion des identités (DID) bien plus lourdes, hors du périmètre de ce projet.

## 4. Travaux scientifiques

**EduCTX** (Turkanović et al., 2018) [6] propose une plateforme mondiale de crédits d'enseignement inspirée de l'ECTS. Les établissements sont les pairs du réseau et les crédits sont des jetons. Le prototype repose sur la plateforme Ark. L'approche suit tout le parcours de l'étudiant, alors que nous n'attestons que le document final.

**Blockchain for Education** (Gräther et al., 2018) [7] utilise la blockchain pour conserver des empreintes de certificats, et non les documents. C'est le principe que nous retenons.

**Arbre pour diplômes vérifiables** (Saramago et al., 2021) [8] modélise un diplôme comme un ensemble de certificats émis au fil du temps, reliés par une structure arborescente et répartis entre plusieurs smart contracts. L'objectif est la transparence de l'émetteur : il ne peut pas antidater un certificat discrètement.

**Preuve d'autorité et théorème CAP** (De Angelis et al., 2018) [9] compare Aura, Clique et PBFT. Les auteurs montrent que les algorithmes PoA privilégient la disponibilité à la cohérence : des branches concurrentes peuvent apparaître. Nos essais de partition illustrent ce comportement.

**Attaque des clones** (Ekparinya et al., 2020) [10] montre qu'un seul signataire malveillant peut, en dupliquant son identité de part et d'autre d'une partition, provoquer une double dépense sur Aura et sur Clique. Une preuve d'autorité n'est donc sûre que si les signataires sont honnêtes *et* si le réseau est maîtrisé.

## 5. Comparaison et positionnement

| Critère | Blockcerts | EBSI | Notre prototype |
|---|---|---|---|
| Réseau | Public | Européen, à accès contrôlé | Privé, 3 noeuds |
| Donnée inscrite | Racine de Merkle | Émetteurs accrédités, schémas | Empreinte ou racine, révocations |
| Légitimité de l'émetteur | Profil web de l'émetteur | Chaîne d'accréditation | Rôle ISSUER accordé par l'ADMIN |
| Révocation | Liste hébergée par l'émetteur | Prévue par le cadre de confiance | Dans le smart contract, avec motif |
| Coût d'une promotion | Une transaction | Sans objet (diplôme hors chaîne) | Une transaction |

Notre prototype reprend à Blockcerts l'émission par lot, et à EBSI l'idée d'une autorité distincte de l'émetteur : le Ministère détient le rôle ADMIN et peut retirer ses droits à l'Université. Il place la révocation sur la chaîne, ce qui évite de dépendre d'un serveur de l'émetteur. En contrepartie, la confiance repose sur trois organisations seulement, et non sur un grand réseau public.

## Références

1. A. Rustemi, F. Dalipi, V. Atanasovski, A. Risteski, « A Systematic Literature Review on Blockchain-Based Systems for Academic Certificate Verification », *IEEE Access*, vol. 11, p. 64679-64696, 2023. https://dblp.org/rec/journals/access/RustemiDAR23
2. Blockcerts, « FAQ » et documentation de cert-verifier-js. https://blockcerts.org/guide/faq.html
3. M. Baldi, F. Chiaraluce, M. Kodra, L. Spalazzi, « Security analysis of a blockchain-based protocol for the certification of academic credentials », arXiv:1910.04622, 2019.
4. Commission européenne, *EBSI Architecture Explained*, v1.02, 2021. https://ec.europa.eu/digital-building-blocks/sites/display/EBSI
5. Commission européenne, *EBSI Verifiable Credentials - Issuer Trust Model*. https://ec.europa.eu/digital-building-blocks/sites/display/EBSI
6. M. Turkanović, M. Hölbl, K. Košič, M. Heričko, A. Kamišalić, « EduCTX: A Blockchain-Based Higher Education Credit Platform », *IEEE Access*, vol. 6, p. 5112-5127, 2018. doi:10.1109/ACCESS.2018.2789929
7. W. Gräther, S. Kolvenbach, R. Ruland, J. Schütte, C. Ferreira Torres, F. Wendland, « Blockchain for Education: Lifelong Learning Passport », 1st ERCIM Blockchain Workshop, 2018. doi:10.18420/blockchain2018_07
8. R. Q. Saramago, L. Jehl, H. Meling, V. Estrada-Galiñanes, « A Tree-based Construction for Verifiable Diplomas with Issuer Transparency », arXiv:2109.11590, 2021.
9. S. De Angelis, L. Aniello, R. Baldoni, F. Lombardi, A. Margheri, V. Sassone, « PBFT vs Proof-of-Authority: Applying the CAP Theorem to Permissioned Blockchain », ITASEC, 2018. https://eprints.soton.ac.uk/415083/
10. P. Ekparinya, V. Gramoli, G. Jourjon, « The Attack of the Clones Against Proof-of-Authority », NDSS, 2020. arXiv:1902.10244
11. P. Szilágyi, « EIP-225: Clique proof-of-authority consensus protocol », 2017. https://eips.ethereum.org/EIPS/eip-225
