import { expect, test } from 'claude-code/testing'

import type { EtatApplication, Journal, Nuage } from '../types'
import { composerEtat, memeEtat } from '../hooks/veille'
import { lireLesAffichages } from '../hooks/journal'
import { etatDuNuage, lignesDuNuage, lireLeNuage, repereDe, suivreLeNuage } from '../hooks/nuage'
import { avancer, bailDe, DEPART, demarrer, listeDuCompte, monde, PATIENCE, rangee, REGLE } from './monde'
import type { Monde } from './monde'

const MINUTE = 60_000
const JOUR = 24 * 60 * MINUTE
const SESSION = 'session_01AbCdEfGhJkMnPqRsTuVwXy'
const RIEN: Journal = { lus: {}, vues: {} }

/** Une liste reçue après une autre, comme le fait le veilleur. */
const suivre = (avant: Nuage | undefined, rangs: object[], maintenant: number, plus: { journal?: Journal; notes?: object[] } = {}) =>
  suivreLeNuage(avant, lireLeNuage(listeDuCompte(rangs, plus.notes))!, { journal: plus.journal ?? RIEN, avecTitres: false, maintenant })
const lignes = (nuage: Nuage, maintenant: number, journal = RIEN) => lignesDuNuage(nuage, journal, { avecTitres: false, maintenant })
/** Ce que la page en montre : une ligne au repos n'est là que pour la fiche de la session, si elle en a une. */
const montrees = (nuage: Nuage, maintenant: number, journal = RIEN) => {
  const { auRepos, lignes: toutes } = lignes(nuage, maintenant, journal)

  return { auRepos, lignes: toutes.filter(une => une.etat !== 'idle') }
}

test('la liste du compte : les sessions cloud seulement, et si elle est entière', () => {
  const ici = { name: 'Ici', ref: 'bbbbbb', type: 'interactive', status: 'busy' }
  const ailleurs = { name: 'Ailleurs', ref: 'cccccc', type: 'remote_control', status: 'offline' }
  expect(lireLeNuage(listeDuCompte([rangee('aaaaaa', 'busy'), ici, ailleurs]))).toEqual({
    estComplete: true,
    sessions: [{ ref: 'aaaaaa', statut: 'busy', nom: 'Titre de aaaaaa' }],
  })
  // Le PC n'a pas pu lire ses propres sessions : celles du cloud sont toutes là.
  expect(lireLeNuage(listeDuCompte([rangee('aaaaaa', 'busy')], [{ kind: 'local_list_failed', text: '…' }]))?.estComplete).toBe(true)
  expect(lireLeNuage({ listing: 'personne', nobodyListed: 'personne' })).toEqual({ estComplete: true, sessions: [] })
  for (const kind of ['cloud_list_failed', 'account_list_failed']) {
    expect(lireLeNuage(listeDuCompte([rangee('aaaaaa', 'busy')], [{ kind, text: '…' }]))?.estComplete).toBe(false)
  }
  const { ref: _sans, ...anonyme } = rangee('dddddd', 'busy')
  expect(lireLeNuage(listeDuCompte([rangee('aaaaaa', 'busy'), anonyme]))).toMatchObject({ estComplete: false, sessions: [{ ref: 'aaaaaa' }] })
  // Une seconde page qu'on ne lit pas.
  expect(lireLeNuage({ listing: '…', sections: [{ kind: 'sessions', total: 90, rows: [rangee('aaaaaa', 'busy')] }] })?.estComplete).toBe(false)
  for (const illisible of [undefined, null, 'du texte', {}, { listing: '…', sections: 'x' }]) expect(lireLeNuage(illisible)).toBeUndefined()
})

test('les états reçus, dans les mots de la page ; un mot inconnu compte comme du travail', () => {
  const cas = { busy: 'working', idle: 'idle', IDLE: 'idle', 'waiting on a human': 'needs_input', 'needs input': 'needs_input', 'requires action': 'needs_input', compacting: 'working', offline: undefined, '': undefined }
  for (const [statut, etat] of Object.entries(cas)) expect([statut, etatDuNuage(statut)]).toEqual([statut, etat])
})

