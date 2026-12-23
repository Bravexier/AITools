import { expect, test } from 'claude-code/testing'

import {
  BAIL_MS,
  composerEtat,
  estCachee,
  fichesAEffacer,
  lireCaches,
  lireConversation,
  lireConversations,
  lireGroupes,
  lireJaugeSemaine,
  memeEtat,
  prendreBail,
  VERSION_BAIL,
} from '../hooks/veille'
import type { Conversation } from '../types'

const T = 1_000_000_000
const JARDIN = { id: 'cg-jardin', nom: 'Jardin' }
const COFFRE = { id: 'cg-coffre', nom: 'Coffre' }
const GROUPES = [JARDIN, COFFRE]
const CACHEES = { groupes: [COFFRE.id], conversations: ['local_secrete'], noms: [] }
const RIEN = new Set<string>()

const conversation = (id: string, plus: Partial<Conversation> = {}): Conversation => ({
  id,
  titre: `Titre de ${id}`,
  groupe: JARDIN,
  etat: 'working',
  activite: T - 60_000,
  vivante: true,
  archivee: false,
  ...plus,
})
const groupeInconnu = ({ groupe: _g, ...une }: Conversation): Conversation => une
const composer = (liste: Conversation[], plus: Partial<Parameters<typeof composerEtat>[1]> = {}) =>
  composerEtat(liste, { groupes: GROUPES, cachees: CACHEES, retenues: RIEN, maintenant: T, ...plus })

test('un seul veilleur : le bail se prend libre ou périmé, se prolonge, et ne se vole pas', () => {
  const version = VERSION_BAIL
  const pris = { par: 'local_a', jusqua: T + BAIL_MS, version }
  expect(prendreBail(undefined, 'local_a', T)).toEqual(pris)
  expect(prendreBail({ par: 'local_b', jusqua: T + 1, version }, 'local_a', T)).toBe(undefined)
  expect(prendreBail({ par: 'local_b', jusqua: T, version }, 'local_a', T)).toEqual(pris)
  expect(prendreBail({ par: 'local_a', jusqua: T + 1, version }, 'local_a', T)).toEqual(pris)
})

test('un veilleur d’une version plus ancienne cède sa place tout de suite, un plus récent jamais', () => {
  // Avant la 2.3.0, le bail ne disait pas sa version.
  expect(prendreBail({ par: 'local_b', jusqua: T + 1 }, 'local_a', T)?.par).toBe('local_a')
  expect(prendreBail({ par: 'local_b', jusqua: T + 1, version: VERSION_BAIL + 1 }, 'local_a', T)).toBe(undefined)
})

test('une réponse vide ou illisible n’est jamais prise pour « rien en cours »', () => {
  expect(lireConversations('')).toBe(undefined)
  expect(lireConversations('Error: window not ready')).toBe(undefined)
  expect(lireConversations('{"erreur":"non"}')).toBe(undefined)
  expect(lireConversations('[{"autre":"forme"}]')).toBe(undefined)
  expect(lireConversations('[]')).toEqual([])
})

test('une conversation se lit : titre coupé, groupe inconnu distinct de sans groupe', () => {
  const ligne = {
    sessionId: 'local_a',
    title: 'x'.repeat(400),
    state: 'unread',
    live: false,
    isArchived: false,
    lastActivityAt: '2026-01-02T03:04:05.000Z',
    group: { id: JARDIN.id, name: JARDIN.nom },
  }
  const [une] = lireConversations(JSON.stringify([ligne])) ?? []
  expect(une?.titre?.length).toBe(300)
  expect(une).toMatchObject({ id: 'local_a', etat: 'unread', vivante: false, activite: Date.UTC(2026, 0, 2, 3, 4, 5), groupe: JARDIN })
  const { group: _g, ...sansCle } = ligne
  expect('groupe' in (lireConversations(JSON.stringify([sansCle]))?.[0] ?? {})).toBe(false)
  expect(lireConversations(JSON.stringify([{ ...ligne, group: null }]))?.[0]?.groupe).toBe(null)
  // Elle se lit elle-même : elle répond, donc elle vit, même si sa réponse ne le dit pas.
  expect(lireConversation(JSON.stringify({ ...ligne, createdAt: '2026-01-01T00:00:00.000Z' }))).toMatchObject({
    vivante: true,
    creee: Date.UTC(2026, 0, 1),
  })
})

