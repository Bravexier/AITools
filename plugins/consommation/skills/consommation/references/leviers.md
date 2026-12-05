# Leviers vérifiés

Relevés le 5 décembre 2026, d'après les mesures publiques citées et l'usage du propriétaire. Un levier se juge au coût d'une demande terminée, pas d'un message : chaque tour renvoie toute la conversation.

## Cache

- Lu depuis le cache, le contexte coûte 20 fois moins qu'en entrée neuve (Opus 5.5 : 0,20 $ contre 4 $ le million). Sur 300 000 jetons, un message coûte 6 centimes cache chaud, 2,40 $ cache expiré.
- Le cache tient une heure pour la session principale sur abonnement, 5 minutes sur crédits et pour un sous-agent, compté depuis sa dernière requête. `reecritures.py` montre les contextes réécrits après une attente.
- Le cassent : changer de modèle, (dés)activer le mode rapide, `/compact`. Ne le cassent pas : changer l'effort, modifier CLAUDE.md, (dé)connecter un MCP.

## Modèles et effort

- Le modèle se choisit au début de la session : en changer en route repaie toute la conversation. Les dossiers de routine démarrent sur Sonnet (`"model": "sonnet"` dans leur `.claude/settings.json`).
- Sous-agents un cran sous la session (`CLAUDE_CODE_SUBAGENT_MODEL`, ou `model` par agent), jamais Opus pour du mécanique.
- Le moins cher n'est pas toujours le moins coûteux : un petit modèle relancé trois fois paie trois fois son contexte. Un agent qui rate deux fois par manque de rigueur se relance avec plus d'effort, puis au modèle au-dessus.

## Sous-agents

- Un agent, une tâche : il rend son résultat et s'arrête. 5 à 7 sous-agents en parallèle ont vidé 76 % d'une limite hebdomadaire en moins de 24 h.
- `SendMessage` seulement dans les 5 minutes qui suivent son rapport ; sinon un nouveau lancement, dont le brief reprend ce qui est établi.
- Lancer un agent pour une seule commande coûte un démarrage complet (CLAUDE.md et skills rechargés). Un chef lancé pour un seul lancement a coûté 55 000 jetons pour un appel d'outil.
- Ne jamais demander son état à un agent en arrière-plan : cela rapatrie sa transcription.

## Skills, CLAUDE.md, outils

- Un skill nommé dans `skills:` d'un agent est relu à chaque lancement : ce qui ne sert pas à tous passe dans `references/`. `organisation` (`controle.py`) relève les préchargements lourds.
- La `description` d'un skill dit quand le charger. Les lignes « pièges » viennent d'erreurs constatées, pas inventées. Un CLAUDE.md court et écrit à la main ; généré, il coûte plus de 20 % de plus sans gain.
- Un outil ne s'ajoute que s'il réduit le nombre de tours. Compresser ou réécrire les sorties d'outils a coûté plus : +7,6 % par tâche et 14 % de tours en plus (JetBrains), effet nul ailleurs (Kesma, 1 740 essais) ; un hook qui réécrit une commande empêche aussi le classifieur du mode auto de juger l'appel.
- Les noms des outils de chaque connecteur partent à chaque session : couper ceux qui ne servent pas. `base.py --retires` vérifie qu'ils ne sont plus chargés.

## Habitudes

- `/clear` quand le prochain message aurait du sens dans une session neuve ; `/compact` relit tout.
- Échap deux fois (`/rewind`) plutôt que corriger ; après deux corrections ratées, `/clear` et une demande réécrite.
- Avant une longue pause, finir la tâche ; au retour, `/clear`.
- `/usage` sur la semaine (touche W), pas sur la journée.