test('au travail, puis en attente, puis finie : chaque état garde sa date, et la fin reste à lire', () => {
  let un = suivre(undefined, [rangee('aaaaaa', 'busy'), rangee('bbbbbb', 'idle')], 1000)
  // Déjà au repos quand on la découvre : seulement comptée.
  expect(montrees(un, 1000)).toEqual({ auRepos: 1, lignes: [{ id: 'nuage_aaaaaa', etat: 'working', depuis: 1000, vivante: true, creee: 1000 }] })
  un = suivre(un, [rangee('aaaaaa', 'busy'), rangee('bbbbbb', 'busy')], 2000)
  expect(montrees(un, 2000).lignes).toMatchObject([{ id: 'nuage_aaaaaa', depuis: 1000 }, { id: 'nuage_bbbbbb', etat: 'working', depuis: 2000, creee: 1000 }])
  un = suivre(un, [rangee('aaaaaa', 'waiting on a human')], 3000)
  // Absente d'une liste entière : elle est partie, sans attendre.
  expect(montrees(un, 3000)).toMatchObject({ auRepos: 0, lignes: [{ id: 'nuage_aaaaaa', etat: 'needs_input', depuis: 3000, creee: 1000 }] })
  un = suivre(un, [rangee('aaaaaa', 'idle')], 4000)
  un = suivre(un, [rangee('aaaaaa', 'idle')], 5000)
  expect(montrees(un, 5000).lignes).toMatchObject([{ etat: 'unread', depuis: 4000 }])
  // Personne ne l'a ouverte ici : elle ne reste pas à lire pour toujours.
  un = suivre(un, [rangee('aaaaaa', 'idle')], 4000 + JOUR + 1)
  expect(montrees(un, 4000 + JOUR + 1)).toEqual({ auRepos: 1, lignes: [] })
  un = suivre(un, [rangee('aaaaaa', 'offline')], 4000 + JOUR + 2)
  expect(montrees(un, 4000 + JOUR + 2)).toEqual({ auRepos: 0, lignes: [] })
})

test('finie, elle n’est plus à lire une fois affichée dans l’application, ou si elle l’était déjà', () => {
  const vues = (le: number) => ({ lus: {}, vues: { aaaaaa: { session: SESSION, le } } })
  const finie = (journal: Journal) => montrees(suivre(suivre(undefined, [rangee('aaaaaa', 'busy')], 1000), [rangee('aaaaaa', 'idle')], 5000, { journal }), 5000)
  expect(finie(vues(4000)).lignes.length).toBe(1)
  expect(finie(vues(5000))).toEqual({ auRepos: 1, lignes: [] })
  expect(finie({ ...vues(2000), affichee: SESSION })).toEqual({ auRepos: 1, lignes: [] })
  expect(finie({ ...vues(2000), affichee: 'local_x' }).lignes.length).toBe(1)
  // Et plus tard, quand on finit par l'ouvrir.
  let un = suivre(suivre(undefined, [rangee('aaaaaa', 'busy')], 1000), [rangee('aaaaaa', 'idle')], 5000)
  un = suivre(un, [rangee('aaaaaa', 'idle')], 9000, { journal: vues(8000) })
  expect(montrees(un, 9000)).toEqual({ auRepos: 1, lignes: [] })
})

