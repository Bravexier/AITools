# suivi-demande

Montre dans **une seule page** toutes les conversations Claude Code en cours et leurs équipes d'agents : qui travaille, ce qui vous attend, ce qui est à lire. La page se remplit seule, sans jeton ni rappel aux sessions.

- **Carte** : vous au centre, chaque conversation autour, son équipe au bout. Les groupes suivent la barre latérale ; rien ne change de place quand un état change.
- **Détail** : un clic ouvre le plan de la tâche, dessiné comme une ligne de métro (fait, maintenant, à venir, heure de fin estimée), son équipe, et un bouton qui ouvre la conversation dans l'application.
- **Vue 3D** : les mêmes tâches en estrades. Elle ne se charge qu'au premier clic.

| Couleur | Sens |
| --- | --- |
| Jaune | Vous attend : question, autorisation |
| Rouge | Arrêtée par un obstacle ou une erreur |
| Bleu | Au travail |
| Vert | Finie, à lire. Elle quitte la page quand la conversation est lue |
| Gris | Reprise programmée, ou en pause depuis moins de sept jours avec un plan inachevé |

Il faut l'application de bureau : c'est elle qui connaît les titres, les groupes et l'état des conversations. Une session de terminal n'écrit rien.

## Installer

1. Installer le plugin : voir le [README du dépôt](../../README.md), avec `suivi-demande` pour nom.
2. Créer la page : un Artifact fait des fichiers de `page/` (tous sauf `exemple.js` et `adaptateur.test.mjs`), avec la capacité `db` et une règle « propriétaire seul », en lecture comme en écriture, sur `app` et sur `sessions`. Demandez-le à Claude.
3. Régler le plugin, dans ses options ou dans `~/.claude/settings.json` :

```json
{
  "pluginConfigs": {
    "suivi-demande@aitools": {
      "options": {
        "page": "https://claude.ai/artifact/…",
        "caches": "Comptes, cg-1234, local_5678"
      }
    }
  }
}
```

- `page` : l'adresse de la page. Vide : rien n'est écrit.
- `caches` : ce qui ne doit jamais sortir de l'ordinateur, noms ou identifiants de groupes et identifiants de conversations, séparés par des virgules. S'il n'y a rien à cacher, écrire `aucun`. **Vide, ou avec un nom de groupe inconnu : rien n'est écrit.**

Une conversation prend le plugin à son démarrage. Avant cela, la page montre son titre et son état, mais dit « Plan et équipe non reçus ».

## Ce qui sort de l'ordinateur

Vers la page, que vous seul pouvez ouvrir :

- pour chaque conversation qui n'est pas au repos : titre, groupe, état et dates ;
- pour une conversation dans un groupe : son plan, sa question en attente, le type et la mission de ses agents ;
- le nombre de conversations au repos et la limite de la semaine.

Jamais : une conversation cachée, le titre ou le contenu d'une conversation sans groupe, le texte des échanges, un chemin de l'ordinateur.

| Commande | Effet |
| --- | --- |
| `/suivi` | Donne la page, et dit si cette conversation y écrit ou pourquoi pas |
| `/suivi cacher` | Cache cette conversation et efface sa fiche |
| `/suivi cacher groupe` | Cache tout son groupe |
| `/suivi montrer` | Lève ce que ces commandes ont caché, pas ce que `caches` nomme |
| `/suivi clore` | Clôt la demande déclarée |

## Comment elle se remplit

- **État** : une session élue parmi celles qui sont ouvertes lit la liste des conversations toutes les 10 s et écrit `app/etat` s'il a changé, au moins une fois par minute. Si elle s'arrête, une autre prend la suite. Une page sans nouvelles depuis 3 minutes le dit et ne montre plus personne au travail.
- **Plan, équipe, question** : chaque session écrit sa fiche, `sessions/<id>`, quand elle change. Le plan vient de la liste d'étapes de l'application ; la question, de la dernière phrase d'une réponse, d'une ligne `BLOCKED :` ou `NEEDS_CONTEXT :`, ou d'une question à choix.
- **Demande longue** : l'outil `mcp__suivi-demande__suivre` ajoute ce que la liste ne dit pas : durées estimées, étapes menées en parallèle, obstacle, reprise programmée. Une consigne ajoutée au prompt le rappelle à la session ; ses agents ne l'ont pas.
- **Ménage** : la fiche d'une conversation archivée, supprimée ou cachée est effacée.

