// node --test plugins/suivi-demande/page/
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { runInThisContext } from 'node:vm'
import { CAS, IDENTIFIANTS } from '../tests/cas-retrait.mjs'

runInThisContext(readFileSync(new URL('./adaptateur.js', import.meta.url), 'utf8'))
const { tachesDe, fraicheur, ouvertureDe, retraitsDe, toutARetirer } = globalThis

const T = 1_900_000_000_000, MIN = 60_000, JOUR = 1440 * MIN
const ligne = (etat, plus = {}) => ({ id: 'local_a', etat, depuis: T - 5 * MIN, creee: T - 60 * MIN, vivante: true, groupe: 'Atelier', titre: 'Peindre', ...plus })
const app = (sessions, plus = {}) => ({ forme: 2, vuLe: T - 5000, groupes: ['Atelier', 'Jardin'], auRepos: 3, sessions, ...plus })
const fiche = (plus = {}) => ({ forme: 2, source: 'app', principal: { estActif: false }, agents: [], anciens: 0, majLe: T, ...plus })
const actif = { principal: { estActif: true, debutTour: T - 2 * MIN } }
const agent = (statut, plus = {}) => ({ id: 'x', type: 'peintre', description: 'K1 : le fond', statut, debut: T - 9 * MIN, ...plus })
const signal = texte => ({ texte, depuis: T - 30 * MIN, origine: 'question' })
const plan = { liste: { depuis: T - JOUR, etapes: [{ titre: 'Lire', etat: 'faite' }, { titre: 'Écrire', etat: 'en_cours', debut: T - 7 * MIN }] } }
/** Une session cloud, telle que le PC la voit de loin. */
const SESSION = 'session_01AbCdEfGhJkMnPqRsTuVwXy'
const nuage = (etat, plus = {}) => ({ id: 'nuage_aaaaaa', etat, depuis: T - 5 * MIN, creee: T - 9 * MIN, vivante: true, ...plus })
const duCloud = (lignes, fiches = {}, luLe = T - 30_000) => tachesDe(app(lignes, { nuage: { luLe, auRepos: 2 } }), fiches, T)
const une = (l, f, t = T, a = {}) => tachesDe(app([l], a), f ? { [l.id]: f } : {}, t)[0]
const etat = (l, f, t, a) => une(l, f, t, a)?.etat

test('les dix rangs, du plus fort au plus faible', () => {
  assert.equal(etat(ligne('failed'), fiche(actif)), 'bloque')
  assert.equal(etat(ligne('working'), fiche({ ...actif, coupure: { raison: 'error', depuis: T } })), 'bloque')
  assert.equal(etat(ligne('needs_input'), fiche(actif)), 'attente')
  assert.equal(etat(ligne('working'), fiche({ ...actif, attente: signal('?'), blocage: signal('!') })), 'travail', 'une session qui retravaille est bleue')
  assert.equal(etat(ligne('working')), 'travail', 'sans fiche, l’application suffit')
  assert.deepEqual([une(ligne('working')).aFiche, une(ligne('working'), fiche()).aFiche], [false, true], 'la page ne dira pas « seul » de ce qu’elle ignore')
  assert.equal(etat(ligne('unread'), fiche({ blocage: signal('!'), attente: signal('?') })), 'bloque')
  assert.equal(etat(ligne('working'), fiche({ attente: signal('?'), agents: [agent('running')] })), 'attente', 'question posée pendant que l’équipe travaille')
  assert.equal(etat(ligne('idle'), fiche({ attente: signal('?') })), 'attente')
  assert.equal(etat(ligne('working'), fiche()), 'travail')
  assert.equal(etat(ligne('unread'), fiche({ agents: [agent('running')] })), 'travail')
  assert.equal(etat(ligne('unread'), fiche({ demande: { sousTaches: [], reprise: T + JOUR } })), 'fini')
  assert.equal(etat(ligne('idle'), fiche({ demande: { sousTaches: [], reprise: T + JOUR } })), 'programmee')
  assert.equal(etat(ligne('idle'), fiche(plan)), 'pause')
  assert.equal(etat(ligne('idle', { depuis: T - 8 * JOUR }), fiche(plan)), undefined, 'une pause dure sept jours')
  assert.equal(etat(ligne('idle'), fiche()), undefined)
  assert.equal(etat(ligne('idle'), fiche({ demande: { sousTaches: [], reprise: T - 1 } })), undefined, 'heure de reprise passée')
})

