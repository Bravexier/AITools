# suivi-demande

Suit chaque demande faite à Claude Code et l'affiche dans une page publiée, à côté de la conversation, en deux blocs :

- **Résumé** : but, étapes, temps écoulé et temps estimé, part de la limite hebdomadaire consommée par la demande et part estimée pour la demande entière.
- **Plan** : une colonne par vague, une case par sous-tâche. Gris : pas commencée ; bleu : en cours ; jaune : attend votre réponse ; rouge : bloquée ; vert : finie. Un cercle donne l'avancement ; un clic déplie la case (estimation, temps passé, agent, dépendances). Une flèche va de chaque sous-tâche à celle qui en dépend : grise en pointillé tant que la première n'est pas finie, bleue animée quand la suite peut partir, verte quand la suite est finie.

Suivent les agents (en marche, en file, en attente, terminés) et, en cloud, GitHub.

Installation : voir le [README du dépôt](../../README.md), avec `suivi-demande` pour nom de plugin.

## Où le suivi s'affiche

Une seule vue, en local comme en cloud : la **page publiée** (`page/suivi-demande.html`, Artifact avec les capacités `db` et `user`). La session la publie à la première demande ; le mod écrit l'état dans le document `suivi/etat` de sa base, la page le lit en direct. Il écrit par l'outil `ArtifactData`, ou, dans une session qui n'a que le serveur MCP claude-artifacts, par `mcp__claude-artifacts__db_write` :