test('au repos, une ligne ne reste que si le PC sait qu’elle a été lue : sa fiche ne la garde pas à lire', () => {
  const vue = (le: number, plus: Partial<Journal> = {}): Journal => ({ lus: {}, vues: { aaaaaa: { session: SESSION, le } }, ...plus })
  const [occupee, posee] = [[rangee('aaaaaa', 'busy')], [rangee('aaaaaa', 'idle')]]
  // Vue au travail, puis affichée : lue.
  const lue = suivre(suivre(undefined, occupee, 1000), posee, 5000, { journal: vue(5000) })
  expect(lignes(lue, 5000, vue(5000))).toEqual({
    auRepos: 1,
    lignes: [{ id: 'nuage_aaaaaa', etat: 'idle', depuis: 5000, vivante: true, creee: 1000, session: SESSION }],
  })
  // Jamais affichée, mais finie depuis plus d'un jour : elle n'est plus à lire non plus.
  const laissee = suivre(suivre(suivre(undefined, occupee, 1000), posee, 5000), posee, 5001 + JOUR)
  expect(lignes(laissee, 5001 + JOUR).lignes).toMatchObject([{ etat: 'idle' }])
  // Découverte au repos : elle a pu finir pendant que le PC était éteint. Seule sa fiche le dit, et elle le dit encore.
  const trouvee = suivre(undefined, posee, 1000)
  expect(lignes(trouvee, 1000)).toEqual({ auRepos: 1, lignes: [] })
  expect(lignes(trouvee, 1000, vue(500))).toEqual({ auRepos: 1, lignes: [] })
  // Affichée depuis, ou affichée en ce moment : lue, elle aussi.
  expect(lignes(trouvee, 3000, vue(2000)).lignes).toMatchObject([{ etat: 'idle' }])
  expect(lignes(trouvee, 3000, vue(500, { affichee: SESSION })).lignes).toMatchObject([{ etat: 'idle' }])
  // Après huit jours, sa fiche n'existe plus : la ligne n'a plus de raison d'être.
  const vieille = suivre(lue, posee, 5000 + 8 * JOUR)
  expect(lignes(vieille, 5000 + 8 * JOUR)).toEqual({ auRepos: 1, lignes: [] })
})

test('une liste incomplète ne prouve aucune absence, dix minutes au plus', () => {
  const panne = [{ kind: 'cloud_list_failed', text: '…' }]
  const un = suivre(undefined, [rangee('aaaaaa', 'busy'), rangee('bbbbbb', 'busy')], 1000)
  const deux = suivre(un, [rangee('aaaaaa', 'busy')], 2000, { notes: panne })
  expect(montrees(deux, 2000).lignes.map(une => une.id).sort()).toEqual(['nuage_aaaaaa', 'nuage_bbbbbb'])
  // Plus une seule session cloud alors qu'on en connaissait : la liste du compte n'était pas là, elles non plus.
  const trois = suivre(deux, [], 3000)
  expect(montrees(trois, 3000).lignes.length).toBe(2)
  // Dix minutes après avoir été vues pour la dernière fois, elles partent l'une après l'autre, même si plus rien n'arrive.
  expect(montrees(trois, 1000 + 10 * MINUTE).lignes.map(une => une.id)).toEqual(['nuage_aaaaaa'])
  expect(montrees(trois, 2000 + 10 * MINUTE)).toEqual({ auRepos: 0, lignes: [] })
  expect(Object.keys(suivre(trois, [], 2000 + 10 * MINUTE).sessions)).toEqual([])
})

test('le repère d’une session se calcule de son identifiant, comme le fait l’application', async () => {
  // Relevé dans le moteur, puis retrouvé sur 23 sessions de 40.
  expect(await repereDe('session_ABC')).toBe('b689d8')
})

const deux = (n: number) => String(n).padStart(2, '0')
/** Une ligne du journal de l'application, à l'heure de la machine. */
const affichage = (le: number, session: string) => {
  const d = new Date(le)

  return `${d.getFullYear()}-${deux(d.getMonth() + 1)}-${deux(d.getDate())} ${deux(d.getHours())}:${deux(d.getMinutes())}:${deux(d.getSeconds())} [info] [CCD] LocalSessions.setFocusedSession: sessionId=${session}\n`
}