test('pas de fantôme : état trop vieux, session arrêtée', () => {
  const f = fiche({ ...actif, agents: [agent('running'), agent('completed', { id: 'y', fin: T - 4 * MIN })] })
  const vieille = une(ligne('working'), f, T, { vuLe: T - 4 * MIN })
  assert.equal(vieille.etat, 'pause')
  assert.equal(vieille.fige, 4)
  assert.deepEqual(vieille.agents.map(a => a.etat), ['repos', 'fini'])
  // Jaune, rouge et vert restent vrais, PC éteint ou non.
  assert.equal(etat(ligne('unread'), fiche(), T, { vuLe: T - JOUR }), 'fini')
  assert.equal(fraicheur(app([], { vuLe: T - 12 * MIN }), T).estPerimee, true)
  assert.equal(fraicheur(app([], { vuLe: T - 12 * MIN }), T).minutes, 12)
  assert.equal(fraicheur(app([]), T).estPerimee, false)
  const morte = une(ligne('unread', { vivante: false }), f)
  assert.equal(morte.etat, 'fini')
  assert.equal(morte.agents[0].etat, 'repos')
})

test('une fiche sans ligne n’est jamais montrée ; le cloud, lui, se présente seul', () => {
  const cloud = { source: 'cloud', titre: 'Réparer le toit', domaine: 'Jardin' }
  const fiches = {
    local_secrete: fiche({ ...actif, demande: { but: 'Privé', sousTaches: [] } }),
    cloud_1: fiche({ ...actif, ...cloud, etat: 'working' }),
    cloud_2: fiche({ ...actif, ...cloud, etat: 'working', majLe: T - 5 * MIN }),
    cloud_3: fiche({ ...cloud, etat: 'unread', majLe: T - 6 * JOUR }),
    cloud_4: fiche({ ...cloud, etat: 'unread', majLe: T - 8 * JOUR }),
  }
  const lues = tachesDe(app([]), fiches, T)
  assert.deepEqual(lues.map(t => [t.id, t.etat]).sort(), [['cloud_1', 'travail'], ['cloud_2', 'pause'], ['cloud_3', 'fini']])
  assert.equal(lues[0].domaine, 'Jardin')
  assert.equal(lues[0].lien, null)
  assert.deepEqual(tachesDe(null, {}, T), [])
})

test('une session cloud vue par le PC : son état seul, et son titre s’il est donné', () => {
  const [t] = duCloud([nuage('working')])
  assert.deepEqual([t.etat, t.titre, t.aTitre, t.domaine, t.sansGroupe, t.nuage, t.aFiche], ['travail', 'Session cloud', false, 'Cloud', false, true, false])
  assert.deepEqual([t.lien, t.session], [null, null], 'le PC ne sait pas l’ouvrir')
  assert.deepEqual(['needs_input', 'unread', 'idle'].map(e => duCloud([nuage(e)])[0]?.etat), ['attente', 'fini', undefined])
  const [connue] = duCloud([nuage('working', { session: SESSION, titre: 'Ranger le grenier' })])
  assert.deepEqual([connue.lien, connue.session, connue.titre, connue.aTitre], ['nuage_aaaaaa', SESSION, 'Ranger le grenier', true])
  for (const session of ['session_1', SESSION + '/../x', 'javascript:alert(1)', 42]) assert.deepEqual([duCloud([nuage('working', { session })])[0].lien, duCloud([nuage('working', { session })])[0].session], [null, null])
  assert.deepEqual([une(ligne('working')).nuage, une(ligne('working')).aTitre], [false, true])
})

test('une session cloud finie et lue sur le PC : sa fiche ne la garde pas à lire, sauf si elle attend encore', () => {
  const lue = plus => duCloud([nuage('idle', { session: SESSION })], { cloud_1: fiche({ source: 'cloud', titre: 'Réparer le toit', domaine: 'Jardin', repere: 'aaaaaa', etat: 'unread', ...plus }) })
  assert.deepEqual(lue(), [])
  assert.deepEqual(lue({ attente: signal('Bleu ou vert ?') }).map(t => [t.id, t.lien, t.etat, t.attente]), [['nuage_aaaaaa', 'nuage_aaaaaa', 'attente', 'Bleu ou vert ?']])
  assert.deepEqual(lue(plan).map(t => t.etat), ['pause'])
})

