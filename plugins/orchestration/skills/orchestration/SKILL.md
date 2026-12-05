---
name: orchestration
description: Correspondance entre superpowers et les agents bornés d'orchestration — quel agent lancer pour quel rôle, modèle, plafond de tours, règles métier, Git. À charger avant de lancer plusieurs sous-agents, ou pour planifier quand superpowers est absent.
---

# Orchestration

Superpowers porte la méthode ; ce skill dit avec quels agents l'appliquer. Superpowers l'emporte sur la méthode, l'utilisateur (demande, CLAUDE.md) sur tout.

## 1. Qui fait quoi

| Besoin | Méthode | Agent |
|---|---|---|
| Concevoir | `superpowers:brainstorming` | session principale |
| Planifier | `superpowers:writing-plans` | session principale ; `explorer` pour les faits manquants |
| Exécuter un plan | `superpowers:executing-plans` (dans la session) ou `superpowers:subagent-driven-development` | session principale, ou `implementer` par tâche |
| Relire une tâche, une branche | `superpowers:subagent-driven-development`, `superpowers:requesting-code-review` | `reviewer` |
| Domaines indépendants en parallèle | `superpowers:dispatching-parallel-agents` | `explorer` ou `implementer`, périmètres d'écriture disjoints |
| Déboguer, tester, vérifier, finir une branche | skills superpowers du même nom | session principale ; `tester` pour un build ou une suite à part |
| Suite d'opérations Git hors d'un lot | — | `git-operator` ; une ou deux commandes : la session principale |

Type d'agent complet : `orchestration:<rôle>`. Exécution dans la session ou par sous-agents : suis le choix de l'utilisateur ; sans choix, l'exécution dans la session coûte moins.

## 2. Lancer un agent à la place de « Subagent (general-purpose) »

- **Prompt** : celui du skill superpowers, sans le réécrire. Son format de rapport (`DONE`, `DONE_WITH_CONCERNS`, `BLOCKED`, `NEEDS_CONTEXT`, ou les deux verdicts de relecture) prime sur le rapport `Statut … Suite`, réservé aux briefs qui n'en fixent pas.
- **Fichiers** : le brief, le rapport et le paquet de relecture que nomme le prompt font partie du périmètre.
- **Commits** : `implementer` fait les commits locaux que le prompt demande, par chemins explicites. Ni push, ni réécriture d'historique.
- **Modèle** : l'agent en déclare un (Sonnet, ou Haiku pour `tester` et `git-operator`) ; il n'hérite donc pas de la session. Passe `model` seulement pour un écart voulu : `haiku` pour une transcription dont le plan contient le code, `opus` pour le jugement, la relecture finale ou une escalade de boucle de correction. Un petit modèle qui rate ne se relance pas trois fois (chaque reprise repaie son contexte) : passe au cran au-dessus. L'effort ne monte que pour un échec par manque de rigueur.
- **Plafond de tours** : un agent arrêté par `maxTurns` rend une sortie partielle. Reprends-le par `SendMessage` dans les 5 minutes qui suivent son rapport (au-delà, son cache a expiré : relance-le avec un brief qui reprend la sortie partielle) ; un lot qui dépasse encore était trop gros, redécoupe-le. Sans compte rendu, une sortie partielle n'est jamais un `DONE`.

## 3. Règles métier

Règle métier = état, transition, droit, calcul, déclencheur, notification, donnée affichée. Jamais modifiée sans **accord explicite de l'utilisateur, cité dans le brief** (« Accord utilisateur du <date> : "<citation>" »). Une conception approuvée qui nomme le changement vaut accord. Sans accord, le sous-agent rend `bloqué — règle métier à confirmer` (ou `BLOCKED` avec cette cause) ; tu poses la question, avec ta recommandation. Cette règle s'ajoute aux motifs d'arrêt de superpowers.

## 4. Parallélisme

- Au plus **5 sous-agents simultanés**. Dans `subagent-driven-development`, jamais deux implémenteurs à la fois. Ailleurs, au plus 3 en écriture, périmètres **disjoints**.
- **Jamais deux compilations du même projet** : les autres briefs portent `compilation : interdite`.

## 5. Git

`git-guard` refuse les pushs forcés et vers une branche protégée, et demande pour ce qui efface du travail. Ce qui demande l'accord de l'utilisateur est fixé par ses consignes ; sans consigne de sa part, un push ou une fusion se demande.

## 6. Sans superpowers

Cadre (but, périmètre, critère de fin), une question seulement si la réponse change le résultat. Écris un plan court ; fais-le approuver si l'utilisateur le veut ou si plusieurs architectures sont possibles. Exécute, fais relire par `reviewer`, vérifie par les tests avant d'annoncer la fin.

Brief minimal :

```text
Objectif et critère de fin : <résultat vérifiable>
Mode : analyse en lecture seule | exécution validée | correction autorisée
Périmètre : lecture <…> ; écriture <…>
Contrats et accords : <décisions, accords utilisateur cités mot pour mot>
Validation : <commandes> — compilation : libre | interdite
Sortie : <format attendu>
```
