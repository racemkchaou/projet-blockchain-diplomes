### T1 et T2. Arrêt du Vérificateur, puis redémarrage

**Protocole.** T1 arrête le noeud proprement (Ctrl+C), T2 le tue (`kill -9`) pour simuler une panne. Un diplôme est émis pendant l'absence, puis on attend quatre blocs. Le noeud redémarre avec le même répertoire de données et on le relie par `admin.addPeer`.

| | PoW, T1 | PoW, T2 | PoA, T1 | PoA, T2 |
|---|---|---|---|---|
| Tête avant l'arrêt | {{R("pow","T1").result.headBefore}} | {{R("pow","T2").result.headBefore}} | {{R("poa","T1").result.headBefore}} | {{R("poa","T2").result.headBefore}} |
| Tête locale au redémarrage | {{R("pow","T1").result.headAfterRestart}} | {{R("pow","T2").result.headAfterRestart}} | {{R("poa","T1").result.headAfterRestart}} | {{R("poa","T2").result.headAfterRestart}} |
| Resynchronisation | {{f(R("pow","T1").result.resyncSeconds,1)}} s | {{f(R("pow","T2").result.resyncSeconds,1)}} s | {{f(R("poa","T1").result.resyncSeconds,1)}} s | {{f(R("poa","T2").result.resyncSeconds,1)}} s |
| Diplôme émis pendant l'arrêt | {{R("pow","T1").result.status}} | {{R("pow","T2").result.status}} | {{R("poa","T1").result.status}} | {{R("poa","T2").result.status}} |

**Interprétation.** Le noeud reprend là où il s'était arrêté et ne télécharge que les blocs manquants. Il retrouve le diplôme émis en son absence. La panne brutale ne fait perdre aucun bloc ici, car nos noeuds tournent en mode `--gcmode archive`, qui écrit chaque état sur le disque. Avec le réglage par défaut, Geth garde les états récents en mémoire et repart d'un bloc plus ancien après une panne.

La durée de resynchronisation tient surtout à l'établissement de la connexion entre pairs, pas au volume : quelques blocs se transfèrent en une fraction de seconde.

### T3. Déconnexion temporaire du Vérificateur

**Protocole.** Le processus reste actif, mais ses liens sont coupés avec `admin.removePeer` aux deux extrémités. Un diplôme est émis, puis on attend trois blocs et on rétablit les liens.

{{timeline("T3")}}

**Interprétation.** C'est la situation la plus trompeuse. Le noeud isolé répond normalement, mais avec un état ancien : un diplôme pourtant émis y est « Inconnu ». Une révocation récente y serait tout aussi invisible. C'est pour cette raison que l'application affiche le bloc lu et signale un état trop ancien.

### T4. Partition du réseau

**Protocole.** L'Université est séparée du Ministère et du Vérificateur. Pendant la coupure, le compte ISSUER émet le diplôme H1 du côté Université et le diplôme H2 de l'autre côté, **avec le même nonce**. Les deux transactions sont donc incompatibles : une seule pourra survivre. La coupure est obtenue par `admin.removePeer(enode)` sur les deux extrémités de chaque lien, et réparée par `admin.addPeer(enode)`. Elle dure 45 s. Le script contrôle qu'elle a bien tenu, sans quoi l'essai est annulé.

| | PoW | PoA Clique |
|---|---|---|
| Fin de coupure, Université | {{side("pow",0)}} | {{side("poa",0)}} |
| Fin de coupure, Ministère et Vérificateur | {{side("pow",1)}} | {{side("poa",1)}} |
| H1 incluse côté Université | {{mined("pow","H1")}} | {{mined("poa","H1")}} |
| H2 incluse côté Ministère | {{mined("pow","H2")}} | {{mined("poa","H2")}} |
| Convergence après reconnexion | {{f(R("pow","T4").result.resyncSeconds,1)}} s | {{f(R("poa","T4").result.resyncSeconds,1)}} s |
| Blocs abandonnés par l'Université | {{R("pow","T4").result.reorg.universite.droppedBlocks}} | {{R("poa","T4").result.reorg.universite.droppedBlocks}} |
| Blocs abandonnés par le Ministère | {{R("pow","T4").result.reorg.ministere.droppedBlocks}} | {{R("poa","T4").result.reorg.ministere.droppedBlocks}} |
| État final de H1 | {{R("pow","T4").result.final.H1}} | {{R("poa","T4").result.final.H1}} |
| État final de H2 | {{R("pow","T4").result.final.H2}} | {{R("poa","T4").result.final.H2}} |