Une demande déclarée porte pour chaque sous-tâche `id`, `vague`, `depend_de`, `minutes` et `avancement`. Le temps passé est mesuré par le plugin. La limite hebdomadaire au départ et maintenant vient du gardien du plugin `consommation`, ou de la session (`jauge_hebdo`).

## Compteur relu sans la session

Une sous-tâche qui tourne sans la session (entraînement, lot de fichiers) peut porter un `compteur` : un programme écrit son avancement dans un fichier JSON local, et le plugin le relit seul, au plus une fois par minute, même quand la session est inactive. La page affiche « époque 7 sur 40 » avec une barre.

```json
{
  "titre": "Entraîner la voix",
  "etat": "en_cours",
  "compteur": {
    "fichier": "D:\\voix\\statut.json",
    "cle": "epoque",
    "total_cle": "max_epoques",
    "libelle": "Époque",
    "decalage": 1
  }
}
```

- `fichier` et `cle` : obligatoires ; la valeur est un nombre au premier niveau du JSON. Le chemin reste sur l'ordinateur.
- `total_cle` : la clé du total, s'il y en a un. La valeur affichée ne le dépasse jamais.
- `decalage` : ajouté à la valeur lue, par exemple 1 quand le fichier compte à partir de 0.
- `libelle` : le nom affiché ; la clé à défaut.

Un fichier absent, en cours d'écriture ou invalide ne change rien : la dernière valeur lue reste affichée. La session redonne le `compteur` à chaque appel qui redonne la sous-tâche.

## Sessions cloud

Une session cloud n'est pas dans l'application : elle écrit elle-même son titre et son état. Elle n'apparaît que si son environnement donne :

- `SUIVI_PAGE` : l'adresse de la page. Ne la mettez pas dans un environnement à garder privé : `caches` ne s'y applique pas ;
- `SUIVI_DOMAINE` : le groupe où la ranger ; à défaut, le nom du dépôt.

Son plan finit par la PR, la CI et la fusion. Un dépôt dont les demandes fusionnées s'installent sur un site ajoute `.claude/suivi-demande.json` :

```json
{
  "installation": {
    "nom": "Site de dev",
    "url": "https://dev.example.com/",
    "motif": ">V(\\d+\\.\\d+\\.\\d+)<",
    "consigne": "La version cible est celle que le bot donne à la PR."
  }
}
```

- `url` : la page qui porte la version servie (`https://` obligatoire).
- `motif` : expression régulière dont le premier groupe capture cette version.
- `nom` et `consigne` : facultatifs ; la consigne dit à la session comment trouver la version cible.

Le suivi gagne alors l'étape « Installation » et ne se clôt que lorsque le site sert la version donnée dans `version_cible`, ou une plus récente.

## Venir de la version 1

La version 1 créait une page par conversation. La 2.0 n'en crée aucune, n'efface pas les anciennes, et reprend une demande en cours.

## Limites

- Le bouton « Ouvrir la conversation » suit un lien `claude://` : il ouvre l'application de l'ordinateur, pas celle du téléphone, où la page donne le titre à chercher.
- Entre deux tours, une session cloud dort : sa fiche n'est écrite que pendant un tour, et à ses bornes.
- L'état de la CI est déclaré par la session, pas lu sur GitHub. Une PR fusionnée hors de la session n'est constatée que lorsque la session l'apprend.
- Il faut le moteur de l'application de bureau (essayé avec la 2.1.354). Le `claude` de terminal 2.1.309 ne charge pas le plugin.

## Contrôler

```bash
claude plugin validate plugins/suivi-demande
```

```bash
claude plugin test plugins/suivi-demande
```

```bash
node --test plugins/suivi-demande/page/adaptateur.test.mjs
```

La page se regarde aussi sans compte, avec des données inventées : ouvrir `page/index.html` dans un navigateur (`?n=20` pour vingt tâches, `?vieux` pour un ordinateur éteint, `?cloud` pour une session cloud).