test('ce qui est caché ne sort pas : par groupe, par conversation, par parent, ou groupe inconnu', () => {
  const liste = [
    conversation('local_vue'),
    conversation('local_comptes', { groupe: COFFRE }),
    conversation('local_secrete'),
    conversation('local_fille', { parent: 'local_secrete' }),
    groupeInconnu(conversation('local_floue')),
    conversation('local_vieille', { archivee: true }),
  ]
  const etat = composer(liste)
  expect(etat.sessions.map(une => une.id)).toEqual(['local_vue'])
  expect(etat.auRepos).toBe(0)
  expect(etat.groupes).toEqual(['Jardin'])
  expect(JSON.stringify(etat).includes('Coffre')).toBe(false)
})

test('sans groupe : l’état se voit, jamais le titre', () => {
  const [ligne] = composer([conversation('local_a', { groupe: null, parent: 'local_b' })]).sessions
  expect(ligne).toEqual({ id: 'local_a', etat: 'working', depuis: T - 60_000, vivante: true })
})

test('au repos : seulement comptée, sauf si sa fiche a encore quelque chose à dire', () => {
  const liste = [conversation('local_a', { etat: 'idle' }), conversation('local_b', { etat: 'idle' })]
  const etat = composer(liste, { retenues: new Set(['local_b']) })
  expect(etat.auRepos).toBe(1)
  expect(etat.sessions.map(une => une.titre)).toEqual(['Titre de local_b'])
})

test('la date de l’état ne bouge que si l’état change ; un état absent garde le dernier connu', () => {
  const avant = composer([conversation('local_a')])
  const suite = composer([conversation('local_a', { activite: T + 5000 })], { avant, maintenant: T + 10_000 })
  expect(suite.sessions[0]?.depuis).toBe(T - 60_000)
  expect(memeEtat(avant, suite)).toBe(true)
  const lue = composer([conversation('local_a', { etat: 'unread', activite: T + 5000 })], { avant, maintenant: T + 10_000 })
  expect(lue.sessions[0]?.depuis).toBe(T + 5000)
  expect(memeEtat(avant, lue)).toBe(false)
  const { etat: _e, ...muette } = conversation('local_a')
  expect(composer([muette], { avant }).sessions[0]?.etat).toBe('working')
})

test('la date de création vient de la conversation, ou de ce qui est déjà connu', () => {
  const etat = composer([conversation('local_a', { creee: 5 }), conversation('local_b'), conversation('local_c')], {
    creations: { local_b: 7 },
  })
  expect(etat.sessions.map(une => une.creee)).toEqual([5, 7, undefined])
})

test('le réglage des cachées : absent, vide, par nom, par identifiant, inconnu', () => {
  const gardees = { groupes: [COFFRE.id], conversations: ['local_y'] }
  // Rien de réglé, rien n'est sûr ; ce que la commande a caché reste caché.
  for (const rien of [undefined, '', '  ', ' , ,']) {
    expect(lireCaches(rien, gardees, GROUPES)).toMatchObject({ estSur: false, inconnus: [], cachees: { ...gardees, noms: [] } })
  }
  expect(lireCaches('Aucun', undefined, GROUPES)).toMatchObject({ estSur: true, cachees: { groupes: [], conversations: [], noms: [] } })
  expect(lireCaches(' coffre , local_x', { groupes: [], conversations: ['local_y'] }, GROUPES)).toMatchObject({
    estSur: true,
    cachees: { groupes: [COFFRE.id], conversations: ['local_y', 'local_x'], noms: ['coffre'] },
  })
  expect(lireCaches('Coffre, Grenier', undefined, GROUPES)).toMatchObject({ estSur: false, inconnus: ['Grenier'], cachees: { groupes: [COFFRE.id] } })
})