- la voie se choisit dans la liste des outils de la session (`$.tool.list()`) : sans `ArtifactData` listé, il n'est pas tenté ; l'outil `db_write` d'un serveur d'artifacts est reconnu quel que soit le nom du serveur ;
- le serveur MCP reçoit le `slug` de la page, l'identifiant qui termine son adresse, et le document `suivi/etat` ;
- les écritures passent l'une après l'autre : une clôture pendant une écriture en cours n'est plus perdue ;
- un document déjà écrit exige sa version (`ifVersion`) : quand le mod ne la connaît pas, ou qu'elle est périmée, il la relit par `db_get` du même serveur, puis réécrit ;
- un appel d'écriture sans réponse au bout de 30 s compte pour un refus : la file d'écriture ne reste plus bloquée, et une seule écriture y attend son tour (elle lit l'état au moment de partir) ;
- une écriture impossible se signale dans la réponse de l'outil `suivre`, sans le faire échouer, avec le refus entier de chaque voie, jamais coupé (« page NON mise à jour : ArtifactData : … | mcp__claude-artifacts__db_write : … ; db_get : … ; nouvel essai (ifVersion …) : … »).

Depuis la version 1.2.0, le mod n'ouvre plus de panneau texte : il doublait la page. Un panneau resté ouvert d'une version précédente se referme au démarrage de la session.

## Ce qui dépend de la session

| | Session locale | Session cloud |
| --- | --- | --- |
| Étapes | Analyse, Développement, Vérification | Les mêmes, puis Publication, CI, Fusion |
| Branche, PR, CI | Jamais | Suivies |
| Clôture automatique | Jamais | À la fusion de la PR |
| Clôture à la demande | `/suivi clore` | `/suivi clore` |

Une nouvelle demande remplace le suivi en cours. À la clôture, la session supprime la page (l'application demande confirmation).

## Réglages d'un dépôt

Un dépôt dont les demandes fusionnées s'installent sur un site ajoute `.claude/suivi-demande.json` :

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

Le fichier est lu dans le dépôt que la demande modifie : le dossier de la session, le dépôt que la session nomme dans `depot`, ou celui où elle ouvre sa PR. En session cloud, le suivi gagne alors l'étape « Installation » : après la fusion, la session donne `version_cible`, et le suivi ne se clôt que lorsque le site sert cette version ou une plus récente. Sans ce fichier, rien de tout cela n'existe.

## Plan, temps et limite hebdomadaire

- Chaque sous-tâche peut porter `id`, `vague` (1, 2…), `depend_de` (les `id` ou titres à finir avant) et `avancement` (%). Sans `vague`, elle prend celle qui suit ses dépendances ; sans `avancement`, la page prend son compteur, sinon le temps passé sur l'estimation (marqué ≈).
- Le temps passé se mesure par le mod, de l'entrée en `en_cours` à la sortie.
- La limite hebdomadaire vient du gardien du plugin `consommation` : son état (`~/.claude/gardien/gardien.json`, ou `GARDIEN_DOSSIER`, ou `CLAUDE_CONFIG_DIR/gardien`) garde la dernière jauge, relue une fois par minute. La session peut aussi la donner (`jauge_hebdo`). La valeur au début de la demande sert de départ ; une remise à zéro hebdomadaire en cours de route est comptée. L'estimation prolonge le rythme mesuré jusqu'à la fin estimée.

## Compteur relu sans la session

Une sous-tâche qui tourne sans la session (entraînement, lot de fichiers) peut porter un `compteur` : un programme écrit son avancement dans un fichier JSON local, et le mod le relit seul, au plus une fois par minute, même quand la session est inactive. La page affiche alors « Époque 7/40 » sur la sous-tâche, avec une jauge.

```json
{
  "titre": "Entraîner la voix",
  "etat": "en_cours",
  "compteur": {
    "fichier": "D:\\WoW-TTS\\francise\\statut.json",
    "cle": "epoque",
    "total_cle": "max_epoques",
    "libelle": "Époque",
    "decalage": 1
  }
}
```

- `fichier` et `cle` : obligatoires ; la valeur est un nombre au premier niveau du JSON.
- `total_cle` : la clé du total, s'il y en a un. La valeur affichée ne le dépasse jamais.
- `decalage` : ajouté à la valeur lue, par exemple 1 quand le fichier compte à partir de 0.
- `libelle` : le nom affiché ; la clé à défaut.

Un fichier absent, en cours d'écriture ou invalide ne change rien : la dernière valeur lue reste affichée. La session redonne le `compteur` à chaque appel qui redonne la sous-tâche ; la valeur lue est gardée.

## Ce que fait le mod

- **Outil `mcp__suivi-demande__suivre`** : la session principale y déclare le but, les sous-tâches, la phase et ce qu'elle attend de vous. Une consigne ajoutée au prompt le lui rappelle ; les agents n'ont pas la consigne, et leur appel de l'outil est refusé.
- **Relevé sans la session** : agents et leur état, temps de travail, tours de travail, ouverture et fusion d'une PR, compteurs lus dans un fichier local.
- **Commande `/suivi`** : donne l'adresse de la page, ou la fait publier s'il n'y en a pas. `/suivi clore` clôt le suivi.
- **Reprise** : l'état est gardé par session (`$.store`) et survit à un redémarrage. Redéclarer la même demande ne remet pas le temps à zéro.

## Limites

- Entre deux tours, une session cloud dort : la page n'est écrite qu'au début et à la fin de chaque tour, et pendant. Ses durées continuent de défiler, mais rien d'autre n'y bouge tant que la session n'est pas réveillée.
- L'état de la CI est déclaré par la session à chaque événement de la PR, pas lu sur GitHub.
- Une PR fusionnée hors de la session (par vous sur GitHub) n'est constatée que lorsque la session l'apprend et le déclare : `terminee` sans site d'installation, `installation` avec.
- La session cloud est reconnue par la variable `CLAUDE_CODE_REMOTE`.
- Un compteur ne lit que les fichiers de la machine où tourne la session ; une page publiée avant la version 1.1.0 ne l'affiche pas : la republier telle quelle à la même adresse.

## Contrôler

```bash
claude plugin validate plugins/suivi-demande
```

```bash
claude plugin test plugins/suivi-demande
```
