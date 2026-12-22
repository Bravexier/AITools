// La vue 3D et ses décors, dans un vrai navigateur sans fenêtre : node --test plugins/suivi-demande/tests/navigateur/vue3d.mjs
// Il faut Node 22, Edge ou Chrome (ou son chemin dans NAVIGATEUR), et le réseau : la page prend three.js sur jsdelivr. Compter deux minutes.
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { lancer, PROGRAMME } from './navigateur.mjs'

const DECORS = ['toit', 'iles', 'temple', 'orbite', 'table', 'clairiere'], options = { skip: !PROGRAMME && 'ni Edge ni Chrome ici : donner son chemin dans NAVIGATEUR', timeout: 180_000 }
/** Posées dans la page avant ses propres scripts. */
const aides = `window.aide = {
  dodo: ms => new Promise(ok => setTimeout(ok, ms)), sonde: () => vues.plateau.sonde(), choix: () => document.querySelector('.decor select'),
  /** Attend que le voile se lève et que deux images de plus soient dessinées. */
  async pret(max = 15e3) { const fin = performance.now() + max; let vues3d = null;
    while (performance.now() < fin) { if (typeof vues !== 'undefined' && vues.plateau && page.vue === 'plateau' && document.querySelector('.attente3d').hidden) { vues3d ??= aide.sonde().images; if (aide.sonde().images > vues3d + 1) return true; } else vues3d = null; await aide.dodo(20); }
    return false; },
  decorer(nom) { aide.choix().value = nom; aide.choix().dispatchEvent(new Event('change')); return !document.querySelector('.attente3d').hidden; },
  etat(i, etat) { TACHES[i] = { ...TACHES[i], etat }; vues.plateau.maj(); }, bouton: quoi => document.querySelector('.regard ' + quoi).click() }`

let navigateur
before(async () => { if (PROGRAMME) navigateur = await lancer() })
after(() => navigateur?.fermer())
/** Ouvre la page, joue l'essai, et veut qu'aucune erreur n'ait échappé à la page. */
const essai = (titre, ouverture, corps) => test(titre, options, async () => {
  const p = await navigateur.ouvrir({ aides, ...ouverture })
  try { assert.ok(await p.faire(() => aide.pret(30e3)), 'la vue 3D ne s’est pas ouverte'); await corps(p); assert.deepEqual(p.erreurs, [], 'une erreur a échappé à la page') } finally { await p.fermer() }
})

// En premier : les programmes de la carte graphique ne sont pas encore gardés par le navigateur, leur préparation dure.
essai('le voile se lève même si des tâches changent pendant la préparation d’un décor', {}, async p => {
  for (const nom of [...DECORS.slice(1), 'toit']) {
    const [voile, leve] = await p.faire(async nom => { const voile = aide.decorer(nom); aide.etat(0, 'bloque'); await aide.dodo(5); aide.etat(1, 'travail'); const leve = await aide.pret(); aide.etat(0, 'attente'); aide.etat(1, 'bloque'); return [voile, leve] }, nom)
    assert.ok(voile, nom + ' : pas de voile, l’essai ne prouve rien'); assert.ok(leve, nom + ' : le voile est resté')
  }
})

essai('deux décors choisis coup sur coup : le second s’affiche', {}, async p => {
  for (const [un, deux] of [['temple', 'orbite'], ['iles', 'table'], ['clairiere', 'toit']])
    assert.deepEqual(await p.faire(async (un, deux) => { aide.decorer(un); await aide.dodo(60); aide.decorer(deux); return [await aide.pret(), aide.sonde().decor] }, un, deux), [true, deux])
})

for (const [ou, taille] of [['ordinateur', {}], ['téléphone', { tel: true, largeur: 412, hauteur: 800 }]])
  essai(`${ou} : chaque tâche active éclaire son estrade, et celle qu’on regarde aussi`, { calme: true, ...taille }, async p => {
    for (const nom of DECORS) {
      const r = await p.faire(async nom => {
        const feu = id => Math.max(0, ...aide.sonde().lampes.filter(([tache]) => tache === id).map(([, force]) => force)), titres = l => l.map(t => t.titre);
        aide.decorer(nom); await aide.pret(); aide.bouton('[data-m=haut]'); await aide.pret();
        const eteintes = titres(TACHES.filter(t => ['attente', 'bloque', 'travail', 'fini'].includes(t.etat) && !(feu(t.id) > 5)));
        aide.etat(3, 'bloque'); await aide.pret(); const refaite = feu(TACHES[3].id) > 5; aide.etat(3, 'programmee');
        aide.bouton('[data-m=sol]'); const nonSuivies = []; for (let i = 0; i < TACHES.length; i++) { aide.bouton('[data-pas="-1"]'); await aide.pret(); const v = aide.sonde().visee; if (!(feu(v) > 1)) nonSuivies.push(v) }
        return { eteintes, refaite, nonSuivies }
      }, nom)
      assert.deepEqual(r, { eteintes: [], refaite: true, nonSuivies: [] }, nom)
    }
  })

