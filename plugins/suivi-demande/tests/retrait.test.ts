import { expect, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'

import { lireOuverture } from '../hooks/ouverture'
import { agentsDepuis, estRetiree, noterLesRetraits, suiviDepuis } from '../hooks/retrait'
import type { Agent, Conversation, EtatApplication, Fiche, Nuage, Suivi } from '../types'
import { lignesDuNuage } from '../hooks/nuage'
import { composerEtat, fichesAEffacer, prendreBail } from '../hooks/veille'
import { CAS, IDENTIFIANTS } from './cas-retrait.mjs'
import { avancer, bailDe, conversation, demarrer, DEPART, listeDuCompte, monde, PAGE, PATIENCE, PLAN, rangee, REGLE, tour } from './monde'
import type { Monde } from './monde'

/* « Retirer du suivi », dans la page : elle écrit sa demande dans `app/ouvrir`, le PC l'applique. */

const VOISINE = 'local_00000000-0000-4000-8000-00000000000a'
const MOI = 'local_00000000-0000-4000-8000-00000000000e'
const HEURE = 3_600_000
/** Bien plus que les quinze secondes au-delà desquelles un clic, lui, ne vaut plus rien. */
const RETARD = 600_000
const COMMANDE = { command: 'suivi', origin: { kind: 'composer' }, presentation: { isFullscreen: false, columns: 80 } } as const

type LeMonde = ReturnType<typeof monde>
type Demande = { id: unknown; le: unknown }
const date = (t: number) => new Date(t).toISOString()
const etatDe = (un: LeMonde) => un.doc('app/etat') as unknown as EtatApplication
const ids = (un: LeMonde) => etatDe(un).sessions.map(une => une.id)
const ligne = (un: LeMonde, id: string) => etatDe(un).sessions.find(une => une.id === id)
const ficheDe = (un: LeMonde, id: string) => un.doc(`sessions/${id}`) as unknown as Fiche | undefined
/** Ce que la page écrit : elle sert, et ce qu'elle a retiré. */
const retirer = (un: LeMonde, ...retraits: unknown[]) => void un.base.set('app/ouvrir', { version: 1, data: { vue: DEPART, retraits } })
const planifier = ($: Engine, ...etapes: string[]) =>
  $.tool.call({ tool: PLAN, items: etapes.map((content, rang) => ({ content, status: rang === 0 ? 'in_progress' : 'pending' })) } as never)

/** Une conversation voisine, finie, dont le plan et l'équipe sont gardés ici et dans la base. */
const uneVoisine = (plus: Monde = {}) => {
  const vue = { state: 'unread', le: DEPART - 5000 }
  const ancien = { id: 'a1', type: 'peintre', description: 'Le fond', statut: 'completed', debut: DEPART - 50_000, fin: DEPART - 9000 }

  return {
    vue,
    monde: {
      autres: () => [conversation(VOISINE, { state: vue.state, lastActivityAt: date(vue.le) }), conversation('local_b', { state: 'unread' })],
      base: { [`sessions/${VOISINE}`]: { version: 4, data: { forme: 2, majLe: DEPART - 5000 } } },
      ...plus,
      memoire: {
        [`ecrite:${VOISINE}`]: 'pleine',
        [`retenue:${VOISINE}`]: 1,
        [`fiche:${VOISINE}`]: { suivi: { demande: null, liste: { depuis: DEPART - 60_000, etapes: [{ titre: 'Peindre', etat: 'en_cours' }] } }, agents: [ancien] },
        ...plus.memoire,
      },
    } satisfies Monde,
  }
}

test('la règle : retirée tant que rien ne s’y passe après la demande, jamais pendant qu’elle travaille', () => {
  for (const [etat, ecart, attendu] of CAS) expect([etat, ecart, estRetiree({ id: VOISINE, etat, activite: DEPART + ecart }, { [VOISINE]: DEPART })]).toEqual([etat, ecart, attendu])
  expect(estRetiree({ id: VOISINE, activite: DEPART }, { [VOISINE]: DEPART })).toBe(true)
  expect(estRetiree({ id: 'local_b', etat: 'unread', activite: 0 }, { [VOISINE]: DEPART })).toBe(false)
})

test('les demandes se gardent une par conversation, la plus récente ; seules les nouvelles sont à traiter', () => {
  const [a, b] = [VOISINE, MOI]
  const premiere = noterLesRetraits({}, [{ id: a, le: 5 }, { id: a, le: 9 }, { id: a, le: 7 }, { id: b, le: 8 }], 100)
  expect(premiere).toEqual({ retirees: { [a]: 9, [b]: 8 }, nouvelles: [a, b] })
  expect(noterLesRetraits(premiere.retirees, [{ id: a, le: 9 }, { id: b, le: 3 }], 100)).toEqual({ retirees: premiere.retirees, nouvelles: [] })
  expect(noterLesRetraits(premiere.retirees, [{ id: a, le: 9 }, { id: b, le: 10 }], 100)).toEqual({ retirees: { [a]: 9, [b]: 10 }, nouvelles: [b] })
  // Quinze secondes d'avance passent, pas davantage.
  expect(noterLesRetraits({}, [{ id: a, le: 15_100 }, { id: b, le: 15_101 }], 100).nouvelles).toEqual([a])
  // La mémoire ne grossit pas sans fin : les plus anciennes s'oublient.
  const pleine = Object.fromEntries(Array.from({ length: 300 }, (_, rang) => [`nuage_${String(rang).padStart(6, '0')}`, rang + 1]))
  const suite = noterLesRetraits(pleine, [{ id: a, le: 1000 }], 100_000).retirees
  expect([Object.keys(suite).length, suite[a], suite['nuage_000000'], suite['nuage_000001']]).toEqual([300, 1000, undefined, 2])
  // Trop ancienne pour être retenue, elle n'est pas non plus nouvelle à chaque lecture.
  expect(noterLesRetraits(pleine, [{ id: a, le: 0 }], 100_000).nouvelles).toEqual([])
})

test('seules les demandes bien formées se lisent, à côté du clic et du signe de vie', () => {
  const lues = lireOuverture({ vue: 5, retraits: [{ id: VOISINE, le: 1 }, { id: 'nuage_0a1b2c', le: 2, plus: 'x' }, { id: 'cloud_8D5b-1', le: 3 }, { id: 'local_moi', le: 4 }, { id: 'cloud_a/b', le: 4 }, 'x', null] })
  expect(lues).toEqual({ vue: 5, retraits: [{ id: VOISINE, le: 1 }, { id: 'nuage_0a1b2c', le: 2 }, { id: 'cloud_8D5b-1', le: 3 }] })
  for (const retraits of [undefined, null, 'x', {}, { 0: { id: VOISINE, le: 1 } }]) expect(lireOuverture({ retraits }).retraits).toEqual([])
  for (const [id, attendu] of IDENTIFIANTS) expect([id, lireOuverture({ retraits: [{ id, le: 1 }] }).retraits.length === 1]).toEqual([id, attendu])
})

test('de ce qui date d’avant, rien ne reste ; le même suivi est rendu s’il n’y a rien à ôter', () => {
  const [avant, apres] = [{ texte: 'x', depuis: 10, origine: 'question' as const }, { texte: 'y', depuis: 11, origine: 'question' as const }]
  const demande = (debut: number) => ({ but: 'Peindre', debut, travailMs: 0, tours: 1, sousTaches: [], phase: 'analyse' as const })
  const vieux: Suivi = { demande: demande(10), declareLe: 10, dernierBut: 'Avant', liste: { depuis: 10, etapes: [] }, attente: avant, blocage: avant, coupure: { raison: 'error', depuis: 10 } }
  expect(suiviDepuis(vieux, 10)).toEqual({ demande: null })
  const neuf: Suivi = { demande: demande(11), declareLe: 12, liste: { depuis: 11, etapes: [] }, attente: apres, blocage: apres, coupure: { raison: 'error', depuis: 11 } }
  expect(suiviDepuis(neuf, 10)).toBe(neuf)
  expect(suiviDepuis({ ...neuf, attente: avant }, 10)).toEqual({ demande: neuf.demande, declareLe: 12, liste: neuf.liste, blocage: apres, coupure: neuf.coupure } as Suivi)
  expect(suiviDepuis({ demande: null }, 10)).toEqual({ demande: null })
  const un = (id: string, debut: number, statut: string): Agent => ({ id, type: 'peintre', description: 'x', statut, debut })
  // Parti avant, mais encore au travail : il se voit jusqu'à sa fin.
  expect(agentsDepuis([un('a', 10, 'completed'), un('b', 10, 'running'), un('c', 11, 'completed')], 10).map(une => une.id)).toEqual(['b', 'c'])
})

test('retirée, elle est comptée au repos sans ligne, et ne reste la mère de personne', () => {
  const une = (id: string, plus: Partial<Conversation>): Conversation => ({ id, titre: id, groupe: { id: 'cg-1', nom: 'Atelier' }, etat: 'unread', activite: 10, vivante: true, archivee: false, ...plus })
  const composer = (retirees: Record<string, number>) =>
    composerEtat([une('mere', {}), une('fille', { parent: 'mere', activite: 20 })], { groupes: [], cachees: { groupes: [], conversations: [], noms: [] }, retenues: new Set(['mere']), retirees, maintenant: 100 })
  expect(composer({}).sessions.map(l => [l.id, l.parent])).toEqual([['mere', undefined], ['fille', 'mere']])
  expect(composer({ mere: 10 }).sessions.map(l => [l.id, l.parent])).toEqual([['fille', undefined]])
  expect(composer({ mere: 10 }).auRepos).toBe(1)
})

test('une session cloud se juge sur le début de son état : c’est la seule date que le PC en ait', () => {
  const nuage: Nuage = { luLe: 100, mots: [], sessions: Object.fromEntries((['working', 'unread', 'needs_input', 'idle'] as const).map((etat, rang) => [`${rang}`.repeat(6), { etat, depuis: 50, creee: 1, vueLe: 100 }])) }
  const voir = (le: number) => lignesDuNuage(nuage, { lus: {}, vues: {} }, { avecTitres: false, retirees: Object.fromEntries(Object.keys(nuage.sessions).map(ref => [`nuage_${ref}`, le])), maintenant: 100 })
  expect([voir(49).lignes.length, voir(49).auRepos]).toEqual([4, 1])
  expect(voir(50)).toMatchObject({ auRepos: 3, lignes: [{ id: 'nuage_000000', etat: 'working' }] })
})

test('la fiche d’une conversation retirée est à effacer, celle d’une qui a repris non', () => {
  const une = (id: string, activite: number): Conversation => ({ id, groupe: { id: 'cg-1', nom: 'Atelier' }, etat: 'unread', activite, vivante: true, archivee: false })
  const ecrites = new Map(['local_a', 'local_b', 'local_c'].map(id => [id, 'pleine']))
  expect(fichesAEffacer([une('local_a', 10), une('local_b', 11), une('local_c', 10)], { groupes: [], conversations: [], noms: [] }, ecrites, { local_a: 10, local_b: 10 })).toEqual(['local_a'])
})

test('une session d’avant les retraits cède la veille aussitôt : elle ne les lirait pas', () => {
  expect(prendreBail({ par: 'local_b', jusqua: DEPART + 1, version: 1 }, 'local_a', DEPART)?.par).toBe('local_a')
})

test('retirée dans la page : sa ligne, sa fiche et ce que le PC en gardait s’en vont ; la conversation, elle, n’est pas touchée', REGLE, async ($, on) => {
  const { monde: de } = uneVoisine()
  const un = monde(on, de)
  await demarrer($)
  await avancer(un.temps, 10_000)
  expect(ids(un)).toEqual(['local_moi', VOISINE, 'local_b'])
  retirer(un, { id: VOISINE, le: DEPART + 10_000 })
  await avancer(un.temps, 6000)
  expect(ids(un)).toEqual(['local_moi', 'local_b'])
  expect(etatDe(un).auRepos).toBe(1)
  expect(un.base.has(`sessions/${VOISINE}`)).toBe(false)
  expect(un.memoire.lire(`ecrite:${VOISINE}`)).toBeUndefined()
  expect(un.memoire.lire(`retenue:${VOISINE}`)).toBeUndefined()
  expect(JSON.stringify(un.memoire.lire(`fiche:${VOISINE}`) ?? null)).not.toMatch(/Peindre|Le fond/)
  // L'application n'est que lue : rien ne l'archive, ne la range ni ne l'arrête.
  expect([...new Set(un.appels)].filter(outil => !/^(list|get)_|^db_/.test(outil))).toEqual([])
  expect(un.lances).toEqual([])
})

test('le document garde le dernier clic : il n’empêche pas le retrait suivant, et ne rouvre rien', REGLE, async ($, on) => {
  const { monde: de } = uneVoisine()
  const un = monde(on, de)
  await demarrer($)
  await avancer(un.temps, 10_000)
  const clic = { id: VOISINE, le: DEPART - RETARD, numero: 'n1' }
  un.base.set('app/ouvrir', { version: 1, data: { vue: DEPART + 10_000, ...clic, retraits: [{ id: VOISINE, le: DEPART + 10_000 }] } })
  await avancer(un.temps, 6000)
  expect(ids(un)).toEqual(['local_moi', 'local_b'])
  expect(un.lances).toEqual([])
})

test('la même demande, relue sans cesse, n’écrit plus rien', REGLE, async ($, on) => {
  const { monde: de } = uneVoisine()
  const un = monde(on, de)
  await demarrer($)
  retirer(un, { id: VOISINE, le: DEPART })
  await avancer(un.temps, 20_000)
  expect(ids(un)).toEqual(['local_moi', 'local_b'])
  const listes = () => un.appels.filter(outil => outil === 'list_sessions').length
  const [avant, communes, lues] = [un.ecritures.length, un.fois('app/etat'), listes()]
  await avancer(un.temps, 60_000)
  expect(un.ecritures.length - avant).toBe(1)
  expect(un.fois('app/etat') - communes).toBe(1)
  // L'application n'est pas relue plus souvent non plus.
  expect(listes() - lues).toBeLessThanOrEqual(6)
})

test('elle reprend le travail : sa ligne revient et y reste, datée d’après le retrait', REGLE, async ($, on) => {
  const { vue, monde: de } = uneVoisine()
  const un = monde(on, de)
  await demarrer($)
  retirer(un, { id: VOISINE, le: DEPART + 1000 })
  await avancer(un.temps, 15_000)
  expect(ids(un)).toEqual(['local_moi', 'local_b'])
  // L'application la dit au travail avant d'avoir changé sa date.
  vue.state = 'working'
  await avancer(un.temps, 11_000)
  expect(ligne(un, VOISINE)?.etat).toBe('working')
  vue.le = DEPART + 27_000
  await avancer(un.temps, 11_000)
  // La page juge sur cette date : d'avant le retrait, elle la cacherait dès que le PC se tait.
  expect(ligne(un, VOISINE)?.depuis).toBe(DEPART + 27_000)
  Object.assign(vue, { state: 'unread', le: DEPART + 40_000 })
  await avancer(un.temps, 11_000)
  expect(ligne(un, VOISINE)).toMatchObject({ etat: 'unread', depuis: DEPART + 40_000 })
})

test('un tour trop court pour être vu au travail la ramène aussi', REGLE, async ($, on) => {
  const { vue, monde: de } = uneVoisine()
  const un = monde(on, de)
  await demarrer($)
  retirer(un, { id: VOISINE, le: DEPART + 1000 })
  await avancer(un.temps, 15_000)
  expect(ligne(un, VOISINE)).toBeUndefined()
  vue.le = DEPART + 16_000
  await avancer(un.temps, 11_000)
  expect(ligne(un, VOISINE)).toMatchObject({ etat: 'unread', depuis: DEPART + 16_000 })
})

test('retirée PC éteint : la demande, vieille de dix minutes, s’applique au retour', REGLE, async ($, on) => {
  const { vue, monde: de } = uneVoisine()
  vue.le = DEPART - RETARD - 1000
  const un = monde(on, de)
  retirer(un, { id: VOISINE, le: DEPART - RETARD })
  await demarrer($)
  await avancer(un.temps, 10_000)
  expect(ids(un)).toEqual(['local_moi', 'local_b'])
  expect(un.base.has(`sessions/${VOISINE}`)).toBe(false)
})

test('retirée PC éteint, elle a retravaillé depuis : elle reste, avec ce qui est venu après', REGLE, async ($, on) => {
  const le = DEPART - RETARD
  const { monde: de } = uneVoisine({
    memoire: {
      'veille:etat': { forme: 2, vuLe: le, groupes: ['Atelier'], auRepos: 0, sessions: [{ id: VOISINE, etat: 'unread', depuis: le - 1000, vivante: true, groupe: 'Atelier' }] },
      [`fiche:${VOISINE}`]: {
        suivi: {
          demande: null,
          attente: { texte: 'Vieille question ?', depuis: le - 1000, origine: 'question' },
          liste: { depuis: le + 1000, etapes: [{ titre: 'Vernir', etat: 'en_cours' }] },
        },
        agents: [
          { id: 'a1', type: 'peintre', description: 'Le fond', statut: 'completed', debut: le - 1000 },
          { id: 'a2', type: 'peintre', description: 'La laque', statut: 'completed', debut: le + 1000 },
        ],
      },
    },
  })
  const un = monde(on, de)
  retirer(un, { id: VOISINE, le })
  await demarrer($)
  await avancer(un.temps, 10_000)
  // Même état qu'avant l'arrêt : gardée telle quelle, sa date la laisserait cachée dans la page.
  expect(ligne(un, VOISINE)).toMatchObject({ etat: 'unread', depuis: DEPART - 5000 })
  expect(un.base.has(`sessions/${VOISINE}`)).toBe(true)
  expect(un.memoire.lire(`retenue:${VOISINE}`)).toBe(1)
  const garde = JSON.stringify(un.memoire.lire(`fiche:${VOISINE}`))
  for (const reste of ['Vernir', 'La laque']) expect(garde).toMatch(reste)
  for (const parti of ['Vieille question', 'Le fond']) expect(garde).not.toMatch(parti)
})

test('l’effacement de sa fiche échoue : il est repris au passage suivant', REGLE, async ($, on) => {
  let estEnPanne = true
  const { monde: de } = uneVoisine({
    pendant: (op, chemin) => {
      if (estEnPanne && op === 'delete' && chemin === `sessions/${VOISINE}`) throw new Error('rate limited')
    },
  })
  const un = monde(on, de)
  await demarrer($)
  retirer(un, { id: VOISINE, le: DEPART })
  await avancer(un.temps, 12_000)
  expect(ligne(un, VOISINE)).toBeUndefined()
  expect(un.base.has(`sessions/${VOISINE}`)).toBe(true)
  estEnPanne = false
  await avancer(un.temps, 11_000)
  expect(un.base.has(`sessions/${VOISINE}`)).toBe(false)
})

for (const plateforme of ['windows', 'macos', 'linux', undefined]) {
  test(`le retrait vaut sur tout système (${plateforme}), et n’ouvre rien`, REGLE, async ($, on) => {
    const { monde: de } = uneVoisine(plateforme === undefined ? {} : { plateforme })
    const un = monde(on, de)
    await demarrer($)
    retirer(un, { id: VOISINE, le: DEPART })
    await avancer(un.temps, 12_000)
    expect(ids(un)).toEqual(['local_moi', 'local_b'])
    expect(un.lances).toEqual([])
  })
}

test('une demande mal formée ne retire rien et ne touche à rien', REGLE, async ($, on) => {
  const { monde: de } = uneVoisine({ base: { [`sessions/${VOISINE}`]: { version: 1, data: {} }, 'sessions/cloud_x': { version: 1, data: {} } } })
  const un = monde(on, de)
  await demarrer($)
  await avancer(un.temps, 10_000)
  const le = DEPART + 10_000
  const fausses: (Demande | unknown)[] = [
    { id: `${VOISINE}/../x`, le }, { id: `${VOISINE} `, le }, { id: `cloud_x/../${VOISINE}`, le }, { id: 'cloud_', le }, { id: 'nuage_zzzzzz', le }, { id: 'local_b', le }, { id: 42, le },
    { id: VOISINE }, { id: VOISINE, le: 'hier' }, { id: VOISINE, le: -1 }, { id: VOISINE, le: null }, null, VOISINE, [VOISINE, le],
  ]
  retirer(un, ...fausses)
  await avancer(un.temps, 12_000)
  un.base.set('app/ouvrir', { version: 1, data: { vue: DEPART, retraits: { id: VOISINE, le } } })
  await avancer(un.temps, 12_000)
  expect(ids(un)).toEqual(['local_moi', VOISINE, 'local_b'])
  expect(un.ecritures.filter(une => une.op === 'delete')).toEqual([])
  expect(JSON.stringify(un.memoire.lire(`fiche:${VOISINE}`))).toMatch('Peindre')
})

test('l’horloge du téléphone avance : la demande attend son heure, elle ne vaut pas d’avance', REGLE, async ($, on) => {
  const { vue, monde: de } = uneVoisine()
  const un = monde(on, de)
  await demarrer($)
  retirer(un, { id: VOISINE, le: DEPART + 60_000 })
  await avancer(un.temps, 30_000)
  expect(ids(un)).toContain(VOISINE)
  await avancer(un.temps, 30_000)
  expect(ids(un)).toEqual(['local_moi', 'local_b'])
  vue.le = DEPART + 61_000
  await avancer(un.temps, 11_000)
  expect(ids(un)).toContain(VOISINE)
})

/** La conversation de l'essai, sous un identifiant que la page sait nommer. */
const chezMoi = (plus: Monde = {}) => {
  const vue = { state: 'unread', le: DEPART - 5000 }

  return {
    vue,
    monde: {
      moi: () => conversation(MOI, { state: vue.state, lastActivityAt: date(vue.le) }),
      ...plus,
      env: { CLAUDE_CODE_HOST_SESSION_ID: MOI, ...plus.env },
    } satisfies Monde,
  }
}
const ecrituresDe = (un: LeMonde, id: string) => un.ecritures.filter(une => une.chemin === `sessions/${id}`).map(une => une.op)

test('celle qui veille est retirée à son tour : elle se tait, puis revient sans son ancien plan ni son ancienne équipe', REGLE, async ($, on) => {
  const equipe = [{ id: 'a1', type: 'peintre', description: 'Le fond', status: 'completed', startTime: DEPART + 1 }]
  const { vue, monde: de } = chezMoi({ agents: () => equipe })
  const un = monde(on, de)
  await demarrer($)
  await tour($, 't1', { pendant: () => planifier($, 'Peindre', 'Vernir'), reponse: 'Quelle teinte ?' })
  await avancer(un.temps, 10_000)
  expect(ficheDe(un, MOI)?.agents.map(une => une.id)).toEqual(['a1'])
  expect(ids(un)).toEqual([MOI])
  retirer(un, { id: MOI, le: DEPART + 10_000 })
  await avancer(un.temps, 15_000)
  expect(etatDe(un)).toMatchObject({ sessions: [], auRepos: 1 })
  expect(ficheDe(un, MOI)).toBeUndefined()
  // Elle ne se bat pas avec elle-même : effacée une fois, jamais réécrite.
  const avant = ecrituresDe(un, MOI).length
  await avancer(un.temps, 120_000)
  expect(ecrituresDe(un, MOI).length).toBe(avant)
  expect((await $.command.run({ ...COMMANDE, args: '' })).text).toMatch(/retirée du suivi/)

  Object.assign(vue, { state: 'working', le: DEPART + 145_000 })
  equipe.push({ id: 'a2', type: 'peintre', description: 'La laque', status: 'running', startTime: DEPART + 146_000 })
  await tour($, 't2', { pendant: () => planifier($, 'Poncer'), reponse: 'C’est fait.' })
  await avancer(un.temps, 11_000)
  expect(ids(un)).toEqual([MOI])
  expect(ficheDe(un, MOI)?.liste?.etapes.map(une => une.titre)).toEqual(['Poncer'])
  expect(ficheDe(un, MOI)?.agents.map(une => une.id)).toEqual(['a2'])
  expect(ficheDe(un, MOI)?.attente).toBeUndefined()
})

test('sans plan ni équipe, rien n’a changé pour elle : elle se tait quand même, et sa fiche se réécrit quand elle reprend', REGLE, async ($, on) => {
  const { vue, monde: de } = chezMoi()
  const un = monde(on, de)
  await demarrer($)
  await tour($, 't1', { pendant: () => avancer(un.temps, 1_000), reponse: 'C’est fait.' })
  await avancer(un.temps, 9_000)
  const { majLe: _, ...premiere } = ficheDe(un, MOI) ?? { majLe: 0 }
  expect(Object.keys(premiere).length).toBeGreaterThan(0)
  retirer(un, { id: MOI, le: DEPART + 10_000 })
  await avancer(un.temps, 15_000)
  expect(ids(un)).toEqual([])
  expect(ficheDe(un, MOI)).toBeUndefined()

  Object.assign(vue, { state: 'working', le: DEPART + 25_000 })
  await tour($, 't2', { pendant: () => avancer(un.temps, 1_000), reponse: 'C’est fait.' })
  Object.assign(vue, { state: 'unread', le: DEPART + 26_000 })
  await avancer(un.temps, 11_000)
  expect(ids(un)).toEqual([MOI])
  expect(ficheDe(un, MOI)?.majLe).toBeGreaterThan(DEPART + 10_000)
})

test('une autre session veille : la conversation retirée ne réécrit pas la fiche qu’on lui a effacée', REGLE, async ($, on) => {
  const { vue, monde: de } = chezMoi({ memoire: { 'veille:bail': bailDe('local_z', DEPART + HEURE) } })
  const un = monde(on, de)
  await demarrer($)
  await tour($, 't1', { pendant: () => planifier($, 'Peindre'), reponse: 'Quelle teinte ?' })
  await avancer(un.temps, 10_000)
  expect(ficheDe(un, MOI)?.attente?.texte).toBe('Quelle teinte ?')
  // Ce que fait l'autre veilleur.
  un.memoire.poser('retirees', { [MOI]: DEPART + 10_000 })
  un.memoire.oter(`ecrite:${MOI}`)
  un.base.delete(`sessions/${MOI}`)
  const relectures = () => un.appels.filter(une => une === 'get_session').length
  const avant = relectures()
  await avancer(un.temps, 120_000)
  expect(ficheDe(un, MOI)).toBeUndefined()
  // Au repos, elle ne demande à l'application où elle en est qu'une fois par minute.
  expect(relectures() - avant).toBeLessThanOrEqual(3)
  // Rien n'en reste à montrer au repos, ni ici ni après un redémarrage.
  expect(un.memoire.lire(`retenue:${MOI}`)).toBeUndefined()
  expect(JSON.stringify(un.memoire.lire(`fiche:${MOI}`) ?? null)).not.toMatch(/Peindre|teinte/)
  Object.assign(vue, { state: 'working', le: DEPART + 131_000 })
  // Le document effacé par un autre ne se réécrit qu'au second essai, dix secondes plus tard.
  await tour($, 't2', { pendant: () => avancer(un.temps, 11_000), reponse: 'Bleu.' })
  expect(ficheDe(un, MOI)).toMatchObject({ principal: { estActif: false } })
  expect(ficheDe(un, MOI)?.liste).toBeUndefined()
})

test('un tour qui commence la ramène aussitôt, avant même que l’application l’ait vue travailler', REGLE, async ($, on) => {
  const { monde: de } = chezMoi({ memoire: { 'veille:bail': bailDe('local_z', DEPART + HEURE), retirees: { [MOI]: DEPART } } })
  const un = monde(on, de)
  await demarrer($)
  await avancer(un.temps, 10_000)
  expect(ficheDe(un, MOI)).toBeUndefined()
  await $.turn.start({ text: 'continue', turnId: 't1' })
  await avancer(un.temps, 1000)
  expect(ficheDe(un, MOI)).toMatchObject({ principal: { estActif: true, debutTour: DEPART + 10_000 } })
})

test('ce qui est venu après la demande se garde, même si le veilleur vient de le vider', REGLE, async ($, on) => {
  const { vue, monde: de } = chezMoi({ memoire: { 'veille:bail': bailDe('local_z', DEPART + HEURE) } })
  const un = monde(on, de)
  await demarrer($)
  Object.assign(vue, { state: 'working', le: DEPART + 1000 })
  await tour($, 't1', { pendant: () => planifier($, 'Vernir', 'Poncer'), reponse: 'Quelle teinte ?' })
  await avancer(un.temps, 6000)
  expect(un.memoire.lire(`retenue:${MOI}`)).toBe(1)
  // La demande, faite avant ce tour, n'arrive que maintenant ; le veilleur a lu ce que le PC gardait juste avant.
  un.memoire.poser(`fiche:${MOI}`, { suivi: { demande: null }, agents: [] })
  un.memoire.oter(`retenue:${MOI}`)
  un.memoire.poser('retirees', { [MOI]: DEPART - 1000 })
  await avancer(un.temps, 6000)
  expect(JSON.stringify(un.memoire.lire(`fiche:${MOI}`))).toMatch(/Vernir.*Quelle teinte/)
  expect(un.memoire.lire(`retenue:${MOI}`)).toBe(1)
  expect(ficheDe(un, MOI)?.liste?.etapes.length).toBe(2)
})

test('`/suivi montrer` dans une conversation retirée : il dit ce qui la ramènera, pas qu’elle s’affiche', REGLE, async ($, on) => {
  const { vue, monde: de } = chezMoi({ memoire: { retirees: { [MOI]: DEPART } } })
  const un = monde(on, de)
  await demarrer($)
  await avancer(un.temps, 10_000)
  const montrer = async () => (await $.command.run({ ...COMMANDE, args: 'montrer' })).text
  expect(await montrer()).toMatch(/retirée du suivi/)
  vue.le = DEPART + 9000
  expect(await montrer()).toMatch(/s’affiche de nouveau/)
})

test('redémarrée après son retrait, elle ne ressort pas ce que le PC gardait encore d’avant', REGLE, async ($, on) => {
  const { vue, monde: de } = chezMoi({
    memoire: {
      'veille:bail': bailDe('local_z', DEPART + HEURE),
      retirees: { [MOI]: DEPART - 1000 },
      [`fiche:${MOI}`]: { suivi: { demande: null, attente: { texte: 'Vieille question ?', depuis: 5, origine: 'question' } }, agents: [] },
      [`retenue:${MOI}`]: 1,
    },
  })
  const un = monde(on, de)
  await demarrer($)
  await avancer(un.temps, 10_000)
  expect(ficheDe(un, MOI)).toBeUndefined()
  expect(un.memoire.lire(`retenue:${MOI}`)).toBeUndefined()
  Object.assign(vue, { state: 'working', le: DEPART + 11_000 })
  await tour($, 't1', { pendant: () => avancer(un.temps, 1000), reponse: 'Voilà.' })
  expect(ficheDe(un, MOI)).toBeDefined()
  expect(JSON.stringify(un.ecritures)).not.toMatch(/Vieille question/)
})

test('retirée pendant qu’une question est ouverte : une seule disparition, et le retour dès que la réponse la remet au travail', REGLE, async ($, on) => {
  let repondre: (reponse?: unknown) => void = () => undefined
  const reponse = new Promise(ok => { repondre = ok })
  const { vue, monde: de } = chezMoi({ reponse })
  const un = monde(on, de)
  await demarrer($)
  vue.state = 'needs_input'
  await $.turn.start({ text: 'continue', turnId: 't1' })
  const question = $.tool.call({ tool: 'AskUserQuestion', questions: [{ question: 'Quelle teinte ?' }] } as never)
  await avancer(un.temps, 10_000)
  expect(ficheDe(un, MOI)?.attente?.texte).toBe('Quelle teinte ?')
  retirer(un, { id: MOI, le: DEPART + 10_000 })
  await avancer(un.temps, 15_000)
  expect([ficheDe(un, MOI), ids(un)]).toEqual([undefined, []])
  const avant = ecrituresDe(un, MOI).length
  await avancer(un.temps, 90_000)
  expect(ecrituresDe(un, MOI).length).toBe(avant)
  // Le tour a commencé avant le retrait, et sa date n'a pas encore bougé : seul l'état dit qu'elle travaille.
  vue.state = 'working'
  repondre()
  await question
  await avancer(un.temps, 11_000)
  expect(ids(un)).toEqual([MOI])
  expect(ficheDe(un, MOI)).toMatchObject({ principal: { estActif: true } })
  expect(ficheDe(un, MOI)?.attente).toBeUndefined()
})

test('« Tout retirer » : trente demandes d’un coup, une seule écriture de la liste ; les effacements refusés sont repris, puis plus rien', REGLE, async ($, on) => {
  const nombreux = Array.from({ length: 24 }, (_, rang) => `local_00000000-0000-4000-8000-0000000001${String(rang).padStart(2, '0')}`)
  let [effacements, refuserApres] = [0, 10]
  const un = monde(on, {
    autres: () => [...nombreux.map(id => conversation(id, { state: 'unread' })), conversation('local_b')],
    nuage: () => listeDuCompte([rangee('aaaaaa', 'idle'), rangee('bbbbbb', 'busy')]),
    base: {
      ...Object.fromEntries(nombreux.map(id => [`sessions/${id}`, { version: 2, data: { forme: 2, majLe: DEPART } }])),
      ...Object.fromEntries(Array.from({ length: 5 }, (_, rang) => [`sessions/cloud_${rang}`, { version: 3, data: { repere: 'aaaaaa' }, modifie: DEPART }])),
    },
    memoire: {
      ...Object.fromEntries(nombreux.flatMap(id => [
        [`ecrite:${id}`, 'pleine'],
        [`fiche:${id}`, { suivi: { demande: null, liste: { depuis: DEPART - 60_000, etapes: [{ titre: 'Peindre', etat: 'en_cours' }] } }, agents: [] }],
      ])),
      // Déjà connues : les lire une à une réécrirait la liste à chaque passage.
      'veille:creations': Object.fromEntries([...nombreux, 'local_b', 'local_moi'].map((id, rang) => [id, rang + 1])),
    },
    pendant: op => {
      if (op === 'delete' && ++effacements > refuserApres) throw new Error('rate limited')
    },
  })
  await demarrer($)
  await avancer(un.temps, 20_000)
  expect(ids(un).length).toBe(27)
  const ecrites = un.fois('app/etat')
  const [tous, le] = [[...nombreux, 'nuage_aaaaaa', ...Array.from({ length: 5 }, (_, rang) => `cloud_${rang}`)], DEPART + 20_000]
  retirer(un, ...tous.map(id => ({ id, le })))
  await avancer(un.temps, 6000)
  expect([ids(un), un.fois('app/etat') - ecrites]).toEqual([['local_moi', 'local_b', 'nuage_bbbbbb'], 1])
  expect(nombreux.filter(id => /Peindre/.test(JSON.stringify(un.memoire.lire(`fiche:${id}`))))).toEqual([])
  const restees = () => [...un.base.keys()].filter(chemin => tous.includes(chemin.slice('sessions/'.length)))
  expect(restees().length).toBeGreaterThan(0)
  refuserApres = Infinity
  await avancer(un.temps, 11_000)
  expect(restees().filter(chemin => chemin.startsWith('sessions/local_'))).toEqual([])
  const avant = un.ecritures.length
  await avancer(un.temps, 60_000)
  expect(un.ecritures.length - avant).toBe(1)
})

test('une session cloud retirée : sa ligne et ses fiches partent aussitôt, et elle revient si elle retravaille', REGLE, async ($, on) => {
  const vue = { status: 'busy' }
  const un = monde(on, {
    nuage: () => listeDuCompte([rangee('aaaaaa', vue.status), rangee('bbbbbb', 'busy')]),
    base: {
      'sessions/cloud_x': { version: 3, data: { repere: 'aaaaaa' }, modifie: DEPART + 60_000 },
      'sessions/cloud_reprise': { version: 3, data: {}, modifie: DEPART + 130_000 },
      'sessions/cloud_autre': { version: 3, data: {}, modifie: DEPART },
    },
  })
  await demarrer($)
  await avancer(un.temps, 10_000)
  vue.status = 'idle'
  await avancer(un.temps, 70_000)
  expect(ligne(un, 'nuage_aaaaaa')?.etat).toBe('unread')
  const le = DEPART + 80_000
  retirer(un, { id: 'nuage_aaaaaa', le }, { id: 'cloud_x', le }, { id: 'cloud_reprise', le })
  await avancer(un.temps, 6000)
  expect(ids(un)).toEqual(['local_moi', 'nuage_bbbbbb'])
  expect(etatDe(un).nuage?.auRepos).toBe(1)
  // Celle qui s'est réécrite depuis a repris le travail ; l'autre n'a jamais été retirée.
  expect([...un.base.keys()].filter(chemin => chemin.startsWith('sessions/cloud_')).sort()).toEqual(['sessions/cloud_autre', 'sessions/cloud_reprise'])
  await avancer(un.temps, 120_000)
  expect(ligne(un, 'nuage_aaaaaa')).toBeUndefined()
  vue.status = 'busy'
  await avancer(un.temps, 70_000)
  expect(ligne(un, 'nuage_aaaaaa')?.etat).toBe('working')
  vue.status = 'idle'
  await avancer(un.temps, 70_000)
  expect(ligne(un, 'nuage_aaaaaa')?.etat).toBe('unread')
  expect(ligne(un, 'nuage_aaaaaa')!.depuis).toBeGreaterThan(le)
})

test('dans le cloud, la session n’a rien à lire de la page', PATIENCE, async ($, on) => {
  const un = monde(on, { estCloud: true, env: { SUIVI_PAGE: PAGE } })
  retirer(un, { id: 'cloud_moteur-1', le: DEPART })
  await demarrer($)
  await tour($, 't1', { reponse: 'Voilà.' })
  await avancer(un.temps, 12_000)
  expect(un.lectures).toEqual([])
  expect(un.doc('sessions/cloud_moteur-1')).toBeDefined()
})
