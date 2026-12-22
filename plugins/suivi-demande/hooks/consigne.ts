import type { Cadre } from '../types'

import { ETATS, etapesDe } from './demande'

export const OUTIL = 'mcp__suivi-demande__suivre'
/** Le fichier par lequel un dépôt règle le suivi (aujourd'hui : son site d'installation). */
export const REGLAGES = '.claude/suivi-demande.json'

/** Ce que la session doit savoir ; tout le reste (état, équipe, étapes, question finale) est lu sans elle. */
export const consigne = (un: Cadre) =>
  [
    '## Suivi unique',
    'Le propriétaire suit toutes ses conversations dans une seule page, remplie sans toi : état, équipe, liste d’étapes, question finale. Ne crée ni n’efface aucune page de suivi, et ne commente pas le suivi.',
    '- Une question à lui poser : seule, sur la dernière ligne. Un arrêt : une ligne `BLOCKED : cause` ou `NEEDS_CONTEXT : ce qui manque`.',
    `- Demande longue (2 agents ou plus, ou plus de 15 min) : ${OUTIL}. Au départ \`nouvelle: true\`, \`but\`, \`sous_taches\` avec \`minutes\`, \`vague\` et \`depend_de\` ; ensuite seulement ce qui change (\`sous_taches\` toujours en entier), groupé avec tes autres appels. \`attente\` et \`blocage\` en une phrase, vides pour les lever ; \`reprise\` pour un travail programmé ; \`phase: "terminee"\` à la fin.`,
    '- La description d’un agent commence par l’identifiant de son étape (« K2 : matériaux »).',
    ...(un.estCloud
      ? [
          `- Si la demande modifie un autre dépôt que le dossier de la session : \`depot\`, son chemin absolu, dès le premier appel. Ses réglages (${REGLAGES}) y sont lus.`,
        ]
      : []),
    ...(un.estCloud && un.installation === undefined
      ? ['- Ta propre fusion de la PR clôt la demande sans toi. Fusionnée autrement : `phase: "terminee"`.']
      : []),
    ...(un.installation !== undefined
      ? [
          `- Après la fusion (la tienne est constatée sans toi ; une autre se déclare par \`phase: "installation"\`) : \`version_cible\`, la version attendue sur ${un.installation.nom}.${un.installation.consigne !== undefined ? ` ${un.installation.consigne}` : ''} La demande se clôt quand cette version est servie. Entre deux tours rien ne tourne : programme un rappel (\`send_later\`) pour revenir le constater.`,
        ]
      : []),
  ].join('\n')

export const schema = (un: Cadre) => ({
  type: 'object',
  properties: {
    nouvelle: {
      type: 'boolean',
      description: 'true pour une nouvelle demande : remplace le suivi en cours. Le même but reprend le suivi sans remettre le temps à zéro.',
    },
    but: { type: 'string', description: 'Le but de la demande, en une phrase.' },
    sous_taches: {
      type: 'array',
      description: 'La liste entière des sous-tâches, dans leur ordre.',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string', description: 'Nom court que citent les dépendances ; le titre à défaut.' },
          titre: { type: 'string' },
          etat: {
            type: 'string',
            enum: ETATS,
            description: '`en_attente` : attend le propriétaire ; `bloquee` : arrêtée par un obstacle.',
          },
          vague: {
            type: 'number',
            description: 'Vague du plan, à partir de 1 : les sous-tâches d’une même vague peuvent se faire en parallèle.',
          },
          depend_de: {
            type: 'array',
            items: { type: 'string' },
            description: 'Les sous-tâches (id ou titre) qui doivent être finies avant celle-ci.',
          },
          avancement: { type: 'number', description: 'Avancement en pourcentage, de 0 à 100.' },
          minutes: { type: 'number', description: 'Durée estimée, en minutes.' },
          agent: { type: 'string', description: "L'agent qui la porte, s'il y en a un." },
          compteur: {
            type: 'object',
            description:
              "Avancement qu'un programme écrit dans un fichier JSON local (époque d'un entraînement, lot d'un traitement) : le mod le relit seul une fois par minute et l'affiche sur la sous-tâche, même session inactive. Redonne-le à chaque appel qui redonne la sous-tâche.",
            properties: {
              fichier: { type: 'string', description: 'Chemin absolu du fichier JSON.' },
              cle: { type: 'string', description: 'Clé de la valeur, au premier niveau du JSON (un nombre).' },
              total_cle: { type: 'string', description: 'Clé du total, au premier niveau du JSON.' },
              libelle: { type: 'string', description: 'Libellé affiché devant la valeur, par exemple « Époque ».' },
              decalage: { type: 'number', description: 'Ajouté à la valeur lue : 1 quand le fichier compte à partir de 0.' },
            },
            required: ['fichier', 'cle'],
          },
        },
        required: ['titre', 'etat'],
      },
    },
    reste_minutes: { type: 'number', description: 'Reste à faire estimé, en minutes.' },
    phase: {
      type: 'string',
      // En cloud, l'étape d'installation est toujours proposée : les réglages d'un dépôt peuvent arriver après l'enregistrement de l'outil.
      enum: [...new Set([...etapesDe(un).map(([cle]) => cle), ...(un.estCloud ? ['installation'] : []), 'terminee'])],
      description: '`terminee` clôt le suivi. `installation` n’existe que si le dépôt règle un site d’installation.',
    },
    ...(un.estCloud && {
      branche: { type: 'string' },
      pr: { type: 'number', description: 'Numéro de la PR.' },
      ci: { type: 'string', enum: ['en_cours', 'verte', 'rouge'] },
    }),
    ...(un.estCloud && {
      depot: {
        type: 'string',
        description: 'Chemin absolu du dépôt que la demande modifie, quand ce n’est pas le dossier de la session.',
      },
      version_cible: {
        type: 'string',
        description:
          'Version attendue sur le site d’installation pour cette demande, par exemple 1.4.2. Sans effet si le dépôt ne règle pas de site.',
      },
    }),
    attente: { type: 'string', description: 'Ce qui est attendu du propriétaire ; vide pour lever l’attente.' },
    blocage: { type: 'string', description: 'Ce qui arrête le travail, en une phrase ; vide quand il reprend.' },
    reprise: {
      type: 'string',
      description: 'Heure prévue d’un travail programmé, en ISO 8601 avec fuseau (2030-01-31T09:15+01:00) ; vide pour l’enlever.',
    },
    jauge_hebdo: {
      type: 'number',
      description: 'Limite hebdomadaire consommée, en pourcentage, si tu la lis (outil get_usage) : la page en déduit la part de la demande.',
    },
    page: { type: 'string', description: 'Ignoré : l’adresse de la page est un réglage du plugin.' },
  },
})
