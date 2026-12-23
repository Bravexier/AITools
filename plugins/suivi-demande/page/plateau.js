/* ---------- Vue « Plateau 3D » : une estrade par tâche, dans le décor choisi ----------
   Chargée au premier clic. Le décor (`decors/`) est dressé une fois ; seule l'estrade dont l'état ou l'équipe a changé est refaite.
   L'ordre est calculé à l'ouverture, ce qui a besoin de toi devant, puis ne bouge plus. */
vues.plateau = (() => {
  const hote = $('#v-plateau');
  hote.innerHTML = `<canvas aria-hidden="true"></canvas><div class="etiquettes"></div>
    <ul class="lu clavier"></ul>
    <div class="attente3d" hidden>Mise en place du décor…</div>
    <div class="commandes"><label class="decor"><span>Décor</span><select>${Object.entries(DECORS).map(([nom, d]) => `<option value="${nom}">${esc(d.nom)}</option>`).join('')}</select></label>
    <p class="avis3d" role="status" hidden></p>
    <div class="regard"><button class="holo" data-m="haut">Vue plongeante</button><button class="holo" data-m="sol">À hauteur d’androïde</button><span class="tour" hidden><button class="holo" data-pas="-1" aria-label="Estrade précédente">‹</button><button class="holo" data-pas="1" aria-label="Estrade suivante">›</button></span></div></div>
    <p class="aide">Glisser : tourner. Clic droit : déplacer. Molette : zoomer.</p>`;
  let scene3d = null;
  return {
    /** Dresse la scène ; lève une erreur si le navigateur n'a pas de 3D, et la Carte reste. */
    preparer() { scene3d ??= lancer(); },
    montrer() { scene3d.reprendre(); }, cacher() { scene3d.pause(); }, maj(estFiltre) { scene3d.maj(estFiltre); }, choix(t) { scene3d.viser(t); },
    /** Relevés pour les essais dans un navigateur : `tests/navigateur/vue3d.mjs`. */
    sonde() { return scene3d.sonde(); }
  };

  function lancer() {
    const T = window.THREE, HEX = { travail:0x2fc4ff, attente:0xffd23d, fini:0x3dff9a, bloque:0xff4557, programmee:0x5d6190 }, NEON = 0x8a45ff;
    const teinte = etat => etat in HEX ? etat : 'programmee';   // en pause ou arrêté : éteint, comme programmé
    const canvas = $('canvas', hote), couche = $('.etiquettes', hote);
    const renderer = new T.WebGLRenderer({ canvas, antialias:true });
    renderer.toneMapping = T.ACESFilmicToneMapping; renderer.shadowMap.enabled = true; renderer.shadowMap.type = T.PCFSoftShadowMap;
    // Un petit écran reçoit un décor allégé ; un appareil qui peine, une image moins fine plutôt qu'une image saccadée.
    const PETIT = innerWidth < 620 || tactile, FINESSE = Math.min(devicePixelRatio || 1, PETIT ? 1.6 : 2); let finesse = FINESSE, lenteur = 0; renderer.setPixelRatio(finesse);
    const O3 = outils3d(T, renderer), hasard = O3.semer(20261127);
    const scene = new T.Scene();
    const camera = new T.PerspectiveCamera(38, 1, .3, 2500), essai = new T.PerspectiveCamera(38, 1, .3, 2500);
    const miroir = new T.Group(); miroir.scale.y = -1; scene.add(miroir);   // reflet du sol mouillé : les lumières, retournées sous un sol translucide
    const a3 = (o, x, y, z) => { o.position.set(x, y, z); return o; }, boite = (w, h, d) => new T.BoxGeometry(w, h, d);
    const piece = (g, x, y, z, rx) => { g = g.toNonIndexed(); if (rx) g.rotateX(rx); g.translate(x, y, z); return g; };
    const fondre = ps => { const n = ps.reduce((s, p) => s + p.attributes.position.count, 0), pos = new Float32Array(n * 3), nor = new Float32Array(n * 3); let o = 0;
      ps.forEach(p => { pos.set(p.attributes.position.array, o); nor.set(p.attributes.normal.array, o); o += p.attributes.position.count * 3; });
      const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(pos, 3)); g.setAttribute('normal', new T.BufferAttribute(nor, 3)); return g; };
    const gPupitre = fondre([piece(boite(.98, .9, .38), 0, .45, .64), piece(boite(1.02, .05, .52), 0, .93, .62, .22)]);
    const gPupitreLum = fondre([piece(boite(.8, .05, .02), 0, .6, .84), piece(boite(.74, .012, .3), 0, .975, .6, .22)]);
    const gAnneau = new T.TorusGeometry(.6, .024, 6, 40).rotateX(Math.PI / 2);
    const mCoque = new T.MeshStandardMaterial({ color:0xffffff, metalness:.25, roughness:.36 }), mEcran = new T.MeshBasicMaterial({ color:0xffffff, toneMapped:false, side:T.DoubleSide });
    const mSombre = new T.MeshStandardMaterial({ color:0x1b1e2e, metalness:.45, roughness:.5 }), mDalle = new T.MeshStandardMaterial({ color:0x14122a, metalness:.3, roughness:.62 });
    const mNeon = new T.MeshBasicMaterial({ color:NEON, toneMapped:false }), lum = {}, mLum = e => lum[e] || (lum[e] = new T.MeshBasicMaterial({ color:HEX[e], toneMapped:false }));
    const texLueur = (() => { const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d'), r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
      r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(.22, 'rgba(255,255,255,.42)'); r.addColorStop(.6, 'rgba(255,255,255,.08)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(0, 0, 128, 128); return new T.CanvasTexture(c); })();
    const lueur = (hex, t, op = .85, ordre = 2) => { const s = new T.Sprite(new T.SpriteMaterial({ map:texLueur, color:hex, blending:T.AdditiveBlending, depthWrite:false, transparent:true, opacity:op, toneMapped:false, fog:false })); s.scale.setScalar(t); s.renderOrder = ordre; return s; };

    /* ----- Décor : tout ce qui entoure les estrades ----- */
    let decor = null, prets = false, enCharge = 0, aProuver = 0, refus = null, aRefaire = false;
    const voile = $('.attente3d', hote), liste = $('.decor select', hote), GARDES = new Set([mSombre, mNeon, mDalle, mCoque, mEcran]);
    const memoire = { lire(cle) { try { return localStorage.getItem(cle); } catch { return null; } }, garder(cle, nom) { try { localStorage.setItem(cle, nom); } catch {} }, oublier(cle) { try { localStorage.removeItem(cle); } catch {} } };
    /** Rend à la carte graphique ce que porte un objet du décor, sauf ce qui sert encore ailleurs. */
    const rendre = o => { if (o.isLight || o.isInstancedMesh) o.dispose(); if (!o.geometry?.userData.garde) o.geometry?.dispose();
      [].concat(o.material ?? []).forEach(m => { if (m.userData.garde || GARDES.has(m)) return; for (const k in m) if (m[k]?.isTexture && m[k] !== texLueur) m[k].dispose(); m.dispose(); }); };
    function deshabiller() {
      enScene.forEach(demonter); estrades = []; membres = [];
      [decor.groupe, decor.reflet].forEach(g => { g.traverse(rendre); g.removeFromParent(); }); decor.fermer?.(); O3.vider(); decor = null;
    }
    function habiller(nom) {
      if (decor) deshabiller();
      prets = false; lenteur = 0; if (finesse !== FINESSE) renderer.setPixelRatio(finesse = FINESSE);
      const groupe = new T.Group(), reflet = new T.Group(); scene.add(groupe); miroir.add(reflet); scene.background = scene.fog = scene.environment = null;
      decor = { nom, groupe, reflet };   // en place avant d'être dressé : s'il échoue en route, il se retire comme un autre
      const d = Object.assign(decor, DECORS[nom].dresser({ T, O3, renderer, scene, groupe, reflet, hasard:O3.semer(20261127), a3, boite, lueur, texLueur, mSombre, mNeon, NEON, HEX, calme, petit:PETIT }));
      renderer.toneMappingExposure = d.exposition ?? 1.25; miroir.visible = !!d.reflets; RUE = d.rue ?? 3; ALLEE = d.allee ?? 1.35;
      [mCoque, mSombre].forEach(m => { m.envMapIntensity = d.ambiance ?? 1; m.needsUpdate = true; });
    }
    /** Met `nom` en place et remet les tâches dessus, sans changer de vue. */
    function installer(nom) { liste.value = nom; aProuver = 5; memoire.garder('decor-essai', nom); habiller(nom); if (!actif) return; peupler(true); aller(true); preparerProgrammes(); }

    /* Un décor peut ne pas tenir sur un appareil : le Toit de nuit le remplace alors, et la vue le dit.
       Il peut aussi faire tomber la page entière, qui n'a plus le temps de rien dire. Une marque, posée avant de le dresser
       et retirée après ses cinq premières images, le raconte à la visite suivante. */
    const avis = $('.avis3d', hote), prevenir = nom => { avis.textContent = `« ${DECORS[nom].nom} » n’a pas tenu sur cet appareil. Le Toit de nuit le remplace.`; avis.hidden = false; };
    function replier(raison) { const { nom } = decor; if (nom === 'toit') throw raison; console.error(raison); prevenir(nom); memoire.garder('decor', 'toit'); installer('toit'); }
    /** Fait `f` ; si le décor en place l'en empêche, se replie. */
    const proteger = f => (...a) => { try { f(...a); } catch (e) { replier(e); } };
    // Un programme que la carte graphique refuse ne lève rien, son objet manque : on le relève ici, `image` s'en occupe.
    renderer.debug.onShaderError = (gl, programme, ...etapes) => { refus ??= new Error([gl.getProgramInfoLog(programme), ...etapes.map(e => gl.getShaderInfoLog(e))].join(' ').trim()); };
    // Quitter la page, ou la mettre de côté, n'est pas un échec.
    const disculper = () => { aProuver = 0; memoire.oublier('decor-essai'); };
    addEventListener('pagehide', disculper); document.addEventListener('visibilitychange', () => { if (document.hidden) disculper(); });

    /** Prépare tous les programmes de la carte graphique en parallèle, sous un voile.
        On les interroge un à un : la promesse de three.js resterait sans réponse si une estrade était refaite entre-temps. */
    function preparerProgrammes() {
      poser(0); prets = estrades.length > 0; voile.hidden = false; enCharge = performance.now();
      [null, ...(decor.cibles ?? [])].forEach(c => { renderer.setRenderTarget(c); renderer.compile(scene, camera); }); renderer.setRenderTarget(null);
    }
    function charge() { if (!enCharge) return false; if (performance.now() - enCharge < 10e3 && renderer.info.programs.some(p => !p.isReady())) return true; enCharge = 0; voile.hidden = true; return false; }

    /* ----- Lampes : un nombre fixe. Qu'il change, et la carte graphique refait tous ses programmes ----- */
    const LAMPES = Array.from({ length:PETIT ? 8 : 12 }, () => { const l = new T.PointLight(0xffffff, 0, 11, 2); l.k = 0; scene.add(l); return l; });
    /** Elles vont aux tâches actives, puis aux plus proches de ce que tu regardes, et ne changent d'estrade qu'éteintes. */
    function eclairer(dt) {
      const par = new Map(estrades.map(e => [e.id, e])), pas = calme ? 1 : dt * 4;
      const loin = e => Math.hypot(e.vx - vue.x, e.vz - vue.z) + (mode === 'haut' && teinte(e.t.etat) === 'programmee' ? 1000 : 0);
      const elues = estrades.filter(e => e.vh || e.h > .03).sort((a, b) => loin(a) - loin(b)).slice(0, LAMPES.length), libres = elues.filter(e => !LAMPES.some(l => l.tache === e.id));
      LAMPES.forEach(l => {   // `tache`, pas `id` : three.js numérote lui-même ses objets
        if (!elues.some(e => e.id === l.tache)) { l.k -= pas; if (l.k <= 0 || !par.has(l.tache)) { l.tache = libres.shift()?.id; l.k = 0; } }
        const e = par.get(l.tache); if (!e) { l.intensity = 0; return; }
        if (elues.includes(e)) l.k = Math.min(1, l.k + pas);
        l.intensity = e.feu.f * Math.max(0, e.h) * l.k; l.color.set(e.feu.c); l.position.set(e.x, e.dy + 3.1, e.z + e.feu.z);
      });
    }

    // État de la vue. Sur téléphone, on arrive à hauteur d'androïde : l'ensemble y serait illisible.
    let L = 1, H = 1, mode = innerWidth < 620 ? 'sol' : 'haut', visee = null, survol = null, anim = null, actif = false, aLaMain = false;

    /* ----- Estrades : une par tâche ----- */
    const PAR_RANG = 4, MONTRES = 12, FILS_DE_LUMIERE = new Set([gPupitre, gPupitreLum, gAnneau, mSombre, mDalle, mNeon]), estGarde = x => FILS_DE_LUMIERE.has(x) || x.userData?.garde;
    let estrades = [], membres = []; const enScene = new Set();   // y compris une estrade que son décor a laissée à moitié bâtie
    /** Ceux qui travaillent, puis les derniers partis, jusqu'à douze ; l'hologramme compte les autres. */
    const equipeDe = t => { const vifs = t.agents.filter(a => a.etat === 'travail'); return [...vifs, ...t.agents.filter(a => a.etat !== 'travail').slice(0, Math.max(0, MONTRES - vifs.length))]; };
    const formeDe = t => JSON.stringify([t.etat, t.chef, equipeDe(t).map(a => [a.etat, a.type])]);

    function batir(t) {
      const ag = equipeDe(t), rangs = Math.ceil(ag.length / PAR_RANG), col = Math.min(PAR_RANG, ag.length);
      const w = Math.max(4.7, col * 1.5 + 1.1), d = 3.4 + (rangs ? .45 : 0) + rangs * 1.75, e = { id:t.id, forme:formeDe(t), t, w, d, x:0, z:0, h:0, vx:0, vz:0, vh:1, vd:0, debout:0, equipe:[] };
      e.grp = new T.Group(); e.ref = new T.Group(); scene.add(e.grp); miroir.add(e.ref); enScene.add(e);
      const deux = (g, m, x, y, z) => [e.grp, e.ref].forEach(p => p.add(a3(new T.Mesh(g, m), x, y, z)));
      const nLum = decor.neon ?? mNeon, sSombre = decor.sombre ?? mSombre, solide = (g, m, x, y, z) => { const o = a3(new T.Mesh(g, m), x, y, z); o.castShadow = o.receiveShadow = true; e.grp.add(o); return o; };
      if (!decor.sansDalle) solide(decor.dalle ? O3.uvMonde(boite(w, .16, d), decor.dalle.userData.pas ?? 4) : boite(w, .16, d), decor.dalle ?? mDalle, 0, .08, 0);
      [[w, 0, d / 2], [w, 0, -d / 2]].forEach(([l, x, z]) => deux(boite(l, .035, .05), nLum, x, .17, z)); [w / 2, -w / 2].forEach(x => deux(boite(.05, .035, d), nLum, x, .17, 0));
      const zc = d / 2 - 1.75, allume = teinte(t.etat);
      solide(new T.CylinderGeometry(1.12, 1.24, .22, 48), sSombre, 0, .27, zc); deux(new T.TorusGeometry(1.2, .03, 6, 56).rotateX(Math.PI / 2), nLum, 0, .37, zc);
      e.feu = { c:HEX[allume], f:(allume === 'programmee' ? 10 : 34) * (decor.feux ?? 1), z:zc + 1.2 };
      const poste = (etat, x, y, z, k) => { const m = solide(gPupitre, sSombre, x, y, z); m.scale.setScalar(k); [e.grp, e.ref].forEach(p => { const l = a3(new T.Mesh(gPupitreLum, mLum(etat)), x, y, z); l.scale.setScalar(k); p.add(l); });
        if (etat !== 'programmee') { e.grp.add(a3(lueur(HEX[etat], 2, .5), x, y + .75 * k, z + .95 * k)); e.ref.add(a3(lueur(HEX[etat], 2, .36, -1), x, y + .75 * k, z + .95 * k)); } };
      const entrer = (m, x, y, z) => {
        Object.assign(m, { e, feu:teinte(m.etat), loc:new T.Vector3(x, y, z), pos:new T.Vector3(), M:{}, phase:hasard() * 6.28, g:new T.Group(), r:new T.Group() }); poste(m.feu, x, y, z, m.k); e.equipe.push(m);
        const anneau = () => { const a = new T.Mesh(gAnneau, mLum(m.feu)); a.position.y = .03; return a; };
        m.g.add(anneau()); if (m.feu !== 'programmee') { m.g.add(a3(lueur(HEX[m.feu], 1.8, .8), 0, 1.76, .22)); m.r.add(a3(lueur(HEX[m.feu], 1.8, .6, -1), 0, 1.76, .22), anneau()); }
        if (decor.disque) { m.disque = decor.disque(m); m.g.add(m.disque); } scene.add(m.g); miroir.add(m.r); DROID.parts.forEach(p => m.M[p.name] = new T.Matrix4());
      };
      entrer({ chef:true, etat:t.etat, nom:nomChef(t), claude:!t.chef, k:1.2 }, 0, .38, zc - .1);
      ag.forEach((a, i) => { const r = Math.floor(i / PAR_RANG), c = i % PAR_RANG, n = Math.min(PAR_RANG, ag.length - r * PAR_RANG);
        // Seul dans son rang, il se met de côté : au milieu, son chef le cacherait.
        entrer({ etat:a.etat, nom:nomAgent(a.type, t), k:1 }, n === 1 ? 1.5 : (c - (n - 1) / 2) * 1.5, .16, zc - 2.6 - r * 1.75); });
      e.equipe.forEach((m, i) => { const r = Math.ceil(i / 2), s = i % 2 ? -1 : 1; m.front = new T.Vector3(s * r * 1.62, 0, d / 2 + 1.75 - r * .3); });
      // enseigne : couchée face à la vue plongeante, dressée derrière l'équipe à hauteur d'androïde
      const c = document.createElement('canvas'); c.width = 1024; c.height = 256; e.toile = c; e.tex = new T.CanvasTexture(c); e.tex.colorSpace = T.SRGBColorSpace; e.tex.anisotropy = 8;
      const lw = 5.6, mat = new T.MeshBasicMaterial({ map:e.tex, transparent:true, blending:decor.enseigne?.pleine ? T.NormalBlending : T.AdditiveBlending, depthWrite:false, toneMapped:false, side:T.DoubleSide, fog:false });
      e.ens = new T.Mesh(new T.PlaneGeometry(lw, lw / 4), mat); e.ens.renderOrder = 2; e.grp.add(e.ens); e.ensRef = e.ens.clone(); e.ensRef.renderOrder = -1; e.ref.add(e.ensRef);
      e.cible = new T.Mesh(boite(w + .3, 2.6, d + 1.6), new T.MeshBasicMaterial()); e.cible.position.set(0, 1.2, .8); e.cible.visible = false; e.cible.userData.e = e.ens.userData.e = e; e.grp.add(e.cible); decor.socle?.({ e, w, d, zc, solide, deux });
      return e;
    }
    /** Rend à la carte graphique ce qui n'appartient qu'à cette estrade. */
    function demonter(e) {
      const jeter = o => { if (o.isInstancedMesh) o.dispose(); if (o.isSprite) return o.material.dispose(); if (o.geometry && !estGarde(o.geometry)) o.geometry.dispose(); if (o.material && !estGarde(o.material) && !Object.values(lum).includes(o.material)) o.material.dispose(); };
      [e.grp, e.ref, ...e.equipe.flatMap(m => [m.g, m.r])].forEach(g => { g.traverse(jeter); g.removeFromParent(); }); e.tex?.dispose(); enScene.delete(e);
    }
    /** Les textes d'une estrade suivent les nouvelles sans la refaire. */
    function dire(e, t) {
      e.t = t; const ag = equipeDe(t);
      e.equipe.forEach((m, i) => { const a = ag[i - 1]; m.texte = a ? a.mission : ligneAction(t); m.quand = a ? depuisAgent(a, t).replace(/^./, x => x.toUpperCase()) : ligneEtat(t); });
      peindre(e);
    }
    const css = etat => ({ travail:'#7fdcff', attente:'#ffe07a', fini:'#8bffc2', bloque:'#ff8d98', programmee:'#b3b7de' })[teinte(etat)];
    const peindre = e => { const quand = ligneEtat(e.t), sceau = e.t.titre + '\n' + quand; if (e.sceau === sceau) return; e.sceau = sceau;
      const g = e.toile.getContext('2d'), police = t => g.font = `700 ${t}px Oxanium, Bahnschrift, "Segoe UI", sans-serif`; g.clearRect(0, 0, 1024, 256); g.textAlign = 'center'; let t = 118; police(t); while (g.measureText(e.t.titre).width > 980 && t > 24) police(t -= 4);
      const n = decor.enseigne ?? {}; g.shadowColor = n.halo ?? '#b77bff'; g.shadowBlur = n.flou ?? 24; g.fillStyle = n.encre ?? '#f3ecff'; if (n.pleine) { g.save(); g.lineJoin = 'round'; g.lineWidth = 13; g.globalAlpha = .5; g.strokeStyle = n.halo; g.strokeText(e.t.titre, 512, 116, 1000); g.restore(); } g.fillText(e.t.titre, 512, 116, 1000); g.shadowBlur = n.pleine ? 16 : 8; g.shadowColor = n.pleine ? n.halo : css(e.t.etat); if (n.pleine) { g.fillStyle = n.halo; g.font = '600 62px "Barlow Semi Condensed", "Arial Narrow", sans-serif'; g.fillText(quand, 512, 204, 1000); g.fillText(quand, 512, 204, 1000); } g.fillStyle = css(e.t.etat); g.font = '600 62px "Barlow Semi Condensed", "Arial Narrow", sans-serif'; g.fillText(quand, 512, 204, 1000); e.tex.needsUpdate = true; };
    document.fonts?.load('700 118px Oxanium').then(() => document.fonts.load('600 62px "Barlow Semi Condensed"')).then(() => estrades.forEach(e => { e.sceau = ''; peindre(e); })).catch(() => {});

    /** Accorde les estrades aux tâches. Rend vrai si l'une d'elles est arrivée, partie ou refaite. */
    function peupler(enOrdre) {
      const connues = new Map(estrades.map(e => [e.id, e])), par = new Map(TACHES.map(t => [t.id, t]));
      const suite = enOrdre ? parUrgence(TACHES) : [...estrades.filter(e => par.has(e.id)).map(e => par.get(e.id)), ...parUrgence(TACHES.filter(t => !connues.has(t.id)))];
      let change = !!enOrdre;
      estrades = suite.map(t => {
        const avant = connues.get(t.id); connues.delete(t.id);
        if (avant?.forme === formeDe(t)) { dire(avant, t); return avant; }
        const e = batir(t); change = true;
        if (avant) { for (const k of ['x', 'z', 'h', 'vx', 'vz', 'vh', 'vd', 'debout', 'haut']) e[k] = avant[k]; demonter(avant); }
        dire(e, t); return e;
      });
      connues.forEach(e => { demonter(e); change = true; });
      if (!change) return false;
      const revoir = e => e && (estrades.find(x => x.id === e.id) ?? null), partie = visee && !revoir(visee);
      visee = revoir(visee); survol = revoir(survol); if (partie) mode = L < 620 ? 'sol' : 'haut';
      membres = estrades.flatMap(e => e.equipe); garnir();
      ecrire($('.clavier', hote), estrades.map(e => `<li><button data-id="${esc(e.id)}">${esc(e.t.titre)}, ${esc(ligneEtat(e.t))}</button></li>`).join(''));
      return true;
    }

    /* ----- Androïdes : une instance par membre et par pièce ----- */
    const octets = b => { const t = atob(b), u = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) u[i] = t.charCodeAt(i); return u.buffer; };
    const matD = { shell:mCoque, dark:mSombre, glow:mEcran }, PIV = {}, couches = []; let places = 0;
    const coque = m => m.feu === 'programmee' ? (m.claude ? 0x7f74bd : 0x8a93b0) : m.claude ? 0xb3a4ff : 0xe9ecf7;
    const moules = DROID.parts.flatMap(p => { PIV[p.name] = new T.Vector3(...p.pivot); return p.meshes.map(m => { const g = new T.BufferGeometry();
      g.setAttribute('position', new T.BufferAttribute(new Float32Array(octets(m.pos)), 3)); g.setAttribute('normal', new T.BufferAttribute(new Float32Array(octets(m.nor)), 3)); g.setIndex(new T.BufferAttribute(m.i32 ? new Uint32Array(octets(m.idx)) : new Uint16Array(octets(m.idx)), 1));
      return { part:p.name, mat:m.mat, g }; }); });
    /** Une place par membre ; on en garde d'avance pour ne pas tout refaire à chaque agent lancé. */
    function garnir() {
      if (membres.length > places) {
        couches.splice(0).forEach(l => [l.im, l.rf].forEach(i => { i?.removeFromParent(); i?.dispose(); })); places = Math.max(32, membres.length * 2);
        const pose = (g, m, ou) => { const i = new T.InstancedMesh(g, m, places); i.frustumCulled = false; i.castShadow = i.receiveShadow = m !== mEcran; ou.add(i); return i; };
        moules.forEach(({ part, mat, g }) => couches.push({ part, mat, im:pose(g, matD[mat], scene), rf:mat === 'glow' ? pose(g, mEcran, miroir) : null }));
      }
      const c = new T.Color();
      couches.forEach(({ mat, im, rf }) => [im, rf].forEach(i => { if (!i) return; i.count = membres.length; if (mat === 'dark') return;
        membres.forEach((m, k) => i.setColorAt(k, c.set(mat === 'glow' ? HEX[m.feu] : coque(m)))); if (i.instanceColor) i.instanceColor.needsUpdate = true; }));
    }
    const mBras = new T.Matrix4(), eul = new T.Euler(), ech = new T.Vector3(), q0 = new T.Quaternion(), dec = new T.Vector3();
    const bras = (m, U, F, ux, uz, fx) => { mBras.makeRotationFromEuler(eul.set(ux, 0, uz)).setPosition(PIV[U]); m.M[U].multiplyMatrices(m.M.body, mBras); mBras.makeRotationFromEuler(eul.set(fx, 0, 0)).setPosition(dec.subVectors(PIV[F], PIV[U])); m.M[F].multiplyMatrices(m.M[U], mBras); };
    function poser(s) { estrades.forEach(e => e.dy = decor.flotte ? decor.flotte(e, calme ? 0 : s) * e.h : 0); const sol = Math.max(0, ...estrades.map(e => e.debout));   // à hauteur d'androïde, les enseignes voisines s'effacent
      membres.forEach(m => { const j = calme ? 0 : 1, e = m.e; let ua = 0, fa = -.12, ub = 0, fb = -.12, zb = 0;
        if (m.etat === 'travail') { ua = ub = -.55; fa = -1 + Math.sin(s * 9 + m.phase) * .06 * j; fb = -1 + Math.sin(s * 8.2 + m.phase + 1) * .06 * j; }
        if (m.etat === 'attente') { ub = -2.8; fb = -.2; zb = Math.sin(s * 2.4 + m.phase) * .09 * j; }
        m.pos.lerpVectors(m.loc, m.front, e.debout); m.pos.set(e.x + m.pos.x, m.pos.y * e.h + e.dy, e.z + m.pos.z); m.disque?.scale.setScalar(Math.max(.001, e.debout)); if (e.plaque) e.plaque.scale.setScalar(Math.max(.001, 1 - sol * 1.6));
        const y = Math.max(.001, e.h) * m.k; m.M.body.compose(m.pos, q0, e.h > .03 ? ech.set(m.k, y, m.k) : ech.set(0, 0, 0)); bras(m, 'armU1', 'armF1', ua, 0, fa); bras(m, 'armU-1', 'armF-1', ub, zb, fb);
        [m.g, m.r].forEach(g => { g.position.copy(m.pos); g.scale.set(m.k, y, m.k); g.visible = e.h > .03; }); });
      couches.forEach(l => { membres.forEach((m, i) => { l.im.setMatrixAt(i, m.M[l.part]); l.rf?.setMatrixAt(i, m.M[l.part]); }); l.im.instanceMatrix.needsUpdate = true; if (l.rf) l.rf.instanceMatrix.needsUpdate = true; });
      estrades.forEach(e => { [e.grp, e.ref].forEach(g => { g.position.set(e.x, e.dy, e.z); g.scale.y = Math.max(.001, e.h); g.visible = e.h > .03; });
        [e.ens, e.ensRef].forEach(n => { const u = e.debout; n.position.set(0, .68 + ((e.haut || 4.5) - .68) * u, (e.d / 2 + 1.28) * (1 - u) - (e.d / 2 + .35) * u); n.rotation.x = -.77 * (1 - u); n.scale.setScalar(1 + .35 * u); }); e.ens.material.opacity = 1 - Math.max(0, Math.min(1, sol)) * (L < 620 ? 1 : (1 - e.debout) * .9); });
    }

    /* ----- Disposition en rangs, choisie pour remplir la fenêtre ----- */
    let RUE = 3, ALLEE = 1.35;
    /** Vrai si l'hologramme d'une tâche reste dressé au-dessus d'elle, vue de haut : elle demande quelque chose. */
    const parle = e => L >= 900 && ['attente', 'bloque'].includes(e.t.etat);
    const vue = { th:0, ph:.8, r:40, x:0, y:1, z:0 };
    function ranger(l, maxi) { const tot = l.reduce((s, e) => s + e.w + ALLEE, -ALLEE), n = Math.max(1, Math.ceil(tot / maxi)), but = tot / n * 1.04, rangs = [[]]; let w = 0;
      l.forEach(e => { const r = rangs[rangs.length - 1]; if (r.length && w + e.w / 2 > but && rangs.length < n + 1) { rangs.push([e]); w = e.w + ALLEE; } else { r.push(e); w += e.w + ALLEE; } });
      let z = -9.6; const place = new Map(), demande = r => r.some(parle);   // un rang qui parle garde de la place derrière lui pour ses hologrammes
      rangs.slice().reverse().forEach((r, i) => { if (i) z += demande(r) ? RUE + 1.7 : RUE; const d = Math.max(...r.map(e => e.d)), lw = r.reduce((s, e) => s + e.w + ALLEE, -ALLEE); let x = -lw / 2; r.forEach(e => { place.set(e, { x:x + e.w / 2, z:z + d - e.d / 2 }); x += e.w + ALLEE; }); z += d; });
      return { place, z0:-9.6, z1:z + 2.4, lw:Math.max(...rangs.map(r => r.reduce((s, e) => s + e.w + ALLEE, -ALLEE))) }; }
    const p3 = new T.Vector3(), camera0 = (c, v) => { const s = Math.sin(v.ph); c.position.set(v.x + v.r * s * Math.sin(v.th), v.y + v.r * Math.cos(v.ph), v.z + v.r * s * Math.cos(v.th)); c.lookAt(v.x, v.y, v.z); c.updateMatrixWorld(); };
    function cadrer(pts, v, haut, bas) { essai.aspect = L / H; essai.updateProjectionMatrix(); const vv = { ...v };
      for (let tour = 0; tour < 4; tour++) { let y0, y1; for (vv.r = 7; vv.r < 150; vv.r += .4) { camera0(essai, vv); let ok = true; y0 = 9; y1 = -9; let x1 = 0; pts.forEach(p => { p3.set(...p).project(essai); x1 = Math.max(x1, p3.z > 1 ? 9 : Math.abs(p3.x)); /* derrière la caméra : trop près */ y0 = Math.min(y0, p3.y); y1 = Math.max(y1, p3.y); }); ok = x1 < .965 && y1 - y0 < haut + bas; if (ok) break; }
        const ecart = (y0 + y1) / 2 - (haut - bas) / 2; const k = vv.r * Math.tan(camera.fov * Math.PI / 360) * ecart; if (v.ph < 1.2) vv.z -= k / Math.cos(v.ph); else vv.y += k; if (Math.abs(ecart) < .01) break; }
      return vv; }
    /** Part de l'image à remplir, en haut et en bas. Sur un petit écran, le menu du décor et les boutons prennent leur place sur le dessin. */
    const marges = (haut, bas) => L < 620 ? [$('.decor', hote).offsetHeight + 18, $('.regard', hote).offsetHeight + 22].map(px => Math.max(.5, 1 - 2 * px / H)) : [haut, bas];
    function plan() {
      const l = estrades.filter(e => visibles().includes(e.t)); let mieux = null;
      if (l.length) for (const maxi of [5, 9, 13, 17, 21, 26, 31, 38]) { const g = ranger(l, maxi), pts = [-1, 1].flatMap(s => [[s * g.lw / 2, 0, g.z0], [s * g.lw / 2, 2.6, g.z0], [s * g.lw / 2, 0, g.z1]]); const v = cadrer(pts, { th:0, ph:.8, r:40, x:0, y:1, z:(g.z0 + g.z1) / 2 }, ...marges(.9, .86)); if (!mieux || v.r < mieux.v.r) mieux = { g, v }; }
      return { l, mieux };
    }
    /** Calcule les cibles, puis y va en douceur. `garderVue` : tu as réglé la caméra toi-même, elle ne bouge pas. */
    function aller(tout, garderVue) {
      $('.tour', hote).hidden = mode !== 'sol'; hote.querySelectorAll('[data-m]').forEach(b => b.setAttribute('aria-pressed', b.dataset.m === mode));
      const { l, mieux } = plan(); if (!mieux) { estrades.forEach(e => e.vh = 0); lisser(vue); return; }
      if (mode === 'sol' && !l.includes(visee)) visee = l[0];
      estrades.forEach(e => { const p = mieux.g.place.get(e); e.vh = p ? 1 : 0; if (p) { e.vx = p.x; e.vz = p.z; } e.vd = mode === 'sol' && e === visee ? 1 : 0; });
      let v = mieux.v; const sceau = [...mieux.g.place].map(([e, p]) => [e.id, p.x.toFixed(2), p.z.toFixed(2), e.w, e.d]).join(); if (decor.cadre && sceau !== decor.sceau) { decor.sceau = sceau; decor.cadre(mieux.g); }
      if (mode === 'sol') { const f = visee.vz + visee.d / 2, large = Math.max(...visee.equipe.map(m => Math.abs(m.front.x))) + 1.1; estrades.forEach(e => { if (e !== visee && e.vz + e.d / 2 > f + .6) e.vh = 0; });
        const serre = L / H < 1, bord = Math.min(large, serre ? 2.6 : 99); let sommet = 5; for (let i = 0; i < 3; i++) { v = cadrer([[visee.vx - bord, 0, f + 1.7], [visee.vx + bord, 0, f + 1.7], [visee.vx, sommet, f + 1.7]], { th:0, ph:1.49, r:14, x:visee.vx, y:1.7, z:f + 1.2 }, ...marges(.84, .84)); const pm = H / (2 * Math.tan(camera.fov * Math.PI / 360) * v.r), n = Math.min(3, Math.ceil(222 / (1.62 * pm))); visee.haut = 2.75 + ((visee.equipe.length > 1 ? n : 1) * 84 + 26) / pm + .75; sommet = L < 620 ? 4.6 : visee.haut + .9; } }
      etiqueter(true); lisser(garderVue ? vue : v, tout);
    }
    function lisser(v, tout) { if (tout || calme) { Object.assign(vue, v); estrades.forEach(e => { e.x = e.vx; e.z = e.vz; e.h = e.vh; e.debout = e.vd || 0; }); anim = null; } else anim = { t:0, de:{ ...vue }, a:{ ...v }, es:estrades.map(e => ({ x:e.h < .03 ? e.vx : e.x, z:e.h < .03 ? e.vz : e.z, h:e.h, d:e.debout })) }; }

    /* ----- Hologrammes : posés en HTML sur la 3D, pour rester nets ----- */
    const holo = (etat, titre, quand, texte, bas) => `<div class="h3d e-${etat}"><div class="holo">${titre ? `<b>${esc(titre)}</b><span class="q">${esc(quand)}</span>` : ''}${texte ? `<span>${esc(texte)}</span>` : ''}${(bas || []).map(l => `<small>${esc(l)}</small>`).join('')}</div><i></i></div>`;
    let bulles = [], dit = '';
    const resume = t => [['travail', 'Au travail'], ['bloque', 'En échec'], ['repos', 'Arrêté'], ['fini', 'Fini']].map(([etat, mot]) => { const n = new Map(); t.agents.filter(a => a.etat === etat).forEach(a => n.set(nomAgent(a.type, t), (n.get(nomAgent(a.type, t)) || 0) + 1));
      const l = [...n].map(([nom, k]) => k > 1 ? `${nom} ×${k}` : nom); if (etat === 'fini' && t.anciens) l.push(l.length ? pluriel(t.anciens, 'autre', 'autres') : pluriel(t.anciens, 'agent', 'agents')); return l.length ? `${mot} : ${l.join(', ')}` : ''; }).filter(Boolean);
    function etiqueter(force) {
      const voulues = mode === 'sol' && visee ? visee.equipe.map(m => ({ m, estFixe:true, html:holo(m.etat, m.chef && L < 620 ? visee.t.titre : m.nom, m.quand, m.texte) }))
        : estrades.filter(e => parle(e) || e === survol).map(e => ({ m:e.equipe[0], haut:e.equipe[e.equipe.length - 1], estFixe:parle(e), html:holo(e.t.etat, '', '', ligneAction(e.t), e === survol ? resume(e.t) : []) }));
      const tout = voulues.map(b => b.html).join(''); if (!force && tout === dit) return; dit = tout;
      bulles.forEach(b => b.n.remove()); bulles = voulues.map(b => ({ ...b, n:el(b.html) })); couche.append(...bulles.map(b => b.n)); bulles.forEach(b => b.h = b.n.firstChild.offsetHeight);
    }
    function placer() { const posees = [];
      bulles.forEach(b => { const m = b.m; p3.set(m.pos.x, m.pos.y + 2.16 * m.k * m.e.h, m.pos.z); b.dist = p3.distanceTo(camera.position); p3.project(camera); b.x = (p3.x * .5 + .5) * L; b.y = (-p3.y * .5 + .5) * H; b.ok = p3.z < 1 && m.e.h > .5 && b.x > -30 && b.x < L + 30; b.pied = b.y;
        if (b.haut && b.haut !== m) { const a = b.haut; p3.set(m.pos.x, a.pos.y + 2.16, a.pos.z).project(camera); b.y = Math.min(b.y, (-p3.y * .5 + .5) * H + 16); } });
      bulles.forEach(b => { if (!b.ok) b.n.style.opacity = 0; });
      bulles.filter(b => b.ok).sort((p, q) => q.y - p.y || Math.abs(p.x - L / 2) - Math.abs(q.x - L / 2)).forEach(b => { const w = b.n.offsetWidth, h = b.h; let bas = b.y - 26, bouge = true, garde = 0; const x = Math.max(w / 2 + 8, Math.min(L - w / 2 - 8, b.x));
        while (bouge && garde++ < 14) { bouge = false; for (const r of posees) if (x - w / 2 < r.x1 + 6 && x + w / 2 > r.x0 - 6 && bas > r.haut - 7 && bas - h < r.bas + 7) { bas = r.haut - 9; bouge = true; } }
        b.cadre = { x0:x - w / 2, x1:x + w / 2, haut:bas - h, bas }; posees.push(b.cadre); const tige = b.n.lastChild; tige.style.height = Math.max(0, b.pied - 8 - bas).toFixed(1) + 'px'; tige.style.marginLeft = (b.x - x).toFixed(1) + 'px';
        b.n.style.transform = `translate(${(x - w / 2).toFixed(1)}px,${(bas - h).toFixed(1)}px)`; b.n.style.opacity = b.ok ? 1 : 0; }); }

    /* ----- Gestes ----- */
    const rayon = new T.Raycaster(), v2 = new T.Vector2(), corps = new T.Box3();
    /** L'estrade sous la souris : par un hologramme, qui flotte devant tout le reste ; sinon par ce que le regard touche en premier,
        son socle, son enseigne ou l'un de ses androïdes, qui à leur hauteur s'avancent et s'écartent loin de lui. */
    function sous({ clientX, clientY }) {
      const r = canvas.getBoundingClientRect(), x = clientX - r.left, y = clientY - r.top, debout = estrades.filter(e => e.h > .5);
      const bulle = bulles.find(({ ok, estFixe, cadre:c }) => ok && estFixe && x > c.x0 && x < c.x1 && y > c.haut && y < c.bas); if (bulle) return bulle.m.e;
      rayon.setFromCamera(v2.set(x / r.width * 2 - 1, 1 - y / r.height * 2), camera);
      const touches = rayon.intersectObjects(debout.flatMap(e => [e.cible, e.ens])).map(t => [t.distance, t.object.userData.e]);
      debout.flatMap(e => e.equipe).forEach(({ e, k, pos }) => { corps.min.set(pos.x - .6 * k, pos.y, pos.z - .5 * k); corps.max.set(pos.x + .6 * k, pos.y + 2.2 * k, pos.z + .5 * k); if (rayon.ray.intersectBox(corps, p3)) touches.push([p3.distanceTo(camera.position), e]); });
      return touches.sort(([a], [b]) => a - b)[0]?.[1] ?? null;
    }
    const survoler = e => { if (e === survol) return; survol = e; canvas.style.cursor = e ? 'pointer' : ''; if (mode === 'haut') etiqueter(); };
    let geste = null, aGlisse = false;
    canvas.addEventListener('contextmenu', e => e.preventDefault());
    canvas.addEventListener('pointerdown', e => { geste = { x:e.clientX, y:e.clientY, x0:e.clientX, y0:e.clientY, pan:e.button === 2 || e.shiftKey, loin:false }; try { canvas.setPointerCapture(e.pointerId); } catch {} });
    canvas.addEventListener('pointermove', e => { if (!geste) { if (e.pointerType === 'mouse') survoler(sous(e)); return; } const dx = e.clientX - geste.x, dy = e.clientY - geste.y; if (Math.hypot(e.clientX - geste.x0, e.clientY - geste.y0) > 5) { geste.loin = aLaMain = true; anim = null; tuile = null; } if (!geste.loin) return; geste.x = e.clientX; geste.y = e.clientY;
      if (L < 620 && mode === 'sol' && !geste.pan) vue.x -= dx * vue.r * .0022;
      else if (geste.pan || L < 620) { const k = vue.r * .0016; vue.x -= (Math.cos(vue.th) * dx + Math.sin(vue.th) * dy) * k; vue.z -= (-Math.sin(vue.th) * dx + Math.cos(vue.th) * dy) * k; } else { vue.th -= dx * .005; vue.ph = Math.min(1.55, Math.max(.15, vue.ph - dy * .004)); } });
    canvas.addEventListener('pointerup', () => { aGlisse = !geste || geste.loin || geste.pan; geste = null; });
    canvas.addEventListener('click', e => { const x = !aGlisse && sous(e); if (x) cliquer(x.t.id); });   // après `pointerup` ; le second d'un double clic n'arrive pas jusqu'ici
    canvas.addEventListener('pointerleave', () => { if (!geste) survoler(null); });
    canvas.addEventListener('wheel', e => { e.preventDefault(); anim = null; aLaMain = true; vue.r = Math.min(110, Math.max(5, vue.r * Math.exp(e.deltaY * .0012))); }, { passive:false });
    hote.querySelectorAll('[data-m]').forEach(b => b.onclick = proteger(() => { mode = b.dataset.m; survol = null; aLaMain = false; if (mode === 'haut' && page.choisie) choisir(null, true); aller(); }));
    hote.querySelectorAll('[data-pas]').forEach(b => b.onclick = proteger(() => { const l = estrades.filter(e => visibles().includes(e.t)); if (!l.length) return; visee = l[(l.indexOf(visee) + +b.dataset.pas + l.length) % l.length]; aLaMain = false; if (page.choisie) choisir(visee.id, true); aller(); }));
    const clavier = $('.clavier', hote), aId = e => estrades.find(x => x.id === e.target.dataset.id) ?? null;
    clavier.addEventListener('focusin', e => survoler(aId(e))); clavier.addEventListener('focusout', () => survoler(null)); clavier.onclick = e => { const x = aId(e); if (x) choisir(x.id); };

    /* ----- Boucle ----- */
    let avant = 0, dessinees = 0, boucle = 0, touche = 0;
    /* La page peut rester ouverte toute la journée à côté d'autre chose : une soixantaine d'images par seconde quand on se sert de la vue
       ou qu'elle se déplace, une trentaine quand les androïdes travaillent seuls. La marge de 7 ms garde un écran à 60 Hz sur 60 et 30 ;
       un écran à 144 Hz fait 72 et 36. */
    const MARGE = 7, rythme = now => anim || geste || now - touche < 2e3 ? 60 : 30;
    for (const g of ['pointermove', 'pointerdown', 'wheel', 'keydown']) hote.addEventListener(g, () => { touche = performance.now(); }, { capture:true, passive:true });
    const doux = t => t < .5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
    function jauger(ms, voulu) { if (ms > 400 || enCharge) return; lenteur = lenteur * .96 + (ms > voulu + 19 ? .04 : 0); if (lenteur > .6 && finesse > 1) { finesse = Math.max(1, finesse * .8); lenteur = 0; renderer.setPixelRatio(finesse); } }
    function image(now) { boucle = requestAnimationFrame(image); dessiner(now); }
    const dessiner = proteger(now => {
      const ecart = now - avant, voulu = 1000 / rythme(now); if (ecart < voulu - MARGE) return;
      jauger(ecart, voulu); const dt = Math.min(.05, ecart / 1000); avant = now;
      if (anim) { anim.t = Math.min(1, anim.t + dt / 1.1); const u = doux(anim.t); for (const k in anim.a) vue[k] = anim.de[k] + (anim.a[k] - anim.de[k]) * u; estrades.forEach((e, i) => { const s = anim.es[i]; e.x = s.x + (e.vx - s.x) * u; e.z = s.z + (e.vz - s.z) * u; e.h = s.h + (e.vh - s.h) * u; e.debout = s.d + ((e.vd || 0) - s.d) * u; }); if (anim.t >= 1) anim = null; }
      camera0(camera, vue); if (charge()) return;
      decor.animer?.(calme ? 0 : now / 1000, calme ? 0 : dt, camera); poser(now / 1000); eclairer(dt); renderer.render(scene, camera); dessinees++; placer();
      if (refus) { const e = refus; refus = null; throw e; }
      if (aProuver && !renderer.getContext().isContextLost() && !--aProuver) disculper();
    });
    function mesurer() { const w = hote.clientWidth, h = hote.clientHeight; if (!w || !h) return false; if (w === L && h === H) return false; L = w; H = h; renderer.setSize(L, H, false); camera.aspect = L / H; camera.updateProjectionMatrix(); return true; }
    new ResizeObserver(proteger(() => { if (actif && mesurer()) aller(!page.choisie && mode === 'haut', aLaMain); })).observe(hote);
    liste.onchange = () => { avis.hidden = true; memoire.garder('decor', liste.value); proteger(installer)(liste.value); };
    // Un téléphone reprend la carte graphique à une page mise de côté : les images cuites sont à refaire, au plus tard quand on revient à cette vue.
    canvas.addEventListener('webglcontextrestored', proteger(() => {
      O3.oublier(); if (aProuver && decor.nom !== 'toit') throw new Error('La carte graphique a lâché pendant la mise en place.');
      aRefaire = !actif; if (actif) installer(decor.nom);
    }));
    let premier = memoire.lire('decor'); if (!DECORS[premier]) premier = 'toit';
    if (premier !== 'toit' && memoire.lire('decor-essai') === premier) { prevenir(premier); memoire.garder('decor', premier = 'toit'); }
    proteger(installer)(premier);
    /** Où sont à l'écran les androïdes de chaque estrade visible et les deux bouts de son enseigne : pour les essais. */
    function reperes() {
      const ecran = (x, y, z) => { p3.set(x, y, z).project(camera); return [(p3.x * .5 + .5) * L, (.5 - p3.y * .5) * H]; }, debout = estrades.filter(e => e.h > .5);
      return { androides:debout.map(e => [e.id, e.equipe.map(({ k, pos }) => ecran(pos.x, pos.y + 1.2 * k, pos.z))]), enseignes:debout.map(e => { const { x, y, z } = e.ens.getWorldPosition(p3), bout = 2.75 * e.ens.scale.x; return [e.id, [ecran(x - bout, y, z), ecran(x + bout, y, z)]]; }) };
    }
    const laisserPlace = () => hote.style.right = page.choisie && innerWidth > 900 ? '408px' : '0';
    return {
      reprendre() { if (actif) return; actif = true; avant = performance.now(); boucle = requestAnimationFrame(image);
        proteger(() => { aLaMain = false; laisserPlace(); mesurer(); if (aRefaire) { aRefaire = false; installer(decor.nom); } peupler(true); const e = page.choisie && estrades.find(x => x.id === page.choisie); if (e) { mode = 'sol'; visee = e; } aller(true); if (!prets) preparerProgrammes(); })(); },
      pause() { actif = false; cancelAnimationFrame(boucle); avis.hidden = true; disculper(); },
      maj:proteger(estFiltre => { if (!actif) return; if (peupler() || estFiltre) aller(false, aLaMain && !estFiltre); else etiqueter(); if (!prets && estrades.length) preparerProgrammes(); }),
      viser:proteger(t => { laisserPlace(); if (t) { mode = 'sol'; visee = estrades.find(e => e.id === t.id) ?? null; } survol = null; aLaMain = false; mesurer(); aller(); }),
      sonde: () => ({ decor:decor.nom, visee:visee?.id, ...reperes(), pieds:visee && (.5 - p3.copy(visee.equipe[0].pos).project(camera).y / 2) * H, images:dessinees, finesse, lampes:LAMPES.map(l => [l.tache, l.intensity]), programmes:renderer.info.programs.length, ...renderer.info.memory })
    };
  }
})();