**Interprétation en PoW.** Chaque côté possède un mineur et continue d'avancer. Pendant 45 s, il existe deux vérités : l'Université lit H1 « Valide » et H2 « Inconnu », le Vérificateur lit l'inverse. À la reconnexion, la branche de plus forte difficulté cumulée l'emporte ({{f(Number(td("pow",0)))}} contre {{f(Number(td("pow",1)))}}). Le Ministère et le Vérificateur abandonnent {{R("pow","T4").result.reorg.ministere.droppedBlocks}} blocs. **Le diplôme H2, que le recruteur voyait « Valide », n'existe plus.** Comme son nonce a été utilisé par H1, la transaction ne reviendra pas d'elle-même : il faudrait l'émettre de nouveau.

C'est exactement le mécanisme d'une double dépense, appliqué à un diplôme. Le côté perdant est fixé par le hasard du minage : lors d'un autre essai, l'Université aurait pu perdre H1.

**Interprétation en PoA.** L'Université est seule. Clique lui interdit de signer deux blocs de suite : elle s'arrête et H1 reste en attente. L'autre côté compte deux signataires sur trois et continue. À la reconnexion, l'Université adopte simplement la chaîne la plus longue. Aucun bloc n'est abandonné dans cet essai. H1 est écartée, mais elle n'avait **jamais été confirmée** : à aucun moment l'agent n'a pu la croire acquise.

Cette protection n'est pas absolue. Si l'Université n'avait pas signé récemment au moment de la coupure, elle aurait pu produire **un** bloc avant de s'arrêter, et ce bloc aurait été abandonné. En attendant au moins un bloc de plus après l'inclusion, on couvre ce cas : un signataire isolé ne peut jamais en produire deux de suite. Un signataire malveillant qui agirait des deux côtés reste une menace [10].

### T5. Arrêt de producteurs de blocs

**Protocole.** On compte les blocs produits en 40 s avec tous les producteurs, puis après l'arrêt du Ministère. En PoA, on arrête ensuite un second signataire et on soumet une transaction.

| Situation | PoW | PoA Clique |
|---|---|---|
| Tous les producteurs actifs | {{R("pow","T5").result.all.blocks}} blocs | {{R("poa","T5").result.all.blocks}} blocs |
| Ministère arrêté | {{R("pow","T5").result.oneStopped.blocks}} blocs | {{R("poa","T5").result.oneStopped.blocks}} blocs |
| Deux signataires arrêtés | sans objet | {{R("poa","T5").result.twoStopped.blocks}} bloc(s) |
| Transaction soumise à ce moment | sans objet | {{R("poa","T5").result.txPending ? "reste en attente" : "incluse"}} |
| Après redémarrage | reprise en {{f(R("pow","T5").result.resyncSeconds,1)}} s | {{R("poa","T5").result.txRecovered ? "transaction incluse" : "transaction perdue"}} |

**Interprétation.** En PoW, la perte d'un mineur divise la puissance de calcul par deux. L'effet attendu est un doublement du temps de bloc, jusqu'à ce que la difficulté s'ajuste. Nous voyons bien un ralentissement, mais une fenêtre de 40 s compte trop peu de blocs pour vérifier ce facteur.

En PoA, deux signataires sur trois suffisent : la chaîne continue. Avec un seul, elle s'arrête et la transaction attend. Rien n'est perdu : dès le retour des autres signataires, la transaction est incluse. Clique préfère ici s'arrêter plutôt que laisser une minorité écrire l'histoire. La lecture reste possible pendant tout l'arrêt : **on ne peut plus émettre, mais on peut toujours vérifier**.
