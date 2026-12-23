import { expect, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import type { EngineInterface } from 'claude-code'

import { ecrire, effacer } from '../hooks/base'
import { nettoyer } from '../hooks/outils'
import type { EtatApplication, Fiche } from '../types'
import { ATELIER, avancer, bailDe, COFFRE, conversation, demarrer, DEPART, listeDuCompte, monde, OUTIL, PAGE, PATIENCE, PLAN, rangee, REGLE, tour } from './monde'

/* Chaque cas a laissé, un jour, quelque chose de caché dans la page. */

const MA_FICHE = 'sessions/local_moi'
const COMMANDE = { command: 'suivi', origin: { kind: 'composer' }, presentation: { isFullscreen: false, columns: 80 } } as const
const ETAPES = { tool: PLAN, intro: 'Plan du jour', items: [{ content: 'Compter', status: 'in_progress' }, { content: 'Ranger', status: 'pending' }] }

type LeMonde = ReturnType<typeof monde>
const fiche = (un: LeMonde) => un.doc(MA_FICHE) as unknown as Fiche | undefined
const application = (un: LeMonde) => un.doc('app/etat') as unknown as EtatApplication
const planifier = ($: Engine) => $.tool.call(ETAPES as never)
const commander = ($: Engine, args: string) => $.command.run({ ...COMMANDE, args })
const sorti = (un: LeMonde) => JSON.stringify(un.ecritures)
/** Une autre session tient la veille pendant une heure : celle de l'essai ne relit pas seule son propre groupe. */
const AUTRE_VEILLE = bailDe('local_z', DEPART + 3_600_000)

test('d’un chemin il ne reste que le dernier nom, d’une clé rien ; le reste du texte est intact', () => {
  const cle = `gh${'p_'}${'a'.repeat(24)}`
  for (const [dit, attendu] of [
    ['Lire C:\\Projets\\Jeu du soir\\voix\\lot.py puis D:\\x\\y.', 'Lire lot.py puis y.'],
    ['`C:/un/dossier/outil.ts:42` casse', '`outil.ts:42` casse'],
    ['voir "D:\\\\voix\\\\statut.json"', 'voir "statut.json"'],
    ['sur \\\\nas\\Partage\\Mes photos\\a.jpg', 'sur a.jpg'],
    ['~/.claude/skills et /home/user/depot/, /c/Projets/Unity', 'skills et depot, Unity'],
    [`clé ${cle} posée`, 'clé ••• posée'],
    ['Mot de passe : azerty12', 'Mot de passe : •••'],
    ['https://dev.example.test/home/x : 10:30, et/ou 1/2 ?', 'https://dev.example.test/home/x : 10:30, et/ou 1/2 ?'],
    ['/suivi cacher, claude://claude.ai/x', '/suivi cacher, claude://claude.ai/x'],
  ] as const) {
    expect(nettoyer(dit)).toBe(attendu)
  }
  expect(nettoyer({ a: ['C:\\x\\y'], b: 3, c: null, d: undefined, e: { f: true } })).toEqual({ a: ['y'], b: 3, c: null, d: undefined, e: { f: true } })
})

test('ni le fichier d’un compteur, ni un chemin cité dans une question ne sortent du PC', REGLE, async ($, on) => {
  const un = monde(on)
  await demarrer($)
  await tour($, 't1', {
    pendant: () =>
      $.tool.call({
        tool: OUTIL,
        nouvelle: true,
        but: 'Compter',
        sous_taches: [{ titre: 'Lire D:\\secret\\lot.csv', etat: 'en_cours', compteur: { fichier: 'D:\\secret\\statut.json', cle: 'n' } }],
      } as never),
    reponse: 'Je remplace C:\\secret\\base.db ?',
  })
  expect(fiche(un)?.attente?.texte).toBe('Je remplace base.db ?')
  expect(fiche(un)?.demande?.sousTaches[0]).toMatchObject({ titre: 'Lire lot.csv', compteur: { libelle: 'n' } })
  expect(/secret|statut\.json/.test(sorti(un))).toBe(false)
})

test('une conversation endormie sortie de son groupe perd sa fiche ; une fiche nue peut rester', REGLE, async ($, on) => {
  const un = monde(on, {
    autres: () => [conversation('local_b', { group: null }), conversation('local_c', { group: null })],
    memoire: { 'ecrite:local_b': 'pleine', 'ecrite:local_c': 'nue' },
    base: { 'sessions/local_b': { version: 4, data: { attente: 'privé' } }, 'sessions/local_c': { version: 2, data: {} } },
  })
  await demarrer($)
  await avancer(un.temps, 15_000)
  expect(un.base.has('sessions/local_b')).toBe(false)
  expect(un.base.has('sessions/local_c')).toBe(true)
})

test('montrée, cachée, remontrée, recachée : la fiche suit à chaque fois, sans que la conversation bouge', REGLE, async ($, on) => {
  let group: unknown = ATELIER
  const un = monde(on, { moi: () => conversation('local_moi', { group }) })
  await demarrer($)
  await tour($, 't1', { pendant: () => planifier($) })
  for (const [suivant, estLa] of [[COFFRE, false], [ATELIER, true], [COFFRE, false], [null, true], [COFFRE, false]] as const) {
    group = suivant
    await avancer(un.temps, 80_000)
    expect(fiche(un) !== undefined).toBe(estLa)
    // Sans groupe, la fiche revient, mais nue.
    expect(fiche(un)?.liste !== undefined).toBe(suivant === ATELIER)
  }
})

test('ce qu’une conversation cachée a lancé ne sort pas, même rangé dans un groupe montré', REGLE, async ($, on) => {
  const un = monde(on, {
    moi: () => conversation('local_moi', { startedBy: 'local_mere', title: 'Suite des comptes' }),
    absentes: () => [conversation('local_mere', { group: COFFRE })],
    autres: () => [conversation('local_b')],
  })
  await demarrer($)
  await tour($, 't1', { pendant: () => planifier($) })
  await avancer(un.temps, 20_000)
  expect(fiche(un)).toBeUndefined()
  expect(application(un).sessions.map(une => une.id)).toEqual(['local_b'])
  expect(/mere|comptes|Compter/.test(sorti(un))).toBe(false)
})

test('un groupe caché puis renommé reste caché, et le reste continue de s’écrire', REGLE, async ($, on) => {
  const nom = { value: 'Coffre' }
  const un = monde(on, {
    groupes: () => [{ ...ATELIER, order: 1 }, { ...COFFRE, name: nom.value, order: 2 }],
    autres: () => [conversation('local_b', { group: { ...COFFRE, name: nom.value }, title: 'Mes comptes' })],
  })
  await demarrer($)
  await avancer(un.temps, 15_000)
  nom.value = 'Épargne'
  await avancer(un.temps, 11 * 60_000)
  expect(application(un).vuLe).toBeGreaterThan(DEPART + 10 * 60_000)
  expect(application(un).sessions.map(une => une.id)).toEqual(['local_moi'])
  expect(/comptes|Épargne|Coffre/.test(sorti(un))).toBe(false)
})

test('un réglage devenu inconnu vide la page au lieu de la figer', { ...PATIENCE, options: { page: PAGE, caches: 'Introuvable' } }, async ($, on) => {
  const ligne = { id: 'local_b', etat: 'working', depuis: 1, vivante: true, groupe: 'Atelier', titre: 'Titre de local_b' }
  const un = monde(on, {
    autres: () => [conversation('local_b')],
    memoire: { 'ecrite:local_b': 'pleine', 'veille:etat': { forme: 2, vuLe: 1, groupes: ['Atelier'], auRepos: 0, sessions: [ligne] } },
    base: { 'app/etat': { version: 3, data: { sessions: [ligne] } }, 'sessions/local_b': { version: 1, data: { attente: 'privé' } } },
    nuage: () => listeDuCompte([rangee('aaaaaa', 'busy')]),
  })
  await demarrer($)
  await avancer(un.temps, 80_000)
  expect(application(un)).toMatchObject({ enDoute: true, sessions: [], groupes: [] })
  expect('nuage' in application(un)).toBe(false)
  expect(un.base.has('sessions/local_b')).toBe(false)
  expect(fiche(un)).toBeUndefined()
})

test('une conversation trop ancienne pour la liste, passée dans un groupe caché, perd sa fiche', REGLE, async ($, on) => {
  let group: unknown = ATELIER
  const un = monde(on, {
    absentes: () => [conversation('local_vieille', { group })],
    memoire: { 'ecrite:local_vieille': 'pleine' },
    base: { 'sessions/local_vieille': { version: 2, data: { attente: 'privé' } } },
  })
  await demarrer($)
  await avancer(un.temps, 15_000)
  expect(un.base.has('sessions/local_vieille')).toBe(true)
  group = COFFRE
  await avancer(un.temps, 11 * 60_000)
  expect(un.base.has('sessions/local_vieille')).toBe(false)
})

test('un groupe caché recréé sous le même nom l’est dès la première fiche', REGLE, async ($, on) => {
  const un = monde(on, {
    moi: () => conversation('local_moi', { group: { id: 'cg-neuf', name: 'Coffre' } }),
    // Une autre session veille : celle-ci juge seule.
    memoire: { 'veille:bail': bailDe('local_b', DEPART + 3_600_000), 'caches:noms': { coffre: [COFFRE.id] } },
  })
  await demarrer($)
  await tour($, 't1', { pendant: () => planifier($) })
  await avancer(un.temps, 20_000)
  expect(un.ecritures).toEqual([])
})

test('/suivi cacher groupe : tout le groupe part tout de suite, même si une autre session veille', REGLE, async ($, on) => {
  const un = monde(on, {
    autres: () => [conversation('local_b'), conversation('local_c', { group: { id: 'cg-3', name: 'Jardin' } })],
    groupes: () => [{ ...ATELIER, order: 1 }, { ...COFFRE, order: 2 }, { id: 'cg-3', name: 'Jardin', order: 3 }],
  })
  await demarrer($)
  await avancer(un.temps, 6000)
  expect(application(un).sessions).toHaveLength(3)
  un.memoire.poser('veille:bail', bailDe('local_b', DEPART + 3_600_000))
  un.memoire.poser('ecrite:local_b', 'pleine')
  un.base.set('sessions/local_b', { version: 1, data: { attente: 'privé' } })
  expect((await commander($, 'cacher groupe')).text).toBe('Tout ce groupe est caché de la page.')
  expect(application(un)).toMatchObject({ groupes: ['Jardin'] })
  expect(application(un).sessions.map(une => une.id)).toEqual(['local_c'])
  expect([...un.base.keys()].filter(chemin => chemin.startsWith('sessions/'))).toEqual([])
  expect((await commander($, 'montrer')).text).toMatch(/avec tout son groupe/)
})

test('/suivi cacher groupe sans réponse de l’application : rien n’est caché à tort, et c’est dit', REGLE, async ($, on) => {
  let [estMuette, group]: [boolean, unknown] = [false, ATELIER]
  const un = monde(on, { estMuette: () => estMuette, moi: () => conversation('local_moi', { group }) })
  await demarrer($)
  await avancer(un.temps, 6000)
  ;[estMuette, group] = [true, { id: 'cg-3', name: 'Perso' }]
  expect((await commander($, 'cacher groupe')).text).toMatch(/ne répond pas : rien n’a changé/)
  expect(un.memoire.lire('cachees')).toBeUndefined()
  // La conversation seule, elle, se cache sans l'application.
  expect((await commander($, 'cacher')).text).toMatch(/cachée de la page.*pas encore corrigée/)
  expect(fiche(un)).toBeUndefined()
})

test('cachée pendant que sa fiche attend son tour ou voyage : elle n’arrive pas, ou repart', REGLE, async ($, on) => {
  let liberer: (_: unknown) => void = () => undefined
  let retenue: Promise<unknown> | undefined
  const un = monde(on, { pendant: (_, chemin) => (chemin === 'app/etat' ? retenue : undefined), autres: () => [conversation('local_b')] })
  await demarrer($)
  await avancer(un.temps, 6000)
  // La liste commune voyage : la fiche qui porte le plan attend derrière elle.
  retenue = new Promise(resoudre => (liberer = resoudre))
  await un.temps.advance(60_000)
  await planifier($)
  const [tourFini, cachee] = [tour($, 't1'), commander($, 'cacher')]
  liberer(undefined)
  retenue = undefined
  await Promise.all([tourFini, cachee])
  await avancer(un.temps, 15_000)
  expect(fiche(un)).toBeUndefined()
  expect(sorti(un).includes('Compter')).toBe(false)
})

for (const [voie, plus] of [['par le serveur MCP', {}], ['par l’outil intégré', { mcp: 'absent' }]] as const) {
  test(`effacée par une autre session pendant un envoi ${voie}, une fiche ne renaît pas sans être rejugée`, REGLE, async ($, on) => {
    let [group, aSurprendre]: [unknown, boolean] = [ATELIER, false]
    const un = monde(on, {
      ...plus,
      // Les deux voies marchent : un refus de la première ne doit pas faire passer par la seconde.
      sansArtifactData: false,
      moi: () => conversation('local_moi', { group }),
      memoire: { 'veille:bail': AUTRE_VEILLE },
      pendant: (op, chemin) => {
        if (!aSurprendre || op !== 'set' || chemin !== MA_FICHE) return
        aSurprendre = false
        group = COFFRE
        un.base.delete(MA_FICHE)
        un.memoire.oter('ecrite:local_moi')
      },
    })
    await demarrer($)
    await un.temps.advance(5000)
    expect(fiche(un)).toBeDefined()
    aSurprendre = true
    await planifier($)
    await avancer(un.temps, 90_000)
    expect(aSurprendre).toBe(false)
    expect(fiche(un)).toBeUndefined()
    expect(sorti(un).includes('Compter')).toBe(false)
  })
}

test('cachée par une autre conversation du groupe pendant que sa fiche attend son tour : elle ne part pas', REGLE, async ($, on) => {
  let liberer: (_: unknown) => void = () => undefined
  let retenue: Promise<unknown> | undefined
  const un = monde(on, { pendant: (_, chemin) => (chemin === 'app/etat' ? retenue : undefined) })
  await demarrer($)
  await avancer(un.temps, 6000)
  retenue = new Promise(resoudre => (liberer = resoudre))
  await un.temps.advance(60_000)
  await planifier($)
  const fini = tour($, 't1')
  // Le temps que la fiche se compose et se range derrière la liste commune, qui voyage.
  for (let pas = 0; pas < 20; pas += 1) await un.temps.advance(1)
  un.memoire.poser('cachees', { groupes: [ATELIER.id], conversations: [] })
  retenue = undefined
  liberer(undefined)
  await fini
  await avancer(un.temps, 15_000)
  expect(fiche(un)).toBeUndefined()
  expect(sorti(un).includes('Compter')).toBe(false)
})

test('cachée pendant qu’un conflit de version se règle : le second envoi n’a pas lieu', REGLE, async ($, on) => {
  let aSurprendre = true
  const un = monde(on, {
    memoire: { 'veille:bail': AUTRE_VEILLE, 'ecrite:local_moi': 'pleine' },
    base: { [MA_FICHE]: { version: 3, data: { liste: 'du dernier démarrage' } } },
    pendant: (op, chemin) => {
      if (!aSurprendre || op !== 'set' || chemin !== MA_FICHE) return
      aSurprendre = false
      un.memoire.poser('cachees', { groupes: [], conversations: ['local_moi'] })
    },
  })
  await demarrer($)
  await tour($, 't1', { pendant: () => planifier($) })
  await avancer(un.temps, 15_000)
  expect(aSurprendre).toBe(false)
  expect(un.ecritures).toEqual([])
})

test('quand une autre session veille : effacée puis remontrée, ou rangée enfin dans un groupe, la fiche revient sans que rien ne bouge', REGLE, async ($, on) => {
  let group: unknown = ATELIER
  const un = monde(on, { moi: () => conversation('local_moi', { group }), memoire: { 'veille:bail': AUTRE_VEILLE } })
  await demarrer($)
  await tour($, 't1', { pendant: () => planifier($) })
  expect(fiche(un)?.liste).toBeDefined()
  // L'autre session voit la conversation passer dans un groupe caché, et efface sa fiche.
  group = COFFRE
  un.base.delete(MA_FICHE)
  un.memoire.oter('ecrite:local_moi')
  for (const [suivant, estLa] of [[COFFRE, false], [null, true], [ATELIER, true]] as const) {
    group = suivant
    await avancer(un.temps, 80_000)
    expect(fiche(un) !== undefined).toBe(estLa)
    expect(fiche(un)?.liste !== undefined).toBe(suivant === ATELIER)
  }
})

for (const cas of ['cachée par sa propre commande', 'veille reprise par une autre session', 'passage trop lent, bail échu']) {
  test(`la liste commune déjà composée quand une conversation se cache ne part pas : ${cas}`, REGLE, async ($, on) => {
    let [group, aSurprendre, estLue]: [unknown, boolean, boolean] = [ATELIER, true, false]
    const attentes: (() => void)[] = []
    const cacher = () => {
      aSurprendre = false
      group = COFFRE
    }
    const un = monde(on, {
      autres: () => [conversation('local_b', { group, title: 'Mes comptes' })],
      // Déjà écrite avant ce démarrage : le premier envoi essuie un conflit, puis repart.
      base: { 'app/etat': { version: 3, data: {} } },
      pendant: (op, chemin) => {
        if (cas.includes('échu')) {
          // La liste est lue, puis les deux appels qui la suivent traînent 25 s chacun : le bail n'en dure que 30.
          estLue ||= op === 'list_sessions'
          return estLue && aSurprendre && ['get_usage', 'list_groups'].includes(op) ? new Promise<void>(resoudre => attentes.push(resoudre)) : undefined
        }
        if (!aSurprendre || chemin !== 'app/etat') return
        cacher()
        if (cas.includes('reprise')) un.memoire.poser('veille:bail', AUTRE_VEILLE)
        else un.memoire.poser('cachees', { groupes: [], conversations: ['local_b'] })
      },
    })
    await demarrer($)
    await un.temps.advance(5000)
    if (cas.includes('échu')) {
      for (let appel = 0; appel < 2; appel += 1) {
        await un.temps.advance(25_000)
        if (appel === 1) cacher()
        attentes.shift()?.()
        for (let pas = 0; pas < 20; pas += 1) await un.temps.advance(1)
      }
    }
    await avancer(un.temps, 20_000)
    expect(aSurprendre).toBe(false)
    expect(sorti(un).includes('Mes comptes')).toBe(false)
  })
}

test('mère illisible ou groupe pas encore connu : dans le doute, rien n’est montré', REGLE, async ($, on) => {
  let [estLisible, plus]: [boolean, Record<string, unknown>] = [false, { startedBy: 'local_mere' }]
  const un = monde(on, {
    moi: () => conversation('local_moi', { title: 'Suite des comptes', ...plus }),
    autres: () => [conversation('local_b', { title: 'Autres comptes', nestedUnder: 'local_mere' }), conversation('local_c')],
    absentes: () => [conversation('local_mere')],
    pendant: (outil, id) => {
      if (outil === 'get_session' && id === 'local_mere' && !estLisible) throw new Error('réponse perdue')
    },
  })
  await demarrer($)
  await tour($, 't1', { pendant: () => planifier($) })
  await avancer(un.temps, 15_000)
  expect(application(un).sessions.map(une => une.id)).toEqual(['local_c'])
  // L'application ne dit rien du groupe : ce n'est pas « sans groupe ».
  plus = { group: undefined }
  await avancer(un.temps, 80_000)
  expect(un.fois(MA_FICHE)).toBe(0)
  expect(sorti(un).includes('comptes')).toBe(false)
  ;[estLisible, plus] = [true, { startedBy: 'local_mere' }]
  await avancer(un.temps, 80_000)
  expect(fiche(un)?.liste).toBeDefined()
  expect(application(un).sessions.map(une => une.id).sort()).toEqual(['local_b', 'local_c', 'local_mere', 'local_moi'])
})

test('une réponse perdue en route n’est ni un envoi raté sans trace, ni un effacement fait', REGLE, async ($, on) => {
  const perdues = new Set(['set sessions/local_moi', 'delete sessions/local_b'])
  const un = monde(on, {
    autres: () => [conversation('local_b', { group: COFFRE })],
    memoire: { 'ecrite:local_b': 'pleine' },
    base: { 'sessions/local_b': { version: 4, data: { attente: 'privé' } } },
    pendant: (op, chemin) => {
      if (perdues.delete(`${op} ${chemin}`)) throw new Error('réponse perdue')
    },
  })
  await demarrer($)
  await un.temps.advance(5000)
  // Elle est peut-être arrivée : la marque permet à qui veille de l'effacer.
  expect(un.memoire.lire('ecrite:local_moi')).toBe('pleine')
  expect(un.base.has('sessions/local_b')).toBe(true)
  await avancer(un.temps, 20_000)
  expect(perdues.size).toBe(0)
  expect(un.base.has('sessions/local_b')).toBe(false)
  expect(un.memoire.lire('ecrite:local_b')).toBeUndefined()
  expect(fiche(un)).toBeDefined()
})

test('un effacement demandé part toujours, même si une écriture le suit aussitôt et se voit refusée', async () => {
  const partis: string[] = []
  const appeler = async (_serveur: string, _outil: string, { ops }: { ops: { op: string }[] }) => {
    partis.push(...ops.map(une => une.op))

    return { content: [{ type: 'text', text: '{"results":[{"version":1}]}' }], isError: false }
  }
  const $ = { clock: { after: () => () => undefined }, mcp: { call: appeler } } as unknown as EngineInterface
  const [avant, efface, apres] = await Promise.all([
    ecrire($, PAGE, 'essai/un', { n: 1 }),
    effacer($, PAGE, 'essai/un'),
    ecrire($, PAGE, 'essai/un', { n: 2 }, async () => false),
  ])
  expect(partis).toEqual(['delete'])
  expect([avant.estEcrit, efface.estEcrit, apres.estEcrit]).toEqual([true, true, false])
})

test('une fiche dont le PC a perdu la trace est retrouvée dans la base et jugée ; celle d’un cloud muet part au bout de huit jours', REGLE, async ($, on) => {
  const jour = 24 * 3_600_000
  const un = monde(on, {
    autres: () => [conversation('local_comptes', { group: COFFRE })],
    base: {
      ...Object.fromEntries(Array.from({ length: 30 }, (_, rang) => [`sessions/local_partie-${rang}`, { version: 1, data: {} }])),
      'sessions/local_comptes': { version: 9, data: { attente: 'privé' } },
      'sessions/cloud_vieux': { version: 1, data: {}, modifie: DEPART - 9 * jour },
      'sessions/cloud_neuf': { version: 1, data: {}, modifie: DEPART - jour },
    },
  })
  await demarrer($)
  await avancer(un.temps, 90_000)
  expect([...un.base.keys()].filter(chemin => chemin.startsWith('sessions/')).sort()).toEqual(['sessions/cloud_neuf', MA_FICHE])
})

test('aucun titre de session cloud ne sort ni ne se garde sans qu’on le demande ; retiré, il part aussitôt', REGLE, async ($, on) => {
  const un = monde(on, { nuage: () => listeDuCompte([rangee('aaaaaa', 'busy'), rangee('bbbbbb', 'idle')]) })
  const laLigne = () => application(un).sessions.find(une => une.id === 'nuage_aaaaaa')
  const garde = () => JSON.stringify(un.memoire.lire('veille:nuage'))
  await demarrer($)
  await avancer(un.temps, 80_000)
  expect(laLigne()).toBeDefined()
  expect(sorti(un)).not.toContain('Titre de aaaaaa')
  expect(garde()).not.toContain('Titre de')

  expect((await commander($, 'cloud titres')).text).toMatch(/avec leur titre/)
  await avancer(un.temps, 20_000)
  expect(laLigne()?.titre).toBe('Titre de aaaaaa')
  // Au repos, elle n'est toujours que comptée.
  expect(sorti(un)).not.toContain('Titre de bbbbbb')

  expect((await commander($, 'cloud')).text).toMatch(/sans leur titre/)
  expect(laLigne()).toBeDefined()
  expect(laLigne()?.titre).toBeUndefined()
  await avancer(un.temps, 20_000)
  expect(garde()).not.toContain('Titre de')

  await commander($, 'cloud titres')
  await avancer(un.temps, 20_000)
  expect((await commander($, 'cloud non')).text).toMatch(/plus dans la page/)
  expect(laLigne()).toBeUndefined()
  expect('nuage' in application(un)).toBe(false)
  const lues = un.listes()
  await avancer(un.temps, 130_000)
  expect(un.listes()).toBe(lues)
  expect(laLigne()).toBeUndefined()
  expect(garde()).toBeUndefined()
})

test('`/suivi cloud non` tapé dans une autre conversation : celle qui veille retire aussi les sessions cloud', REGLE, async ($, on) => {
  const un = monde(on, { nuage: () => listeDuCompte([rangee('aaaaaa', 'busy')]) })
  await demarrer($)
  await avancer(un.temps, 20_000)
  expect(sorti(un)).toContain('nuage_aaaaaa')
  // L'autre n'a pas pu prendre la main : seul le réglage a changé.
  un.memoire.poser('nuage', 'non')
  await avancer(un.temps, 10_000)
  expect(JSON.stringify(application(un))).not.toContain('nuage')
})

test('les titres du cloud retirés pendant que la liste commune voyage : elle n’arrive pas', REGLE, async ($, on) => {
  let aSurprendre = true
  const connue = { etat: 'working', depuis: 1, creee: 1, vueLe: DEPART, nom: 'Mes comptes' }
  const un = monde(on, {
    nuage: () => listeDuCompte([rangee('aaaaaa', 'busy')]),
    memoire: { nuage: 'titres', 'veille:nuage': { luLe: DEPART, mots: ['busy'], sessions: { aaaaaa: connue } } },
    // Déjà écrite avant ce démarrage : le premier envoi essuie un conflit, puis repart.
    base: { 'app/etat': { version: 3, data: {} } },
    pendant: (_op, chemin) => {
      if (!aSurprendre || chemin !== 'app/etat') return
      aSurprendre = false
      un.memoire.poser('nuage', 'oui')
    },
  })
  await demarrer($)
  await avancer(un.temps, 20_000)
  expect(aSurprendre).toBe(false)
  expect(application(un).sessions.some(une => une.id === 'nuage_aaaaaa')).toBe(true)
  expect(sorti(un)).not.toContain('Mes comptes')
})

test('le cloud retiré pendant que la liste du compte arrive : rien n’en est montré ni gardé', REGLE, async ($, on) => {
  const attentes: ((liste: unknown) => void)[] = []
  const un = monde(on, { nuage: () => new Promise(resoudre => attentes.push(resoudre)) })
  await demarrer($)
  await avancer(un.temps, 15_000)
  expect(attentes.length).toBe(1)
  await commander($, 'cloud non')
  attentes[0]?.(listeDuCompte([rangee('aaaaaa', 'busy')]))
  await avancer(un.temps, 20_000)
  expect(un.memoire.lire('veille:nuage')).toBeUndefined()
  expect(application(un).sessions.some(une => une.id === 'nuage_aaaaaa')).toBe(false)
})

test('dans une session cloud, /suivi cloud renvoie au PC et ne change rien', PATIENCE, async ($, on) => {
  const un = monde(on, { estCloud: true })
  await demarrer($)
  expect((await commander($, 'cloud titres')).text).toMatch(/À taper dans une conversation du PC/)
  expect(un.memoire.lire('nuage')).toBeUndefined()
})

test('en cloud, /suivi cacher efface la fiche et fait taire la session ; montrer la ramène', PATIENCE, async ($, on) => {
  const un = monde(on, { estCloud: true })
  const laFiche = () => un.doc('sessions/cloud_moteur-1')
  await demarrer($)
  await tour($, 't1', { pendant: () => planifier($) })
  expect(laFiche()).toBeDefined()
  expect((await commander($, 'cacher')).text).toBe('Cette conversation est cachée de la page.')
  expect(laFiche()).toBeUndefined()
  await tour($, 't2')
  expect(laFiche()).toBeUndefined()
  await commander($, 'montrer')
  await tour($, 't3')
  expect(laFiche()).toBeDefined()
})