test('le journal de l’application : ce qui s’affiche, et quand ; une ligne coupée attend la suite', () => {
  const bruit = '2026-12-23 03:16:43 [info] [CCD] Remote control enabled: https://claude.ai/code/session_01Autre\n'
  const [un, deux, trois] = [1_000_000, 1_060_000, 1_120_000]
  const lu = affichage(un, SESSION) + bruit + affichage(deux, 'null') + affichage(deux, 'local_00000000-0000-4000-8000-00000000000a') + affichage(trois, SESSION).slice(0, -8)
  expect(lireLesAffichages(lu)).toEqual([
    { session: SESSION, le: un },
    { le: deux },
    { session: 'local_00000000-0000-4000-8000-00000000000a', le: deux },
  ])
  expect(lireLesAffichages(affichage(un, SESSION).replace('\n', '\r\n'))).toEqual([{ session: SESSION, le: un }])
})

test('la page reçoit le compte et l’heure de la liste ; dans le doute, rien du cloud', () => {
  const de = { groupes: [], cachees: { groupes: [], conversations: [], noms: [] }, retenues: new Set<string>(), maintenant: 9000 }
  const nuage = { luLe: 8000, auRepos: 3, lignes: [{ id: 'nuage_aaaaaa', etat: 'working' as const, depuis: 1, vivante: true, creee: 1 }] }
  expect(composerEtat([], { ...de, nuage })).toMatchObject({ auRepos: 0, nuage: { luLe: 8000, auRepos: 3 }, sessions: [{ id: 'nuage_aaaaaa' }] })
  // La même liste relue une minute plus tard : rien à réécrire.
  const [lue, relue, autre] = [nuage, { ...nuage, luLe: 8999 }, { ...nuage, auRepos: 4 }].map(une => composerEtat([], { ...de, nuage: une }))
  expect([memeEtat(lue, relue!), memeEtat(lue, autre!)]).toEqual([true, false])
  const doute = composerEtat([], { ...de, nuage, enDoute: true })
  expect(doute.sessions).toEqual([])
  expect('nuage' in doute).toBe(false)
  expect('nuage' in composerEtat([], de)).toBe(false)
})

/* ----- Dans la session qui veille ----- */
type LeMonde = ReturnType<typeof monde>
const etatDe = (un: LeMonde) => un.doc('app/etat') as unknown as EtatApplication
const duNuage = (un: LeMonde) => etatDe(un).sessions.filter(une => une.id.startsWith('nuage_'))
const JOURNAUX = '/Local/Claude/logs'
const windows = (fichiers: Record<string, string | undefined>, plus: Monde = {}): Monde => ({ plateforme: 'windows', env: { LOCALAPPDATA: 'D:\\Local' }, fichiers, ...plus })

test('une session cloud au travail entre dans la page ; celles au repos sont comptées, une fois par minute', REGLE, async ($, on) => {
  let statut = 'busy'
  const un = monde(on, { nuage: () => listeDuCompte([rangee('aaaaaa', statut), rangee('bbbbbb', 'idle'), rangee('cccccc', 'idle')]) })
  await demarrer($)
  await avancer(un.temps, 20_000)
  expect(duNuage(un)).toMatchObject([{ id: 'nuage_aaaaaa', etat: 'working', vivante: true }])
  expect(Object.keys(duNuage(un)[0]!).sort()).toEqual(['creee', 'depuis', 'etat', 'id', 'vivante'])
  expect(etatDe(un).nuage?.auRepos).toBe(2)
  // Celles du PC sont toujours là, et comptées à part.
  expect(etatDe(un).sessions.some(une => une.id === 'local_moi')).toBe(true)
  expect(etatDe(un).auRepos).toBe(0)
  expect(un.listes()).toBe(1)
  const avant = un.fois('app/etat')
  await avancer(un.temps, 120_000)
  expect(un.listes()).toBe(3)
  // La même liste relue : rien d'autre ne s'écrit que le battement d'une minute.
  expect(un.fois('app/etat') - avant).toBe(2)
  statut = 'idle'
  await avancer(un.temps, 75_000)
  expect(duNuage(un)).toMatchObject([{ etat: 'unread' }])
})