test('au repos d’après le PC, son équipe ne travaille que si sa fiche vient de le dire', () => {
  const vue = (etat, majLe) => duCloud([nuage(etat)], { cloud_1: fiche({ source: 'cloud', titre: 'x', domaine: 'y', repere: 'aaaaaa', etat: 'working', agents: [agent('running')], majLe }) })[0]
  assert.deepEqual([vue('unread', T - MIN), vue('unread', T - 4 * MIN), vue('working', T - 4 * MIN)].map(t => [t.etat, t.agents[0].etat]), [['travail', 'travail'], ['fini', 'repos'], ['travail', 'travail']])
})

test('son titre est celui de l’application s’il est donné, sinon celui de sa fiche', () => {
  const de = plus => duCloud([nuage('working', plus)], { cloud_1: fiche({ source: 'cloud', titre: 'Réparer le toit', domaine: 'Jardin', repere: 'aaaaaa', etat: 'working' }) })[0].titre
  assert.deepEqual([de(), de({ titre: 'Toiture' })], ['Réparer le toit', 'Toiture'])
})

test('la liste des sessions cloud ne vient plus : elles ne travaillent plus à l’écran, celles du PC si', () => {
  assert.deepEqual(duCloud([ligne('working'), nuage('working'), nuage('unread', { id: 'nuage_bbbbbb' })], {}, T - 4 * MIN).map(t => [t.id, t.etat, t.fige]).sort(),
    [['local_a', 'travail', null], ['nuage_aaaaaa', 'pause', 4], ['nuage_bbbbbb', 'fini', null]])
})

test('la ligne et la fiche d’une même session cloud ne font qu’une tâche', () => {
  const cloud = { source: 'cloud', titre: 'Réparer le toit', domaine: 'Jardin', repere: 'aaaaaa', session: SESSION }
  // Un `/clear` donne à la session une autre fiche : la plus récente la remplace.
  const fiches = { cloud_1: fiche({ ...actif, ...plan, ...cloud, etat: 'unread', majLe: T - 5 * MIN }), cloud_2: fiche({ ...cloud, titre: 'Avant', etat: 'working', majLe: T - JOUR }) }
  const lues = duCloud([nuage('working')], fiches)
  assert.deepEqual(lues.map(t => [t.id, t.etat, t.titre, t.domaine, t.aFiche, t.sousTaches.length]), [['nuage_aaaaaa', 'travail', 'Réparer le toit', 'Jardin', true, 2]])
  assert.deepEqual([lues[0].lien, lues[0].session], [null, SESSION], 'la fiche donne son adresse, mais le PC ne sait pas l’ouvrir')
  assert.equal(duCloud([nuage('working', { session: SESSION })], fiches)[0].lien, 'nuage_aaaaaa')
  assert.deepEqual(duCloud([], fiches).map(t => [t.id, t.etat, t.nuage]), [['nuage_aaaaaa', 'fini', true]], 'sans ligne, la fiche se présente seule, à la même place')
  // Un repère mal formé ne réunit rien, et ne se perd pas.
  assert.deepEqual(duCloud([nuage('working')], { cloud_1: fiche({ ...cloud, repere: 'aaaaaa"', etat: 'working' }) }).map(t => t.id).sort(), ['cloud_1', 'nuage_aaaaaa'])
})

/* ----- « Retirer du suivi » ----- */
const LOCAL = 'local_0a1b2c3d-1111-4222-8333-444455556666'
const ici = (etat, plus) => ligne(etat, { id: LOCAL, ...plus })

test('retirée : la même règle que sur le PC, prise sur le début de l’état', () => {
  // Un plan inachevé : sans lui, une conversation au repos ne se montre jamais.
  for (const [lu, ecart, attendu] of CAS)
    assert.equal(tachesDe(app([ici(lu, { depuis: T - MIN + ecart })]), { [LOCAL]: fiche(plan) }, T, [{ id: LOCAL, le: T - MIN }]).length, attendu ? 0 : 1, `${lu} ${ecart}`)
  assert.equal(tachesDe(app([ligne('unread')]), {}, T, [{ id: LOCAL, le: T }]).length, 1, 'la demande ne vaut que pour elle')
})

test('le PC se tait : ce qu’il disait au travail se retire aussi, et revient s’il le dit encore', () => {
  assert.equal(tachesDe(app([ici('working')], { vuLe: T - 4 * MIN }), {}, T, [{ id: LOCAL, le: T }]).length, 0)
  assert.equal(tachesDe(app([ici('working')]), {}, T, [{ id: LOCAL, le: T }]).length, 1)
})

