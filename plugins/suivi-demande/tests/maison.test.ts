import { expect, test } from 'claude-code/testing'

import { composerReleve, lireAdresse } from '../hooks/maison'
import type { EtatApplication, Ligne, Suivi } from '../types'
import { avancer, bailDe, COFFRE, conversation, demarrer, DEPART, monde, PAGE, PATIENCE, tour } from './monde'

const WEBHOOK = 'https://maison.example.test/api/webhook/essai'
const AVEC_MAISON = { ...PATIENCE, options: { page: PAGE, caches: 'coffre', maison: WEBHOOK } }
const T = 1_000_000

const ligne = (id: string, etat: Ligne['etat'], plus: Partial<Ligne> = {}): Ligne => ({ id, etat, depuis: T, vivante: true, titre: id, groupe: 'Atelier', ...plus })
const releve = (sessions: Ligne[], suivis: Record<string, Partial<Suivi>> = {}) =>
  composerReleve({ forme: 2, vuLe: T + 9, groupes: [], auRepos: 0, sessions } as EtatApplication, new Map(Object.entries(suivis)))
const signal = (depuis: number) => ({ texte: 'Un secret ?', depuis, origine: 'question' as const })

test('seule une adresse de webhook compte', () => {
  expect(lireAdresse(` ${WEBHOOK} `)).toBe(WEBHOOK)
  for (const brute of [undefined, '', '   ', 'maison', 'https://maison.example.test', 'ftp://maison.example.test/x', `${WEBHOOK} autre`]) expect(lireAdresse(brute)).toBe(undefined)
})

test('le relevé : ce qui attend d’abord, le plus récent en tête, jamais ce qui est au repos', () => {
  const { vuLe, sessions } = releve([
    ligne('lue', 'unread'),
    ligne('repos', 'idle'),
    ligne('ancienne', 'working', { depuis: T - 5 }),
    ligne('recente', 'working'),
    ligne('cassee', 'failed'),
    ligne('question', 'needs_input'),
  ])
  expect(vuLe).toBe(T + 9)
  expect(sessions.map(une => [une.titre, une.etat])).toEqual([
    ['question', 'attente'],
    ['cassee', 'bloque'],
    ['recente', 'travail'],
    ['ancienne', 'travail'],
    ['lue', 'fini'],
  ])
})

test('une question ou un obstacle l’emporte, sauf s’il date d’avant le travail en cours ; son texte ne part pas', () => {
  const suivis = {
    posee: { attente: signal(T + 1) },
    bloquee: { blocage: signal(T + 2) },
    coupee: { coupure: { raison: 'error' as const, depuis: T + 3 } },
    reprise: { attente: signal(T - 1), coupure: { raison: 'error' as const, depuis: T - 1 } },
  }
  const { sessions } = releve([ligne('posee', 'unread'), ligne('bloquee', 'idle'), ligne('coupee', 'idle'), ligne('reprise', 'working')], suivis)
  expect(sessions).toEqual([
    { titre: 'posee', etat: 'attente', depuis: T + 1 },
    { titre: 'coupee', etat: 'bloque', depuis: T + 3 },
    { titre: 'bloquee', etat: 'bloque', depuis: T + 2 },
    { titre: 'reprise', etat: 'travail', depuis: T },
  ])
})

test('sans titre, une conversation est nommée par ce qu’elle est ; la liste s’arrête à quarante', () => {
  const { titre: _t, ...nue } = ligne('local_a', 'working')
  expect(releve([nue, { ...nue, id: 'nuage_abc123' }]).sessions.map(une => une.titre)).toEqual(['Conversation sans groupe', 'Session cloud'])
  expect(releve(Array.from({ length: 60 }, (_, i) => ligne(`c${i}`, 'working'))).sessions).toHaveLength(40)
})

test('la maison reçoit la liste au premier passage, à chaque changement, sinon une fois par minute', AVEC_MAISON, async ($, on) => {
  let state = 'working'
  const un = monde(on, { autres: () => [conversation('local_b', { state })] })
  await demarrer($)
  await avancer(un.temps, 30_000)
  expect(un.envois).toHaveLength(1)
  expect(un.envois[0]).toMatchObject({ url: WEBHOOK, corps: { sessions: [{ etat: 'travail' }, { etat: 'travail' }] } })
  state = 'needs_input'
  await avancer(un.temps, 15_000)
  expect(un.envois).toHaveLength(2)
  expect(un.envois[1]?.corps.sessions).toMatchObject([{ titre: 'Titre de local_b', etat: 'attente' }, { titre: 'Titre de local_moi', etat: 'travail' }])
  await avancer(un.temps, 75_000)
  expect(un.envois).toHaveLength(3)
  expect((un.envois[2]?.corps.vuLe as number) > DEPART + 60_000).toBe(true)
})

test('une question posée en fin de tour passe à la maison, sans son texte', AVEC_MAISON, async ($, on) => {
  let state = 'working'
  const un = monde(on, { moi: () => conversation('local_moi', { state }) })
  await demarrer($)
  await tour($, 't1', { reponse: 'Je vends la voiture ?' })
  state = 'unread'
  await avancer(un.temps, 30_000)
  expect(un.envois.at(-1)?.corps.sessions).toMatchObject([{ titre: 'Titre de local_moi', etat: 'attente' }])
  expect(JSON.stringify(un.envois).includes('voiture')).toBe(false)
})

test('ce qui est caché ne va pas non plus à la maison', AVEC_MAISON, async ($, on) => {
  const un = monde(on, { autres: () => [conversation('local_comptes', { title: 'Mes comptes', group: COFFRE })] })
  await demarrer($)
  await avancer(un.temps, 15_000)
  expect(un.envois).toHaveLength(1)
  expect(JSON.stringify(un.envois).includes('comptes')).toBe(false)
})

test('la maison injoignable : la page s’écrit quand même, un essai par minute, puis tout reprend', AVEC_MAISON, async ($, on) => {
  let estEnPanne = true
  const un = monde(on, {
    maison: () => {
      if (estEnPanne) throw new Error(`échec vers ${WEBHOOK}`)
    },
  })
  await demarrer($)
  await avancer(un.temps, 50_000)
  expect(un.fois('app/etat')).toBe(1)
  expect(un.envois).toHaveLength(1)
  expect(un.memoire.lire('maison:souci')).toBe('injoignable')
  estEnPanne = false
  await avancer(un.temps, 30_000)
  expect(un.envois).toHaveLength(2)
  expect(un.memoire.lire('maison:souci')).toBe(undefined)
})

for (const [cas, maison] of [['sans le réglage', ''], ['avec une adresse illisible', 'maison']] as const) {
  test(`${cas}, rien ne part vers la maison`, { ...PATIENCE, options: { page: PAGE, caches: 'aucun', maison } }, async ($, on) => {
    const un = monde(on)
    await demarrer($)
    await avancer(un.temps, 90_000)
    expect(un.fois('app/etat') > 0).toBe(true)
    expect(un.envois).toEqual([])
  })
}

test('une session qui ne veille pas n’envoie rien', AVEC_MAISON, async ($, on) => {
  const un = monde(on, { memoire: { 'veille:bail': bailDe('local_b', DEPART + 10 * 60_000) } })
  await demarrer($)
  await avancer(un.temps, 90_000)
  expect(un.envois).toEqual([])
})