test('la liste du compte ne répond jamais : le reste de la page vit, et le veilleur garde sa place', REGLE, async ($, on) => {
  const un = monde(on, { nuage: () => new Promise(() => undefined) })
  await demarrer($)
  await avancer(un.temps, 60_000)
  const { vuLe } = etatDe(un)
  await avancer(un.temps, 65_000)
  expect(etatDe(un).vuLe).toBeGreaterThan(vuLe)
  expect((un.memoire.lire('veille:bail') as { jusqua: number }).jusqua).toBeGreaterThan(DEPART + 125_000)
  expect('nuage' in etatDe(un)).toBe(false)
})

test('seule la session qui veille demande la liste, jamais une session cloud', REGLE, async ($, on) => {
  const un = monde(on, { nuage: () => listeDuCompte([rangee('aaaaaa', 'busy')]), memoire: { 'veille:bail': bailDe('local_b', DEPART + 600_000) } })
  await demarrer($)
  await avancer(un.temps, 90_000)
  expect(un.listes()).toBe(0)
})

test('dans le cloud, la liste du compte n’est pas demandée', PATIENCE, async ($, on) => {
  const un = monde(on, { estCloud: true, nuage: () => listeDuCompte([rangee('aaaaaa', 'busy')]) })
  await demarrer($)
  await avancer(un.temps, 90_000)
  expect(un.listes()).toBe(0)
})

test('le veilleur change : les dates suivent, et ce qui restait à lire le reste', REGLE, async ($, on) => {
  const [debut, fin] = [DEPART - 3_600_000, DEPART - 1_800_000]
  const sessions = { aaaaaa: { etat: 'working', depuis: debut, creee: debut, vueLe: DEPART - 60_000 }, bbbbbb: { etat: 'unread', depuis: fin, creee: debut, vueLe: DEPART - 60_000 } }
  let repond = false
  const un = monde(on, {
    nuage: () => (repond ? listeDuCompte([rangee('aaaaaa', 'busy'), rangee('bbbbbb', 'idle')]) : new Promise(() => undefined)),
    memoire: { 'veille:nuage': { luLe: DEPART - 60_000, mots: ['busy'], sessions } },
  })
  const suite = [['nuage_aaaaaa', 'working', debut], ['nuage_bbbbbb', 'unread', fin]]
  await demarrer($)
  await avancer(un.temps, 6000)
  // Avant même sa première liste : la page ne se vide pas le temps du relais.
  expect(un.fois('app/etat')).toBe(1)
  expect(duNuage(un).map(une => [une.id, une.etat, une.depuis])).toEqual(suite)
  repond = true
  await avancer(un.temps, 80_000)
  expect(duNuage(un).map(une => [une.id, une.etat, une.depuis])).toEqual(suite)
  expect((un.memoire.lire('veille:nuage') as Nuage).luLe).toBeGreaterThan(DEPART)
})

test('une session d’avant les sessions cloud veille encore : celle-ci prend sa place aussitôt', REGLE, async ($, on) => {
  const un = monde(on, { nuage: () => listeDuCompte([rangee('aaaaaa', 'busy')]), memoire: { 'veille:bail': { par: 'local_b', jusqua: DEPART + 600_000 } } })
  await demarrer($)
  await avancer(un.temps, 20_000)
  expect(duNuage(un).length).toBe(1)
})

test('le journal de l’application donne l’identifiant et dit qu’elle a été lue', REGLE, async ($, on) => {
  const repere = await repereDe(SESSION)
  let statut = 'busy'
  const fichiers: Record<string, string> = { [`${JOURNAUX}/main.log`]: affichage(DEPART - 9000, SESSION) + affichage(DEPART - 5000, 'local_autre') }
  const un = monde(on, windows(fichiers, { nuage: () => listeDuCompte([rangee(repere, statut), rangee('bbbbbb', 'busy')]) }))
  await demarrer($)
  await avancer(un.temps, 20_000)
  expect(duNuage(un).map(une => une.session)).toEqual([SESSION, undefined])
  statut = 'idle'
  await avancer(un.temps, 75_000)
  expect(duNuage(un).find(une => une.id === `nuage_${repere}`)?.etat).toBe('unread')
  fichiers[`${JOURNAUX}/main.log`] += affichage(DEPART + 100_000, 'null') + affichage(DEPART + 100_000, SESSION)
  await avancer(un.temps, 75_000)
  expect(duNuage(un).map(une => [une.id, une.etat]).sort()).toEqual([[`nuage_${repere}`, 'idle'], ['nuage_bbbbbb', 'working']].sort())
  expect(etatDe(un).nuage?.auRepos).toBe(1)
})

