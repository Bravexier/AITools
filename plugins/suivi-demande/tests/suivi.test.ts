import { expect, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'

import type { EtatApplication, Fiche } from '../types'
import { avancer, bailDe, COFFRE, conversation, demarrer, DEPART, dit, LIEN_COURT, listeDuCompte, monde, OUTIL, PAGE, PATIENCE, PLAN, rangee, REGLE, tour } from './monde'

const MA_FICHE = 'sessions/local_moi'
const COMMANDE = { command: 'suivi', origin: { kind: 'composer' }, presentation: { isFullscreen: false, columns: 80 } } as const
const DEMANDE = {
  tool: OUTIL,
  nouvelle: true,
  but: 'Ajouter un panneau de suivi',
  sous_taches: [
    { titre: 'Écrire le panneau', etat: 'faite', minutes: 20 },
    { titre: 'Le brancher', etat: 'en_cours', minutes: 10, agent: 'tech-front' },
    { titre: 'Le publier', etat: 'programmee', minutes: 5 },
  ],
} as const
const ETAPES = {
  tool: PLAN,
  intro: 'Je refais la page.',
  scope: 'first_task',
  items: [
    { content: 'Lire', status: 'completed' },
    { content: 'Écrire', status: 'in_progress' },
  ],
} as const

type LeMonde = ReturnType<typeof monde>
const fiche = (un: LeMonde) => un.doc(MA_FICHE) as unknown as Fiche
const application = (un: LeMonde) => un.doc('app/etat') as unknown as EtatApplication
const planifier = ($: Engine, plus: Record<string, unknown> = {}) => $.tool.call({ ...ETAPES, ...plus } as never)
const ecrireUnMessage = ($: Engine, text: string, plus: Record<string, unknown> = {}) =>
  $.prompt.submit({ text, origin: { kind: 'composer' }, ...plus } as never)

test('une session écrit sa fiche sous l’identifiant de l’application, et son état dans la liste commune', REGLE, async ($, on) => {
  const un = monde(on, { autres: () => [conversation('local_b', { state: 'needs_input' }), conversation('local_c', { state: 'idle' })] })
  await demarrer($)
  await un.temps.advance(5000)
  expect(fiche(un)).toMatchObject({ forme: 2, source: 'app', chef: 'chef-d-atelier', principal: { estActif: false }, agents: [] })
  const { sessions, auRepos, groupes, jauge } = application(un)
  expect(sessions.map(une => [une.id, une.etat, une.titre])).toEqual([
    ['local_moi', 'working', 'Titre de local_moi'],
    ['local_b', 'needs_input', 'Titre de local_b'],
  ])
  expect(sessions[0]).toMatchObject({ creee: DEPART - 3_600_000, depuis: DEPART - 5000, vivante: true, groupe: 'Atelier' })
  expect(auRepos).toBe(1)
  expect(groupes).toEqual(['Atelier'])
  expect(jauge).toMatchObject({ pourcent: 42 })
})

for (const [cas, options] of [
  ['sans adresse de page', { caches: 'aucun' }],
  ['sans le réglage de ce qui se cache', { page: PAGE }],
  ['avec ce réglage vide', { page: PAGE, caches: ' ' }],
  ['avec un groupe caché que l’application ne connaît pas', { page: PAGE, caches: 'Introuvable' }],
] as const) {
  test(`${cas}, rien ne sort du PC`, { ...PATIENCE, options }, async ($, on) => {
    const un = monde(on, { autres: () => [conversation('local_b')] })
    await demarrer($)
    await tour($, 't1', { pendant: () => planifier($) })
    await avancer(un.temps, 90_000)
    expect(un.ecritures).toEqual([])
  })
}

for (const page of [PAGE, LIEN_COURT, `${LIEN_COURT}?source=x#haut`]) {
  test(`la page s’écrit quel que soit le lien donné : ${page}`, { ...PATIENCE, options: { page, caches: 'aucun' } }, async ($, on) => {
    const un = monde(on)
    await demarrer($)
    await un.temps.advance(5000)
    expect(un.fois('app/etat')).toBe(1)
    expect(un.fois('sessions/local_moi')).toBe(1)
  })
}

test('l’application ne répond pas : rien n’est écrit, puis tout reprend', REGLE, async ($, on) => {
  let estMuette = true
  const un = monde(on, { estMuette: () => estMuette })
  await demarrer($)
  await avancer(un.temps, 60_000)
  expect(un.ecritures).toEqual([])
  estMuette = false
  // Trois lectures ratées : la veille se repose cinq minutes, puis reprend.
  await avancer(un.temps, 6 * 60_000)
  expect(fiche(un)).toBeDefined()
  expect(application(un).sessions).toHaveLength(1)
})

test('une conversation cachée ne laisse aucune trace dans la base, ni sous son nom de groupe ni par son identifiant', { ...PATIENCE, options: { page: PAGE, caches: 'coffre, local_secrete' } }, async ($, on) => {
  const un = monde(on, {
    autres: () => [
      conversation('local_comptes', { title: 'Mes comptes', group: COFFRE }),
      conversation('local_secrete', { title: 'Privé' }),
      conversation('local_fille', { title: 'Suite du privé', startedBy: 'local_secrete' }),
    ],
  })
  await demarrer($)
  await un.temps.advance(5000)
  expect(application(un).sessions.map(une => une.id)).toEqual(['local_moi'])
  const sorti = JSON.stringify(un.ecritures)
  for (const secret of ['Mes comptes', 'Privé', 'privé', 'Coffre', 'local_comptes', 'local_secrete', 'local_fille']) {
    expect(sorti.includes(secret)).toBe(false)
  }
})

test('dans une conversation cachée, rien de son contenu ne sort ; elle peut tout de même veiller pour les autres', REGLE, async ($, on) => {
  const un = monde(on, { moi: () => conversation('local_moi', { group: COFFRE, title: 'Mes comptes' }), autres: () => [conversation('local_b')] })
  await demarrer($)
  await tour($, 't1', { pendant: () => planifier($), reponse: 'Je vends tout ?' })
  await avancer(un.temps, 20_000)
  expect(fiche(un)).toBeUndefined()
  expect(application(un).sessions.map(une => une.id)).toEqual(['local_b'])
  expect(/comptes|Je vends|Écrire/.test(JSON.stringify(un.ecritures))).toBe(false)
})

test('sans groupe : ni titre, ni plan, ni équipe ; une fois rangée, tout s’affiche', REGLE, async ($, on) => {
  let group: unknown = null
  const un = monde(on, {
    moi: () => conversation('local_moi', { group, title: 'Titre provisoire' }),
    agents: () => [{ id: 'a1', type: 'peintre', description: 'K1 : fond', status: 'running', startTime: DEPART }],
  })
  await demarrer($)
  await tour($, 't1', { pendant: () => planifier($), reponse: 'Je continue ?' })
  await avancer(un.temps, 10_000)
  expect(fiche(un)).toMatchObject({ source: 'app', agents: [] })
  expect(fiche(un).liste).toBeUndefined()
  expect(application(un).sessions[0]?.titre).toBeUndefined()
  expect(/provisoire|Je continue|Écrire|fond/.test(JSON.stringify(un.ecritures))).toBe(false)

  group = { id: 'cg-1', name: 'Atelier' }
  await avancer(un.temps, 65_000)
  expect(fiche(un).liste?.etapes).toHaveLength(2)
  expect(fiche(un).attente?.texte).toBe('Je continue ?')
  expect(application(un).sessions[0]?.titre).toBe('Titre provisoire')
})

test('un groupe qui devient caché : plus rien ne s’écrit et la fiche déjà partie est effacée', REGLE, async ($, on) => {
  let group: unknown = { id: 'cg-1', name: 'Atelier' }
  const un = monde(on, { moi: () => conversation('local_moi', { group }) })
  await demarrer($)
  await un.temps.advance(5000)
  expect(fiche(un)).toBeDefined()
  group = COFFRE
  await planifier($)
  await avancer(un.temps, 15_000)
  expect(fiche(un)).toBeUndefined()
  expect(application(un).sessions).toEqual([])
  expect(JSON.stringify(un.ecritures).includes('Écrire')).toBe(false)
})

test('le plan de l’application remplit la fiche ; une question finale attend une réponse et retient la dernière étape', REGLE, async ($, on) => {
  const un = monde(on)
  await demarrer($)
  await tour($, 't1', { pendant: () => planifier($), reponse: 'C’est prêt.\n\nJe publie ?' })
  expect(fiche(un).liste).toMatchObject({ intro: 'Je refais la page.', etapes: [{ etat: 'faite' }, { etat: 'en_cours' }] })
  expect(fiche(un).attente).toEqual({ texte: 'Je publie ?', depuis: DEPART, origine: 'question' })

  // Un réveil automatique ne répond pas à la question.
  await ecrireUnMessage($, 'Tâche de fond finie', { origin: { kind: 'task-notification' } })
  await tour($, 't2', { reponse: 'Toujours en attente.' })
  expect(fiche(un).attente?.texte).toBe('Je publie ?')

  // Un vrai message, si.
  await ecrireUnMessage($, 'Oui')
  await tour($, 't3', { reponse: 'Publié.' })
  expect(fiche(un).attente).toBeUndefined()
  expect(fiche(un).liste?.etapes.map(une => une.etat)).toEqual(['faite', 'faite'])
})

test('le travail qui avance au tour suivant lève aussi l’attente ; dans le même tour, elle reste', REGLE, async ($, on) => {
  const un = monde(on)
  await demarrer($)
  await tour($, 't1', { pendant: () => planifier($), reponse: 'Quelle couleur ?' })
  await un.temps.advance(1000)
  await tour($, 't2', { pendant: () => planifier($, { items: undefined, advance: true }), reponse: 'Bleu choisi.' })
  expect(fiche(un).attente).toBeUndefined()

  await un.temps.advance(1000)
  await tour($, 't3', {
    pendant: async () => {
      await $.tool.call({ tool: OUTIL, but: 'Peindre', attente: 'Le code couleur' } as never)
      await planifier($, { scope: 'continuation' })
    },
  })
  expect(fiche(un).attente).toMatchObject({ texte: 'Le code couleur', origine: 'declaree' })
})

test('un arrêt se voit avec sa cause, et part au message suivant', REGLE, async ($, on) => {
  const un = monde(on)
  await demarrer($)
  await tour($, 't1', { reponse: 'Rien de livré.\n\nBLOCKED : la clé du serveur manque' })
  expect(fiche(un).blocage).toMatchObject({ texte: 'la clé du serveur manque', origine: 'statut' })
  await ecrireUnMessage($, 'La voici')
  await un.temps.advance(5000)
  expect(fiche(un).blocage).toBeUndefined()
})

test('un tour coupé net se voit jusqu’au tour suivant ; un tour interrompu par le propriétaire, non', REGLE, async ($, on) => {
  const un = monde(on)
  await demarrer($)
  await tour($, 't1', { raison: 'error' })
  expect(fiche(un).coupure).toEqual({ raison: 'error', depuis: DEPART })
  await tour($, 't2', { raison: 'aborted' })
  expect(fiche(un).coupure).toBeUndefined()
})

test('une question à choix se voit tant qu’elle est ouverte', REGLE, async ($, on) => {
  let repondre: (_: unknown) => void = () => undefined
  const un = monde(on, { reponse: new Promise(resoudre => (repondre = resoudre)) })
  await demarrer($)
  const posee = $.tool.call({ tool: 'AskUserQuestion', questions: [{ question: 'Rouge ou bleu ?', header: 'Couleur', options: [], multiSelect: false }] } as never)
  await un.temps.advance(5000)
  expect(fiche(un).attente?.texte).toBe('Rouge ou bleu ?')
  repondre('bleu')
  await posee
  await un.temps.advance(5000)
  expect(fiche(un).attente).toBeUndefined()
})

test('la demande déclarée : attente et blocage se lèvent vides, la reprise veut un fuseau, `page` est ignorée', REGLE, async ($, on) => {
  const un = monde(on)
  await demarrer($)
  const cree = await $.tool.call({
    ...DEMANDE,
    page: 'https://claude.ai/artifact/autre',
    blocage: 'Le four est pris',
    reprise: '1970-01-01T02:00+01:00',
  } as never)
  expect(cree.deny ?? cree.isError).toBeUndefined()
  expect(dit(cree)).toMatch(/1\/3 sous-tâches faites, phase analyse ; page : à jour/)
  expect(fiche(un).demande).toMatchObject({ but: DEMANDE.but, reprise: 3_600_000, debut: DEPART })
  expect(fiche(un).demande?.sousTaches[1]).toMatchObject({ titre: 'Le brancher', agent: 'tech-front' })
  expect(fiche(un).blocage).toMatchObject({ texte: 'Le four est pris', origine: 'declaree' })
  expect(JSON.stringify(un.ecritures).includes('artifact/autre')).toBe(false)

  const sansFuseau = await $.tool.call({ tool: OUTIL, blocage: '', reprise: '2030-01-31T09:15' } as never)
  expect(dit(sansFuseau)).toMatch(/`reprise` ignorée/)
  expect(fiche(un).blocage).toBeUndefined()
  expect(fiche(un).demande?.reprise).toBeUndefined()

  await $.tool.call({ tool: OUTIL, phase: 'terminee' } as never)
  expect(fiche(un).demande).toBeUndefined()
  expect(un.soumis).toEqual([])
})

test('un agent ne tient pas le suivi : ni l’outil, ni le plan de son propre fil', REGLE, async ($, on) => {
  const un = monde(on)
  await demarrer($)
  const refuse = await $.tool.call({ ...DEMANDE, agentId: 'agent-1' } as never)
  expect(refuse.deny).toMatch(/session principale/)
  await planifier($, { agentId: 'agent-1' })
  await un.temps.advance(5000)
  expect(fiche(un).liste).toBeUndefined()
})

test('une demande oubliée depuis un jour cède la place à une nouvelle liste', REGLE, async ($, on) => {
  const demande = { but: 'Peindre le hall', debut: 10, travailMs: 5, tours: 3, sousTaches: [], phase: 'developpement' }
  const un = monde(on, {
    memoire: { 'fiche:local_moi': { suivi: { demande, declareLe: DEPART - 24 * 3_600_000 + 60_000 }, agents: [] } },
  })
  await demarrer($)
  await planifier($)
  await un.temps.advance(5000)
  expect(fiche(un).demande).toBeDefined()
  await avancer(un.temps, 60_000)
  await planifier($, { scope: 'new_task', items: [{ content: 'Mesurer', status: 'in_progress' }, { content: 'Couper', status: 'pending' }] })
  await un.temps.advance(5000)
  expect(fiche(un).demande).toBeUndefined()
  expect(fiche(un).liste?.etapes).toHaveLength(2)
})

test('l’équipe : ceux qui travaillent d’abord, ceux de la demande ensuite, jamais leur consigne', REGLE, async ($, on) => {
  let status = 'running'
  const un = monde(on, {
    agents: () => [
      { id: 'vieux', type: 'peintre', description: 'D’avant', status: 'completed', startTime: DEPART - 3_600_000 },
      { id: 'a1', type: 'menuisier', description: 'K1 : cadre', status, startTime: DEPART, prompt: 'CONSIGNE SECRÈTE' },
      { id: 'a2', type: 'peintre', description: 'K2 : fond', status: 'running', startTime: DEPART + 1 },
    ],
  })
  await demarrer($)
  await $.tool.call(DEMANDE as never)
  expect(fiche(un).agents.map(une => [une.id, une.statut])).toEqual([['a2', 'running'], ['a1', 'running']])
  status = 'completed'
  await un.temps.advance(5000)
  expect(fiche(un).agents.map(une => une.id)).toEqual(['a2', 'a1'])
  expect(fiche(un).agents[1]).toMatchObject({ statut: 'completed', fin: DEPART + 5000 })
  expect(JSON.stringify(un.ecritures).includes('CONSIGNE')).toBe(false)
})

test('rien ne bouge pendant une minute : seul le battement de la liste commune s’écrit', REGLE, async ($, on) => {
  const un = monde(on)
  await demarrer($)
  await avancer(un.temps, 10_000)
  const [avant, communes] = [un.ecritures.length, un.fois('app/etat')]
  await avancer(un.temps, 60_000)
  expect(un.ecritures.length - avant).toBe(1)
  expect(un.fois('app/etat') - communes).toBe(1)
})

test('plusieurs conversations au travail : l’application change leur ordre, rien ne se réécrit pour autant', REGLE, async ($, on) => {
  const deux = [conversation('local_b', { state: 'working' }), conversation('local_c', { state: 'working' })]
  let lectures = 0
  const un = monde(on, {
    autres: () => {
      lectures += 1
      return lectures % 2 === 0 ? deux : [...deux].reverse()
    },
  })
  await demarrer($)
  await avancer(un.temps, 10_000)
  const communes = un.fois('app/etat')
  await avancer(un.temps, 60_000)
  expect(lectures > 4).toBe(true)
  expect(un.fois('app/etat') - communes).toBe(1)
})

test('une seule session veille ; à son arrêt, une autre reprend sans perdre les dates', REGLE, async ($, on) => {
  const tenue = { id: 'local_b', etat: 'needs_input', depuis: 111, vivante: true, groupe: 'Atelier', titre: 'Titre de local_b' }
  const un = monde(on, {
    autres: () => [conversation('local_b', { state: 'needs_input' })],
    memoire: {
      'veille:bail': bailDe('local_b', DEPART + 20_000),
      'veille:etat': { forme: 2, vuLe: DEPART, groupes: ['Atelier'], auRepos: 0, sessions: [tenue] },
    },
    base: { 'app/etat': { version: 7, data: {} } },
  })
  await demarrer($)
  await avancer(un.temps, 15_000)
  expect(fiche(un)).toBeDefined()
  expect(un.fois('app/etat')).toBe(0)
  await avancer(un.temps, 20_000)
  expect(un.base.get('app/etat')?.version).toBe(8)
  expect(application(un).sessions.find(une => une.id === 'local_b')?.depuis).toBe(111)
})

test('une session redémarrée reprend sa fiche avant d’écrire : sa question en attente reste', REGLE, async ($, on) => {
  const attente = { texte: 'Je publie ?', depuis: 5, origine: 'question' }
  const un = monde(on, {
    memoire: {
      'fiche:local_moi': {
        suivi: { demande: null, attente },
        agents: [{ id: 'a1', type: 'peintre', description: 'K1', statut: 'running', debut: DEPART }],
      },
    },
    base: { [MA_FICHE]: { version: 12, data: { attente } } },
  })
  await demarrer($)
  await un.temps.advance(5000)
  expect(un.ecritures.filter(une => une.chemin === MA_FICHE).every(une => JSON.stringify(une.data).includes('Je publie ?'))).toBe(true)
  expect(fiche(un).attente).toEqual(attente as never)
  // L'agent lancé avant l'arrêt n'existe plus : il ne travaille pas.
  expect(fiche(un).agents[0]?.statut).toBe('killed')
})

test('la demande tenue par la 1.3.2 est reprise ; sa page n’est ni publiée ni supprimée', REGLE, async ($, on) => {
  const demande = { but: 'Peindre le hall', debut: 10, travailMs: 5, tours: 3, sousTaches: [], phase: 'developpement', attente: 'La teinte' }
  const un = monde(on, { memoire: { 'suivi:moteur-1': { demande, page: { url: PAGE, version: 4 }, aSupprimer: [PAGE] } } })
  await demarrer($)
  await avancer(un.temps, 10_000)
  await tour($, 't1')
  expect(un.soumis).toEqual([])
  expect(fiche(un).demande).toMatchObject({ but: 'Peindre le hall', debut: 10, tours: 4 })
  expect(fiche(un).attente).toMatchObject({ texte: 'La teinte', origine: 'declaree' })
})

test('/clear vide la fiche', REGLE, async ($, on) => {
  const un = monde(on)
  await demarrer($)
  await tour($, 't1', { pendant: () => planifier($), reponse: 'Je publie ?' })
  expect(fiche(un).liste).toBeDefined()
  await $.session.end({ reason: 'clear' } as never)
  expect(fiche(un).liste).toBeUndefined()
  expect(fiche(un).attente).toBeUndefined()
})

test('une conversation au repos reste dans la page tant qu’elle a quelque chose à dire', REGLE, async ($, on) => {
  const un = monde(on, { moi: () => conversation('local_moi', { state: 'idle' }) })
  await demarrer($)
  await tour($, 't1', { reponse: 'Je publie ?' })
  await avancer(un.temps, 10_000)
  expect(application(un).sessions.map(une => une.id)).toEqual(['local_moi'])
  await ecrireUnMessage($, 'Non, laisse')
  await avancer(un.temps, 20_000)
  expect(application(un)).toMatchObject({ sessions: [], auRepos: 1 })
})

test('le ménage du jour efface la fiche d’une conversation supprimée ou archivée, pas celle d’une absente', REGLE, async ($, on) => {
  const un = monde(on, {
    absentes: () => [conversation('local_vieille')],
    memoire: { 'ecrite:local_partie': 1, 'fiche:local_partie': {}, 'ecrite:local_vieille': 1 },
    base: { 'sessions/local_partie': { version: 3, data: {} }, 'sessions/local_vieille': { version: 2, data: {} } },
  })
  await demarrer($)
  await avancer(un.temps, 10_000)
  expect(un.base.has('sessions/local_partie')).toBe(false)
  expect(un.base.has('sessions/local_vieille')).toBe(true)
})

test('/suivi donne la page et ce qui se passe ; cacher, montrer et clore agissent tout de suite', REGLE, async ($, on) => {
  const un = monde(on)
  await demarrer($)
  await $.tool.call(DEMANDE as never)
  const lu = await $.command.run({ ...COMMANDE, args: '' })
  expect(lu.text).toContain(PAGE)
  expect(lu.text).toMatch(/Cette conversation : à jour/)
  expect(lu.text).toMatch(/1 groupe\(s\), 0 conversation\(s\)/)

  const cache = await $.command.run({ ...COMMANDE, args: 'cacher' })
  expect(cache.text).toMatch(/cachée de la page/)
  // Tout de suite, sans attendre le tour de veille : la fiche et la ligne.
  expect(fiche(un)).toBeUndefined()
  expect(application(un).sessions).toEqual([])
  await avancer(un.temps, 15_000)
  expect(fiche(un)).toBeUndefined()
  expect(application(un).sessions).toEqual([])

  await $.command.run({ ...COMMANDE, args: 'montrer' })
  await avancer(un.temps, 15_000)
  expect(fiche(un).demande?.but).toBe(DEMANDE.but)
  expect(application(un).sessions).toHaveLength(1)

  const clos = await $.command.run({ ...COMMANDE, args: 'clore' })
  expect(clos.text).toMatch(/close/)
  expect(fiche(un).demande).toBeUndefined()
  expect((await $.command.run({ ...COMMANDE, args: 'clore' })).text).toMatch(/rien à clore/)
})

test('une panne de la base se lit dans /suivi, même depuis une autre conversation, puis s’oublie', REGLE, async ($, on) => {
  const panne: { mcp?: { refus: string } } = { mcp: { refus: 'base fermée' } }
  const un = monde(on, panne)
  await demarrer($)
  await avancer(un.temps, 6000)
  // Une autre session prend la veille : c'est à elle de dire ce qui coince.
  un.memoire.poser('veille:bail', bailDe('local_b', DEPART + 60_000))
  expect((await $.command.run({ ...COMMANDE, args: '' })).text).toMatch(/Liste des conversations : non écrit : .*base fermée/)
  delete panne.mcp
  await avancer(un.temps, 80_000)
  expect((await $.command.run({ ...COMMANDE, args: '' })).text).toMatch(/Cette conversation : à jour\.\nListe des conversations : à jour\./)
})

test('/suivi dit ce qu’il en est des sessions cloud, et pourquoi leur liste manque', REGLE, async ($, on) => {
  let liste: unknown = listeDuCompte([rangee('aaaaaa', 'busy'), rangee('bbbbbb', 'idle')])
  const un = monde(on, { nuage: () => liste })
  const duCloud = async () => /Sessions cloud : (.*)\.\n/.exec((await $.command.run({ ...COMMANDE, args: '' })).text ?? '')?.[1]
  await demarrer($)
  expect(await duCloud()).toBe('pas encore lues')
  await avancer(un.temps, 20_000)
  expect(await duCloud()).toBe('2 connues, sans leur titre ; états reçus : busy, idle')
  liste = { deny: 'refusé ici' }
  await avancer(un.temps, 60_000)
  expect(await duCloud()).toBe('la liste du compte ne se lit pas (refusé ici)')
  liste = 'autre chose'
  await avancer(un.temps, 60_000)
  expect(await duCloud()).toBe('la liste du compte ne se lit pas (réponse inconnue)')
  liste = listeDuCompte([rangee('aaaaaa', 'busy')])
  await avancer(un.temps, 60_000)
  expect(await duCloud()).toMatch(/^1 connues/)
  await $.command.run({ ...COMMANDE, args: 'cloud non' })
  expect(await duCloud()).toBe('pas montrées (`/suivi cloud` les montre)')
})

test('/suivi dit pourquoi rien ne s’écrit', { ...PATIENCE, options: { page: PAGE, caches: 'Introuvable' } }, async ($, on) => {
  monde(on)
  await demarrer($)
  const lu = await $.command.run({ ...COMMANDE, args: '' })
  expect(lu.text).toMatch(/groupe inconnu \(Introuvable\)/)
})
