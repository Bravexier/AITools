import type { Bail, Cachees, Conversation, EtatApp, EtatApplication, Groupe, JaugeSemaine, Ligne } from '../types'

/** Le bail du veilleur dure 30 s ; celui qui le tient le prolonge à chaque passage. */
export const BAIL_MS = 30_000
/** Au-delà, un titre est coupé. */
export const LONGUEUR_MAX = 300

const ETATS_APP: readonly EtatApp[] = ['needs_input', 'failed', 'working', 'unread', 'idle']

const texte = (valeur: unknown) => (typeof valeur === 'string' && valeur.trim() !== '' ? valeur.trim() : undefined)

export const couper = (valeur: string, max = LONGUEUR_MAX) => (valeur.length > max ? `${valeur.slice(0, max - 1)}…` : valeur)

/** Le bail à écrire si cette session peut être le veilleur ; rien si une autre le tient encore. */
export const prendreBail = (bail: Bail | undefined, moi: string, maintenant: number): Bail | undefined =>
  bail !== undefined && bail.par !== moi && bail.jusqua > maintenant ? undefined : { par: moi, jusqua: maintenant + BAIL_MS }

const groupeDe = (brut: unknown): Groupe | null | undefined => {
  if (brut === null) return null
  const { id, name } = (typeof brut === 'object' ? brut : {}) as { id?: unknown; name?: unknown }
  const nom = texte(name)

  return texte(id) === undefined || nom === undefined ? undefined : { id: texte(id) as string, nom }
}

const conversationDe = (brut: unknown): Conversation | undefined => {
  if (typeof brut !== 'object' || brut === null) return undefined
  const une = brut as Record<string, unknown>
  const id = texte(une.sessionId)
  if (id === undefined) return undefined
  const titre = texte(une.title)
  const groupe = groupeDe('group' in une ? une.group : undefined)
  const etat = ETATS_APP.find(connu => connu === une.state)
  const activite = Date.parse(String(une.lastActivityAt))
  const creee = Date.parse(String(une.createdAt))
  const parent = texte(une.nestedUnder) ?? texte(une.startedBy) ?? texte(une.parentSessionId)

  return {
    id,
    vivante: une.live === true,
    archivee: une.isArchived === true,
    activite: Number.isFinite(activite) ? activite : 0,
    ...(titre !== undefined && { titre: couper(titre) }),
    ...(groupe !== undefined && { groupe }),
    ...(etat !== undefined && { etat }),
    ...(Number.isFinite(creee) && { creee }),
    ...(parent !== undefined && { parent }),
  }
}

const lireJson = (contenu: string): unknown => {
  try {
    return JSON.parse(contenu)
  } catch {
    return undefined
  }
}

/** Les conversations de l'application ; rien si la réponse est vide ou illisible : on ne prend jamais une panne pour « rien en cours ». */
export const lireConversations = (contenu: string): Conversation[] | undefined => {
  const lu = lireJson(contenu)
  const lignes = Array.isArray(lu) ? lu : (lu as { sessions?: unknown } | undefined | null)?.sessions
  if (!Array.isArray(lignes)) return undefined
  const lues = lignes.flatMap(une => conversationDe(une) ?? [])

  return lignes.length > 0 && lues.length === 0 ? undefined : lues
}

/** La conversation qui se lit elle-même (`get_session` avec `self`) : elle répond, donc elle est vivante. */
export const lireConversation = (contenu: string): Conversation | undefined => {
  const une = conversationDe(lireJson(contenu))

  return une === undefined ? undefined : { ...une, vivante: true }
}

/** Les groupes de la barre latérale, dans leur ordre. */
export const lireGroupes = (contenu: string): Groupe[] | undefined => {
  const lu = lireJson(contenu)
  if (!Array.isArray(lu)) return undefined
  const rang = (un: unknown) => Number((un as { order?: unknown }).order ?? 0)

  return [...lu].sort((a, b) => rang(a) - rang(b)).flatMap(un => groupeDe(un) ?? [])
}

const memeNom = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: 'accent' }) === 0

/**
 * Ce qui ne sort jamais du PC : le réglage `caches` (noms de groupes, ou
 * identifiants `cg-…` et `local_…`, séparés par des virgules) et ce que la
 * commande `/suivi cacher` a gardé. Rien si le réglage n'a jamais été donné,
 * ou s'il nomme un groupe inconnu : dans le doute, on n'écrit pas.
 */