test('le journal se lit une fois : ensuite ses dernières lignes, même quand il change de nom', REGLE, async ($, on) => {
  const [ancien, courant] = [`${JOURNAUX}/main1.log`, `${JOURNAUX}/main.log`]
  const autre = 'session_01ZzCdEfGhJkMnPqRsTuVwXy'
  const bourrage = (n: number) => '2026-12-23 03:16:43 [info] rien à voir, même avec un é\n'.repeat(n)
  const fichiers: Record<string, string | undefined> = {
    [ancien]: affichage(DEPART - 90_000, 'null') + bourrage(900),
    // Plus de quatre mégaoctets : le moteur refuse de les rendre d'un coup.
    [courant]: affichage(DEPART - 50_000, 'local_autre') + bourrage(80_000) + affichage(DEPART - 9000, SESSION) + bourrage(3),
  }
  const refs = [await repereDe(SESSION), await repereDe(autre)]
  const un = monde(on, windows(fichiers, { nuage: () => listeDuCompte(refs.map(ref => rangee(ref, 'busy'))) }))
  await demarrer($)
  await avancer(un.temps, 20_000)
  expect(duNuage(un).map(une => une.session)).toEqual([SESSION, undefined])
  expect(Math.max(...un.octets)).toBeLessThanOrEqual(4 * 1024 * 1024)
  un.octets.length = 0
  await avancer(un.temps, 60_000)
  expect(un.listes()).toBe(2)
  // Rien de neuf : on ne relit que de quoi reconnaître les deux fichiers.
  expect(un.octets.reduce((a, b) => a + b, 0)).toBeLessThan(2000)
  // L'application écrit encore, puis renomme : `main` devient `main1`, qui devient `main2`.
  fichiers[`${JOURNAUX}/main2.log`] = fichiers[ancien]
  fichiers[ancien] = `${fichiers[courant]}${affichage(DEPART + 70_000, autre)}`
  fichiers[courant] = affichage(DEPART + 75_000, 'local_autre')
  un.octets.length = 0
  await avancer(un.temps, 75_000)
  expect(duNuage(un).map(une => une.session)).toEqual([SESSION, autre])
  expect(un.octets.reduce((a, b) => a + b, 0)).toBeLessThan(4000)
  // Un fichier absent le temps d'être renommé, puis revenu : ni lui ni les suivants ne se relisent depuis le début.
  const renomme = fichiers[ancien]
  fichiers[ancien] = undefined
  await avancer(un.temps, 60_000)
  fichiers[ancien] = renomme
  un.octets.length = 0
  await avancer(un.temps, 60_000)
  expect(un.octets.reduce((a, b) => a + b, 0)).toBeLessThan(2000)
})

test('le journal : la place lue dans les vingt fichiers les plus récents, pas davantage', REGLE, async ($, on) => {
  const vieux = Array.from({ length: 30 }, (_, n) => [`1960-01-${deux(n + 1)} 00:00:00`, 10])
  const un = monde(on, windows({ [`${JOURNAUX}/main.log`]: affichage(DEPART, SESSION) }, {
    nuage: () => listeDuCompte([rangee('aaaaaa', 'busy')]),
    memoire: { 'veille:journal': { lus: Object.fromEntries(vieux), vues: {} } },
  }))
  await demarrer($)
  await avancer(un.temps, 20_000)
  const tetes = Object.keys((un.memoire.lire('veille:journal') as Journal).lus).sort()
  expect([tetes.length, tetes[0], tetes.at(-1)]).toEqual([20, '1960-01-12 00:00:00', affichage(DEPART, SESSION).slice(0, 19)])
})

