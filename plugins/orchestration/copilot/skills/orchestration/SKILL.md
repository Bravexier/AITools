---
name: orchestration
description: Travailler à plusieurs agents bornés sous Copilot — quel agent lancer pour quel rôle, brief à lui donner, règles métier, parallélisme, Git. À charger avant de lancer plusieurs sous-agents.
---

# Orchestration sous Copilot

## Qui fait quoi

| Besoin | Agent |
|---|---|
| Chercher dans le code, réunir les faits d'un plan | `orchestration-explorer` (lecture seule) |
| Exécuter un lot validé | `orchestration-implementer` (seul à éditer) |
| Relire un lot, une branche, un plan | `orchestration-reviewer` (n'édite pas) |
| Build et tests à part | `orchestration-tester` (n'édite pas) |
| Opérations Git hors d'un lot | `orchestration-git-operator` |

La session principale cadre, décide et enchaîne ; aucun agent n'en lance un autre. Un agent prend le modèle choisi dans Copilot.

## Méthode

Cadre (but, périmètre, critère de fin), une question seulement si la réponse change le résultat. Écris un plan court ; fais-le approuver si l'utilisateur le veut ou si plusieurs architectures sont possibles. Exécute, fais relire, vérifie par les tests avant d'annoncer la fin. Une sortie partielle n'est jamais une fin.

Brief à donner à chaque agent :

```text
Objectif et critère de fin : <résultat vérifiable>
Mode : analyse en lecture seule | exécution validée | correction autorisée
Périmètre : lecture <…> ; écriture <…>
Contrats et accords : <décisions, accords utilisateur cités mot pour mot>
Validation : <commandes> — compilation : libre | interdite
Sortie : <format attendu>
```

## Garde-fous

- **Règle métier** (état, transition, droit, calcul, déclencheur, notification, donnée affichée) : jamais modifiée sans accord explicite de l'utilisateur, cité dans le brief. Sinon l'agent rend `bloqué — règle métier à confirmer` ; tu poses la question avec ta recommandation.
- Au plus 5 agents à la fois, 3 en écriture, périmètres d'écriture disjoints. Jamais deux compilations du même projet.
- Git : un push ou une fusion se demande, sauf consigne contraire de l'utilisateur. Le plugin `git-guard`, installé à part, ne se contourne pas.