export const lireCaches = (
  reglage: unknown,
  gardees: Partial<Cachees> | undefined,
  groupes: readonly Groupe[],
): { cachees?: Cachees; inconnus: string[] } => {
  if (typeof reglage !== 'string') return { inconnus: [] }
  const cachees: Cachees = { groupes: [...(gardees?.groupes ?? [])], conversations: [...(gardees?.conversations ?? [])] }
  const inconnus: string[] = []
  for (const mot of reglage.split(',').map(un => un.trim()).filter(un => un !== '')) {
    if (mot.startsWith('local_')) cachees.conversations.push(mot)
    else if (mot.startsWith('cg-')) cachees.groupes.push(mot)
    else {
      const trouve = groupes.find(un => memeNom(un.nom, mot))
      if (trouve === undefined) inconnus.push(mot)
      else cachees.groupes.push(trouve.id)
    }
  }

  return inconnus.length > 0 ? { inconnus } : { cachees, inconnus }
}

/** Un groupe encore inconnu compte comme caché : on ne sait pas ce qu'on montrerait. */
export const estCachee = (une: Conversation, cachees: Cachees): boolean =>
  une.groupe === undefined ||
  cachees.conversations.includes(une.id) ||
  (une.parent !== undefined && cachees.conversations.includes(une.parent)) ||
  (une.groupe !== null && cachees.groupes.includes(une.groupe.id))

/** Le document `app/etat` : une ligne par conversation à montrer, un simple compte pour celles au repos. */
export const composerEtat = (
  liste: readonly Conversation[],
  de: {
    groupes: readonly Groupe[]
    cachees: Cachees
    /** Conversations qui ont gardé une fiche à montrer (question, plan inachevé…), même au repos. */
    retenues: ReadonlySet<string>
    /** Dates de création connues, par identifiant. */
    creations?: Readonly<Record<string, number>>
    avant?: EtatApplication
    jauge?: JaugeSemaine
    maintenant: number
  },
): EtatApplication => {
  let auRepos = 0
  const sessions = liste.flatMap((une): Ligne[] => {
    if (une.archivee || estCachee(une, de.cachees)) return []
    const ancienne = de.avant?.sessions.find(autre => autre.id === une.id)
    const etat = une.etat ?? ancienne?.etat ?? 'idle'
    if (etat === 'idle' && !de.retenues.has(une.id)) {
      auRepos += 1
      return []
    }
    const creee = une.creee ?? de.creations?.[une.id] ?? ancienne?.creee

    return [
      {
        id: une.id,
        etat,
        depuis: ancienne?.etat === etat ? ancienne.depuis : (une.activite || de.maintenant),
        vivante: une.vivante,
        ...(creee !== undefined && { creee }),
        // Sans groupe, ni titre ni parent : la conversation finira peut-être dans un groupe caché.
        ...(une.groupe != null && { groupe: une.groupe.nom, ...(une.titre !== undefined && { titre: une.titre }) }),
        ...(une.groupe != null && une.parent !== undefined && { parent: une.parent }),
      },
    ]
  })

  return {
    forme: 2,
    vuLe: de.maintenant,
    groupes: de.groupes.filter(un => !de.cachees.groupes.includes(un.id)).map(un => un.nom),
    auRepos,
    sessions,
    ...(de.jauge !== undefined && { jauge: de.jauge }),
  }
}

/** Deux états qui montrent la même chose : le battement seul ne compte pas. */
export const memeEtat = (a: EtatApplication | undefined, b: EtatApplication) =>
  a !== undefined && JSON.stringify({ ...a, vuLe: 0, jauge: { ...a.jauge, luLe: 0 } }) === JSON.stringify({ ...b, vuLe: 0, jauge: { ...b.jauge, luLe: 0 } })

/** Les fiches écrites qui doivent partir : conversations cachées ou archivées. Une absente de la liste est à confirmer, jamais effacée ici. */
export const fichesAEffacer = (liste: readonly Conversation[], cachees: Cachees, ecrites: readonly string[]): string[] => {
  const interdites = new Set([
    ...cachees.conversations,
    ...liste.filter(une => une.archivee || (une.groupe !== undefined && estCachee(une, cachees))).map(une => une.id),
  ])

  return ecrites.filter(id => id.startsWith('local_') && interdites.has(id))
}

/** La limite de la semaine, tous modèles, dans la réponse de `get_usage`. */
export const lireJaugeSemaine = (contenu: string, maintenant: number): JaugeSemaine | undefined => {
  const plan = (lireJson(contenu) as { plan?: { windows?: unknown } } | undefined)?.plan
  if (!Array.isArray(plan?.windows)) return undefined
  const une = (plan.windows as { label?: unknown; percentUsed?: unknown; resetsAt?: unknown }[]).find(
    fenetre => typeof fenetre.label === 'string' && /weekly/i.test(fenetre.label) && /all/i.test(fenetre.label),
  )
  if (typeof une?.percentUsed !== 'number') return undefined
  const remiseAZero = Date.parse(String(une.resetsAt))

  return { pourcent: une.percentUsed, luLe: maintenant, ...(Number.isFinite(remiseAZero) && { remiseAZero }) }
}