test('revenue, elle ne ressort pas la fiche d’avant', () => {
  const revenue = majLe => tachesDe(app([ici('unread', { depuis: T })]), { [LOCAL]: fiche({ ...plan, majLe }) }, T, [{ id: LOCAL, le: T - MIN }])[0]
  assert.deepEqual([revenue(T - MIN).aFiche, revenue(T - MIN).sousTaches], [false, []])
  assert.deepEqual([revenue(T - MIN + 1).aFiche, revenue(T - MIN + 1).sousTaches.length], [true, 2])
})

test('une session cloud se retire avec toutes ses fiches ; celle qu’elle écrit ensuite se montre, même sans nouvelle du PC', () => {
  const f = (majLe, plus) => fiche({ source: 'cloud', repere: 'aaaaaa', titre: 'Réparer le toit', domaine: 'Jardin', etat: 'unread', majLe, ...plus })
  const fiches = { cloud_1: f(T - 20 * MIN), cloud_2: f(T - 10 * MIN), cloud_3: f(T - 10 * MIN, { repere: 'bbbbbb' }), cloud_4: f(T - 10 * MIN, { repere: undefined }) }
  const voir = (lignes, retraits, plus, t = T) => tachesDe(app(lignes, { vuLe: t, nuage: { luLe: t, auRepos: 2 } }), { ...fiches, ...plus }, t, retraits)
  const retraitDe = (lignes, id) => voir(lignes).find(t => t.id === id).retrait.ids
  assert.deepEqual(retraitDe([nuage('unread')], 'nuage_aaaaaa'), ['nuage_aaaaaa', 'cloud_1', 'cloud_2'], 'une fiche oubliée prendrait la place de la plus récente')
  assert.deepEqual([retraitDe([], 'nuage_bbbbbb'), retraitDe([], 'cloud_4')], [['nuage_bbbbbb', 'cloud_3'], ['cloud_4']], 'sans ligne du PC')
  const retraits = ['nuage_aaaaaa', 'cloud_1', 'cloud_2', 'nuage_bbbbbb', 'cloud_3', 'cloud_4'].map(id => ({ id, le: T }))
  assert.deepEqual(voir([nuage('unread')], retraits), [])
  const reprise = voir([nuage('unread')], retraits, { cloud_2: f(T + MIN, { ...actif, etat: 'working' }) }, T + MIN)
  assert.deepEqual(reprise.map(t => [t.id, t.etat, t.aFiche]), [['nuage_aaaaaa', 'travail', true]])
})

test('tout se retire, sauf ce qui travaille', () => {
  const retrait = (l, f, a) => !!une(l, f, T, a).retrait, coupure = { raison: 'error', depuis: T }
  const PEUT = [[ici('unread')], [ici('needs_input')], [ici('failed')], [ici('idle'), fiche(plan)], [ici('idle'), fiche({ demande: { sousTaches: [], reprise: T + JOUR } })], [ici('unread'), fiche({ blocage: signal('!') })],
    [ici('working'), fiche(actif), { vuLe: T - 4 * MIN }]]
  for (const cas of PEUT) assert.equal(retrait(...cas), true, JSON.stringify(cas))
  // L'application la dit au travail : la retirer ne tiendrait pas, quelle que soit sa couleur ici.
  const NON = [[ici('working')], [ici('unread'), fiche({ agents: [agent('running')] })], [ici('working'), fiche({ attente: signal('?') })], [ici('working'), fiche({ ...actif, coupure })]]
  for (const cas of NON) assert.equal(retrait(...cas), false, JSON.stringify(cas))
})

test('« Tout retirer » : les vertes et les grises, jamais ce qui travaillait quand le PC s’est tu', () => {
  const part = (l, f, a) => toutARetirer(tachesDe(app([l], a), f ? { [l.id]: f } : {}, T)).length === 1
  const tu = { vuLe: T - 4 * MIN }, nuageVu = luLe => ({ nuage: { luLe, auRepos: 2 } })
  const OUI = [[ici('unread')], [ici('idle'), fiche(plan)], [ici('idle'), fiche({ demande: { sousTaches: [], reprise: T + JOUR } })], [nuage('unread'), null, nuageVu(T)], [ici('unread'), null, tu], [ici('idle'), fiche(plan), tu]]
  for (const cas of OUI) assert.equal(part(...cas), true, JSON.stringify(cas))
  const NON = [[ici('working')], [ici('needs_input')], [ici('failed')], [ici('unread'), fiche({ blocage: signal('!') })], [ici('idle'), fiche({ attente: signal('?') })],
    [ici('working'), fiche(actif), tu], [nuage('working'), null, nuageVu(T - 4 * MIN)], [ligne('unread')]]
  for (const cas of NON) assert.equal(part(...cas), false, JSON.stringify(cas))
})