essai('des tours de décors ne laissent rien sur la carte graphique', { calme: true }, async p => {
  const tour = () => p.faire(async noms => { for (const nom of noms) { aide.decorer(nom); await aide.pret() } const { textures, geometries, programmes } = aide.sonde(); return { textures, geometries, programmes } }, DECORS)
  await tour(); const premier = await tour(); assert.deepEqual(await tour(), premier)
})

essai('trente changements d’état ne laissent rien non plus', { calme: true }, async p => {
  for (const nom of DECORS) {
    const [avant, apres] = await p.faire(async nom => {
      const compte = () => { const { textures, geometries, programmes } = aide.sonde(); return { textures, geometries, programmes } }, tour = async () => { for (const etat of ['bloque', 'travail', 'attente']) { aide.etat(3, etat); await aide.pret() } };
      aide.decorer(nom); await aide.pret(); await tour(); const avant = compte(); for (let i = 0; i < 10; i++) await tour(); return [avant, compte()]
    }, nom)
    assert.deepEqual(apres, avant, nom)
  }
})

// Un téléphone reprend la carte graphique à une page mise de côté : les images cuites sont perdues avec elle.
essai('la carte graphique perdue puis rendue : le même décor revient, intact', { calme: true }, async p => {
  const ecart = (a, b) => a.reduce((s, v, i) => s + Math.abs(v - b[i]), 0) / a.length
  for (const nom of DECORS) {
    await p.faire(async nom => { aide.decorer(nom); await aide.pret(); await aide.dodo(300) }, nom); const avant = await p.photo()
    assert.ok(Math.max(...avant) > 60, nom + ' : la vue est noire')
    await p.faire(async () => { const x = document.querySelector('#v-plateau canvas').getContext('webgl2').getExtension('WEBGL_lose_context'); x.loseContext(); await aide.dodo(200); x.restoreContext(); await aide.dodo(200); await aide.pret(); await aide.dodo(300) })
    const e = ecart(avant, await p.photo()); assert.ok(e < 6, `${nom} : écart moyen ${e.toFixed(1)}`); assert.equal(await p.faire(() => aide.sonde().decor), nom)
  }
})

essai('aucune tâche, puis des tâches', {}, async p => {
  for (const nom of DECORS)
    assert.deepEqual(await p.faire(async nom => { const taches = TACHES.splice(0); vues.plateau.maj(); aide.decorer(nom); const vide = await aide.pret(); TACHES.push(...taches); vues.plateau.maj(); const prepare = !document.querySelector('.attente3d').hidden; return [vide, prepare, await aide.pret()] }, nom), [true, true, true], nom)
})

essai('le décor choisi revient à la visite suivante', {}, async p => {
  await p.faire(async () => { aide.decorer('orbite'); await aide.pret() }); await p.recharger()
  assert.deepEqual(await p.faire(async () => [await aide.pret(30e3), aide.sonde().decor, aide.choix().value]), [true, 'orbite', 'orbite'])
})

essai('téléphone : le décor en haut, les boutons en bas, et entre les deux l’androïde entier et la place du doigt', { tel: true, calme: true, largeur: 360, hauteur: 700 }, async p => {
  const r = await p.faire(() => { const b = s => document.querySelector(s).getBoundingClientRect(), vue = b('#v-plateau'), decor = b('.decor select'), regard = b('.regard'), milieu = document.elementFromPoint(180, (decor.bottom + regard.top) / 2);
    return { haut: decor.top - vue.top < 20, bas: vue.bottom - regard.bottom < 20, doigt: decor.height >= 44, large: document.documentElement.scrollWidth <= innerWidth, milieu: milieu.tagName, pieds: aide.sonde().pieds < regard.top - vue.top } })
  assert.deepEqual(r, { haut: true, bas: true, doigt: true, large: true, milieu: 'CANVAS', pieds: true })
})
