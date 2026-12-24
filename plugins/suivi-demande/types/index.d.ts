/** `en_attente` : attend le propriétaire ; `bloquee` : arrêtée par un obstacle. */
export type Etat = 'faite' | 'en_cours' | 'programmee' | 'en_attente' | 'bloquee'

/**
 * Un compteur que le mod relit seul dans un fichier JSON local, au plus une
 * fois par minute : l'avancement d'une sous-tâche qui tourne sans la session
 * (époque d'un entraînement, lot d'un traitement).
 */
export type Compteur = {
  /** Chemin absolu du fichier JSON. */
  fichier: string
  /** Clé de la valeur, au premier niveau du JSON. */
  cle: string
  /** Clé du total, au premier niveau du JSON. */
  totalCle?: string
  /** Libellé affiché devant la valeur ; la clé à défaut. */
  libelle?: string
  /** Ajouté à la valeur lue : 1 quand le fichier compte à partir de 0. */
  decalage?: number
  /** Dernière valeur lue, décalage compris, jamais au-delà du total. Gardée quand le fichier manque ou est illisible. */
  valeur?: number
  /** Dernier total lu. */
  total?: number
}

export type SousTache = {
  /** Ce que citent les dépendances ; le titre à défaut. */
  id?: string
  titre: string
  etat: Etat
  /** Vague du plan, à partir de 1 ; à défaut, celle qui suit ses dépendances. */
  vague?: number
  /** Les sous-tâches (id ou titre) qui doivent être finies avant celle-ci. */
  dependDe?: string[]
  /** Avancement donné par la session, en pourcentage. */
  avancement?: number
  /** Début de sa période « en cours » actuelle, en millisecondes ; mesuré par le mod. */
  depuis?: number
  /** Temps passé « en cours » sur les périodes closes ; mesuré par le mod. */
  passeMs?: number
  /** Durée estimée de la sous-tâche, en minutes. */
  minutes?: number
  /** L'agent qui la porte, s'il y en a un. */
  agent?: string
  compteur?: Compteur
}

/**
 * Les étapes d'une demande. `publication`, `ci` et `fusion` n'existent qu'en
 * session cloud ; `installation` seulement quand le dépôt la règle. `terminee`
 * n'est pas affichée : la déclarer clôt le suivi.
 */
export type Phase =
  | 'analyse'
  | 'developpement'
  | 'verification'
  | 'publication'
  | 'ci'
  | 'fusion'
  | 'installation'
  | 'terminee'

export type Demande = {
  but: string
  /** Premier message de la demande, en millisecondes. */
  debut: number
  /** Temps de travail mesuré de la session principale. */
  travailMs: number
  /** Tours de travail de la session principale : messages, rappels et événements compris. */
  tours: number
  sousTaches: SousTache[]
  /** Reste à faire estimé par la session principale, en minutes. */
  resteMinutes?: number
  /** Le dossier du dépôt que la demande modifie, quand ce n'est pas celui de la session : ses réglages y sont lus. */
  depot?: string
  phase: Phase
  branche?: string
  pr?: number
  ci?: 'en_cours' | 'verte' | 'rouge'
  /** Heure prévue d'un travail programmé, en millisecondes. */
  reprise?: number
  /** Version attendue sur le site d'installation : la demande est installée quand il la sert. */
  versionCible?: string
  versionSite?: string
  jauge?: Jauge
}

/**
 * La jauge hebdomadaire vue pendant la demande, en points de pourcentage : relevée par le gardien du plugin
 * consommation, ou donnée par la session. Consommé par la demande : `cumul + valeur - debut`.
 */
export type Jauge = {
  /** Valeur au premier relevé de la demande, ou 0 après une remise à zéro hebdomadaire. */
  debut: number
  /** Dernière valeur relevée. */
  valeur: number
  /** Consommé avant une remise à zéro survenue pendant la demande. */
  cumul: number
  /** Heure du dernier relevé, en millisecondes. */
  t: number
}