test('la demande vaut au moins jusqu’à la date la plus récente que la page connaît : l’horloge du téléphone peut retarder', () => {
  const le = (l, f, a) => une(l, f, T, a).retrait.le
  assert.deepEqual([le(ici('unread')), le(ici('unread', { depuis: T + 9 })), le(ici('unread'), fiche({ majLe: T + 7 })), le(ici('unread'), fiche({ majLe: T + 7 }), { vuLe: T + 8 })], [T - 5000, T + 9, T + 7, T + 8])
})

test('ne se propose que ce que le PC acceptera', () => {
  for (const [id, attendu] of IDENTIFIANTS) {
    assert.equal(!!une(ici('unread', { id })).retrait, attendu, id)
    assert.equal(retraitsDe([{ id, le: 1 }]).length === 1, attendu, id)
  }
})

test('les demandes : une par conversation, la plus récente d’abord, et cent au plus', () => {
  const [a, b] = [LOCAL, 'nuage_0a1b2c'], cent = Array.from({ length: 100 }, (_, n) => ({ id: 'cloud_' + n, le: n + 1 }))
  assert.deepEqual(retraitsDe([{ id: a, le: 5 }, { id: b, le: 7 }], [{ id: a, le: 9 }, { id: b, le: 6 }]), [{ id: a, le: 9 }, { id: b, le: 7 }])
  const pleine = retraitsDe(cent, [{ id: a, le: 1000 }])
  assert.deepEqual([pleine.length, pleine[0].id, pleine.at(-1)], [100, a, { id: 'cloud_1', le: 2 }])
  for (const v of [undefined, null, 'x', {}, [null, 'x', { id: a }, { id: a, le: 'demain' }, { le: 5 }, { id: 5, le: 5 }]]) {
    assert.deepEqual(retraitsDe(v), [])
    assert.equal(tachesDe(app([ici('unread')]), {}, T, v).length, 1)
  }
})

test('l’ordre suit la barre latérale puis la création, jamais l’état', () => {
  const l = (id, groupe, creee, etat) => ligne(etat, { id, groupe, creee })
  const ordre = etats => tachesDe(app([l('local_1', 'Jardin', 1, etats[0]), l('local_2', undefined, 2, etats[1]), l('local_3', 'Atelier', 4, etats[2]), l('local_4', 'Atelier', 3, etats[3])]), {}, T).map(t => t.id)
  assert.deepEqual(ordre(['working', 'working', 'working', 'working']), ['local_4', 'local_3', 'local_1', 'local_2'])
  assert.deepEqual(ordre(['needs_input', 'failed', 'needs_input', 'unread']), ['local_4', 'local_3', 'local_1', 'local_2'])
  assert.deepEqual(duCloud([ligne('working', { groupe: undefined }), nuage('working'), ligne('working', { id: 'local_b' })]).map(t => t.id), ['local_b', 'nuage_aaaaaa', 'local_a'], 'le cloud vient après les groupes')
})

test('titres : absent, sans groupe, avec du HTML', () => {
  assert.equal(une(ligne('working', { titre: undefined })).titre, 'Sans titre')
  const seule = une(ligne('working', { titre: undefined, groupe: undefined }))
  assert.deepEqual([seule.titre, seule.domaine, seule.sansGroupe], ['Conversation à ranger', 'Sans groupe', true])
  // Le texte reste brut ici : c'est la page qui l'échappe.
  assert.equal(une(ligne('working', { titre: '<b>Gras</b>' })).titre, '<b>Gras</b>')
})

test('l’attente et l’arrêt disent toujours quelque chose', () => {
  assert.equal(une(ligne('idle'), fiche({ attente: signal('Bleu ou vert ?') })).attente, 'Bleu ou vert ?')
  assert.equal(une(ligne('idle'), fiche({ attente: signal('Bleu ou vert ?') })).depuis, 30)
  assert.match(une(ligne('needs_input')).attente, /autorisation ou une question/)
  assert.match(une(ligne('failed')).blocage, /erreur/)
  assert.match(une(ligne('idle'), fiche({ coupure: { raison: 'refusal', depuis: T } })).blocage, /refus/)
  assert.equal(une(ligne('working'), fiche({ ...actif, attente: signal('Vieille') })).attente, null, 'une attente dépassée ne s’affiche pas')
})

