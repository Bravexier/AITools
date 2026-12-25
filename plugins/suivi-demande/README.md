# suivi-demande

Montre dans **une seule page** toutes les conversations Claude Code en cours, sessions cloud comprises, et leurs équipes d'agents : qui travaille, ce qui vous attend, ce qui est à lire. La page se remplit seule, sans jeton ni rappel aux sessions.

- **Carte** : vous au centre, chaque conversation autour, son équipe au bout. Les groupes suivent la barre latérale ; rien ne change de place quand un état change.
- **Détail** : un clic ouvre le plan de la tâche, dessiné comme une ligne de métro (fait, maintenant, à venir, heure de fin estimée), son équipe, un bouton pour rejoindre la conversation et un autre pour [la retirer du suivi](#retirer-une-conversation-du-suivi). Un double clic sur un robot l'ouvre directement, où qu'il soit : sur sa tuile, dans une équipe, dans le détail ou en 3D.
- **Vue 3D** : les mêmes tâches en estrades, dans l'un des six décors du menu « Décor » (Toit de nuit, Îles brisées, Temple englouti, Station en orbite, Table de jeu, Clairière lumineuse). Chaque appareil retient le sien. Elle ne se charge qu'au premier clic, et dessine moitié moins d'images quand on n'y touche pas : elle peut rester ouverte.
- **Fenêtre à part** : l'application de bureau installe la page comme un programme, avec son icône et ses raccourcis. La fenêtre se rouvre là où elle a été laissée.

| Couleur | Sens |
| --- | --- |
| Jaune | Vous attend : question, autorisation |
| Rouge | Arrêtée par un obstacle ou une erreur |
| Bleu | Au travail |
| Vert | Finie, à lire. Elle quitte la page quand la conversation est lue |
| Gris | Reprise programmée, ou en pause depuis moins de sept jours avec un plan inachevé |

« Tout retirer », dans la barre, enlève d'un coup [les vertes et les grises](#retirer-une-conversation-du-suivi).

Il faut l'application de bureau : c'est elle qui connaît les titres, les groupes et l'état des conversations. Une session de terminal n'écrit rien.

## Installer

1. Installer le plugin, dans une conversation Claude Code :

   ```text
   /plugin install suivi-demande --marketplace Bravexier/AITools
   ```

   Les sessions cloud se voient alors aussi, sans leur plan ni leur équipe : voir [Sessions cloud](#sessions-cloud).
2. Créer la page : un Artifact fait des fichiers de `page/` et de son dossier `decors/` (tous sauf `exemple.js` et `adaptateur.test.mjs`), avec la capacité `desktop`, pour la fenêtre à part, et la capacité `db`, avec une règle « propriétaire seul », en lecture comme en écriture, sur `app` et sur `sessions`. Demandez-le à Claude.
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

- `page` : l'adresse de la page, telle que claude.ai la donne. Vide : rien n'est écrit.
- `caches` : ce qui ne doit jamais sortir de l'ordinateur, noms ou identifiants de groupes et identifiants de conversations, séparés par des virgules. S'il n'y a rien à cacher, écrire `aucun`. **Vide, ou avec un nom de groupe inconnu : rien n'est écrit, et une page déjà remplie se vide.**

- `maison` : facultatif, l'adresse d'un webhook de Home Assistant. Voir [Dans Home Assistant](#dans-home-assistant).

Une conversation prend le plugin à son démarrage. Avant cela, la page montre son titre et son état, mais dit « Plan et équipe non reçus ».

## Ce qui reste caché

- Un groupe nommé dans `caches` le reste s'il est renommé, ou recréé sous le même nom.
- Une conversation lancée par une conversation cachée l'est aussi, même rangée ailleurs.
- Dans le doute (application muette, groupe pas encore connu), la conversation n'est pas montrée.
- L'ordinateur ne sait pas dans quel groupe est une session cloud : `caches` ne peut pas la nommer. Elle se montre donc sans son titre. `/suivi cloud titres` les donne tous, `/suivi cloud non` retire toutes ces sessions.
- Une conversation ouverte peut garder l'ancien réglage : après avoir changé `caches`, redémarrer celles qui le sont. Pour cacher sans attendre, `/suivi cacher groupe` vaut aussitôt pour toutes.

## Ce qui sort de l'ordinateur

Vers la page, que vous seul pouvez ouvrir :

- pour chaque conversation qui n'est pas au repos : titre, groupe, état et dates ;
- pour une conversation dans un groupe : son plan, sa question en attente, le type et la mission de ses agents ;
- pour une session cloud qui travaille, attend, a fini ou s'est affichée dans l'application, huit jours au plus : son état, ses dates et, si l'application l'a déjà affichée, son identifiant sur claude.ai ; son titre après `/suivi cloud titres` seulement ;
- le nombre de conversations et de sessions cloud au repos, et la limite de la semaine.

Jamais : une conversation cachée, le titre ou le contenu d'une conversation sans groupe, le texte des échanges. D'un chemin de l'ordinateur il ne reste que le dernier nom ; les clés d'accès et mots de passe reconnus deviennent `•••`.

Vers Home Assistant, seulement si le réglage `maison` est rempli : le titre, l'état et la date de chaque conversation montrée.

Deux choses font le chemin inverse, par `app/ouvrir`, le seul document que la page écrive :

- demander une conversation, par « Ouvrir la conversation » ou par un double clic sur un de ses robots. La page donne l'identifiant de la conversation, et l'ordinateur l'ouvre dans l'application. Il n'ouvre qu'une conversation que la page montre, une fois par clic, et jamais sur un clic de plus de quinze secondes ;
- la retirer du suivi : son identifiant et l'heure. L'ordinateur n'en efface que ce qui touche au suivi.

## Retirer une conversation du suivi

« Retirer du suivi », en bas du détail, enlève la conversation de la page et efface ses données : sa ligne, sa fiche, et le plan et l'équipe que l'ordinateur en gardait. La conversation elle-même n'est pas touchée. Seules celles qui travaillent n'ont pas ce bouton.

Elle revient d'elle-même si elle reprend le travail, sans son ancien plan ni son ancienne équipe. Quand l'ordinateur est éteint, la page la cache tout de suite, et il l'efface à son retour.

« Tout retirer », dans la barre, fait de même pour toutes celles qui sont finies, programmées ou en pause. La page en montre d'abord la liste, nom par nom, et n'efface qu'au second clic. Elle s'en tient à ce que montrent les filtres : un groupe choisi, lui seul est concerné. Ce qui travaillait quand l'ordinateur a cessé de donner des nouvelles est gris aussi, mais travaille peut-être encore : ces conversations-là ne se retirent qu'une par une.

| Commande | Effet |
| --- | --- |
| `/suivi` | Donne la page, et dit si cette conversation et la liste commune s'y écrivent, ou pourquoi pas |
| `/suivi cacher` | Cache cette conversation et efface sa fiche |
| `/suivi cacher groupe` | Cache tout son groupe |
| `/suivi montrer` | Lève ce que ces commandes ont caché, pas ce que `caches` nomme |
| `/suivi clore` | Clôt la demande déclarée |
| `/suivi cloud` | Montre les sessions cloud sans leur titre : c'est le réglage de départ |
| `/suivi cloud titres` | Les montre toutes avec leur titre |
| `/suivi cloud non` | N'en montre aucune, et ne les lit plus |

## Comment elle se remplit

- **État** : une session élue parmi celles qui sont ouvertes lit la liste des conversations toutes les 10 s et écrit `app/etat` s'il a changé, au moins une fois par minute. Si elle s'arrête, une autre prend la suite. Une page sans nouvelles depuis 3 minutes le dit et ne montre plus personne au travail.
- **Sessions cloud** : la même session élue demande une fois par minute la liste des sessions du compte (outil `ListAgents`), la seule qui dise si une session cloud travaille. Le journal de l'application, `%LOCALAPPDATA%\Claude\logs\main*.log`, donne l'identifiant de celles qu'elle a affichées : de quoi les ouvrir, et savoir lesquelles ont été lues. Une session cloud qui ne paraît plus dans une liste incomplète reste montrée dix minutes au plus.
- **Plan, équipe, question** : chaque session écrit sa fiche, `sessions/<id>`, quand elle change. Le plan vient de la liste d'étapes de l'application ; la question, de la dernière phrase d'une réponse, d'une ligne `BLOCKED :` ou `NEEDS_CONTEXT :`, ou d'une question à choix.
- **Demande longue** : l'outil `mcp__suivi-demande__suivre` ajoute ce que la liste ne dit pas : durées estimées, étapes menées en parallèle, obstacle, reprise programmée. Une consigne ajoutée au prompt le rappelle à la session ; ses agents ne l'ont pas.
- **Ouvrir une conversation** : la session élue lit `app/ouvrir` toutes les secondes pendant qu'on se sert de la page dans l'application ou dans une fenêtre à part, toutes les 5 s sinon, et suit elle-même le lien `claude://` de la conversation. Claude refuse ce lien à une page, où qu'elle soit ouverte, pas à l'ordinateur. Elle le confirme dans `app/etat` ; sans cette réponse au bout de quinze secondes, la page propose de chercher la conversation.
- **Retirer une conversation** : la même session lit la demande dans `app/ouvrir`, au même rythme et sur tout système. Elle efface, puis retient l'heure du retrait : rien de ce qui date d'avant ne se montre plus. Les cent dernières demandes restent dans le document, pour les autres pages ouvertes et pour un ordinateur éteint.
- **Ménage** : la fiche d'une conversation archivée, supprimée, cachée ou retirée est effacée. Toutes les dix minutes, la base est relue pour retrouver une fiche oubliée ; celle d'une session cloud muette part au bout de huit jours.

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

## Dans Home Assistant

Avec le réglage `maison`, la session élue envoie aussi la liste à Home Assistant, à chaque changement et au moins une fois par minute, par un `POST` en JSON :

```json
{
  "vuLe": 1893488400000,
  "sessions": [{ "titre": "Refaire la page", "etat": "attente", "depuis": 1893488100000 }]
}
```

- `etat` : `attente`, `bloque`, `travail` ou `fini`, dans cet ordre, d'après les mêmes règles que la page. Ce qui est au repos, en pause ou programmé n'est pas envoyé, ce qui est caché non plus.
- `vuLe` et `depuis` : des millisecondes. Un `vuLe` vieux de plus de trois minutes veut dire que plus personne n'envoie : l'ordinateur est éteint, ou Claude est fermé.
- Ni question, ni plan, ni nom d'agent ne partent. Quarante conversations au plus.

Côté Home Assistant, un capteur modèle à déclencheur `webhook` suffit, avec `local_only: true`. L'adresse vaut un mot de passe : elle reste dans les réglages de l'ordinateur. Si Home Assistant ne répond pas, la page s'écrit quand même, et `/suivi` le dit ; il répond « reçu » même à un webhook qu'il ne connaît pas.

## Sessions cloud

L'ordinateur voit celles que donne la liste du compte, mais de loin : au travail, en attente, à lire ou au repos. Il ouvre celles que son application a déjà affichées ; pour les autres, la page mène à la liste de claude.ai/code. Sous un autre système que Windows, il n'a l'identifiant d'aucune.

Pour voir aussi leur plan et leur équipe, le suivi s'installe dans le cloud : une session y écrit elle-même sa fiche, que la page réunit à ce que l'ordinateur en dit. Deux chemins :

- le script de démarrage de l'environnement cloud : voir le [README du dépôt](../../README.md) ;
- le compte, pour toutes ses sessions cloud neuves : ajouter ce marketplace puis le plugin sur claude.ai/customize/plugins, d'après la [documentation de Claude Code](https://code.claude.com/docs/en/discover-plugins). Pas encore essayé.

Dans les deux cas, une session n'écrit sa fiche que si son environnement donne :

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

- Rejoindre une conversation dépend de l'endroit où la page est ouverte, car Claude n'y laisse suivre que des liens `https`, jamais `claude://` :
  - dans l'application, sous Windows, « Ouvrir la conversation » passe par l'ordinateur : une à deux secondes d'attente, quelques-unes de plus quand la page vient de s'ouvrir ou n'a pas servi depuis trois minutes ;
  - dans l'application sur un autre système, ou quand aucune conversation n'est ouverte, « Chercher la conversation » copie son titre et ouvre la recherche ;
  - dans l'application du téléphone, la page écrit le chemin : l'onglet Code, puis le titre à choisir ;
  - dans un onglet de navigateur, « Ouvrir Claude Code » mène à la liste des conversations, et la page dit laquelle choisir. Sur un ordinateur, elle donne aussi l'adresse à coller dans la barre du navigateur, qui ouvre la conversation dans l'application ;
  - dans une fenêtre de navigateur sans onglets, celle d'un raccourci `--app=<adresse de la page>`, « Ouvrir la conversation » passe par l'ordinateur, comme dans l'application. Ce raccourci se pose sur l'ordinateur des conversations : c'est là qu'elles s'ouvrent, où que soit la fenêtre ;
  - une session cloud a, elle, une adresse `https` : là où rien ne passe par l'ordinateur, « Ouvrir la conversation » y mène tout droit, si son identifiant est connu ;
  - un double clic sur un robot, son estrade, son enseigne ou son hologramme ouvre la conversation de sa tâche là où ce bouton passe par l'ordinateur. Ailleurs, il n'ouvre que le détail.
- Répondre depuis un autre appareil demande que l'ordinateur soit allumé, l'application ouverte, et la conversation reliée au contrôle à distance (Remote Control).
- L'aide de Claude n'annonce les données d'une page que sur le web et l'ordinateur. Elles s'affichent aussi sur un téléphone Android ; si la page y reste vide dans l'application, l'ouvrir dans le navigateur.
- Un décor de la vue 3D peut ne pas tenir sur un appareil : mémoire graphique trop courte, programme refusé. Le Toit de nuit le remplace, la page le dit, et le menu permet de le réessayer. S'il a fait tomber la page, c'est à la visite suivante.
- La fenêtre à part s'installe depuis l'application, par son bouton ou par le menu de la page. Ses raccourcis visent cette page-là : pour une autre page, la désinstaller puis installer l'autre.
- D'une session cloud, l'application dit seulement si elle travaille, attend ou se repose : un échec ne se distingue pas d'une fin. Sa durée compte à partir du moment où l'ordinateur l'a vue.
- Une session cloud finie reste « à lire » jusqu'à ce que l'application de l'ordinateur l'affiche, un jour au plus : lue sur un téléphone ou dans un navigateur, elle ne le dit pas. Un travail commencé et fini entre deux lectures (une minute, ou tout le temps où l'ordinateur est éteint) passe inaperçu : la session reste comptée au repos.
- Une session cloud ne lit pas la page : retirée du suivi, elle y revient avec son ancien plan si le suivi y est installé et qu'elle reprend le travail.
- Une conversation retirée pendant que l'ordinateur ne donnait plus de nouvelles, alors qu'elle travaillait encore, revient sans son plan.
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

La vue 3D s'essaie dans un navigateur sans fenêtre, en deux minutes environ. Il faut Node 22, Edge ou Chrome (sinon, son chemin dans `NAVIGATEUR`), et le réseau, car la page prend three.js sur jsdelivr.

```bash
node --test plugins/suivi-demande/tests/navigateur/vue3d.mjs
```

« Ouvrir la conversation », le double clic, « Retirer du suivi » et « Tout retirer » s'essaient de la même façon, dans une fenêtre sans onglets, dans un onglet et sur un écran de téléphone, en une minute environ et sans réseau.

```bash
node --test plugins/suivi-demande/tests/navigateur/ouvrir.mjs
```

La page se regarde aussi sans compte, avec des données inventées : ouvrir `page/index.html` dans un navigateur (`?n=20` pour vingt tâches, `?vieux` pour un ordinateur éteint, `?cloud` pour des sessions cloud).
