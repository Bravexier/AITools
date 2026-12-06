---
name: consommation
description: Mesurer où partent les jetons de Claude Code (modèles, sessions, sous-agents, cache, base d'une session).
disable-model-invocation: true
---

# Consommation

Les outils sont dans `${CLAUDE_PLUGIN_ROOT}/coeur` (sans cette variable : le dossier `coeur` du plugin, deux niveaux au-dessus de ce fichier). Lance-les par `sh "${CLAUDE_PLUGIN_ROOT}/scripts/py.sh" <outil> …`, ou avec `python`. Ils lisent seulement.

1. **Vue d'ensemble** : `semaine.py [depuis]`, avec pour `depuis` l'heure de la dernière remise à zéro du quota si l'utilisateur la connaît. Plusieurs Go de journaux : compte plusieurs minutes, lance en arrière-plan.
2. **Répartition** : `detail.py [depuis] <sortie.json>`, puis `resume.py <sortie.json>`.
3. **Reprises après pause** : `reecritures.py [depuis]`.
4. **Une session** : `profil.py <identifiant> [depuis]` ; ce que pèse son premier appel : `base.py [identifiant]`.

Rends d'abord les trois plus gros postes avec leur part, puis ce qui les réduirait, d'après `references/leviers.md` (leviers déjà mesurés). Les montants sont un équivalent API, pas une facture. Signale les modèles sans tarif : `coeur/tarifs.json` est alors à compléter.
