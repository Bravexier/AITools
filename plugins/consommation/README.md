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
