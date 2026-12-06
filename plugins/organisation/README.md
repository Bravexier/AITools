# organisation

Tient en ordre une configuration qui grandit : les agents au même format, les skills rangés pareil, chaque dossier de travail avec les mêmes sections. Rien n'est propre à une machine : tout ce qui l'est se met dans un fichier de réglage.

Installation : voir le [README du dépôt](../../README.md), avec `organisation` pour nom de plugin. Les outils se lancent aussi sans installation, avec Python 3.8+ (bibliothèque standard ; PyYAML, s'il est là, vérifie en plus les en-têtes).

## Outils

| Outil | Rôle |
|---|---|
| `coeur/controle.py --reglage <f> [--json <f>]` | Liste les écarts, ne modifie rien. Code 1 s'il y en a, 2 si le réglage est mauvais. Signale aussi, sans en faire un écart, les skills préchargés trop lourds : Ko du `SKILL.md` × agents qui le nomment dans `skills:`, à partir de 100 Ko |
| `coeur/uniformiser.py <dossier> [--reglage <f>] [--ecrire]` | Met les agents au format commun. N'écrit qu'avec `--ecrire`, ne réécrit aucune consigne, refuse un fichier dont une ligne disparaîtrait |
| `coeur/carte.py --reglage <f> <sortie.html>` | Page autonome : agents et skills par domaine, avec leurs liens |
| `coeur/seule_commande.py "<commande>" …` | Hook : un agent ne lance que ces commandes, au caractère près. Échoue fermé |
| Skill `/organisation` | Enchaîne ces outils ; ne se charge que si tu le demandes |

## Réglage

Modèle : [`organisation.exemple.json`](organisation.exemple.json).

| Clé | Sens |
|---|---|
| `configuration` | Dossier qui contient `agents/` et `skills/` (défaut `~/.claude`) |
| `travail`, `index` | Dossier de travail, et son fichier dont le tableau liste les domaines (une ligne finit par ``| `Dossier/` | … |``). Facultatifs |
| `domaines` | `nom`, puis au besoin `agents` (dossier des agents), `prefixes` (des skills ; le plus long l'emporte), `dossier` (de travail, `Parent/Enfant` permis) |
| `importes` | Skills venus d'ailleurs, gardés dans leur forme d'origine |
| `ignores` | Dossiers de `skills/` à ne pas regarder |
| `hors_controle` | Lignes du tableau de l'index à ne pas contrôler |
| `rendus` | Skills qui portent le format de rendu d'une famille d'agents |
| `titre` | Titre de la carte |
| `prechargement_ko` | Seuil des préchargements lourds, en Ko × agents (défaut 100) |

## Seule commande permise

Copier `coeur/seule_commande.py` à un endroit stable (le dossier d'un plugin installé change à chaque version), puis dans l'en-tête de l'agent Claude Code :

```yaml
hooks:
  PreToolUse:
    - matcher: Bash
      hooks:
        - type: command
          command: python "<chemin>/seule_commande.py" "git status"
```

## Limites

- `controle.py` et `uniformiser.py` connaissent le format d'agent de Claude Code (`.md`), pas les `.agent.md` de Copilot. Les skills ont le même format.
- Sous Copilot, rien n'est encore essayé. Le champ de `toolArgs` qui porte la commande n'est pas documenté ; s'il n'est pas `command`, `seule_commande.py` refuse tout.

## Contrôler le plugin

```bash
python3 -m unittest discover -s plugins/organisation/tests -v
```