test('le plan : liste de l’application, durées mesurées, dernière main au plan déclaré', () => {
  const deListe = une(ligne('working'), fiche({ ...actif, liste: { intro: 'Je peins.', depuis: 1, etapes: [
    { titre: 'Lire', etat: 'faite', debut: T - 20 * MIN, fin: T - 7 * MIN }, { titre: 'Écrire', etat: 'en_cours', debut: T - 7 * MIN }, { titre: 'Finir', etat: 'programmee' }] } }))
  assert.equal(deListe.but, 'Je peins.')
  assert.deepEqual(deListe.sousTaches.map(s => [s.etat, s.vague, s.temps, s.passe]), [['faite', 1, 13, null], ['en_cours', 2, null, 7], ['programmee', 3, null, null]])
  assert.equal(deListe.reste, null)

  const sousTaches = [
    { id: 'K1', titre: 'Fond', etat: 'faite', passeMs: 3 * MIN },
    { id: 'K2', titre: 'Cadre', etat: 'en_cours', dependDe: ['K1'], minutes: 30, depuis: T - 10 * MIN },
    { id: 'K3', titre: 'Vernis', etat: 'programmee', dependDe: ['K1'], minutes: 5 },
    { titre: 'Pose', etat: 'programmee', dependDe: ['K2', 'Vernis'], minutes: 15 },
  ]
  const declare = une(ligne('working'), fiche({ ...actif, ...plan, demande: { but: 'Refaire le hall', travailMs: 40 * MIN, sousTaches } }))
  assert.equal(declare.but, 'Refaire le hall')
  assert.deepEqual(declare.sousTaches.map(s => s.vague), [1, 2, 2, 3])
  assert.equal(declare.reste, 35, 'le plus long de chaque vague, moins ce qui est déjà fait')
  assert.equal(declare.travail, 42, 'temps mesuré, plus le tour en cours')
  assert.equal(une(ligne('idle'), fiche({ demande: { but: 'x', sousTaches } })).sousTaches[1].passe, null, 'le temps ne court pas quand personne ne travaille')
})

test('un plan qui tourne en rond ne bloque pas la page', () => {
  const sousTaches = [{ id: 'a', titre: 'A', etat: 'en_cours', dependDe: ['b'] }, { id: 'b', titre: 'B', etat: 'programmee', dependDe: ['a'] }]
  assert.equal(une(ligne('working'), fiche({ ...actif, demande: { but: 'x', sousTaches } })).sousTaches.length, 2)
})

test('l’équipe : rattachée à son étape par l’identifiant, puis par le nom ; ceux qui travaillent d’abord', () => {
  const sousTaches = [
    { id: 'K1', titre: 'Fond', etat: 'en_cours' },
    { id: 'K12', titre: 'Cadre', etat: 'en_cours', agent: 'menuisier' },
  ]
  const agents = [
    agent('completed', { id: '1', description: 'K1 : apprêt', fin: T - MIN }),
    agent('running', { id: '2', description: 'K1 : le fond' }),
    agent('running', { id: '3', type: 'menuisier', description: 'Tailler les montants' }),
    agent('failed', { id: '4', description: 'K12: percer', fin: T - 2 * MIN }),
    agent('killed', { id: '5', description: 'Autre chose' }),
  ]
  const t = une(ligne('working'), fiche({ ...actif, agents, anciens: 2, demande: { but: 'x', sousTaches } }))
  assert.deepEqual(t.agents.map(a => [a.mission, a.etat, a.etape]), [
    ['le fond', 'travail', 'K1'], ['Tailler les montants', 'travail', 'K12'], ['apprêt', 'fini', 'K1'], ['percer', 'bloque', 'K12'], ['Autre chose', 'repos', null]])
  assert.equal(t.anciens, 2)
  assert.deepEqual(t.agents.slice(0, 1).map(a => a.depuis), [9])
})

test('un compteur ou un avancement devient une barre ; la limite de la semaine se montre si elle a bougé', () => {
  const sousTaches = [
    { titre: 'Entraîner', etat: 'en_cours', compteur: { fichier: '/x', cle: 'epoque', libelle: 'Époque', valeur: 7, total: 40 } },
    { titre: 'Copier', etat: 'en_cours', avancement: 60 },
    { titre: 'Attendre', etat: 'en_cours', compteur: { fichier: '/x', cle: 'lot' } },
  ]
  const t = une(ligne('working'), fiche({ ...actif, demande: { but: 'x', sousTaches, jauge: { debut: 40.2, valeur: 46.4, cumul: 0, t: 1 } } }))
  assert.deepEqual(t.sousTaches.map(s => s.compteur), [{ libelle: 'Époque', valeur: 7, total: 40 }, { libelle: 'Avancement', valeur: 60, total: 100 }, null])
  assert.deepEqual(t.jauge, [40, 46])
  assert.equal(JSON.stringify(t).includes('/x'), false, 'aucun chemin du PC dans la page')
})