test('un groupe nommé reste caché une fois renommé, et un groupe recréé sous ce nom l’est aussi', () => {
  const { noms } = lireCaches('Coffre', undefined, GROUPES)
  const renomme = { id: COFFRE.id, nom: 'Épargne' }
  const apres = lireCaches('Coffre', undefined, [JARDIN, renomme], noms)
  expect(apres.estSur).toBe(true)
  expect(estCachee(conversation('a', { groupe: renomme }), apres.cachees)).toBe(true)
  // Recréé : son nouvel identifiant n'est encore connu de personne.
  expect(estCachee(conversation('a', { groupe: { id: 'cg-neuf', nom: 'COFFRE' } }), apres.cachees)).toBe(true)
  expect(estCachee(conversation('a'), apres.cachees)).toBe(false)
  // Deux groupes du même nom : les deux.
  const jumeau = { id: 'cg-jumeau', nom: 'coffre' }
  expect(lireCaches('Coffre', undefined, [...GROUPES, jumeau]).cachees.groupes).toEqual([COFFRE.id, jumeau.id])
})

test('ce qu’une conversation cachée a lancé l’est aussi, même rangé ailleurs ; aucune ligne ne la désigne', () => {
  const liste = [
    conversation('local_mere', { groupe: COFFRE }),
    conversation('local_fille', { parent: 'local_mere' }),
    conversation('local_petite', { parent: 'local_fille' }),
    conversation('local_vue'),
    conversation('local_suite', { parent: 'local_vue' }),
    conversation('local_autre', { parent: 'local_inconnue' }),
  ]
  const { sessions } = composer(liste)
  expect(sessions.map(une => [une.id, une.parent])).toEqual([['local_vue', undefined], ['local_suite', 'local_vue'], ['local_autre', undefined]])
  expect(/mere|inconnue/.test(JSON.stringify(sessions))).toBe(false)
})

test('réglage douteux : la page ne montre plus rien, et le dit', () => {
  const etat = composer([conversation('local_a'), conversation('local_b', { etat: 'idle' })], { enDoute: true })
  expect(etat).toEqual({ forme: 2, vuLe: T, enDoute: true, groupes: [], auRepos: 0, sessions: [] })
})

test('les fiches à effacer : cachées, archivées, ou trop bavardes pour une conversation sans groupe ; jamais une absente ni une session cloud', () => {
  const liste = [
    conversation('local_vue'),
    conversation('local_comptes', { groupe: COFFRE }),
    conversation('local_vieille', { archivee: true }),
    conversation('local_sortie', { groupe: null }),
    conversation('local_nue', { groupe: null }),
    groupeInconnu(conversation('local_floue')),
  ]
  const ecrites = new Map<string, unknown>(
    ['local_vue', 'local_comptes', 'local_vieille', 'local_sortie', 'local_floue', 'local_absente', 'local_secrete', 'cloud_1'].map(id => [id, 'pleine']),
  )
  ecrites.set('local_nue', 'nue')
  expect(fichesAEffacer(liste, CACHEES, ecrites)).toEqual(['local_comptes', 'local_vieille', 'local_sortie', 'local_secrete'])
})

test('les groupes suivent la barre latérale, la limite de la semaine se lit', () => {
  const groupes = [
    { id: 'cg-b', name: 'Deux', order: 1 },
    { id: 'cg-a', name: 'Un', order: 0 },
  ]
  expect(lireGroupes(JSON.stringify(groupes))?.map(un => un.nom)).toEqual(['Un', 'Deux'])
  expect(lireGroupes('no window')).toBe(undefined)
  const fenetres = [
    { label: 'Weekly · Fable', percentUsed: 9, resetsAt: '2026-01-02T00:00:00.000Z' },
    { label: 'Weekly · all models', percentUsed: 42, resetsAt: '2026-01-02T00:00:00.000Z' },
  ]
  expect(lireJaugeSemaine(JSON.stringify({ plan: { status: 'ok', windows: fenetres } }), T)).toEqual({
    pourcent: 42,
    luLe: T,
    remiseAZero: Date.UTC(2026, 0, 2),
  })
  expect(lireJaugeSemaine('{"plan":{"status":"unavailable"}}', T)).toBe(undefined)
})
