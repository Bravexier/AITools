# consommation

Dit où partent les jetons, d'après les journaux que Claude Code garde sur la machine (`~/.claude/projects`). Lecture seule, rien n'est envoyé.

Installation : voir le [README du dépôt](../../README.md), avec `consommation` pour nom de plugin. Les outils se lancent aussi sans installation, avec Python 3.8+ (bibliothèque standard).

## Outils

| Outil | Rôle |
|---|---|
| `coeur/semaine.py [depuis] [sortie.json]` | Par modèle, session et sous-agent : les 7 jours après `depuis`, comparés aux 7 d'avant |
| `coeur/detail.py [depuis] <sortie.json>` | Une ligne par projet, session, agent et modèle |
| `coeur/resume.py <sortie.json>` | Résume ce détail : taille de contexte, nature du coût, jour. `--famille PRÉFIXE` et `--projet TEXTE=NOM` regroupent |
| `coeur/reecritures.py [depuis]` | Contextes entiers réécrits dans le cache après une attente |
| `coeur/profil.py <session> [depuis]` | Une session : démarrage de chaque sous-agent, coût par demi-heure |
| `coeur/base.py [session]` | Jetons du premier appel et leur origine. `--retires <json>` contrôle que des outils retirés ne sont plus chargés |
| Skill `/consommation` | Enchaîne ces outils ; ne se charge que si tu le demandes. Ses pistes d'économie viennent de [`leviers.md`](skills/consommation/references/leviers.md), relevé daté des leviers vérifiés |

`depuis` est une date ISO (UTC sans fuseau), par défaut il y a 7 jours. Pour suivre un quota hebdomadaire, donner l'heure de sa dernière remise à zéro. Un identifiant de session est le nom du fichier `.jsonl`. `CLAUDE_CONFIG_DIR` est respecté.

## Gardien du quota hebdomadaire

`coeur/gardien.py`, branché par `hooks/hooks.json` (`UserPromptSubmit`, `PreToolUse` sur `Agent|Task`, `SubagentStart`, `SubagentStop`). But : finir la semaine à 99 % de la jauge juste avant sa remise à zéro (jeudi 16:00 UTC), sans la dépasser.

**À blanc par défaut** : il calcule et note ses décisions dans un journal, sans rien refuser. `GARDIEN_ACTIF=1` (dans `env` de `settings.json`) l'active ; `GARDIEN_DISABLED=1` le coupe entièrement.

| Palier | Quand (écart au rythme régulier) | Effet une fois actif |
|---|---|---|
| Lest | 10 points en dessous | rappel des chantiers en attente |
| Normal | entre les deux | rien |
| Économe | 5 points au-dessus | fork et `model: opus`/`fable` passés à l'appel refusés ; 2 sous-agents à la fois |
| Serré | 15 points au-dessus | aucun nouveau sous-agent, sauf 1 à la fois dans une session commencée avant le palier |
| Arrêt | jauge estimée à 99 % | sous-agents refusés |

- Taper `gardien : 30 min` (ou `2 h`, 24 h au plus) lève les freins ; `gardien : fin` les remet ; `gardien : état` affiche palier et jauge.
- **Ce que l'utilisateur demande n'est jamais freiné** : ses messages, son choix de modèle et les sous-agents que lance la session principale dans un tour ouvert par son message. Les freins des paliers ne visent que les lancements automatiques : un agent lancé par un sous-agent, ou par la session principale dans un tour ouvert par un rapport d'agent ou un évènement de l'application (message qui commence par une balise `<…>`, qui lui passe toujours). Une session dont le gardien n'a pas encore vu de message est traitée comme automatique.
- Jauge : l'historique que tient l'application de bureau sous Windows (`%LOCALAPPDATA%\Claude-Data\*\plan-usage-history.json`), ou un relevé : `gardien.py releve <% hebdo> [<% Fable>] [<euros>]`. Quand la jauge a plus de 90 min, le gardien demande à Claude d'en faire un.
- Le texte des messages n'est jamais écrit. Aucun réseau. Toute panne laisse passer.
- Son état (`gardien.json`) garde la dernière jauge relevée (`jauge`: valeur et heure) : le plugin `suivi-demande` la lit pour sa page.

| Variable | Rôle |
|---|---|
| `GARDIEN_DOSSIER` | dossier de l'état et du journal (défaut : `~/.claude/gardien`, ou `$CLAUDE_CONFIG_DIR/gardien`) |
| `GARDIEN_HISTORIQUE` | fichier d'historique de la jauge, à la place de celui trouvé |
| `GARDIEN_SESSIONS_LIBRES` | dossiers jamais freinés, séparés par `;` |
| `GARDIEN_AGENTS_LIBRES` | préfixes d'agents jamais freinés, séparés par `,` (ex. `ha-,nas-`) |

## Limites

- Les montants sont un équivalent API d'après [`coeur/tarifs.json`](coeur/tarifs.json) (relevé daté dans le fichier) : un poids relatif, pas une facture. Un modèle absent est signalé et compté au prix par défaut.
- Seules les sessions de cette machine sont vues, pas celles du cloud.
- Les titres viennent de l'app de bureau ; sans elle, le dossier du projet s'affiche.
- Le format des journaux n'est pas documenté et peut changer.
- Copilot n'est pas lu : seul Claude Code l'est.

## Contrôler le plugin

```bash
python3 -m unittest discover -s plugins/consommation/tests -v
```