/** Une demande telle qu'elle sort du PC : sans le dossier du dépôt ni le fichier des compteurs. */
export type DemandeMontree = Omit<Demande, 'depot' | 'sousTaches'> & {
  sousTaches: (Omit<SousTache, 'compteur'> & { compteur?: { libelle: string; valeur?: number; total?: number } })[]
}

/** Une étape de la liste que l'application demande à chaque session ; début et fin mesurés par le mod. */
export type Etape = { titre: string; etat: 'faite' | 'en_cours' | 'programmee'; debut?: number; fin?: number }

export type Liste = { intro?: string; depuis: number; etapes: Etape[] }

/** Une attente ou un obstacle, et d'où on le tient. */
export type Signal = { texte: string; depuis: number; origine: 'declaree' | 'question' | 'statut' }

export type Suivi = {
  /** La demande déclarée par l'outil `suivre`. */
  demande: Demande | null
  /** Dernier appel de `suivre` : une demande oubliée cède la place à une liste plus récente. */
  declareLe?: number
  /** Le but de la dernière demande close, pour nommer une session cloud. */
  dernierBut?: string
  liste?: Liste
  attente?: Signal
  blocage?: Signal
  /** Le dernier tour s'est arrêté net. */
  coupure?: { raison: 'error' | 'refusal'; depuis: number }
}

export type Agent = {
  id: string
  type: string
  description: string
  statut: string
  parentId?: string
  debut: number
  /** Fin constatée par le mod. */
  fin?: number
}

export type Principal = { estActif: boolean; debutTour?: number }

/** Le site où une demande fusionnée s'installe, réglé par le dépôt dans `.claude/suivi-demande.json`. */
export type Installation = {
  /** Le nom affiché, par exemple « Site de dev ». */
  nom: string
  /** L'adresse dont la page porte la version servie. */
  url: string
  /** Expression régulière dont le premier groupe capture la version servie. */
  motif: string
  /** Ce que la session doit savoir pour donner `version_cible`. */
  consigne?: string
}

/** Où tourne la session, et ce que le dépôt a réglé : décide des étapes et des blocs affichés sur la page. */
export type Cadre = { estCloud: boolean; installation?: Installation }

/** L'état d'une conversation, dans les mots de l'application. */
export type EtatApp = 'needs_input' | 'failed' | 'working' | 'unread' | 'idle'

export type Groupe = { id: string; nom: string }

/** Une conversation telle que l'application la décrit. */
export type Conversation = {
  id: string
  titre?: string
  /** `null` : sans groupe ; absent : l'application ne l'a pas encore dit. */
  groupe?: Groupe | null
  etat?: EtatApp
  /** Dernière activité, en millisecondes ; 0 si elle est inconnue. */
  activite: number
  creee?: number
  /** L'application tient son processus. */
  vivante: boolean
  archivee: boolean
  parent?: string
}

/** Ce que `/suivi cacher` garde : des identifiants de groupes et de conversations. */
export type Gardees = { groupes: string[]; conversations: string[] }

/** Ce qui ne sort jamais du PC. `noms` : les groupes que le réglage nomme, pour reconnaître aussi un groupe recréé. */
export type Cachees = Gardees & { noms: string[] }

/** Le veilleur : la session qui lit l'application au nom de toutes, jusqu'à `jusqua`. `version` : absente avant la 2.3.0. */
export type Bail = { par: string; jusqua: number; version?: number }

/** Ce que le PC sait des sessions cloud. Gardé chez lui (`veille:nuage`) : seul ce que `Ligne` nomme va dans la page. */
export type Nuage = {
  /** Heure de la dernière liste reçue ; 0 si aucune. */
  luLe: number
  /** Par repère (voir `repereDe`). `creee` : la première fois qu'elle a été vue ; `vueLe` : la dernière. */
  sessions: Record<string, { etat: EtatApp; depuis: number; creee: number; vueLe: number; nom?: string }>
  /** Les états reçus, dans les mots de l'application : `/suivi` les cite. */
  mots: string[]
  /** Pourquoi la dernière liste n'est pas arrivée. */
  souci?: string
}

