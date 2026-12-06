---
name: organisation
description: Contrôler, mettre au format commun ou cartographier les agents et les skills de la configuration.
disable-model-invocation: true
---

# Organisation

Les outils sont dans `${CLAUDE_PLUGIN_ROOT}/coeur` (sans cette variable : le dossier `coeur` du plugin, deux niveaux au-dessus de ce fichier). Lance-les par `sh "${CLAUDE_PLUGIN_ROOT}/scripts/py.sh" <outil> …`, ou avec `python`.

1. **Réglage** : le fichier `organisation.json` de l'utilisateur. Absent : propose-en un d'après `organisation.exemple.json` et l'arborescence, et fais-le valider.
2. **Contrôler** : `controle.py --reglage <fichier>`. Code 1 : des écarts, listés. Rends-les sans corriger dans la foulée. Les préchargements lourds qu'il signale à part se réduisent en passant dans `references/` ce qui ne sert pas à tous les agents.
3. **Mettre au format** : `uniformiser.py <dossier d'agents> --reglage <fichier>` montre ce qui changerait ; `--ecrire` seulement avec l'accord de l'utilisateur. Puis relance le contrôle.
4. **Cartographier** : `carte.py --reglage <fichier> <sortie.html>`.

Format d'un agent : en-tête dans l'ordre `name`, `description`, `tools`, `disallowedTools`, `model`, `effort`, `maxTurns`, `autoCompactWindow`, `omitClaudeMd`, `experimental`, `skills`, `hooks` ; corps en `## Rôle`, `## Méthode`, `## Rendu`. Format d'un skill : `SKILL.md`, annexes dans `references/`, code dans `scripts/`.
