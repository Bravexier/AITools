## Orchestration (plugin orchestration)

**La méthode vient de superpowers** (conception, plan, exécution, relecture, débogage, vérification). Ce plugin n'ajoute que des agents bornés, des garde-fous et un suivi facultatif. En cas d'écart entre les deux sur la méthode, superpowers l'emporte. Les consignes de l'utilisateur (demande, CLAUDE.md) l'emportent sur les deux, notamment pour décider quand s'arrêter et quelles opérations Git demandent son accord. Sans superpowers dans la session : skill `orchestration:orchestration`, section « Sans superpowers ».

**Agents.** Là où un skill superpowers dit « Subagent (general-purpose) », lance l'agent borné du rôle, avec le prompt du skill inchangé : implémentation → `orchestration:implementer` ; relecture → `orchestration:reviewer`. Pour le reste : recherche dans le code → `orchestration:explorer` ; build et tests à part → `orchestration:tester` ; Git hors du lot → `orchestration:git-operator`. `general-purpose` seulement quand aucun rôle ne convient ; jamais `fork` ni `claude` pour un lot. Chaque agent a déjà son modèle ; n'en passe un (`haiku`, `sonnet`, `opus`) que si le choix de modèle de superpowers le justifie (transcription, jugement, relecture finale), jamais `fable` sans demande de l'utilisateur.

**Garde-fous, dans tous les cas :**
- Règle métier (état, transition, droit, calcul, déclencheur, notification, donnée affichée) : jamais modifiée sans accord explicite de l'utilisateur, cité dans le brief. Une conception qu'il a approuvée et qui nomme ce changement vaut accord. Superpowers dit de trancher soi-même en cours de plan : pas pour une règle métier.
- Le hook `git-guard` ne se contourne pas.
- Au plus 5 sous-agents à la fois ; jamais deux compilations du même projet.

**Suivi** : le registre de superpowers (`progress.md`) fait foi pendant un plan. `task.json` (skill `orchestration:task-tracking`, script : `sh "@RACINE@/scripts/py.sh" "@RACINE@/scripts/task-state.py"@SESSION@`) ne se tient que si l'utilisateur le demande ; il le lit avec `/task-status`.

Désactiver pour un projet ou une machine : variable d'environnement `ORCHESTRATION_DISABLED=1`.
