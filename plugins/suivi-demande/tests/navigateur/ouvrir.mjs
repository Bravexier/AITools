// « Ouvrir la conversation », le double clic, « Retirer du suivi » et « Tout retirer », dans un vrai navigateur, selon sa fenêtre : node --test plugins/suivi-demande/tests/navigateur/ouvrir.mjs
// Il faut Node 22, Edge ou Chrome (ou son chemin dans NAVIGATEUR). Quelques secondes, sans réseau.
import assert from 'node:assert/strict'
import { readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { test } from 'node:test'
import { lancer, PROGRAMME } from './navigateur.mjs'

const id = n => 'local_0a1b2c3d-1111-4222-8333-44445555666' + n, LISTE = 'https://claude.ai/code'
// La Carte met le plus grand groupe à gauche. « Peindre » est donc à droite, là où sort le volet.
const SESSIONS = [['Peindre', 'Atelier', 'unread'], ['Sculpter', 'Atelier', 'working'], ['Planter', 'Jardin', 'needs_input'], ['Arroser', 'Jardin', 'working'], ['Semer', 'Jardin', 'working']]
  .map(([titre, groupe, etat], n) => ({ id: id(n), titre, groupe, etat, depuis: Date.now() - 6e4, creee: Date.now() - 6e5 + n, vivante: true }))
/** Deux sessions cloud : le PC n'a l'identifiant que de la première. */
const SESSION = 'session_01AbCdEfGhJkMnPqRsTuVwXy'
const CLOUD = [['aaaaaa', 'working', { session: SESSION }], ['bbbbbb', 'needs_input']].map(([repere, etat, plus], n) => ({ id: 'nuage_' + repere, etat, depuis: Date.now() - 6e4, creee: Date.now() - 6e5 + n, vivante: true, ...plus }))
/** « Sculpter » a une équipe : un agent au travail, un autre qui a fini. */
const EQUIPE = { forme: 2, source: 'app', principal: { estActif: true, debutTour: Date.now() - 6e4 }, anciens: 0, majLe: Date.now(),
  agents: [{ id: 'a', type: 'tailleur', description: 'Dégrossir', statut: 'running', debut: Date.now() - 5e4 }, { id: 'b', type: 'ponceur', description: 'Poncer', statut: 'completed', debut: Date.now() - 5e4, fin: Date.now() - 4e4 }] }
/** À poser avant les scripts de la page : une base en mémoire, avec ces tâches. `ecrits` garde ce que la page demande, `repondre` et `changer` jouent le PC, `panne` fait refuser une écriture. */
const aidesDe = (sessions, plus, ouvrir, fiches) => `{
  const etat = { forme: 2, vuLe: Date.now(), ouvre: true, groupes: ['Atelier', 'Jardin'], auRepos: 0, sessions: ${JSON.stringify(sessions)}, ...${JSON.stringify(plus)} };
  const docs = { 'app/etat': etat, 'app/ouvrir': ${JSON.stringify(ouvrir)} }, abonnes = {}, ecrits = [];
  const dire = chemin => abonnes[chemin]?.({ exists: !!docs[chemin], data: () => structuredClone(docs[chemin]) });
  const noter = (chemin, quoi) => async champs => {
    await 0; if (aide.panne?.(quoi)) throw new Error('panne d’essai'); if (quoi === 'update' && !docs[chemin]) throw new Error('ce document n’existe pas');
    docs[chemin] = structuredClone(quoi === 'update' ? { ...docs[chemin], ...champs } : champs); ecrits.push({ chemin, ...champs }); setTimeout(dire, 0, chemin);
  };
  // La page écoute \`app/ouvrir\` en dernier, et sa réponse traîne : rien de ce qui est retiré ne doit paraître avant elle.
  const db = { doc: chemin => ({ update: noter(chemin, 'update'), set: noter(chemin, 'set'), onSnapshot(f) { abonnes[chemin] = f; setTimeout(dire, chemin === 'app/ouvrir' ? 300 : 0, chemin); } }),
    collection: () => ({ onSnapshot(f) { setTimeout(f, 0, { docs: Object.entries(${JSON.stringify(fiches)}).map(([id, f]) => ({ id, data: () => f })) }); } }) };
  window.claude = { use: async nom => nom === 'db' ? db : null };
  const parues = new Set(); new MutationObserver(() => document.querySelectorAll('.noeud').forEach(n => parues.add(n.textContent))).observe(document, { childList: true, subtree: true });
  window.aide = { ecrits, docs, parues, repondre(numero) { etat.ouverte = numero; dire('app/etat'); },
    changer(id, plus) { Object.assign(etat.sessions.find(l => l.id === id), plus); dire('app/etat'); return new Promise(ok => setTimeout(ok, 200)); },
    async attendre(vrai) { for (let i = 0; i < 100 && !vrai(); i++) await new Promise(ok => setTimeout(ok, 50)); return vrai(); },
    volet() { const b = document.querySelector('#detail .ouvrir'), n = [...document.querySelectorAll('#detail .sortie .note, #detail .demande .note')].filter(x => !x.previousElementSibling?.matches('.retirer')); return { bouton: b.textContent, lien: b.getAttribute('href'), note: n.map(x => x.textContent).join(' '), liens: n.flatMap(x => [...x.querySelectorAll('a')]).map(a => a.href) }; } };
}`

const CONDITIONS = { skip: !PROGRAMME && 'ni Edge ni Chrome ici : donner son chemin dans NAVIGATEUR', timeout: 120_000 }
const essai = (titre, { aPart, sessions = SESSIONS, fiches = { [id(1)]: EQUIPE }, app = {}, ouvrir = null, attendues = sessions.length, ...taille }, corps) => test(titre, CONDITIONS, async () => {
  const navigateur = await lancer({ aPart })
  try {
    const p = await navigateur.ouvrir({ aides: aidesDe(sessions, app, ouvrir, fiches), demande: '', vue: '#carte', ...taille })
    assert.ok(await p.faire(async n => { while (!window.aide) await new Promise(ok => setTimeout(ok, 50)); return aide.attendre(() => typeof TACHES !== 'undefined' && TACHES.length === n) }, attendues), 'les tâches ne se sont pas affichées')
    await corps(p, () => p.faire(() => aide.volet()))
    assert.deepEqual(p.erreurs, [], 'une erreur a échappé à la page')
  } finally { await navigateur.fermer() }
})

// Le dossier qui restait n'existe que les premières secondes, et porte le numéro du navigateur : c'est pendant ce temps-là qu'un essai ferme.
// Un vieux reste peut porter le même numéro, que l'ordinateur réutilise : seul ce qui est apparu depuis compte.
test('le navigateur des essais ne laisse rien dans le dossier temporaire', CONDITIONS, async () => {
  const avant = new Set(readdirSync(tmpdir())), navigateur = await lancer(), restes = () => readdirSync(tmpdir()).filter(n => n.startsWith(`scoped_dir${navigateur.numero}_`) && !avant.has(n))
  for (const fin = Date.now() + 2000; Date.now() < fin && !restes().length;) await new Promise(ok => setTimeout(ok, 50))
  await navigateur.fermer(); assert.deepEqual(restes(), [])
})

essai('fenêtre à part : un clic demande la conversation au PC, qui l’ouvre dans l’application', { aPart: true }, async (p, volet) => {
  await p.faire(() => choisir(TACHES[0].id))
  assert.deepEqual(await volet(), { bouton: 'Ouvrir la conversation', lien: null, note: 'Elle s’ouvre dans l’application Claude.', liens: [] })
  assert.deepEqual(await p.faire(() => aide.ecrits.map(e => [e.chemin, 'id' in e])), [['app/ouvrir', false]], 'la page se signale : le PC lit alors chaque seconde')
  await p.faire(() => document.querySelector('#detail .ouvrir').click())
  assert.equal((await volet()).bouton, 'Ouverture…')
  const clic = await p.faire(async () => { await aide.attendre(() => aide.ecrits.length > 1); return aide.ecrits.at(-1) })
  assert.deepEqual([clic.chemin, clic.id, typeof clic.le, typeof clic.numero], ['app/ouvrir', id(0), 'number', 'string'])
  assert.ok(await p.faire(numero => { aide.repondre(numero); return aide.attendre(() => aide.volet().bouton === 'Ouvrir la conversation') }, clic.numero), 'la réponse du PC ne referme pas l’attente')
  assert.equal((await volet()).note, 'Elle s’ouvre dans l’application Claude.')
  // Le PC n'a pas répondu : le repli mène à la liste, avec le titre à choisir.
  await p.faire(() => { demandee = { id: TACHES[0].id, numero: 'x', estManquee: true }; dessinerDetail() })
  assert.deepEqual(await volet(), { bouton: 'Ouvrir la conversation', lien: null, note: 'Rien ne s’est ouvert ? Ouvre Claude Code, puis choisis «\u00a0Peindre\u00a0».', liens: [LISTE] })
})

essai('onglet ordinaire : un lien mène à la liste, et rien n’est demandé au PC', {}, async (p, volet) => {
  await p.faire(() => choisir(TACHES[0].id))
  const { bouton, lien, note } = await volet()
  assert.deepEqual([bouton, lien], ['Ouvrir Claude Code', LISTE])
  assert.match(note, /Choisis ensuite «\u00a0Peindre\u00a0»/)
  assert.deepEqual(await p.faire(() => aide.ecrits), [])
})

/* ----- Le double clic ----- */
/** Le milieu de ce que désigne `ou`, avec ce texte dedans. */
const milieu = (p, ou, texte = '') => p.faire((ou, texte) => { const r = [...document.querySelectorAll(ou)].find(n => n.textContent.includes(texte)).getBoundingClientRect(); return [(r.left + r.right) / 2, (r.top + r.bottom) / 2] }, ou, texte)
/** Un clic de souris. C'est le système qui compte ceux qui se suivent : `rang` vaut 2 pour le second d'un double clic. */
const cliquer = async (p, [x, y], rang = 1) => { for (const type of ['mousePressed', 'mouseReleased']) await p.dire('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: rang }) }
const demandees = p => p.faire(() => aide.ecrits.filter(e => e.id).map(e => e.id))

essai('double clic sur une tuile : sa conversation s’ouvre, même si le volet l’a couverte entre les deux', { aPart: true, largeur: 1440, hauteur: 900 }, async (p, volet) => {
  const [x, y] = await milieu(p, '.noeud', 'Peindre'), point = [x + 100, y]
  await cliquer(p, point)
  assert.deepEqual([await demandees(p), await p.faire(() => page.choisie)], [[], id(0)], 'un seul clic n’ouvre que le détail')
  assert.ok(await p.faire((x, y) => !!document.elementFromPoint(x, y).closest('#detail'), ...point), 'le volet ne couvre plus la tuile : cet essai ne prouve plus rien')
  await cliquer(p, point, 2)
  assert.deepEqual([await demandees(p), (await volet()).bouton], [[id(0)], 'Ouverture…'])
  // Le bouton est souvent plus bas que l'écran : la tuile et le haut du volet le disent aussi, jusqu'à la réponse du PC.
  const dits = () => p.faire(() => [[...document.querySelectorAll('.noeud')].find(n => n.textContent.includes('Peindre')).querySelector('.el').textContent, document.querySelector('#detail .etat').textContent].map(x => x.split(' ')[0]))
  assert.deepEqual(await dits(), ['Ouverture…', 'Ouverture…'])
  assert.ok(await p.faire(() => { aide.repondre(aide.ecrits.at(-1).numero); return aide.attendre(() => !demandee) }), 'la réponse du PC ne referme pas l’attente')
  assert.deepEqual(await dits(), ['Finie,', 'Finie'])
})

essai('le second clic revient à la tuile du premier, où qu’il tombe, et ne demande sa conversation qu’une fois', { aPart: true, calme: true, largeur: 1440, hauteur: 900 }, async p => {
  for (const [tuile, ailleurs] of [[['.ask', 'Peindre'], ['.noeud', 'Sculpter']], [['.noeud', 'Peindre'], ['#detail .fermer']], [['.noeud', 'Peindre'], ['#detail .note']], [['.noeud', 'Peindre'], ['#detail .retirer']]]) {
    await p.faire(() => { aide.ecrits.length = 0; demandee = null; choisir(null) })
    await cliquer(p, await milieu(p, ...tuile))
    const point = await milieu(p, ...ailleurs)
    await cliquer(p, point, 2); await cliquer(p, point, 3)
    assert.deepEqual([await demandees(p), await p.faire(() => [page.choisie, getSelection().toString()])], [[id(0)], [id(0), '']], `de ${tuile} à ${ailleurs}`)
  }
  const tuile = await milieu(p, '.noeud', 'Peindre')
  await cliquer(p, tuile); await cliquer(p, tuile, 2)
  assert.deepEqual(await demandees(p), [id(0)], 'elle est déjà en train de s’ouvrir')
})

essai('double clic sur un agent : la conversation de sa tâche s’ouvre, depuis la Carte comme depuis le volet', { aPart: true, largeur: 1440, hauteur: 900 }, async p => {
  const oublier = () => p.faire(() => { aide.ecrits.length = 0; demandee = null })
  for (const qui of ['tailleur', 'ponceur']) {
    await p.faire(() => choisir(null)); await p.faire(() => new Promise(ok => setTimeout(ok, 400))); await oublier()   // la Carte est revenue à sa place
    const agent = await milieu(p, '.monde .equipe li', qui)
    await cliquer(p, agent)
    assert.deepEqual([await demandees(p), await p.faire(() => page.choisie)], [[], id(1)], `${qui} : un seul clic n’ouvre que le détail`)
    assert.ok(await p.faire((x, y) => !!document.elementFromPoint(x, y).closest('#detail'), ...agent), 'le volet ne couvre plus l’équipe : cet essai ne prouve plus rien')
    await cliquer(p, agent, 2)
    assert.deepEqual(await demandees(p), [id(1)], qui)
  }
  await p.faire(() => { vues.carte.choix = () => { throw new Error('un clic dans le volet a fait bouger la vue') } })
  for (const robot of [['#detail .buste'], ['#detail .bord > span', 'tailleur'], ['#detail .equipe li', 'ponceur']]) {
    await oublier()
    const dedans = await milieu(p, ...robot)
    await cliquer(p, dedans)
    assert.deepEqual([await demandees(p), await p.faire(() => page.choisie)], [[], id(1)], `${robot} : un seul clic n’y change rien`)
    await cliquer(p, dedans, 2)
    assert.deepEqual([await demandees(p), await p.faire(() => getSelection().toString())], [[id(1)], ''], robot[0])
  }
})

// Lue « dans une heure » : sur un ordinateur chargé, ces essais peuvent attendre leur tour plus de trois minutes.
const AVEC_CLOUD = { sessions: [SESSIONS[0], ...CLOUD], app: { auRepos: 14, nuage: { luLe: Date.now() + 36e5, auRepos: 33 } }, largeur: 1440, hauteur: 900 }
essai('session cloud : un double clic l’ouvre si le PC la connaît, sinon le volet mène à la liste', { aPart: true, ...AVEC_CLOUD }, async (p, volet) => {
  assert.equal(await p.faire(() => document.querySelector('#fraicheur').textContent), 'À jour, 14 conversations au repos, 33 dans le cloud')
  const connue = await milieu(p, '.noeud', 'Au travail')
  await cliquer(p, connue)
  assert.deepEqual([await demandees(p), (await volet()).bouton], [[], 'Ouvrir la conversation'], 'un seul clic n’ouvre que le détail')
  await cliquer(p, connue, 2)
  assert.deepEqual([await demandees(p), (await volet()).bouton], [['nuage_aaaaaa'], 'Ouverture…'])
  await p.faire(() => { demandee.estManquee = true; dessinerDetail() })
  assert.deepEqual([(await volet()).note, (await volet()).liens], ['Rien ne s’est ouvert ? Ouvre-la sur claude.ai.', [LISTE + '/' + SESSION]])

  await p.faire(() => { aide.ecrits.length = 0; choisir(null) })
  const inconnue = await milieu(p, '.noeud', 'T’attend')
  await cliquer(p, inconnue); await cliquer(p, inconnue, 2)
  const { bouton, lien, note } = await volet()
  assert.deepEqual([await demandees(p), bouton, lien], [[], 'Ouvrir Claude Code', LISTE])
  assert.match(note, /^Cette session est dans la liste\. Une fois ouverte dans l’application du PC/)
})

essai('session cloud, onglet ordinaire : un lien mène droit à elle, et rien n’est demandé au PC', AVEC_CLOUD, async (p, volet) => {
  await p.faire(() => choisir('nuage_aaaaaa'))
  assert.deepEqual(await volet(), { bouton: 'Ouvrir la conversation', lien: LISTE + '/' + SESSION, note: 'Elle s’ouvre sur claude.ai.', liens: [] })
  assert.deepEqual(await p.faire(() => aide.ecrits), [])
})

essai('rien ne s’est ouvert : le volet descend jusqu’à ce message, sauf s’il montre une autre tâche', { aPart: true, calme: true, largeur: 1440, hauteur: 300 }, async (p, volet) => {
  const enVue = () => p.faire(() => document.querySelector('#detail .ouvrir + .note').getBoundingClientRect().bottom <= innerHeight)
  await p.faire(() => { page.demander = () => new Promise((_, non) => { aide.echouer = () => { non(new Error('essai')); return aide.attendre(() => demandee.estManquee) } }) })
  const tuile = await milieu(p, '.noeud', 'Peindre'), demander = async () => { await cliquer(p, tuile); await cliquer(p, tuile, 2) }
  await demander()
  assert.equal(await p.faire(() => { choisir(TACHES[1].id); return aide.echouer().then(() => document.querySelector('#detail').scrollTop) }), 0, 'le volet d’une autre tâche a bougé')
  await p.faire(() => choisir(null)); await demander()
  assert.equal(await enVue(), false, 'le volet tient à l’écran : cet essai ne prouve plus rien')
  assert.ok(await p.faire(() => aide.echouer()))
  assert.deepEqual([(await volet()).note.slice(0, 24), await enVue()], ['Rien ne s’est ouvert ? O', true])
})

essai('double clic dans le volet : il choisit un mot, et rien ne s’ouvre', { aPart: true, calme: true }, async p => {
  await cliquer(p, await milieu(p, '.noeud', 'Peindre'))
  const mot = await p.faire(() => { const r = document.querySelector('#detail h2').getBoundingClientRect(); return [r.left + 20, r.top + 10] })
  await cliquer(p, mot); await cliquer(p, mot, 2)
  assert.deepEqual([await p.faire(() => getSelection().toString()), await demandees(p)], ['Peindre', []])
})

essai('onglet ordinaire : un double clic n’ouvre que le détail, même si le second tombe sur le lien vers la liste', { calme: true }, async (p, volet) => {
  await cliquer(p, await milieu(p, '.noeud', 'Peindre'))
  await p.faire(() => Object.assign(document.querySelector('#detail .ouvrir'), { href: '#suivi', target: '' }))   // suivi, il resterait dans l'essai
  await cliquer(p, await milieu(p, '#detail .ouvrir'), 2)
  assert.deepEqual([await p.faire(() => [location.hash, aide.ecrits]), (await volet()).bouton], [['#carte', []], 'Ouvrir Claude Code'])
})

/* ----- « Retirer du suivi » ----- */
const titres = p => p.faire(() => TACHES.map(t => t.titre))
const retraits = p => p.faire(() => aide.docs['app/ouvrir']?.retraits?.map(r => r.id) ?? [])
const choisir = (p, n) => p.faire(id => { choisir(id); return !!document.querySelector('#detail .retirer') }, id(n))
/** Juste après un clic sur une tuile, le bouton ne répond pas encore. */
const patienter = p => p.faire(() => new Promise(ok => setTimeout(ok, 600)))
const BUREAU = { aPart: true, largeur: 1440, hauteur: 900 }, SANS_PEINDRE = ['Planter', 'Arroser', 'Semer', 'Sculpter']

essai('retirer du suivi : un clic, sa tuile et le volet s’en vont, et le PC reçoit la demande', BUREAU, async p => {
  await cliquer(p, await milieu(p, '.noeud', 'Peindre'))
  assert.match(await p.faire(() => document.querySelector('#detail .retirer + .note').textContent), /^La conversation n’est pas touchée\./)
  await patienter(p); const avant = Date.now(); await cliquer(p, await milieu(p, '#detail .retirer'))
  const reste = () => p.faire(() => [document.querySelector('#detail').hidden, page.choisie, [...document.querySelectorAll('.noeud, .ask')].filter(n => n.textContent.includes('Peindre')).length])
  assert.deepEqual([(await titres(p)).sort(), await reste()], [SANS_PEINDRE.toSorted(), [true, null, 0]], 'sans attendre le PC')
  const [demande] = await p.faire(async () => { await aide.attendre(() => aide.docs['app/ouvrir']?.retraits?.length); return aide.docs['app/ouvrir'].retraits })
  assert.equal(demande.id, id(0)); assert.ok(demande.le >= avant && demande.le <= Date.now() + 1000)
  assert.deepEqual(await demandees(p), [], 'rien ne s’ouvre')
  // Le PC la donne encore, puis elle reprend le travail.
  await p.faire(id => aide.changer(id, { titre: 'Peindre encore' }), id(0)); assert.equal((await titres(p)).length, 4)
  await p.faire(id => aide.changer(id, { etat: 'working', depuis: Date.now() + 1000 }), id(0)); assert.ok((await titres(p)).includes('Peindre encore'))
})

essai('retirée depuis une autre page, ou avant de rouvrir celle-ci : elle ne paraît pas un instant', { ...BUREAU, attendues: 4, ouvrir: { retraits: [{ id: id(0), le: Date.now() }] } }, async p => {
  assert.deepEqual([(await titres(p)).includes('Peindre'), await p.faire(() => [...aide.parues].filter(x => x.includes('Peindre')).length)], [false, 0])
  assert.ok(await p.faire(() => aide.parues.size > 3), 'aucune tuile vue : cet essai ne prouve plus rien')
})

essai('le retrait n’est pas enregistré : la tuile revient, le volet le dit, et un second essai passe', { ...BUREAU, calme: true }, async p => {
  const message = () => p.faire(() => document.querySelector('#detail .retirer + .note')?.textContent.split(' ').slice(0, 5).join(' '))
  await choisir(p, 0); await p.faire(() => { aide.panne = () => true })
  await cliquer(p, await milieu(p, '#detail .retirer'))
  assert.ok(await p.faire(() => aide.attendre(() => page.choisie)), 'le volet ne s’est pas rouvert')
  assert.deepEqual([(await titres(p)).length, await p.faire(() => page.choisie), await message()], [5, id(0), 'Elle n’a pas pu être'])
  // Un autre volet, ouvert avant que l'échec n'arrive, ne change pas sous les yeux.
  await p.faire(id => { document.querySelector('#detail .retirer').click(); choisir(id) }, id(2))
  assert.ok(await p.faire(() => aide.attendre(() => TACHES.length === 5))); assert.equal(await p.faire(() => page.choisie), id(2))
  await choisir(p, 0); await p.faire(() => { aide.panne = null })
  await cliquer(p, await milieu(p, '#detail .retirer'))
  assert.ok(await p.faire(() => aide.attendre(() => aide.docs['app/ouvrir']?.retraits?.length))); assert.equal((await titres(p)).length, 4)
  await p.faire(id => aide.changer(id, { depuis: Date.now() + 1000 }), id(0)); await choisir(p, 0)
  assert.equal(await message(), 'La conversation n’est pas touchée.', 'l’ancien message est resté')
})

essai('le message d’un retrait manqué se voit, même au bout d’un long volet', { aPart: true, calme: true, largeur: 1440, hauteur: 300 }, async p => {
  await choisir(p, 0); await p.faire(() => { aide.panne = () => true; document.querySelector('#detail .retirer').click() })
  assert.ok(await p.faire(() => aide.attendre(() => page.choisie)))
  assert.ok(await p.faire(() => document.querySelector('#detail').scrollTop > 0 && document.querySelector('#detail .retirer + .note').getBoundingClientRect().bottom <= innerHeight))
})

essai('les retraits d’une autre page, ou d’avant, ne se perdent pas', { ...BUREAU, ouvrir: { vue: 1, retraits: [{ id: 'nuage_0a1b2c', le: 5 }] } }, async p => {
  await choisir(p, 0); await p.faire(() => document.querySelector('#detail .retirer').click())
  await p.faire(() => aide.attendre(() => aide.docs['app/ouvrir'].retraits.length === 2)); assert.deepEqual(await retraits(p), [id(0), 'nuage_0a1b2c'])
  assert.ok(await p.faire(() => aide.docs['app/ouvrir'].vue) > 0, 'le signe de vie de la page a disparu')
  // La mise à jour échoue, le document entier est réécrit : les demandes que le PC n'a pas encore lues y restent.
  await p.faire(async () => { aide.panne = quoi => quoi === 'update'; await page.demander('x', 'n1') })
  assert.deepEqual([await retraits(p), await p.faire(() => aide.docs['app/ouvrir'].numero)], [[id(0), 'nuage_0a1b2c'], 'n1'])
})

essai('ce qui travaille n’a pas de bouton ; tout le reste en a un, et la place reste nette', { ...BUREAU, app: AVEC_CLOUD.app, sessions: [...SESSIONS, { ...SESSIONS[0], id: id(5), titre: 'Vernir', etat: 'failed' }, ...CLOUD] }, async p => {
  assert.deepEqual(await Promise.all([0, 1, 2, 3, 5].map(n => choisir(p, n))), [true, false, true, false, true])
  // Jaune ou rouge, « Ouvrir » est en haut du volet : le bas n'a que ce bouton.
  assert.deepEqual(await p.faire(id => { choisir(id); return [...document.querySelectorAll('#detail .sortie button, #detail .sortie a')].map(b => b.textContent) }, id(2)), ['Retirer du suivi'])
  assert.deepEqual(await p.faire(() => ['nuage_aaaaaa', 'nuage_bbbbbb'].map(id => { choisir(id); return !!document.querySelector('#detail .retirer') })), [false, true])
  assert.doesNotMatch(await p.faire(() => document.querySelector('#detail .retirer + .note').textContent), /ancien plan/, 'une session cloud ne lit pas la page : le sien peut revenir')
})

essai('le PC est éteint : ce qu’il disait au travail se retire aussi', { ...BUREAU, app: { vuLe: Date.now() - 6e5 } }, async p => {
  assert.equal(await choisir(p, 1), true); await p.faire(() => document.querySelector('#detail .retirer').click())
  assert.deepEqual([(await titres(p)).includes('Sculpter'), await p.faire(() => aide.attendre(() => aide.docs['app/ouvrir']?.retraits?.length === 1))], [false, true])
})

/** Met une tuile restée à l'écran juste sous la souris : ce qu'un double clic atteindrait une fois le premier passé. */
const glisserUneTuile = async (p, point) => {
  await p.faire((x, y) => { const n = document.querySelector('.noeud'); Object.assign(n.style, { position: 'fixed', transform: 'none', left: x - 40 + 'px', top: y - 20 + 'px', zIndex: 9 }); document.body.append(n) }, ...point)
  assert.ok(await p.faire((x, y) => !!document.elementFromPoint(x, y).closest('.noeud'), ...point), 'aucune tuile sous la souris : cet essai ne prouve plus rien')
}
essai('double clic sur « Retirer » : une seule est retirée, rien ne s’ouvre, même si une autre tuile était dessous', { ...BUREAU, calme: true }, async p => {
  await cliquer(p, await milieu(p, '.noeud', 'Peindre')); await patienter(p)
  const point = await milieu(p, '#detail .retirer'); await cliquer(p, point); await glisserUneTuile(p, point)
  await cliquer(p, point, 2); await cliquer(p, point, 3)
  assert.deepEqual([(await titres(p)).length, await p.faire(() => page.choisie), await demandees(p), (await retraits(p)).length], [4, null, [], 1])
})

essai('au clavier : Entrée sur le bouton suffit', BUREAU, async p => {
  await choisir(p, 0); await p.faire(() => document.querySelector('#detail .retirer').focus())
  // Une nouvelle du PC redessine le volet : le bouton garde le focus.
  await p.faire(id => aide.changer(id, { titre: 'Peindre la grange' }), id(0))
  assert.equal(await p.faire(() => document.activeElement.className), 'retirer')
  for (const type of ['keyDown', 'keyUp']) await p.dire('Input.dispatchKeyEvent', { type, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: type === 'keyDown' ? '\r' : undefined })
  assert.equal((await titres(p)).length, 4)
})

essai('téléphone : le bouton tient sous le doigt, et deux touches rapides sur une tuile ne retirent rien', { tel: true, largeur: 390, hauteur: 780 }, async (p) => {
  // Datées : sur un ordinateur chargé, deux touches envoyées l'une après l'autre arriveraient trop tard pour compter comme un double toucher.
  const toucher = async ([x, y], quand = Date.now() / 1000) => { await p.dire('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }], timestamp: quand }); await p.dire('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [], timestamp: quand + 0.02 }) }
  const voir = () => p.faire(async () => { const b = document.querySelector('#detail .retirer'); b.scrollIntoView({ block: 'nearest' }); await new Promise(ok => setTimeout(ok, 300)); const r = b.getBoundingClientRect(); return { haut: r.height, dedans: r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight, point: [(r.left + r.right) / 2, (r.top + r.bottom) / 2] } })
  await choisir(p, 0); const { haut, dedans, point } = await voir(); assert.ok(haut >= 44 && dedans, `${haut} px`)
  // La tuile est mise juste où sera le bouton : le second toucher tombe dessus.
  await p.faire(() => choisir(null))
  await p.faire((x, y) => { const n = [...document.querySelectorAll('.noeud')].find(n => n.textContent.includes('Peindre')), c = n.cloneNode(true); c.onclick = () => cliquer(TACHES.find(t => t.titre === 'Peindre').id); c.id = 'leurre'; Object.assign(c.style, { position: 'fixed', transform: 'none', left: x - 60 + 'px', top: y - 20 + 'px', zIndex: 1 }); document.body.append(c) }, ...point)
  await p.faire(() => addEventListener('click', e => { if (e.detail === 2) aide.second = document.elementFromPoint(e.clientX, e.clientY).className }, true))
  const t0 = Date.now() / 1000; await toucher(point, t0); await toucher(point, t0 + 0.15); await p.faire(() => new Promise(ok => setTimeout(ok, 500)))
  assert.equal(await p.faire(() => aide.second), 'retirer', 'le second toucher n’est pas tombé sur le bouton : cet essai ne prouve plus rien')
  assert.deepEqual([(await titres(p)).length, await p.faire(() => page.choisie)], [5, id(0)])
  // Un peu plus espacées, elles ne comptent plus comme un double toucher : la seconde visait encore la tuile, pas le bouton arrivé dessous.
  assert.equal(await p.faire(id => { choisir(null); cliquer(id); document.querySelector('#detail .retirer').click(); return TACHES.length }, id(0)), 5)
  // Une vraie touche, elle, retire.
  await p.faire(() => document.querySelector('#leurre').remove()); await patienter(p); await toucher((await voir()).point); await p.faire(() => new Promise(ok => setTimeout(ok, 500)))
  assert.equal((await titres(p)).length, 4)
})

/* ----- « Tout retirer » ----- */
const PLAN = { liste: { depuis: Date.now() - 9e5, etapes: [{ titre: 'Bêcher', etat: 'en_cours' }] } }
const fiche = plus => ({ forme: 2, source: 'app', principal: { estActif: false }, agents: [], anciens: 0, majLe: Date.now() - 6e4, ...plus })
/** Les six états : « Peindre » et une session cloud vertes, « Arroser » et « Semer » grises ; le reste ne se retire pas en bloc. */
const MELANGE = { ...BUREAU, app: AVEC_CLOUD.app,
  sessions: [...SESSIONS.slice(0, 3), { ...SESSIONS[3], etat: 'idle' }, { ...SESSIONS[4], etat: 'idle' }, { ...SESSIONS[0], id: id(5), titre: 'Vernir', etat: 'failed' }, { ...CLOUD[1], etat: 'unread' }],
  fiches: { [id(1)]: EQUIPE, [id(3)]: fiche(PLAN), [id(4)]: fiche({ demande: { sousTaches: [], reprise: Date.now() + 36e5 } }) } }
const VERTES_ET_GRISES = ['Peindre', 'Arroser', 'Semer', 'Session cloud'], LE_RESTE = ['Vernir', 'Sculpter', 'Planter']
/** Les équipes que nomme la liste ; `null` si elle est fermée. */
const liste = p => p.faire(() => { const d = document.querySelector('#menage'); return d.open ? [...d.querySelectorAll('li b')].map(b => b.textContent) : null })
const caché = (p, ou) => p.faire(ou => document.querySelector(ou).hidden, ou)
const touche = async (p, key, plus = {}) => { for (const type of ['keyDown', 'keyUp']) await p.dire('Input.dispatchKeyEvent', { type, key, code: key, windowsVirtualKeyCode: { Enter: 13, Escape: 27 }[key], text: type === 'keyDown' && key === 'Enter' ? '\r' : undefined, ...plus }) }

essai('tout retirer : une liste nomme les vertes et les grises, un second clic les retire en une seule demande', MELANGE, async p => {
  // L'horloge du PC avance sur celle de la page : chaque demande vaut au moins jusqu'à la date de sa propre équipe.
  const avance = Date.now() + 9e6; await p.faire((id, depuis) => aide.changer(id, { depuis }), id(3), avance)
  await p.faire(id => choisir(id), id(0))   // on vient de lire l'une d'elles : son volet est resté ouvert
  await cliquer(p, await milieu(p, '#tout'))
  assert.deepEqual([await liste(p), await p.faire(() => page.choisie)], [VERTES_ET_GRISES, id(0)])
  const [titre, bouton, lignes] = await p.faire(() => [...['h2', '.oui'].map(s => document.querySelector('#menage ' + s).textContent), [...document.querySelectorAll('#menage li span')].map(s => s.textContent)])
  assert.deepEqual([titre, bouton], ['Retirer 4 équipes du suivi\u00a0?', 'Retirer ces 4 équipes'])
  assert.match(lignes.join(' / '), /^Atelier, finie il y a 1\u00a0min, à lire \/ Jardin, en pause depuis un instant \/ Jardin, reprend .*à \d+\u00a0h.* \/ Cloud, finie il y a 1\u00a0min, à lire$/)
  assert.deepEqual([(await titres(p)).length, await retraits(p)], [7, []], 'rien ne part avant le second clic')
  await patienter(p); await cliquer(p, await milieu(p, '#menage .oui'))
  assert.deepEqual([await titres(p), await liste(p), await caché(p, '#tout')], [LE_RESTE, null, true], 'sans attendre le PC')
  assert.deepEqual([await p.faire(() => page.choisie), await caché(p, '#detail')], [null, true], 'le volet d’une équipe retirée reste ouvert')
  await p.faire(() => aide.attendre(() => aide.docs['app/ouvrir']?.retraits?.length))
  assert.deepEqual([(await retraits(p)).sort(), await p.faire(() => aide.ecrits.filter(e => e.retraits?.length).length)], [[id(0), id(3), id(4), 'nuage_bbbbbb'], 1])
  const dates = await p.faire(() => Object.fromEntries(aide.docs['app/ouvrir'].retraits.map(r => [r.id, r.le])))
  assert.deepEqual([dates[id(3)], dates[id(0)] < avance - 8e6], [avance, true])
  assert.deepEqual(await demandees(p), [], 'rien ne s’ouvre')
})

essai('un clic de trop sur « Tout retirer » ne vaut pas accord, et Échap ne ferme que la liste', { ...MELANGE, calme: true }, async p => {
  assert.equal(await p.faire(() => { document.querySelector('#tout').click(); document.querySelector('#menage .oui').click(); return TACHES.length }), 7, 'un second clic un peu lent')
  await patienter(p); await cliquer(p, await milieu(p, '#menage .oui'), 2); assert.equal((await titres(p)).length, 7, 'le second d’un double clic')
  // Entrée gardée enfoncée sur le bouton : la liste s'ouvre sur « Annuler ».
  await p.faire(() => { document.querySelector('#menage').close(); document.querySelector('#tout').focus() })
  await touche(p, 'Enter'); assert.equal(await p.faire(() => document.activeElement.textContent), 'Annuler')
  await patienter(p); await touche(p, 'Enter', { autoRepeat: true }); assert.deepEqual([(await titres(p)).length, await liste(p)], [7, null])
  await choisir(p, 2); await p.faire(() => document.querySelector('#tout').click()); await touche(p, 'Escape')
  assert.deepEqual([await liste(p), await p.faire(() => page.choisie)], [null, id(2)])
  await touche(p, 'Escape'); assert.equal(await p.faire(() => page.choisie), null)
})

essai('double clic sur « Retirer ces équipes » : rien ne s’ouvre, même si une tuile était dessous', { ...MELANGE, calme: true }, async p => {
  await p.faire(() => document.querySelector('#tout').click()); await patienter(p)
  const point = await milieu(p, '#menage .oui'); await cliquer(p, point); await glisserUneTuile(p, point); await cliquer(p, point, 2)
  assert.deepEqual([await titres(p), await p.faire(() => page.choisie), await demandees(p)], [LE_RESTE, null, []])
})

essai('double clic sur « Retirer ces équipes » : rien d’autre ne part, même si le bouton d’un volet était dessous', { ...MELANGE, calme: true }, async p => {
  await choisir(p, 2); await p.faire(() => document.querySelector('#tout').click()); await patienter(p)
  const point = await milieu(p, '#menage .oui')
  // Le bouton d'un volet resté ouvert vient juste sous la souris.
  await p.faire((x, y) => { Object.assign(document.querySelector('#detail').style, { animation: 'none' }); Object.assign(document.querySelector('#detail .retirer').style, { position: 'fixed', margin: 0, left: x - 40 + 'px', top: y - 20 + 'px', zIndex: 9 }) }, ...point)
  await cliquer(p, point); assert.equal(await p.faire((x, y) => document.elementFromPoint(x, y).className, ...point), 'retirer', 'aucun bouton sous la souris : cet essai ne prouve plus rien')
  await cliquer(p, point, 2); await cliquer(p, point, 3)
  assert.deepEqual([await titres(p), await demandees(p)], [LE_RESTE, []])
})

essai('la liste refermée, un second toucher un peu lent ne retire pas la tâche du volet arrivé dessous', { ...MELANGE, calme: true }, async p => {
  const puisRetirer = bouton => p.faire(async bouton => { document.querySelector('#menage ' + bouton).click(); await new Promise(ok => setTimeout(ok, 150)); document.querySelector('#detail .retirer').click(); return TACHES.length }, bouton)
  await choisir(p, 2); await p.faire(() => document.querySelector('#tout').click()); await patienter(p)
  assert.equal(await puisRetirer('.non'), 7, 'après « Annuler »')
  await p.faire(() => document.querySelector('#tout').click()); await patienter(p)
  assert.equal(await puisRetirer('.oui'), 3); assert.deepEqual(await titres(p), LE_RESTE)
  // Un vrai clic, plus tard, compte.
  await patienter(p); await p.faire(() => document.querySelector('#detail .retirer').click()); assert.equal((await titres(p)).length, 2)
})

essai('pendant qu’on lit la liste, ce qui reprend le travail en sort, rien ne s’y ajoute ; vide, elle se ferme', MELANGE, async p => {
  await p.faire(() => document.querySelector('#tout').click())
  await p.faire(id => aide.changer(id, { etat: 'working', depuis: Date.now() }), id(0)); await p.faire(id => aide.changer(id, { etat: 'unread' }), id(2))
  assert.deepEqual([await liste(p), await p.faire(() => document.querySelector('#menage .oui').textContent)], [VERTES_ET_GRISES.slice(1), 'Retirer ces 3 équipes'])
  await p.faire(id => aide.changer(id, { etat: 'unread', depuis: Date.now() }), id(0)); assert.deepEqual(await liste(p), VERTES_ET_GRISES.slice(1), 'son nouveau résultat n’était pas dans la liste')
  await patienter(p); await cliquer(p, await milieu(p, '#menage .oui')); assert.deepEqual(await titres(p), ['Peindre', ...LE_RESTE])
  await p.faire(id => aide.changer(id, { etat: 'working', depuis: Date.now() }), id(0)); await p.faire(() => document.querySelector('#tout').click())
  assert.deepEqual([await liste(p), await p.faire(() => ['h2', '.oui'].map(s => document.querySelector('#menage ' + s).textContent))], [['Planter'], ['Retirer une équipe du suivi\u00a0?', 'Retirer cette équipe']])
  await p.faire(id => aide.changer(id, { etat: 'working', depuis: Date.now() }), id(2)); assert.deepEqual([await liste(p), await caché(p, '#tout')], [null, true])
})

essai('tout retirer ne porte que sur ce que montrent les filtres', MELANGE, async p => {
  const voir = (champ, valeur) => p.faire((champ, valeur) => { filtrer(champ, valeur); const b = document.querySelector('#tout'), d = document.querySelector('#menage'); if (b.hidden) return null; b.click(); const l = [...d.querySelectorAll('li b')].map(b => b.textContent); d.close(); return l }, champ, valeur)
  assert.deepEqual([await voir('domaine', 'Jardin'), await voir('etat', 'pause'), await voir('etat', 'attente'), await voir('domaine', '')], [['Arroser', 'Semer'], ['Arroser'], null, VERTES_ET_GRISES])
})

essai('tout retirer n’est pas enregistré : les équipes reviennent toutes, la page le dit, et un second essai passe', { ...MELANGE, calme: true }, async p => {
  const retirerTout = async () => { await p.faire(() => document.querySelector('#tout').click()); await patienter(p); return p.faire(() => { document.querySelector('#menage .oui').click(); return TACHES.length }) }
  await p.faire(() => { aide.panne = () => true }); assert.equal(await retirerTout(), 3)
  assert.ok(await p.faire(() => aide.attendre(() => TACHES.length === 7)), 'elles ne sont pas revenues')
  assert.deepEqual([await caché(p, '#manque'), await p.faire(() => document.querySelector('#manque').textContent)], [false, 'Rien n’a pu être retiré. Réessaie dans un instant.'])
  await p.faire(() => { aide.panne = null }); assert.deepEqual([await retirerTout(), await caché(p, '#manque')], [3, true])
  assert.ok(await p.faire(() => aide.attendre(() => aide.docs['app/ouvrir']?.retraits?.length === 4)))
})

const FOULE = Array.from({ length: 24 }, (_, n) => ({ ...SESSIONS[0], id: 'local_0a1b2c3d-2222-4222-8333-4444555566' + String(n).padStart(2, '0'), titre: 'Planche ' + n }))
essai('il ne reste rien : la page le dit, et le bouton s’en va', { ...BUREAU, calme: true, sessions: FOULE }, async p => {
  await p.faire(() => document.querySelector('#tout').click()); await patienter(p); await p.faire(() => document.querySelector('#menage .oui').click())
  assert.deepEqual([await titres(p), await caché(p, '#tout'), await p.faire(() => document.querySelector('#vide b').textContent)], [[], true, 'Rien en cours'])
})

essai('téléphone : la barre tient avec les six états, la liste défile et ses boutons restent sous le doigt', { ...MELANGE, aPart: false, tel: true, largeur: 360, hauteur: 640, sessions: [...MELANGE.sessions, ...FOULE] }, async p => {
  // Comparé à la largeur du téléphone : `innerWidth` grandit avec ce qui déborde.
  const barre = await p.faire(() => { const r = n => n.getBoundingClientRect(), b = r(document.querySelector('#tout')), etats = [...document.querySelectorAll('#comptes button')].map(r); return { etats: etats.length, haut: b.height, dedans: b.right <= 360 && document.documentElement.scrollWidth <= 360, libre: etats.every(e => e.right <= b.left || e.bottom <= b.top) } })
  assert.ok(barre.haut >= 44, barre.haut + ' px'); assert.deepEqual([barre.etats, barre.dedans, barre.libre], [6, true, true])
  await p.faire(() => document.querySelector('#tout').click())
  const vue = await p.faire(() => { const d = document.querySelector('#menage'), r = d.getBoundingClientRect(), ul = d.querySelector('ul'), boutons = [...d.querySelectorAll('button')].map(b => b.getBoundingClientRect()); return { noms: d.querySelectorAll('li').length, dedans: r.left >= 0 && r.right <= 360 && r.top >= 0 && r.bottom <= 640, defile: ul.scrollHeight > ul.clientHeight && ul.clientHeight > 200, boutons: boutons.map(b => b.height >= 44 && b.bottom <= r.bottom && b.right <= r.right), cote: boutons[0].top === boutons[1].top, focus: document.activeElement.textContent } })
  assert.deepEqual(vue, { noms: 28, dedans: true, defile: true, boutons: [true, true], cote: true, focus: 'Annuler' })
})
