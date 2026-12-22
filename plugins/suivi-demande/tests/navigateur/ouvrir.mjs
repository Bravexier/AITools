// « Ouvrir la conversation » dans un vrai navigateur, selon sa fenêtre : node --test plugins/suivi-demande/tests/navigateur/ouvrir.mjs
// Il faut Node 22, Edge ou Chrome (ou son chemin dans NAVIGATEUR). Quelques secondes, sans réseau.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { lancer, PROGRAMME } from './navigateur.mjs'

const ID = 'local_0a1b2c3d-1111-4222-8333-444455556666', LISTE = 'https://claude.ai/code'
/** Posée avant les scripts de la page : une base en mémoire, avec une tâche. `ecrits` garde ce que la page demande, `repondre` joue le PC. */
const aides = `{
  const etat = { forme: 2, vuLe: Date.now(), ouvre: true, groupes: ['Atelier'], auRepos: 0, sessions: [{ id: '${ID}', titre: 'Peindre', groupe: 'Atelier', etat: 'unread', depuis: Date.now() - 6e4, creee: Date.now() - 6e5, vivante: true }] };
  let dire; const ecrits = [], noter = chemin => async champs => { ecrits.push({ chemin, ...champs }); };
  const db = { doc: chemin => ({ update: noter(chemin), set: noter(chemin), onSnapshot(f) { dire = () => f({ exists: true, data: () => structuredClone(etat) }); setTimeout(dire); } }),
    collection: () => ({ onSnapshot(f) { setTimeout(f, 0, { docs: [] }); } }) };
  window.claude = { use: async nom => nom === 'db' ? db : null };
  window.aide = { ecrits, repondre(numero) { etat.ouverte = numero; dire(); },
    async attendre(vrai) { for (let i = 0; i < 100 && !vrai(); i++) await new Promise(ok => setTimeout(ok, 50)); return vrai(); },
    volet() { const b = document.querySelector('#detail .ouvrir'), n = [...document.querySelectorAll('#detail .sortie .note, #detail .demande .note')]; return { bouton: b.textContent, lien: b.getAttribute('href'), note: n.map(x => x.textContent).join(' '), liens: n.flatMap(x => [...x.querySelectorAll('a')]).map(a => a.href) }; } };
}`

const essai = (titre, aPart, corps) => test(titre, { skip: !PROGRAMME && 'ni Edge ni Chrome ici : donner son chemin dans NAVIGATEUR', timeout: 60_000 }, async () => {
  const navigateur = await lancer({ aPart })
  try {
    const p = await navigateur.ouvrir({ aides, demande: '', vue: '#carte' })
    assert.ok(await p.faire(async () => { while (!window.aide) await new Promise(ok => setTimeout(ok, 50)); return aide.attendre(() => typeof TACHES !== 'undefined' && TACHES.length === 1) }), 'la tâche ne s’est pas affichée')
    await p.faire(() => choisir(TACHES[0].id))
    await corps(p, () => p.faire(() => aide.volet()))
    assert.deepEqual(p.erreurs, [], 'une erreur a échappé à la page')
  } finally { await navigateur.fermer() }
})

essai('fenêtre à part : un clic demande la conversation au PC, qui l’ouvre dans l’application', true, async (p, volet) => {
  assert.deepEqual(await volet(), { bouton: 'Ouvrir la conversation', lien: null, note: 'Elle s’ouvre dans l’application Claude.', liens: [] })
  assert.deepEqual(await p.faire(() => aide.ecrits.map(e => [e.chemin, 'id' in e])), [['app/ouvrir', false]], 'la page se signale : le PC lit alors chaque seconde')
  await p.faire(() => document.querySelector('#detail .ouvrir').click())
  assert.equal((await volet()).bouton, 'Ouverture…')
  const clic = await p.faire(async () => { await aide.attendre(() => aide.ecrits.length > 1); return aide.ecrits.at(-1) })
  assert.deepEqual([clic.chemin, clic.id, typeof clic.le, typeof clic.numero], ['app/ouvrir', ID, 'number', 'string'])
  assert.ok(await p.faire(numero => { aide.repondre(numero); return aide.attendre(() => aide.volet().bouton === 'Ouvrir la conversation') }, clic.numero), 'la réponse du PC ne referme pas l’attente')
  assert.equal((await volet()).note, 'Elle s’ouvre dans l’application Claude.')
  // Le PC n'a pas répondu : le repli mène à la liste, avec le titre à choisir.
  await p.faire(() => { demandee = { id: TACHES[0].id, numero: 'x', estManquee: true }; dessinerDetail() })
  assert.deepEqual(await volet(), { bouton: 'Ouvrir la conversation', lien: null, note: 'Rien ne s’est ouvert ? Ouvre Claude Code, puis choisis «\u00a0Peindre\u00a0».', liens: [LISTE] })
})

essai('onglet ordinaire : un lien mène à la liste, et rien n’est demandé au PC', false, async (p, volet) => {
  const { bouton, lien, note } = await volet()
  assert.deepEqual([bouton, lien], ['Ouvrir Claude Code', LISTE])
  assert.match(note, /Choisis ensuite «\u00a0Peindre\u00a0»/)
  assert.deepEqual(await p.faire(() => aide.ecrits), [])
})
