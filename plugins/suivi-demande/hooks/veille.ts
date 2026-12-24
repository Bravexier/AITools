import type { Bail, Cachees, Conversation, EtatApp, EtatApplication, Gardees, Groupe, JaugeSemaine, Ligne, Retirees } from '../types'

import { couper, texte } from './outils'
import { estRetiree } from './retrait'

/** Le bail du veilleur dure 30 s ; celui qui le tient le prolonge à chaque passage. */
export const BAIL_MS = 30_000
/**
 * Monte quand le veilleur écrit dans la page, ou y lit, ce qu'une version plus
 * ancienne ignore : une session à jour prend alors la place sans attendre que
 * l'autre finisse. Un retour en arrière du plugin doit la monter lui aussi,
 * sinon les sessions restées sur la version retirée la reprennent sans cesse.
 */
export const VERSION_BAIL = 2
const ETATS_APP: readonly EtatApp[] = ['needs_input', 'failed', 'working', 'unread', 'idle']

/** Le bail à écrire si cette session peut être le veilleur ; rien si une autre, au moins aussi récente, le tient encore. */
export const prendreBail = (bail: Bail | undefined, moi: string, maintenant: number): Bail | undefined =>
  bail !== undefined && bail.par !== moi && bail.jusqua > maintenant && (bail.version ?? 0) >= VERSION_BAIL
    ? undefined
    : { par: moi, jusqua: maintenant + BAIL_MS, version: VERSION_BAIL }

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