test('le journal : les cinq cents sessions affichées en dernier, pas davantage', REGLE, async ($, on) => {
  const nom = (n: number) => `session_01${String(n).padStart(22, 'A')}`
  const lignesLues = Array.from({ length: 501 }, (_, n) => affichage(DEPART - 9_000_000 + n * 1000, nom(n))).join('')
  const un = monde(on, windows({ [`${JOURNAUX}/main.log`]: lignesLues }, { nuage: () => listeDuCompte([rangee('aaaaaa', 'busy')]) }))
  await demarrer($)
  await avancer(un.temps, 20_000)
  const gardees = Object.values((un.memoire.lire('veille:journal') as Journal).vues).map(une => une.session)
  expect(gardees.length).toBe(500)
  expect([gardees.includes(nom(0)), gardees.includes(nom(1)), gardees.includes(nom(500))]).toEqual([false, true, true])
})

test('le journal s’écrit pendant qu’on le lit : une ligne coupée se retrouve entière à la lecture suivante', REGLE, async ($, on) => {
  const [chemin, entiere] = [`${JOURNAUX}/main.log`, affichage(DEPART - 9000, SESSION)]
  const fichiers: Record<string, string> = { [chemin]: affichage(DEPART - 50_000, 'local_autre') + entiere.slice(0, -20) }
  const repere = await repereDe(SESSION)
  const un = monde(on, windows(fichiers, { nuage: () => listeDuCompte([rangee(repere, 'busy')]) }))
  await demarrer($)
  await avancer(un.temps, 20_000)
  expect(duNuage(un).map(une => une.session)).toEqual([undefined])
  fichiers[chemin] += entiere.slice(-20)
  await avancer(un.temps, 75_000)
  expect(duNuage(un).map(une => une.session)).toEqual([SESSION])
})

test('ce qui est affiché en ce moment se lit dans le fichier le plus récent, pas dans le dernier lu', REGLE, async ($, on) => {
  const repere = await repereDe(SESSION)
  let statut = 'busy'
  const fichiers = {
    [`${JOURNAUX}/main1.log`]: affichage(DEPART - 90_000, 'local_autre'),
    [`${JOURNAUX}/main.log`]: affichage(DEPART - 9000, SESSION),
  }
  const un = monde(on, windows(fichiers, { nuage: () => listeDuCompte([rangee(repere, statut)]) }))
  await demarrer($)
  await avancer(un.temps, 20_000)
  statut = 'idle'
  await avancer(un.temps, 75_000)
  // Elle est à l'écran quand elle finit : elle n'est pas à lire.
  expect(duNuage(un).map(une => une.etat)).toEqual(['idle'])
})

test('l’application n’affiche plus aucune conversation : celle qui finit ensuite est à lire', REGLE, async ($, on) => {
  const repere = await repereDe(SESSION)
  let statut = 'busy'
  const fichiers = { [`${JOURNAUX}/main.log`]: affichage(DEPART - 9000, SESSION) + affichage(DEPART - 5000, 'null') }
  const un = monde(on, windows(fichiers, { nuage: () => listeDuCompte([rangee(repere, statut)]) }))
  await demarrer($)
  await avancer(un.temps, 20_000)
  statut = 'idle'
  await avancer(un.temps, 75_000)
  expect(duNuage(un).map(une => une.etat)).toEqual(['unread'])
})

test('sans journal, ou s’il est illisible, les sessions cloud se voient quand même', REGLE, async ($, on) => {
  const un = monde(on, windows({}, { nuage: () => listeDuCompte([rangee('aaaaaa', 'busy')]) }))
  await demarrer($)
  await avancer(un.temps, 20_000)
  expect(duNuage(un)).toMatchObject([{ id: 'nuage_aaaaaa' }])
  expect(duNuage(un)[0]!.session).toBeUndefined()
})
