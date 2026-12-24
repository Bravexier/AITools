/* ---------- Démarrage : la base, puis tout ce qui se redessine quand elle change ---------- */
{
  let app = null, fiches = {}, retraits = [], recu = { app:false, fiches:false, ouvrir:false }, prevu = 0;
  const toutRecu = () => Object.values(recu).every(Boolean);
  // Claude n'annonce les données d'une page que sur le web et l'ordinateur : l'application du téléphone peut ne pas les donner.
  const siCaDure = tactile && /\bClaude\//.test(navigator.userAgent) ? 'Si ça dure, ouvre cette page dans le navigateur du téléphone : l’application Claude n’a peut-être pas accès à ses données.' : 'Si ça dure, recharge la page.';

  /** Ce que la page dit quand elle n'a rien à dessiner : chargement, panne, ou rien en cours. */
  const annoncer = (titre, suite, etat = 'repos') => {
    const v = $('#vide'); v.hidden = !titre;
    if (titre) ecrire(v, `${tete(etat, true).replace('<svg', '<svg width="84" height="84"')}<b>${esc(titre)}</b><span>${esc(suite)}</span>`);
  };

  /* Le PC lit `app/ouvrir` : souvent pendant qu'on se sert de la page, rarement sinon. Une écriture à la fois ;
     `update` garde ce que les autres champs disent. `set` crée le document la première fois ; s'il le réécrit, il redonne
     les retraits, que le PC n'a peut-être pas encore lus. */
  let base = null, signale = 0, derniere = Promise.resolve(), miens = [];
  const lesRetraits = () => retraitsDe(retraits, miens);
  const noter = dire => derniere = derniere.catch(() => {}).then(() => { const d = base.doc('app/ouvrir'), champs = dire(); return d.update(champs).catch(() => d.set({ retraits:lesRetraits(), ...champs })); });
  const signaler = () => {
    if (!base || !page.parLePc || Date.now() - signale < 60e3 || ouvertureIci({ lien:'local_00000000-0000-4000-8000-000000000000' }).genre !== 'relais') return;
    const vue = signale = Date.now(); noter(() => ({ vue })).catch(() => { signale = 0; });
  };
  // Cachée ici aussitôt, sans attendre le PC, qui peut être éteint : la demande reste dans le document, pour lui et pour les autres pages ouvertes.
  page.retirer = async (...demandes) => {
    const nouveaux = demandes.flatMap(({ ids, le }) => ids.map(id => ({ id, le:Math.max(Date.now(), le) })));
    miens.push(...nouveaux); redessiner();
    if (base) await noter(() => ({ retraits:lesRetraits() })).catch(e => { miens = miens.filter(r => !nouveaux.includes(r)); redessiner(); throw e; });
  };
  for (const geste of ['pointermove', 'pointerdown', 'keydown']) addEventListener(geste, signaler, { passive:true });

  function redessiner() {
    if (!toutRecu()) return;
    TACHES = tachesDe(app, fiches, Date.now(), lesRetraits());
    leverLesFiltresVides();
    const { estPerimee, minutes } = fraicheur(app, Date.now()), nuage = app?.nuage?.auRepos;
    const repos = app?.auRepos ? pluriel(app.auRepos, 'conversation', 'conversations') + ' au repos' + (nuage ? `, ${nuage} dans le cloud` : '') : nuage ? pluriel(nuage, 'session cloud', 'sessions cloud') + ' au repos' : '';
    page.parLePc = app?.ouvre === true && !estPerimee; if (!signale) signaler();
    if (demandee && app?.ouverte === demandee.numero) demandee = null;   // le PC l'a ouverte
    $('#alerte').hidden = !estPerimee || !app;
    if (estPerimee && app) ecrire($('#alerte'), `Dernières nouvelles il y a ${duree(minutes)} : le PC est éteint, ou aucune conversation n’y est ouverte. Sinon, tape /suivi dans l’une d’elles : elle dira pourquoi.`);
    $('#fraicheur').textContent = !app ? 'Aucune nouvelle encore' : estPerimee ? 'Pas à jour' : 'À jour' + (repos ? ', ' + repos : '');
    const j = app?.jauge, p = Math.max(0, Math.min(100, Math.round(j?.pourcent)));
    ecrire($('#limite'), Number.isFinite(p) ? `<span>Limite<span> de la semaine</span></span> <i style="--p:${p}%"></i><b>${p}&nbsp;%</b>` : '');
    $('#limite').title = j?.remiseAZero > Date.now() ? 'Remise à zéro ' + quand(j.remiseAZero) : '';
    if (!app && !TACHES.length) annoncer('Rien reçu pour l’instant', 'Aucune conversation n’a encore écrit ici. Tape /suivi dans l’une d’elles : elle dira pourquoi.');
    else if (app?.enDoute && !TACHES.length) annoncer('Rien n’est montré pour l’instant', 'Le réglage « caches » du suivi est vide, ou nomme un groupe introuvable. Tape /suivi dans une conversation : elle dira quoi corriger.', 'bloque');
    else annoncer(TACHES.length ? '' : 'Rien en cours', repos ? repos[0].toUpperCase() + repos.slice(1) + '.' : 'Aucune conversation ouverte.');
    $('#scene').classList.toggle('sans-tache', !TACHES.length);
    dessinerBarre(); if (page.vue) vues[page.vue].maj(); if (page.choisie) dessinerDetail();
  }
  // Plusieurs documents changent souvent ensemble : un seul dessin pour tous.
  const bientot = () => { if (!prevu) prevu = setTimeout(() => { prevu = 0; redessiner(); }, 60); };

  const panne = () => {
    if (toutRecu()) return void setTimeout(brancher, 15e3);   // on garde à l'écran les dernières nouvelles
    annoncer('La base de cette page ne répond pas', 'Nouvel essai dans 15 secondes. ' + siCaDure, 'bloque'); setTimeout(brancher, 15e3);
  };
  async function brancher() {
    if (!window.claude?.use) {   // ouverte depuis le disque : des données inventées
      await new Promise((ok, non) => { const s = document.createElement('script'); s.src = 'exemple.js'; s.onload = ok; s.onerror = non; document.head.append(s); }).catch(() => {});
      if (typeof exemple !== 'function') return annoncer('Cette page se lit dans Claude', 'Ouvre-la depuis claude.ai ou l’application.', 'bloque');
      ({ app, fiches } = exemple()); recu = { app:true, fiches:true, ouvrir:true }; return redessiner();
    }
    try {
      const db = await window.claude.use('db'); if (!db) return panne();
      base = db; page.demander = (id, numero) => { const le = Date.now(); return noter(() => ({ vue:le, id, le, numero })); };
      let estTombee = false; const tomber = () => { if (!estTombee) { estTombee = true; stops.forEach(s => s?.()); panne(); } }, stops = [];
      stops.push(db.doc('app/etat').onSnapshot(s => { app = s.exists ? s.data() : null; recu.app = true; bientot(); }, tomber));
      stops.push(db.collection('sessions').onSnapshot(s => { fiches = Object.fromEntries(s.docs.map(d => [d.id, d.data()])); recu.fiches = true; bientot(); }, tomber));
      stops.push(db.doc('app/ouvrir').onSnapshot(s => { retraits = s.exists ? s.data().retraits : []; recu.ouvrir = true; bientot(); }, tomber));
    } catch { panne(); }
  }

  /* La fenêtre à part : l'application Claude installe la page comme un programme de l'ordinateur, avec son raccourci.
     Ailleurs, dans un navigateur ou sur un téléphone, rien de tout cela n'existe et le bouton reste caché. */
  async function preparerLaFenetre() {
    const bureau = await window.claude?.use?.('desktop').catch(() => null);
    if (bureau?.window) return habiterLaFenetre(bureau);
    const { install } = bureau ?? {}, bouton = $('#fenetre'); let etat;
    if (!install) return;
    const relire = async () => { etat = await install.state().catch(() => 'unavailable'); bouton.hidden = !(etat === 'available' || etat === 'installed' && install.open); };
    bouton.onclick = async () => {
      bouton.disabled = true; $('#refus').hidden = true;
      // Demandé sans rien attendre avant : l'application n'écoute qu'un vrai clic.
      const reponse = await install[etat === 'installed' ? 'open' : 'request']().catch(() => 'failed');
      await relire(); bouton.disabled = false; $('#refus').hidden = !['failed', 'unavailable'].includes(reponse);
    };
    await relire();
  }
  async function habiterLaFenetre({ app:{ dock }, window:fenetre }) {
    dock.setIcon(icone()).catch(console.error);
    // La Carte y tient sur deux colonnes. Toujours les mêmes options : d'autres recréeraient la fenêtre et rechargeraient la page.
    const taille = { width:1720, height:1000 }, { applied, reloading } = await fenetre.setOptions({ ...taille, minWidth:400, minHeight:420 }).catch(() => ({}));
    if (reloading) return;
    // L'application ne retient pas où elle était : la page s'en souvient, sur ce PC. Hors écran, l'application la ramène.
    let place = null; try { place = localStorage.getItem('fenetre'); } catch {}
    const placer = async () => { if (place) await fenetre.setBounds(JSON.parse(place)); else if (applied === 'next_open') await fenetre.place({ anchor:'center', ...taille }); };
    // Refusé tant qu'elle est cachée, pendant l'installation : elle se place dès qu'elle se montre.
    for (let i = 0; i < 60 && !await placer().then(() => true, () => false); i++) await new Promise(ok => setTimeout(ok, 1e3));
    setInterval(async () => {
      const ici = JSON.stringify(await fenetre.getBounds().catch(() => null));
      if (ici !== 'null' && ici !== place) try { localStorage.setItem('fenetre', place = ici); } catch {}
    }, 3e3);
  }

  $('#domaine').onchange = e => filtrer('domaine', e.target.value);
  $('#comptes').onclick = e => { const b = e.target.closest('button'); if (b) filtrer('etat', page.etat === b.dataset.etat ? '' : b.dataset.etat); };
  $('#vue').onclick = () => montrer(page.vue === 'plateau' ? 'carte' : 'plateau');
  addEventListener('hashchange', () => montrer(location.hash.slice(1), true));
  $('#tout').onclick = proposerMenage; $('#menage .oui').onclick = retirerTout; $('#menage .non').onclick = fermerMenage;
  addEventListener('keydown', e => { if (e.key === 'Escape' && page.choisie && !$('#menage').open) choisir(null); });
  annoncer('Lecture de tes conversations', 'Un instant.', 'travail');
  setTimeout(() => { if (!toutRecu()) annoncer('Toujours rien reçu', 'La page continue d’essayer. ' + siCaDure, 'travail'); }, 10e3);
  montrer(location.hash.slice(1) || 'carte', true);
  brancher(); preparerLaFenetre();
  setInterval(redessiner, 20e3);   // les durées avancent, et des nouvelles trop vieilles se voient
}