/** Ce que le journal de l'application a appris : gardé sur le PC (`veille:journal`). */
export type Journal = {
  /** Octets lus de chaque fichier, reconnu à l'heure de sa première ligne : l'application les renomme. */
  lus: Record<string, number>
  /** Par repère : l'identifiant d'une session cloud affichée sur ce PC, et quand pour la dernière fois. */
  vues: Record<string, { session: string; le: number }>
  /** La conversation affichée en ce moment. */
  affichee?: string
}

export type JaugeSemaine = { pourcent: number; remiseAZero?: number; luLe: number }

export type Ligne = {
  id: string
  etat: EtatApp
  /** Début de cet état, en millisecondes. */
  depuis: number
  vivante: boolean
  creee?: number
  /** Absents d'une conversation que le propriétaire n'a pas rangée dans un groupe. */
  titre?: string
  groupe?: string
  /** La conversation qui l'a lancée, seulement si elle est dans la page elle aussi. */
  parent?: string
  /** Session cloud (`nuage_…`) déjà affichée sur ce PC : son identifiant sur claude.ai. */
  session?: string
}

/** Le document `app/etat`, écrit par le veilleur. */
export type EtatApplication = {
  forme: 2
  /** Battement : la page se méfie d'un état trop vieux. */
  vuLe: number
  /** Vrai quand le réglage `caches` est vide ou nomme un groupe inconnu : dans le doute, rien n'est montré. */
  enDoute?: true
  /** Groupes des conversations montrées, dans l'ordre de la barre latérale. */
  groupes: string[]
  /** Conversations visibles au repos : comptées, jamais nommées. */
  auRepos: number
  sessions: Ligne[]
  /** Les sessions cloud : l'heure de leur dernière liste, et combien sont au repos. Absent tant qu'aucune n'est arrivée. */
  nuage?: { luLe: number; auRepos: number }
  jauge?: JaugeSemaine
  /** Ce PC sait ouvrir une conversation quand la page le demande (voir `Ouverture`). */
  ouvre?: true
  /** Le numéro du dernier clic qu'il a servi. */
  ouverte?: string
}

/**
 * Le document `app/ouvrir`, que seule la page écrit : quand on s'en est servi
 * pour la dernière fois, la conversation qu'un clic demande d'ouvrir, et
 * celles qu'elle a retirées du suivi.
 */
export type Ouverture = { vue?: number; clic?: Clic; retraits: Retrait[] }

/** `numero` ne sert qu'une fois : le même clic, relu, n'ouvre rien. */
export type Clic = { id: string; le: number; numero: string }

/** `id` : une conversation du PC, une session cloud vue d'ici (`nuage_…`) ou la fiche qu'elle écrit (`cloud_…`). Rien de ce qui date d'avant `le` ne se montre plus. */
export type Retrait = { id: string; le: number }

/** Les demandes de retrait que le PC a retenues (`retirees`), par identifiant : chaque conversation y lit la sienne. */
export type Retirees = Readonly<Record<string, number>>

/** Le document `sessions/<id>`, écrit par la session elle-même. */
export type Fiche = {
  forme: 2
  source: 'app' | 'cloud'
  chef?: string
  principal: Principal
  demande?: DemandeMontree
  liste?: Liste
  attente?: Signal
  blocage?: Signal
  coupure?: { raison: 'error' | 'refusal'; depuis: number }
  agents: Agent[]
  /** Agents de la demande qui ne tiennent pas dans la fiche. */
  anciens: number
  github?: boolean
  etapes?: { cle: string; nom: string }[]
  installation?: string
  /** Cloud seulement : le veilleur ne voit pas ces sessions, ou de loin. */
  titre?: string
  domaine?: string
  etat?: 'working' | 'unread'
  /** Le repère par lequel le PC la voit : la page réunit sa fiche et la ligne `nuage_<repere>`. */
  repere?: string
  /** Son identifiant sur claude.ai : la page en fait un lien. */
  session?: string
  majLe: number
}

declare module 'claude-code' {
  interface PluginState {
    'suivi-demande': {
      suivi: Shaped<Suivi>
      agents: Shaped<Agent[]>
      principal: Shaped<Principal>
      cadre: Shaped<Cadre>
    }
  }
}
