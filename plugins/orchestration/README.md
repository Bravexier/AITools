# orchestration

Agents bornés et garde-fous pour appliquer la méthode de [superpowers](https://github.com/obra/superpowers) : superpowers conçoit, planifie, exécute et relit ; ce plugin fournit des **sous-agents** peu coûteux, des **écritures Git gardées**, l'**accord obligatoire pour une règle métier** et un **suivi facultatif**. Depuis la 2.0, il n'impose plus de plan validé avant toute exécution.

Installation : voir le [README du dépôt](../../README.md), avec `orchestration` pour nom de plugin. Une fois installé (portée utilisateur), il s'applique à **tous** les projets de la machine ou de l'environnement cloud.

## Avec superpowers

- La méthode vient de superpowers ; en cas d'écart, il l'emporte. Les consignes de l'utilisateur l'emportent sur les deux.
- Là où un skill superpowers lance « Subagent (general-purpose) », l'orchestrateur lance `implementer` ou `reviewer`, avec le même prompt et le même format de rapport.
- **Règle métier** : jamais modifiée sans accord explicite cité dans le brief (une conception approuvée qui nomme le changement vaut accord), sinon `bloqué — règle métier à confirmer`.
- **Économie** : un agent, une tâche ; `SendMessage` seulement dans les 5 minutes qui suivent un rapport (le cache d'un sous-agent expire ensuite) ; jamais demander son état à un agent en arrière-plan ; une ou deux commandes Git se font dans la session plutôt que par `git-operator`.
- Sans superpowers : section 6 du skill `orchestration`.

## Les rôles

| Agent | Outils | Modèle | Rôle |
|---|---|---|---|
| `orchestration:explorer` | Read, Grep, Glob | Sonnet, effort medium | Analyse en lecture seule |
| `orchestration:implementer` | Read, Grep, Glob, Edit, Write, Bash | Sonnet, effort medium | Lot d'exécution, dans son seul périmètre d'écriture ; commits locaux si la consigne les demande |
| `orchestration:reviewer` | Read, Grep, Glob, Bash | Sonnet, effort medium | Revue en lecture seule (Bash pour `git diff`/`log`) |
| `orchestration:tester` | Read, Grep, Glob, Bash | Haiku, effort medium | Build et tests ciblés, résultats réels, aucune correction |
| `orchestration:git-operator` | Read, Bash | Haiku, effort medium | Opérations Git nommées par son brief |

Chaque agent a une fenêtre de compaction (`autoCompactWindow` : 200 000 tokens sous Sonnet, 100 000 sous Haiku) et un plafond de tours (`maxTurns` : explorer et reviewer 50, implementer 100, tester 40, git-operator 25) : un agent sans l'un ni l'autre est monté à 486 000 tokens de contexte en 147 appels. À la limite de tours, la sortie est rendue partielle et l'orchestrateur reprend l'agent. L'orchestrateur préfère ces agents à `general-purpose` et ne surcharge leur modèle que pour un écart voulu.

Aucun agent n'a l'outil de délégation (`Agent`) : seul l'orchestrateur enchaîne. Chaque agent précharge le skill `subagent-contract` et rend, sauf format fixé par la consigne, un rapport qui commence par `Statut : terminé | partiel | bloqué — …` et finit par `Suite : …`.

## Ce que contient le plugin

| Élément | Fichier | Rôle |
|---|---|---|
| Règles permanentes | `context/orchestrateur.md`, ajouté au contexte par le hook `SessionStart` | L'équivalent d'un `CLAUDE.md` commun à tous les projets, court, qui renvoie aux skills |
| Skill `orchestration` | `skills/orchestration/SKILL.md` | Correspondance avec superpowers, modèles, règles métier, parallélisme, repli sans superpowers |
| Skill `subagent-contract` | `skills/subagent-contract/SKILL.md` | Règles communes et format du rapport |
| Skill `task-tracking` | `skills/task-tracking/SKILL.md` | Modèle et usage du suivi |
| Agents | `agents/*.md` | Les cinq rôles ci-dessus |
| Suivi | `scripts/task-state.py` | `read`, `patch`, `update`, `show`, `observe` |
| Commande | `commands/task-status.md` | `/task-status` (ou `/orchestration:task-status`) |
| Observation | hooks `SubagentStart` / `SubagentStop` | Événements de l'hôte notés à part, dans `observed.jsonl`, dans le dossier de la session |

Les scripts sont en Python 3.8+ (bibliothèque standard seulement), lancés par `scripts/py.sh` qui essaie `python3`, `python` puis `py` : sous Windows, l'alias `python3` du Microsoft Store est écarté s'il ne fonctionne pas.

## Garde-fou Git

Il vit dans le plugin [`git-guard`](../git-guard/README.md), déclaré en dépendance : installer `orchestration` l'installe aussi. Une **mise à jour** depuis une version antérieure à la 2.1 ne l'ajoute pas et `orchestration` ne se charge plus ; lancer une fois :

```bash
claude plugin install git-guard@aitools
```

## Copilot : écrit d'après la documentation, pas encore essayé

| Élément | Rôle |
|---|---|
| `plugin.json` | Manifeste lu par Copilot à la place de celui de Claude Code |
| `copilot/agents/*.agent.md` | Les cinq agents, **générés** : ne pas les modifier à la main |
| `copilot/skills/orchestration` | Qui lancer et quel brief donner, sans superpowers |
| `copilot/hooks.json` | Vide, pour que Copilot ne charge pas les hooks de Claude Code |

Après un changement dans `agents/` ou `subagent-contract` :

```bash
python3 plugins/orchestration/scripts/agents-copilot.py
```

- Pas de modèle, d'effort ni de plafond de tours : ces champs de Claude Code n'y valent rien, l'agent prend le modèle choisi dans Copilot. Ni suivi de tâche, ni règles ajoutées à chaque session.
- `reviewer` et `tester` n'ont pas l'outil d'édition, mais leur terminal peut écrire : là, seule la consigne les retient.
- `git-guard` n'est pas installé avec : l'installer aussi.
- Installer dans VS Code : commande « Chat: Install Plugin from Source ». Si les plugins y sont interdits, copier les `.agent.md` dans `.github/agents/` du projet.
- À vérifier : VS Code suit-il les chemins `agents` et `skills` de `plugin.json` ? Les cinq agents `orchestration-…` doivent apparaître dans la liste des agents.
- Sources, lues le 30 novembre 2026 : [agents de Copilot](https://docs.github.com/en/copilot/reference/custom-agents-configuration), [plugins de Copilot CLI](https://docs.github.com/en/copilot/reference/copilot-cli-reference/cli-plugin-reference), [agents dans VS Code](https://code.visualstudio.com/docs/copilot/customization/custom-agents).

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

`ORCHESTRATION_DISABLED=1` dans l'environnement (ou dans `env` d'un `.claude/settings.json` de projet) retire les règles de l'orchestrateur du contexte. Le garde-fou Git reste actif : il a son propre plugin, `git-guard`.

## Limites

- Choix des agents, règles métier et parallélisme reposent sur les consignes données au modèle : seuls le plugin git-guard et les contrôles du script de suivi sont imposés par du code.
- Une session cloud sans personne pour répondre s'arrête aux `ask` du garde-fou : c'est voulu.
- Les sous-agents de plugin ignorent `hooks`, `mcpServers` et `permissionMode` de leur frontmatter : les garde-fous sont au niveau du plugin.

## Contrôler

```bash
claude plugin validate plugins/orchestration
```

```bash
python3 -m unittest discover -s plugins/orchestration/tests -v
```
