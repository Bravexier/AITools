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
} from '../hooks/veille'
import type { Conversation } from '../types'

const T = 1_000_000_000
const JARDIN = { id: 'cg-jardin', nom: 'Jardin' }
const COFFRE = { id: 'cg-coffre', nom: 'Coffre' }
const GROUPES = [JARDIN, COFFRE]
const CACHEES = { groupes: [COFFRE.id], conversations: ['local_secrete'] }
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
  expect(prendreBail(undefined, 'local_a', T)).toEqual({ par: 'local_a', jusqua: T + BAIL_MS })
  expect(prendreBail({ par: 'local_b', jusqua: T + 1 }, 'local_a', T)).toBe(undefined)
  expect(prendreBail({ par: 'local_b', jusqua: T }, 'local_a', T)).toEqual({ par: 'local_a', jusqua: T + BAIL_MS })
  expect(prendreBail({ par: 'local_a', jusqua: T + 1 }, 'local_a', T)).toEqual({ par: 'local_a', jusqua: T + BAIL_MS })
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
  expect(lireCaches(undefined, { groupes: [COFFRE.id], conversations: [] }, GROUPES)).toEqual({ inconnus: [] })
  expect(lireCaches('', undefined, GROUPES)).toEqual({ inconnus: [] })
  expect(lireCaches('Aucun', undefined, GROUPES).cachees).toEqual({ groupes: [], conversations: [] })
  expect(lireCaches(' coffre , local_x', { groupes: [], conversations: ['local_y'] }, GROUPES).cachees).toEqual({
    groupes: [COFFRE.id],
    conversations: ['local_y', 'local_x'],
  })
  // Renommé : l'identifiant suffit.
  expect(estCachee(conversation('a', { groupe: { id: COFFRE.id, nom: 'Autre nom' } }), lireCaches(COFFRE.id, undefined, [])?.cachees ?? { groupes: [], conversations: [] })).toBe(true)
  expect(lireCaches('Coffre, Grenier', undefined, GROUPES)).toEqual({ inconnus: ['Grenier'] })
})

test('les fiches à effacer : cachées ou archivées, jamais une absente ni une session cloud', () => {
  const liste = [
    conversation('local_vue'),
    conversation('local_comptes', { groupe: COFFRE }),
    conversation('local_vieille', { archivee: true }),
    groupeInconnu(conversation('local_floue')),
  ]
  const ecrites = ['local_vue', 'local_comptes', 'local_vieille', 'local_floue', 'local_absente', 'local_secrete', 'cloud_1']
  expect(fichesAEffacer(liste, CACHEES, ecrites)).toEqual(['local_comptes', 'local_vieille', 'local_secrete'])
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