export const lireJson = (contenu: string): unknown => {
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

/** Les identifiants qu'a eus chaque groupe nommé dans `caches` : renommé depuis, il reste caché. */
export type Noms = Record<string, string[]>

/**
 * Ce qui ne sort jamais du PC : le réglage `caches` (noms de groupes, ou
 * identifiants `cg-…` et `local_…`, séparés par des virgules) et ce que la
 * commande `/suivi cacher` a gardé. `estSur` est faux si le réglage est vide,
 * ou s'il nomme un groupe jamais vu : dans le doute, la page ne montre rien.
 * Le moteur rend un texte vide pour un réglage jamais donné, d'où « aucun ».
 */
export const lireCaches = (reglage: unknown, gardees: Partial<Gardees> | undefined, groupes: readonly Groupe[], connus: Noms = {}) => {
  const cachees: Cachees = { groupes: [...(gardees?.groupes ?? [])], conversations: [...(gardees?.conversations ?? [])], noms: [] }
  const inconnus: string[] = []
  const noms: Noms = { ...connus }
  const mots = (texte(reglage) ?? '').split(',').map(un => un.trim()).filter(un => un !== '')
  for (const mot of mots.filter(un => !memeNom(un, 'aucun'))) {
    if (mot.startsWith('local_')) cachees.conversations.push(mot)
    else if (mot.startsWith('cg-')) cachees.groupes.push(mot)
    else {
      const cle = mot.toLocaleLowerCase()
      const ids = [...new Set([...(connus[cle] ?? []), ...groupes.filter(un => memeNom(un.nom, mot)).map(un => un.id)])]
      cachees.noms.push(mot)
      cachees.groupes.push(...ids)
      if (ids.length === 0) inconnus.push(mot)
      else noms[cle] = ids
    }
  }

  return { cachees, estSur: mots.length > 0 && inconnus.length === 0, inconnus, noms }
}

/** Cachée pour elle-même : son identifiant, son groupe, ou un groupe du même nom. */
export const estCachee = (une: Conversation, cachees: Cachees): boolean => {
  const { id, groupe } = une

  return (
    cachees.conversations.includes(id) ||
    (groupe != null && (cachees.groupes.includes(groupe.id) || cachees.noms.some(nom => memeNom(nom, groupe.nom))))
  )
}

/** Les conversations cachées, et celles qu'elles ont lancées, de proche en proche. */
export const lesInterdites = (liste: readonly Conversation[], cachees: Cachees): Set<string> => {
  const interdites = new Set([...cachees.conversations, ...liste.filter(une => estCachee(une, cachees)).map(une => une.id)])
  let taille: number
  do {
    taille = interdites.size
    for (const { id, parent } of liste) if (parent !== undefined && interdites.has(parent)) interdites.add(id)
  } while (interdites.size > taille)

  return interdites
}

/** Le document `app/etat` : une ligne par conversation à montrer, un simple compte pour celles au repos. */
export const composerEtat = (
  liste: readonly Conversation[],
  de: {
    groupes: readonly Groupe[]
    cachees: Cachees
    /** Conversations qui ont gardé une fiche à montrer (question, plan inachevé…), même au repos. */
    retenues: ReadonlySet<string>
    /** Celles que la page a retirées, et quand : comptées au repos tant que rien ne s'y passe. */
    retirees?: Retirees
    /** Dates de création connues, par identifiant. */
    creations?: Readonly<Record<string, number>>
    avant?: EtatApplication
    jauge?: JaugeSemaine
    enDoute?: boolean
    ouvre?: boolean
    ouverte?: string
    /** Les sessions cloud à montrer, déjà choisies (voir `lignesDuNuage`). */
    nuage?: { luLe: number; auRepos: number; lignes: readonly Ligne[] }
    maintenant: number
  },
): EtatApplication => {
  let auRepos = 0
  const { retirees = {} } = de
  const interdites = lesInterdites(liste, de.cachees)
  const lignes = (de.enDoute === true ? [] : liste).flatMap((une): Ligne[] => {
    // Un groupe pas encore connu compte comme caché : on ne sait pas ce qu'on montrerait.
    if (une.archivee || une.groupe === undefined || interdites.has(une.id)) return []
    const ancienne = de.avant?.sessions.find(autre => autre.id === une.id)
    const etat = une.etat ?? ancienne?.etat ?? 'idle'
    if ((etat === 'idle' && !de.retenues.has(une.id)) || estRetiree({ ...une, etat }, retirees)) {
      auRepos += 1
      return []
    }
    const creee = une.creee ?? de.creations?.[une.id] ?? ancienne?.creee
    // Revenue dans l'état où elle était : la date d'avant le retrait la laisserait cachée dans la page.
    const tenue = ancienne?.etat === etat && ancienne.depuis > (retirees[une.id] ?? -Infinity) ? ancienne.depuis : undefined

    return [
      {
        id: une.id,
        etat,
        depuis: tenue ?? (une.activite || de.maintenant),
        vivante: une.vivante,
        ...(creee !== undefined && { creee }),
        // Sans groupe, ni titre ni parent : la conversation finira peut-être dans un groupe caché.
        ...(une.groupe !== null && { groupe: une.groupe.nom, ...(une.titre !== undefined && { titre: une.titre }) }),
        ...(une.groupe !== null && une.parent !== undefined && { parent: une.parent }),
      },
    ]
  })
  const nommees = new Set(lignes.filter(une => une.groupe !== undefined).map(une => une.id))
  const sessions = lignes.map(({ parent, ...une }): Ligne => (parent !== undefined && nommees.has(parent) ? { ...une, parent } : une))
  const nuage = de.enDoute === true ? undefined : de.nuage

  return {
    forme: 2,
    vuLe: de.maintenant,
    ...(de.enDoute === true && { enDoute: true as const }),
    groupes: de.groupes.filter(un => sessions.some(une => une.groupe === un.nom)).map(un => un.nom),
    auRepos,
    sessions: [...sessions, ...(nuage?.lignes ?? [])],
    ...(nuage !== undefined && { nuage: { luLe: nuage.luLe, auRepos: nuage.auRepos } }),
    ...(de.jauge !== undefined && { jauge: de.jauge }),
    ...(de.ouvre === true && { ouvre: true as const }),
    ...(de.ouverte !== undefined && { ouverte: de.ouverte }),
  }
}

/** L'application rend les conversations par activité : leur ordre bouge sans cesse, et la page a le sien. */
const ceQuiSeVoit = (un: EtatApplication) =>
  JSON.stringify({ ...un, vuLe: 0, jauge: { ...un.jauge, luLe: 0 }, nuage: { ...un.nuage, luLe: 0 }, sessions: [...un.sessions].sort((a, b) => (a.id < b.id ? -1 : 1)) })

/** Deux états qui montrent la même chose : ni le battement, ni l'ordre des conversations ne comptent. */
export const memeEtat = (a: EtatApplication | undefined, b: EtatApplication) => a !== undefined && ceQuiSeVoit(a) === ceQuiSeVoit(b)

/**
 * Les fiches écrites qui doivent partir : conversation cachée, archivée,
 * retirée dans la page, ou sortie de son groupe alors que sa fiche n'est pas
 * « nue » (sans titre, plan ni équipe). Une absente de la liste est à
 * confirmer, jamais effacée ici.
 */
export const fichesAEffacer = (liste: readonly Conversation[], cachees: Cachees, ecrites: ReadonlyMap<string, unknown>, retirees: Retirees = {}): string[] => {
  const interdites = lesInterdites(liste, cachees)
  const estFinie = (une: Conversation) => une.archivee || estRetiree(une, retirees) || (une.groupe === null && ecrites.get(une.id) !== 'nue')
  const finies = new Set(liste.filter(estFinie).map(une => une.id))

  return [...ecrites.keys()].filter(id => id.startsWith('local_') && (interdites.has(id) || finies.has(id)))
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
