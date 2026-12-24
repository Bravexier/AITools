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
  etat(i, etat) { TACHES[i] = { ...TACHES[i], etat }; vues.plateau.maj(); }, bouton: quoi => document.querySelector('.regard ' + quoi).click(),
  /** Fait échouer les Îles brisées, à l'endroit nommé. */
  casser(ou) { const d = DECORS.iles, vrai = d.dresser, rater = () => { throw new Error('panne d’essai'); }; let images = 0;
    d.dresser = o => { if (ou === 'dresser') { o.groupe.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial())); rater(); }
      const rendu = vrai(o); if (ou === 'programme') o.groupe.add(new THREE.Mesh(new THREE.PlaneGeometry(90, 90), new THREE.ShaderMaterial({ fragmentShader: 'void main(){ gl_FragColor = inconnu; }' })));
      return { ...rendu, ...(ou in { cadre: 1, socle: 1, disque: 1, flotte: 1 } && { [ou]: rater }), ...(ou === 'animer' && { animer() { if (++images > 2) rater(); } }) }; }; },
  /** Ce qui reste après un échec. */
  async bilan() { const pret = await aide.pret(); for (let i = 0; i < 100 && localStorage['decor-essai']; i++) await aide.dodo(20); const avis = document.querySelector('.avis3d'), { decor, textures, geometries } = aide.sonde(); return { pret, decor, choix: aide.choix().value, retenu: localStorage.decor, marque: localStorage['decor-essai'] ?? null, avis: avis?.hidden === false && avis.textContent.replaceAll('\u00a0', ' '), textures, geometries }; } };
{ const poser = Element.prototype.append; Element.prototype.append = function (...n) { const s = n[0]?.src ?? ''; if (s.endsWith('plateau.js')) aide.avant3d?.(); if (aide.absent && s.endsWith(aide.absent)) n[0].src += '.absent'; return poser.apply(this, n); }; }`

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
  assert.deepEqual(await p.faire(() => [...aide.choix().options].map(o => o.value)), DECORS, 'l’ordre du menu')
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
  // Pendant qu'on regarde la Carte, rien ne se refait ; au retour, si.
  await p.faire(() => montrer('plateau')); const avant = await p.photo()
  assert.equal(await p.faire(async () => { montrer('carte'); const x = document.querySelector('#v-plateau canvas').getContext('webgl2').getExtension('WEBGL_lose_context'); x.loseContext(); await aide.dodo(200); x.restoreContext(); await aide.dodo(400); return aide.sonde().textures }), 0, 'le décor se refait sous la Carte')
  await p.faire(async () => { montrer('plateau'); await aide.pret(); await aide.dodo(300) }); assert.ok(ecart(avant, await p.photo()) < 6, 'le décor n’est pas revenu avec la vue')
})

essai('aucune tâche, puis des tâches', {}, async p => {
  for (const nom of DECORS)
    assert.deepEqual(await p.faire(async nom => { const taches = TACHES.splice(0); vues.plateau.maj(); aide.decorer(nom); const vide = await aide.pret(); TACHES.push(...taches); vues.plateau.maj(); const prepare = !document.querySelector('.attente3d').hidden; return [vide, prepare, await aide.pret()] }, nom), [true, true, true], nom)
})

essai('le décor choisi revient à la visite suivante', {}, async p => {
  // Un navigateur perd parfois la mémoire de l'onglet au rechargement : on la vide exprès, le décor n'en dépend pas.
  await p.faire(async () => { aide.decorer('orbite'); await aide.pret(); sessionStorage.clear() }); await p.recharger()
  assert.deepEqual(await p.faire(async () => [await aide.pret(30e3), aide.sonde().decor, aide.choix().value]), [true, 'orbite', 'orbite'])
})

essai('un décor qui n’arrive pas manque au menu, et la vue s’ouvre quand même', { souvenirs: { decor: 'temple' }, aides: aides + `; aide.absent = 'temple.js'` }, async p => {
  assert.deepEqual(await p.faire(() => [aide.sonde().decor, localStorage.decor, [...aide.choix().options].map(o => o.value)]), ['toit', 'temple', DECORS.filter(d => d !== 'temple')]); assert.match(p.erreurs.splice(0).join(), /Introuvable/)
})

essai('téléphone : le décor en haut, les boutons en bas, et entre les deux l’androïde entier et la place du doigt', { tel: true, calme: true, largeur: 360, hauteur: 700 }, async p => {
  const r = await p.faire(() => { const b = s => document.querySelector(s).getBoundingClientRect(), vue = b('#v-plateau'), decor = b('.decor select'), regard = b('.regard'), milieu = document.elementFromPoint(180, (decor.bottom + regard.top) / 2);
    return { haut: decor.top - vue.top < 20, bas: vue.bottom - regard.bottom < 20, doigt: decor.height >= 44, large: document.documentElement.scrollWidth <= innerWidth, milieu: milieu.tagName, pieds: aide.sonde().pieds < regard.top - vue.top } })
  assert.deepEqual(r, { haut: true, bas: true, doigt: true, large: true, milieu: 'CANVAS', pieds: true })
})

/* ----- À la souris ----- */
/** Un clic de souris ; `rang` vaut 2 pour le second d'un double clic, `vers` le fait glisser, `touches` tient Maj (8). */
async function cliquer(p, ici, { rang = 1, vers = ici, touches = 0 } = {}) {
  const geste = (type, [x, y], buttons) => p.dire('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons, clickCount: rang, modifiers: touches })
  await geste('mousePressed', ici, 1); if (vers !== ici) await geste('mouseMoved', vers, 1); await geste('mouseReleased', vers, 0)
}
/** Où sont les androïdes de chaque tâche à l'écran, le chef d'abord : { titre: [[x, y], …] }. */
const androides = p => p.faire(async () => { await aide.pret(); const r = document.querySelector('#v-plateau canvas').getBoundingClientRect(); return Object.fromEntries(aide.sonde().androides.map(([id, l]) => [TACHES.find(t => t.id === id).titre, l.map(([x, y]) => [r.left + x, r.top + y])])) })
const choisie = p => p.faire(() => TACHES.find(t => t.id === page.choisie)?.titre ?? null)
/** Note les conversations demandées, comme si le PC savait les ouvrir. */
const ecouter = p => p.faire(() => { window.demandes = []; ouvertureDe = () => ({ genre: 'relais' }); demander = t => demandes.push(t.titre) })

essai('double clic sur un androïde : la conversation de sa tâche s’ouvre, où que soient partis la caméra et le volet', { calme: true }, async p => {
  await ecouter(p)
  const [titre, [chef]] = Object.entries(await androides(p)).sort(([, a], [, b]) => b[0][0] - a[0][0])[0]   // la plus à droite, là où sort le volet
  await cliquer(p, chef)
  assert.deepEqual([await choisie(p), await p.faire(() => demandes)], [titre, []], 'un seul clic n’ouvre que le détail')
  assert.ok(await p.faire((x, y) => !!document.elementFromPoint(x, y).closest('#detail'), ...chef), 'le volet ne couvre plus l’androïde : cet essai ne prouve plus rien')
  await cliquer(p, chef, { rang: 2 })
  assert.deepEqual(await p.faire(() => demandes), [titre])
  // La vue s'est approchée : une autre tâche peut se trouver sous la souris.
  const largeur = await p.faire(() => document.querySelector('#v-plateau canvas').clientWidth), voisins = Object.entries(await androides(p)).filter(([nom, [[x, y]]]) => nom !== titre && x > 0 && x < largeur && y > 0 && y < 720)
  assert.ok(voisins.length, 'aucune autre tâche à l’écran : cet essai ne prouve plus rien')
  await cliquer(p, voisins[0][1][0], { rang: 2 })
  assert.deepEqual([await choisie(p), await p.faire(() => demandes)], [titre, [titre, titre]], 'le second clic revient à la tâche du premier')
})

essai('retirer du suivi la tâche qu’on regarde : son estrade s’en va, le volet se ferme et la vue continue', { calme: true }, async p => {
  const titre = 'Itinéraire au Japon', avant = Object.keys(await androides(p))
  await p.faire(titre => { choisir(TACHES.find(t => t.titre === titre).id); document.querySelector('#detail .retirer').click() }, titre)
  assert.deepEqual([Object.keys(await androides(p)).sort(), await choisie(p), await p.faire(() => document.querySelector('#detail').hidden)], [avant.filter(t => t !== titre).sort(), null, true])
})

essai('tout retirer depuis la 3D : leurs estrades s’en vont d’un coup, et la vue continue', { calme: true }, async p => {
  const bleus = await p.faire(() => TACHES.filter(t => !['fini', 'programmee', 'pause'].includes(t.etat)).map(t => t.titre).sort())
  assert.ok(bleus.length && bleus.length < Object.keys(await androides(p)).length, 'rien à retirer, ou rien ne reste : cet essai ne prouve plus rien')
  await p.faire(async () => { document.querySelector('#tout').click(); await aide.dodo(600); document.querySelector('#menage .oui').click() })
  assert.deepEqual(Object.keys(await androides(p)).sort(), bleus)
})

essai('à hauteur d’androïde, chacun répond à la souris, même au bout du rang', { calme: true }, async p => {
  const titre = 'Décor du village', combien = (await androides(p))[titre].length
  assert.equal(combien, 7)
  for (let i = 0; i < combien; i++) {
    await p.faire(titre => { choisir(TACHES.find(t => t.titre === titre).id); choisir(null, true) }, titre)   // la vue reste sur elle, plus rien n'est choisi
    await cliquer(p, (await androides(p))[titre][i])
    assert.equal(await choisie(p), titre, `androïde ${i + 1} sur ${combien}`)
  }
})

essai('l’enseigne et l’hologramme d’une tâche y mènent aussi', { calme: true, largeur: 1600, hauteur: 900 }, async p => {
  const titre = 'Volets du soir'
  const enseignes = () => p.faire(async () => { await aide.pret(); const r = document.querySelector('#v-plateau canvas').getBoundingClientRect(); return aide.sonde().enseignes.map(([id, bouts]) => [TACHES.find(t => t.id === id).titre, bouts.map(([x, y]) => [r.left + x, r.top + y])]) })
  const deHaut = () => p.faire(() => { choisir(null); document.querySelector('.regard [data-m=haut]').click() })
  // Vue de haut, elle dépasse de son socle : au milieu de la vue, ses bouts ne tiennent qu'à elle.
  for (const [nom, bouts] of await enseignes()) for (const bout of bouts) { await cliquer(p, bout); assert.equal(await choisie(p), nom, 'l’enseigne, vue de haut'); await deHaut(); await enseignes() }
  await p.faire(titre => { choisir(TACHES.find(t => t.titre === titre).id); choisir(null, true) }, titre)   // la vue reste sur elle, plus rien n'est choisi
  await cliquer(p, new Map(await enseignes()).get(titre)[0]); assert.equal(await choisie(p), titre, 'l’enseigne, à hauteur d’androïde')
  await deHaut()
  const hologramme = texte => p.faire(async texte => { await aide.pret(); const r = [...document.querySelectorAll('.h3d .holo')].find(n => n.textContent.includes(texte)).getBoundingClientRect(); return [(r.left + r.right) / 2, r.top + 8] }, texte)
  await cliquer(p, await hologramme('tombée du jour')); assert.equal(await choisie(p), titre, 'l’hologramme, vu de haut')
  await p.faire(() => choisir(null))
  await cliquer(p, await hologramme('T’attend')); assert.equal(await choisie(p), titre, 'l’hologramme, à hauteur d’androïde')
})

essai('l’hologramme qui ne tient qu’au passage de la souris ne cache pas l’estrade de derrière', { calme: true, largeur: 1600, hauteur: 900 }, async p => {
  const passer = ([x, y]) => p.dire('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y }), titre = 'Page d’accueil', [chef] = (await androides(p))[titre]
  await passer(chef)
  const dessus = await p.faire(async () => { await aide.pret(); const r = [...document.querySelectorAll('.h3d .holo')].find(n => n.textContent.includes('Écrire la mise en page'))?.getBoundingClientRect(); return r && [(r.left + r.right) / 2, r.top + 8] })
  assert.ok(dessus, 'la souris ne fait plus paraître l’hologramme : cet essai ne prouve plus rien')
  await cliquer(p, dessus); assert.notEqual(await choisie(p), titre)
})

essai('faire glisser la vue ne choisit rien ; un clic dans le vide non plus, et le suivant compte', { calme: true }, async p => {
  const titre = 'Décor du village', chef = async () => (await androides(p))[titre][0], [x, y] = await chef()
  await ecouter(p)
  await cliquer(p, [x, y], { vers: [x + 40, y] }); assert.equal(await choisie(p), null, 'glisser')
  await cliquer(p, await chef(), { touches: 8 }); assert.equal(await choisie(p), null, 'avec Maj')
  const vide = await p.faire(() => { const r = document.querySelector('#v-plateau canvas').getBoundingClientRect(); return [r.left + r.width / 2, r.bottom - 60] })
  assert.equal(await p.faire((x, y) => document.elementFromPoint(x, y).tagName, ...vide), 'CANVAS')
  await cliquer(p, vide); assert.equal(await choisie(p), null, 'dans le vide')
  await cliquer(p, await chef(), { rang: 2 }); assert.equal(await choisie(p), titre)
  // Un clic, puis la vue qu'on fait tourner aussitôt : la souris compte deux, ce n'est pas un double clic.
  await cliquer(p, await chef()); const [ici, haut] = await chef()
  await cliquer(p, [ici, haut], { rang: 2, vers: [ici + 40, haut] }); assert.deepEqual(await p.faire(() => demandes), [])
})

essai('téléphone : toucher un androïde ouvre le détail de sa tâche, faire glisser la vue n’ouvre rien', { tel: true, calme: true, largeur: 412, hauteur: 800 }, async p => {
  const toucher = async (ici, vers) => {
    const geste = (type, points) => p.dire('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y]) => ({ x, y })) })
    await geste('touchStart', [ici]);
    // Le doigt s'arrête avant de se lever : lancé, le navigateur garde son élan, et le toucher suivant ne sert qu'à l'arrêter.
    if (vers) { await geste('touchMove', [vers]); await p.faire(() => aide.dodo(150)) }
    await geste('touchEnd', []); await p.faire(() => aide.dodo(400))
  }
  const [titre, [chef]] = Object.entries(await androides(p)).find(([, [[x, y]]]) => x > 60 && x < 350 && y > 150 && y < 600)
  assert.equal(await p.faire((x, y) => document.elementFromPoint(x, y).tagName, ...chef), 'CANVAS')
  await toucher(chef, [chef[0] + 60, chef[1]]); assert.equal(await choisie(p), null, 'glisser')
  await toucher((await androides(p))[titre][0]); assert.equal(await choisie(p), titre)
})

// La page peut rester ouverte toute la journée à côté d'un autre travail de la carte graphique.
for (const [ou, taille] of [['ordinateur', {}], ['téléphone', { tel: true, largeur: 412, hauteur: 800 }]])
  essai(`${ou} : la vue dessine moitié moins quand on n’y touche pas, sans perdre en finesse`, taille, async p => {
    const { repos, geste, finesse } = await p.faire(async () => {
      const compter = async ms => { const n = aide.sonde().images, t = performance.now(); await aide.dodo(ms); return (aide.sonde().images - n) / (performance.now() - t) * 1000 }, avant = aide.sonde().finesse;
      await aide.dodo(2500); const repos = await compter(5000);
      const bouger = setInterval(() => document.querySelector('#v-plateau canvas').dispatchEvent(new PointerEvent('pointermove', { clientX: 300, clientY: 300, bubbles: true, pointerType: 'mouse' })), 50);
      await aide.dodo(300); const geste = await compter(1500); clearInterval(bouger); return { repos, geste, finesse: [avant, aide.sonde().finesse] }
    })
    assert.ok(repos > 15 && repos < 45, `au repos : ${repos.toFixed()} images par seconde`); assert.ok(geste > 1.5 * repos && geste < 100, `sous la main : ${geste.toFixed()} images par seconde, ${repos.toFixed()} au repos`); assert.equal(...finesse)
  })

/* ----- Un décor qui échoue sur cet appareil ----- */
const REPLI = nom => ({ pret: true, decor: 'toit', choix: 'toit', retenu: 'toit', marque: null, avis: `« ${nom} » n’a pas tenu sur cet appareil. Le Toit de nuit le remplace.` })

for (const [ou, quand] of [['dresser', 'dès le départ'], ['cadre', 'en rangeant les estrades'], ['socle', 'sous une estrade'], ['disque', 'sous un androïde'], ['flotte', 'en posant les estrades'], ['animer', 'à la troisième image'], ['programme', 'sur un programme que la carte graphique refuse']])
  essai(`un décor échoue ${quand} : le Toit de nuit le remplace, et il n’en reste rien`, { calme: true }, async p => {
    const avant = await p.faire(async () => { aide.decorer('iles'); await aide.pret(); aide.decorer('toit'); return aide.bilan() })
    for (const passage of ['choisi', 'choisi de nouveau']) {
      assert.deepEqual(await p.faire(async ou => { if (ou) aide.casser(ou); aide.decorer('iles'); await aide.dodo(300); return aide.bilan() }, passage === 'choisi' && ou), { ...avant, ...REPLI('Îles brisées') }, passage)
      assert.match(p.erreurs.splice(0).join(), ou === 'programme' ? /inconnu/ : /panne d’essai/, 'la console doit dire pourquoi')
    }
    assert.deepEqual(await p.faire(async () => { aide.decorer('orbite'); const { decor, avis } = await aide.bilan(); return [decor, avis] }), ['orbite', false], 'un autre décor se choisit toujours')
  })

for (const ou of ['dresser', 'cadre'])
  essai(`le décor retenu échoue à l’ouverture (${ou}) : la vue s’ouvre sur le Toit de nuit`, { souvenirs: { decor: 'iles' }, aides: aides + `; aide.avant3d = () => aide.casser('${ou}')` }, async p => {
    const { textures, geometries, ...r } = await p.faire(() => aide.bilan()); assert.deepEqual(r, REPLI('Îles brisées')); assert.match(p.erreurs.splice(0).join(), /panne d’essai/)
  })

essai('un décor a fait tomber la page : la visite suivante s’ouvre sur le Toit de nuit, et on peut le rechoisir', { souvenirs: { decor: 'temple', 'decor-essai': 'temple' } }, async p => {
  const { textures, geometries, ...r } = await p.faire(() => aide.bilan()); assert.deepEqual(r, REPLI('Temple englouti'))
  assert.deepEqual(await p.faire(async () => { aide.decorer('temple'); const { decor, retenu, avis } = await aide.bilan(); return [decor, retenu, avis] }), ['temple', 'temple', false])
})

// Le décor est retenu dès l'ouverture : écrit à l'instant du rechargement, le navigateur le perdrait parfois.
essai('quitter la page pendant la préparation n’accuse pas le décor', { souvenirs: { decor: 'clairiere' } }, async p => {
  assert.equal(await p.faire(() => { aide.decorer('clairiere'); return localStorage['decor-essai'] }), 'clairiere', 'la marque n’est pas posée, l’essai ne prouve rien'); await p.recharger()
  assert.deepEqual(await p.faire(async () => { const { decor, avis, marque } = await aide.bilan(); return [decor, avis, marque] }), ['clairiere', false, null])
})

essai('la carte graphique lâche pendant la préparation : retour au Toit de nuit', { calme: true }, async p => {
  const r = await p.faire(async () => { const x = document.querySelector('#v-plateau canvas').getContext('webgl2').getExtension('WEBGL_lose_context'); aide.decorer('table'); x.loseContext(); await aide.dodo(200); x.restoreContext(); await aide.dodo(300); return aide.bilan() })
  assert.deepEqual({ ...r, textures: 0, geometries: 0 }, { ...REPLI('Table de jeu'), textures: 0, geometries: 0 }); p.erreurs.length = 0
})