test('la livraison d’une session cloud : PR, CI, fusion, installation en dernières stations', () => {
  const etapes = ['analyse', 'developpement', 'verification', 'publication', 'ci', 'fusion', 'installation'].map(cle => ({ cle, nom: cle }))
  const f = (demande, plus) => fiche({ ...actif, source: 'cloud', etat: 'working', titre: 'x', domaine: 'y', github: true, etapes, installation: 'Site de dev', demande: { but: 'x', sousTaches: [], ...demande }, ...plus })
  const livre = demande => tachesDe(null, { cloud_1: f(demande) }, T)[0].livraison.map(s => [s.titre, s.etat])
  assert.deepEqual(livre({ phase: 'analyse' }).map(s => s[1]), ['programmee', 'programmee', 'programmee', 'programmee'])
  assert.deepEqual(livre({ phase: 'ci', pr: 7, ci: 'rouge' }), [['PR n° 7', 'faite'], ['CI', 'bloquee'], ['Fusion', 'programmee'], ['Installation sur Site de dev', 'programmee']])
  assert.deepEqual(livre({ phase: 'installation', pr: 7, versionCible: '1.2.3' })[3], ['Installation de la 1.2.3 sur Site de dev', 'en_cours'])
  assert.deepEqual(une(ligne('working'), fiche(actif)).livraison, [])
})

test('une valeur inattendue de la base ne casse rien', () => {
  const abimee = { forme: 2, source: 'app', agents: null, liste: { etapes: 'oups' }, demande: { sousTaches: null }, attente: { texte: 42 } }
  const t = une(ligne('working'), abimee)
  assert.equal(t.etat, 'attente')
  assert.equal(t.attente, '42')
  assert.deepEqual([t.agents, t.sousTaches], [[], []])
  assert.equal(tachesDe({ vuLe: T, sessions: null }, null, T).length, 0)
  assert.equal(tachesDe(app([null, { id: 'local_z' }, ligne('inconnu')]), {}, T).length, 0)
})

test('rejoindre une conversation : jamais un lien que l’endroit refuse', () => {
  const id = 'local_0a1b2c3d-1111-4222-8333-444455556666', t = une(ligne('unread', { id }), fiche()), sansTitre = une(ligne('working', { id, groupe: undefined, titre: undefined }))
  const navigateur = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36'
  const android = 'Mozilla/5.0 (Linux; Android 10; K; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/156.0.0.0 Mobile Safari/537.36', appliAndroid = android + ' Claude/1.261109.19'
  const applis = ['Electron/39.2.0', 'ClaudeDesktop/19.1.0', 'Claude/19.1.0'].map(nom => navigateur.replace('Chrome/', nom + ' Chrome/'))
  // Claude ne laisse une page suivre que des liens https : claude:// est refusé partout, application, navigateur ou téléphone.
  for (const agent of [...applis, navigateur, android, appliAndroid]) for (const tactile of [true, false]) for (const parLePc of [true, false]) for (const x of [t, sansTitre, { lien: null }, { lien: 'javascript:alert(1)' }]) {
    const { genre, href } = ouvertureDe(x, { agent, tactile, parLePc })
    assert.ok(href === undefined || href.startsWith('https://claude.ai/'), `${genre} suit ${href}`)
  }
  // Dans l'application de l'ordinateur, le PC sait l'ouvrir lui-même : l'identifiant suffit, avec ou sans titre.
  for (const agent of applis) {
    assert.deepEqual(ouvertureDe(t, { agent, tactile: false, parLePc: true }), { genre: 'relais' })
    assert.deepEqual(ouvertureDe(sansTitre, { agent, tactile: false, parLePc: true }), { genre: 'relais' })
    assert.equal(ouvertureDe({ ...t, lien: 'local_a' }, { agent, tactile: false, parLePc: true }).genre, 'recherche', 'le PC refuserait cet identifiant')
    assert.deepEqual(ouvertureDe(t, { agent, tactile: false }), { genre: 'recherche', href: 'https://claude.ai/code/search' })
    assert.deepEqual(ouvertureDe(sansTitre, { agent, tactile: false }), { genre: 'rangee' }, 'sans titre, rien à chercher')
  }
  // Ailleurs, rien n'est demandé au PC des conversations : ce n'est pas forcément celui qu'on a devant soi.
  const liste = { genre: 'liste', href: 'https://claude.ai/code' }
  for (const parLePc of [true, false]) {
    assert.deepEqual(ouvertureDe(t, { agent: navigateur, tactile: false, parLePc }), { ...liste, adresse: 'claude://claude.ai/epitaxy/' + id }, 'l’adresse se colle, faute de se suivre')
    for (const x of [t, sansTitre, { lien: null }]) {
      assert.deepEqual(ouvertureDe(x, { agent: android, tactile: true, parLePc }), liste, 'sur un téléphone, cette adresse ne mène à rien')
      assert.deepEqual(ouvertureDe(x, { agent: appliAndroid, tactile: true, parLePc }), { genre: 'onglet' }, 'déjà dans l’application : ses conversations sont à côté')
    }
  }
  for (const faux of [null, 'local_a', id + '/../x', id + '"onclick="x', 'javascript:alert(1)']) assert.deepEqual(ouvertureDe({ lien: faux }, { agent: navigateur, tactile: false }), liste)
})

