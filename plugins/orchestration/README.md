# orchestration

Méthode générique de travail à plusieurs agents pour Claude Code ([issue n°5](https://github.com/Bravexier/AITools/issues/5)) : un **orchestrateur** qui dialogue, cadre, fait valider un plan complet et supervise ; des **sous-agents** spécialisés qui exécutent des lots bornés ; des **écritures Git verrouillées** ; un **suivi de tâche** pondéré et versionné.

Installation : voir le [README du dépôt](../../README.md), avec `orchestration` pour nom de plugin. Une fois installé (portée utilisateur), il s'applique à **tous** les projets de la machine ou de l'environnement cloud.

## Le workflow

```text
Message de l'utilisateur
 ├─ conversation pure ─────────────→ réponse directe, sans plan
 ├─ il manque des faits ───────────→ explorer / reviewer en lecture seule
 └─ la moindre exécution ──────────→ plan complet → validation du plan ENTIER
                                       │  (réserve ou accord partiel → plan révisé complet)
                                       ▼
                            vague 1 : ≤ 5 agents, ≤ 3 en écriture, périmètres disjoints
                                       │  rapports lus → build + tests ciblés → suivi à jour
                                       ▼
                            vague 2 … → git-operator (confirmation distincte, push autorisé)
```

- **Plan** : pour chaque étape, résultat attendu, agent, périmètre (fichiers), dépendances, parallélisme et interdits de concurrence, validation, risques, critères d'arrêt, estimation. Totaux honnêtes (chemin critique, coût « indéterminé » plutôt qu'inventé), contrats entre lots fixés.
- **Confirmations distinctes**, même plan validé : règle métier, opération Git, installation, action irréversible.
- **Incident hors plan** : le lot et ses dépendants sont suspendus, les lots indépendants continuent ; l'utilisateur tranche ; un contrat changé impose un plan révisé validé.
- **Règle métier** (état, transition, droit, calcul, déclencheur, notification, donnée affichée) : jamais modifiée sans accord explicite cité dans le brief, sinon `bloqué — règle métier à confirmer`.

## Les rôles

| Agent | Outils | Modèle | Rôle |
|---|---|---|---|
| `orchestration:explorer` | Read, Grep, Glob | Sonnet, effort medium | Analyse en lecture seule |
| `orchestration:implementer` | Read, Grep, Glob, Edit, Write, Bash | Sonnet, effort medium | Lot d'exécution validé, dans son seul périmètre d'écriture |
| `orchestration:reviewer` | Read, Grep, Glob, Bash | Sonnet, effort medium | Revue en lecture seule (Bash pour `git diff`/`log`) |
| `orchestration:tester` | Read, Grep, Glob, Bash | Haiku, effort medium | Build et tests ciblés, résultats réels, aucune correction |
| `orchestration:git-operator` | Read, Bash | Haiku, effort medium | Seul agent qui écrit dans Git, opérations nommées par son brief |

Chaque agent a une fenêtre de compaction (`autoCompactWindow` : 200 000 tokens sous Sonnet, 100 000 sous Haiku) et un plafond de tours (`maxTurns` : explorer et reviewer 50, implementer 100, tester 40, git-operator 25) : un agent sans l'un ni l'autre est monté à 486 000 tokens de contexte en 147 appels. À la limite de tours, la sortie est rendue partielle et l'orchestrateur reprend l'agent. L'orchestrateur ne lance pas d'agent générique (`general-purpose`, `claude`, `fork`) et ne surcharge pas le modèle d'un agent.

Aucun agent n'a l'outil de délégation (`Agent`) : seul l'orchestrateur enchaîne. Chaque agent précharge le skill `subagent-contract` et rend un rapport qui commence par `Statut : terminé | partiel | bloqué — …` et finit par `Suite : …`.

## Ce que contient le plugin

| Élément | Fichier | Rôle |
|---|---|---|
| Règles permanentes | `context/orchestrateur.md`, ajouté au contexte par le hook `SessionStart` | L'équivalent d'un `CLAUDE.md` commun à tous les projets, court, qui renvoie aux skills |
| Skill `orchestration` | `skills/orchestration/SKILL.md` | Régimes, cadrage, plan, validation, brief, parallélisme, incidents |
| Skill `subagent-contract` | `skills/subagent-contract/SKILL.md` | Règles communes et format du rapport |
| Skill `task-tracking` | `skills/task-tracking/SKILL.md` | Modèle et usage du suivi |
| Agents | `agents/*.md` | Les cinq rôles ci-dessus |
| Garde-fou Git | `hooks/git-guard.py`, hook `PreToolUse` (Bash et PowerShell) | `ask` / `deny`, voir plus bas |
| Suivi | `scripts/task-state.py` | `read`, `patch`, `update`, `show`, `observe` |
| Commande | `commands/task-status.md` | `/task-status` (ou `/orchestration:task-status`) |
| Observation | hooks `SubagentStart` / `SubagentStop` | Événements de l'hôte notés à part, dans `observed.jsonl`, dans le dossier de la session |

Les scripts sont en Python 3.8+ (bibliothèque standard seulement), lancés par `scripts/py.sh` qui essaie `python3`, `python` puis `py` : sous Windows, l'alias `python3` du Microsoft Store est écarté s'il ne fonctionne pas.

## Garde-fou Git

Le hook analyse toute la commande : enchaînements `;`, `&&`, `||`, `|`, `&`, retours à la ligne, `$(…)`, `bash -c "…"`, variables, `sudo` et `rtk` en tête, options globales `-C`, `-c`, `--git-dir`… Avec rtk (reconnu par son nom, son chemin ou `rtk.exe`, après ses options `-v`, `--skip-env`), il analyse `rtk git …`, `rtk bypass|proxy|err|test|summary|run <commande>` et la chaîne confiée à un shell par `--shell <S>` ou `run -c` (sh/bash, pwsh/powershell ou cmd ; sans `--shell`, `run -c` suit le défaut de rtk : cmd sous Windows, sh ailleurs). Depuis l'outil Bash aussi, `cmd /c` ou `/k` (et `cmd //c` de Git Bash), `pwsh` et `powershell` (`-c`, `-Command`, `-EncodedCommand`) sont ouverts comme pour l'outil PowerShell. Pour l'outil PowerShell, il suit aussi l'opérateur d'appel `&`, `git.exe` et son chemin complet (casse ignorée), les chaînes `'…'` et `"…"` (guillemets typographiques compris), le backtick et la continuation de ligne, les here-strings `@'…'@` et `@"…"@` (seuls les `$(…)` de la seconde sont analysés), les groupements `(…)`, `$(…)`, `@(…)`, `{…}`, `@{…}` (un groupement qui ne contient que des chaînes littérales vaut ces chaînes : `iex ('git push …')`), les affectations (`$r = git …`), les virgules (`main,dev`), les commentaires `#` et `<# … #>`, les redirections (`2>&1`, `*> $null`), et les programmes qui lancent du code : `cmd /c`, `bash -c`, `pwsh` ou `powershell` (`-Command`, `-EncodedCommand`), `Invoke-Expression`, `Start-Process`.

| Décision | Commandes |
|---|---|
| `deny` | push forcé (`--force`, `-f`, `--force-with-lease`, `+refspec`, `--mirror`), push groupé (`--all`), push vers `main`, `master`, `develop`, `release/*`, `support/*` — y compris `HEAD:main`, `--delete main`, et un push implicite depuis une de ces branches |
| `ask` | ce qui efface du travail non enregistré ou une branche, sans retour simple : `reset --hard`, `clean` (hors `--dry-run`), `checkout` et `switch` forcés (`--force`, `--discard-changes`), `checkout` ou `restore` de tout l'arbre (`.`, `:/`, `*`), `stash drop`, `stash clear`, `branch -D` ; pour l'outil PowerShell, une commande trop imbriquée pour être analysée (au-delà de 100 groupements imbriqués, la partie trop profonde n'est pas analysée ; un refus trouvé ailleurs l'emporte) |
| aucune | tout le reste : les lectures (`status`, `log`, `diff`, `fetch`, `show`…) et les écritures courantes (add, commit, rebase, merge, pull, checkout d'une branche ou de fichiers nommés, push vers une branche non protégée…), qu'une demande par commande arrêtait sans rien protéger ; entrée invalide, erreur interne |

Mode strict, pour un dépôt partagé : `GIT_GUARD_STRICT=1` dans l'environnement (ou dans `env` d'un `.claude/settings.json` de projet) fait demander toute écriture Git : commit, push, rebase, merge, pull, checkout, switch, add, rm, mv, stash (hors `list`/`show`), création ou suppression de tag ou de branche, `config` et `remote` en écriture. Les refus ne changent pas.

Le hook ne renvoie jamais `allow` : il ne contourne pas les permissions. Sans Python, il ne décide rien (jamais de blocage involontaire). Les alias Git (`git co`) ne sont pas résolus.

Les hooks d'un même événement tournent en parallèle : git-guard lit la commande écrite par Claude, pas celle que le hook rtk réécrit. Il analyse donc aussi les commandes écrites directement avec rtk.

## Suivi de tâche

État de chaque session dans `.claude/state/sessions/<session>/task.json` du projet (à ignorer dans Git si besoin ; `/task-status` n'affiche que la tâche de la session où on le tape). L'ancien `.claude/state/task.json` sert encore quand aucun identifiant de session n'est connu ; `--file` force un chemin. Un nouvel identifiant de session (`/clear`, `--fork-session`) ouvre un suivi vide ; l'ancien reste lisible avec `--session <ancien>`. L'état contient la tâche maître, sous-tâches pondérées avec parent et dépendances, attente typée (`user|agents|external`), agents déclarés. Progression globale = moyenne pondérée **des seules feuilles** ; `pending` = 0, `done` = 100 ; la tâche ne passe `done` que si tout est fini, sans agent actif ni attente. Toute écriture exige `--expected-revision` : une révision périmée est rejetée (code 3), à relire et réconcilier. Détails : [`skills/task-tracking/SKILL.md`](skills/task-tracking/SKILL.md).

```text
/task-status

# Livrer la fonctionnalité
Statut : in_progress · Progression : 60.0 % (feuilles pondérées) · Reste : 25 min
## Sous-tâches
├─ [ ] 1 Lot A — pending · 75.0 % (feuilles) · implementer
│  ├─ [x] 1.1 Code — done · 100 % · poids 3
│  └─ [~] 1.2 Tests — in_progress · 0 % · poids 1 · après 1.1
└─ [ ] 2 Revue — pending · 0 % · poids 1 · après 1
## Attente
agents — tests du lot A (depuis …)
## Agents déclarés (par l'orchestrateur)
- implementer (a1) : running depuis … → 1.2
```

Avec le plugin [`suivi-demande`](../suivi-demande/README.md), l'orchestrateur reporte les mêmes jalons dans la page publiée ; le fichier d'état de la session reste la source de vérité.

## Désactiver

`ORCHESTRATION_DISABLED=1` dans l'environnement (ou dans `env` d'un `.claude/settings.json` de projet) retire les règles de l'orchestrateur du contexte. Le garde-fou Git reste actif ; pour tout couper, désactiver le plugin : `claude plugin disable orchestration@aitools`.

## Limites

- Plan, validation et parallélisme reposent sur les consignes données au modèle : seuls le garde-fou Git et les contrôles du script de suivi sont imposés par du code.
- Une session cloud sans personne pour répondre s'arrête aux `ask` du garde-fou et à la validation du plan : c'est voulu.
- Les sous-agents de plugin ignorent `hooks`, `mcpServers` et `permissionMode` de leur frontmatter : les garde-fous sont au niveau du plugin.
- Garde-fou Git, ce qu'il ne voit pas :
  - l'outil Terminal de l'application : seuls les outils Bash et PowerShell de Claude Code passent par le hook ;
  - une commande ou des arguments venus d'une variable, de `@args` ou d'un calcul : `& $git push`, `git $cmd`, `Invoke-Expression $var`, ou le texte passé à `Invoke-Expression` par le pipeline ;
  - les alias et fonctions du profil PowerShell ;
  - les scripts lancés : `pwsh -File x.ps1`, `. .\x.ps1` ;
  - un `-EncodedCommand` illisible (base64 ou UTF-16LE invalide) ;
  - un paramètre de `Start-Process` abrégé (`-Arg`, `-Wor`…) placé avant le programme ou ses arguments : non reconnu, sa valeur est prise pour eux (`Start-Process -Arg 'push --force' git`, `Start-Process git -Wor C:\x 'push --force'`) ; juste après le programme, `-Arg 'push --force'` est vu, sa valeur étant lue comme les arguments ;
  - d'autres lanceurs que ceux cités plus haut (`wsl git …`) ;
  - les options à valeur des enveloppes (`sudo -u x git …`, `nice -n 5 git …`) : elles ne sont pas sautées (`timeout` n'est pas une enveloppe) ;
  - un changement de dossier (`cd`, `Set-Location`) : le push implicite est jugé sur la branche du dossier où la commande démarre.
- Garde-fou Git, prudence :
  - une branche calculée (`git push origin $(…)`, `$branche`) est supposée non protégée : pas de refus ;
  - refus possibles à tort : le texte des commentaires est analysé, une chaîne non fermée est lue comme du code, ce qui suit `--%` est découpé, un bloc `{ }` est analysé même s'il n'est jamais exécuté (`function f { … }`, `if ($false) { … }`), une here-string se ferme dès un `'@` précédé d'espaces, un backtick suivi de CRLF est lu des deux façons (PowerShell 5.1 finit l'instruction, PowerShell 7 peut continuer la ligne) et la décision la plus sévère l'emporte ;
  - heredocs de Bash : leur contenu est analysé comme des commandes ; une ligne du texte qui commence par une commande Git surveillée (`git push --force`, `git reset --hard`…) est refusée ou demandée à tort.

## Contrôler

```bash
claude plugin validate plugins/orchestration
```

```bash
python3 -m unittest discover -s plugins/orchestration/tests -v
```