test('rejoindre une session cloud : le PC l’ouvre s’il la connaît, sinon son adresse, sinon la liste', () => {
  const navigateur = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36', android = 'Mozilla/5.0 (Linux; Android 10; K) Chrome/156.0.0.0 Mobile Safari/537.36'
  const appli = { agent: navigateur.replace('Chrome/', 'Claude/19.1.0 Chrome/'), tactile: false, parLePc: true }, seule = { agent: navigateur, tactile: false, aPart: true, parLePc: true }
  const liste = 'https://claude.ai/code', web = liste + '/' + SESSION
  const connue = { nuage: true, lien: 'nuage_aaaaaa', session: SESSION }, parSaFiche = { ...connue, lien: null }, inconnue = { nuage: true, lien: null, session: null }
  assert.deepEqual(ouvertureDe(connue, appli), { genre: 'relais', web })
  assert.deepEqual(ouvertureDe(connue, seule), { genre: 'relais', href: liste, web })
  for (const ou of [appli, seule]) {
    assert.deepEqual(ouvertureDe(connue, { ...ou, parLePc: false }), { genre: 'web', href: web })
    assert.deepEqual(ouvertureDe(parSaFiche, ou), { genre: 'web', href: web })
    assert.deepEqual(ouvertureDe(inconnue, ou), { genre: 'cloud', href: liste })
  }
  for (const ou of [{ ...seule, aPart: false }, { ...seule, agent: android, tactile: true }]) {
    assert.deepEqual(ouvertureDe(connue, ou), { genre: 'web', href: web }, 'rien n’est demandé au PC')
    assert.deepEqual(ouvertureDe(inconnue, ou), { genre: 'cloud', href: liste })
  }
  for (const t of [connue, inconnue]) assert.deepEqual(ouvertureDe(t, { agent: android + ' Claude/1.261109.19', tactile: true, parLePc: true }), { genre: 'onglet' })
  for (const session of ['session_1', SESSION + '/../x', 'javascript:alert(1)']) assert.deepEqual(ouvertureDe({ ...connue, session }, seule), { genre: 'cloud', href: liste })
})

test('dans une fenêtre à part du navigateur, le PC ouvre la bonne conversation', () => {
  const id = 'local_0a1b2c3d-1111-4222-8333-444455556666', t = une(ligne('unread', { id }), fiche()), sansTitre = une(ligne('working', { id, groupe: undefined, titre: undefined }))
  const href = 'https://claude.ai/code', agent = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36'
  const seule = { agent, tactile: false, aPart: true, parLePc: true }
  // Posée exprès à côté des conversations, elle demande au PC comme le fait l'application ; la liste reste son repli.
  for (const x of [t, sansTitre]) assert.deepEqual(ouvertureDe(x, seule), { genre: 'relais', href })
  const ailleurs = { 'le PC ne répond pas': { parLePc: false }, 'un onglet peut être sur un autre PC': { aPart: false }, 'icône posée sur l’écran d’un téléphone': { tactile: true } }
  for (const [cas, plus] of Object.entries(ailleurs)) assert.equal(ouvertureDe(t, { ...seule, ...plus }).genre, 'liste', cas)
  for (const lien of [null, 'local_a', id + '/../x', 'javascript:alert(1)']) assert.deepEqual(ouvertureDe({ lien }, seule), { genre: 'liste', href })
})
