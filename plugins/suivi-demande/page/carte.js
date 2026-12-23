/* ---------- Vue « Carte » : toi au centre, les tâches autour, leurs équipes au bout ----------
   Rien ne change de colonne ni de rang quand un état change ; seul le panneau « Toi » trie par urgence. */
vues.carte = (() => {
  const hote = $('#v-carte'), ECART = 24;
  hote.innerHTML = '<div class="monde"><div class="toi holo"></div><svg class="cables" aria-hidden="true"></svg></div>';
  const monde = $('.monde', hote), svg = $('.cables', hote), toi = $('.toi', hote);
  toi.onclick = e => {
    const b = e.target.closest('.ask'); if (!b) return;
    cliquer(b.dataset.id);
    const n = poses.get(b.dataset.id)?.noeud.getBoundingClientRect(), v = hote.getBoundingClientRect();   // sa tâche vient à l'écran si elle n'y est pas
    if (n && (mode === 'deux' || mode === 'cote') && (n.top < v.top || n.bottom > v.bottom)) hote.scrollBy({ top:n.top + n.height / 2 - v.top - v.height / 2, behavior:calme ? 'auto' : 'smooth' });
  };
  /** Les nœuds déjà posés, par tâche : on met à jour leur contenu, on ne les recrée pas. */
  const poses = new Map();
  /** La colonne de chaque groupe, donnée à son arrivée puis gardée. */
  const colonnes = new Map();
  let blocs = [], mode = '';

  function construire() {
    const liste = visibles(), ids = new Set(liste.map(t => t.id));
    poses.forEach((p, id) => { if (!ids.has(id)) { p.noeud.remove(); p.equipe.remove(); poses.delete(id); } });
    blocs = liste.map(t => {
      let p = poses.get(t.id);
      if (!p) { p = { noeud:el('<button></button>'), equipe:el('<ul class="equipe"></ul>') }; p.noeud.onclick = p.equipe.onclick = () => cliquer(t.id); poses.set(t.id, p); monde.append(p.noeud, p.equipe); }
      const vifs = t.agents.filter(a => a.etat === 'travail'), partis = t.agents.filter(a => a.etat !== 'travail'), n = partis.length + t.anciens;
      p.noeud.className = 'noeud holo e-' + t.etat;
      ecrire(p.noeud, `${buste(t)}<span><b>${esc(t.titre)}</b><span class="el">${esc(ligneEtat(t))}</span>${DEMANDES.includes(t.etat) ? '' : `<span class="ac">${esc(ligneAction(t))}</span>`}</span>`);
      ecrire(p.equipe, vifs.map(a => ficheAgent(a, t)).join('') + (n ? `<li class="finis"><span class="tas">${partis.slice(0, 4).map(a => tete(a.etat)).join('') || tete('fini')}</span>${esc(bilanEquipe(t, partis))}</li>` : ''));
      p.equipe.hidden = !vifs.length && !n;
      return { t, vifs, noeud:p.noeud, equipe:p.equipe.hidden ? null : p.equipe };
    });
    // L'ordre du clavier suit celui de l'écran ; on ne touche au document que s'il a changé.
    if ([...monde.querySelectorAll('.noeud')].some((n, i) => n !== blocs[i].noeud)) blocs.forEach(b => { const p = poses.get(b.t.id); monde.append(p.noeud, p.equipe); });

    const asks = parUrgence(liste).filter(t => DEMANDES.includes(t.etat)), nb = e => asks.filter(t => t.etat === e).length, na = nb('attente'), nr = nb('bloque'), nf = nb('fini');
    const bilan = [na && (na > 1 ? na + ' tâches t’attendent' : 'une tâche t’attend'), nr && (nr > 1 ? nr + ' sont bloquées' : 'une est bloquée'), nf && (nf > 1 ? nf + ' sont à lire' : 'une est à lire')].filter(Boolean).join(', ') || (page.etat || page.domaine ? 'aucune demande dans ce filtre' : 'rien ne t’attend');
    const actif = toi.contains(document.activeElement) && document.activeElement.dataset.id;
    if (ecrire(toi, `<h2>Toi</h2><p>${esc(bilan[0].toUpperCase() + bilan.slice(1))}.</p>${asks.length ? `<ul>${asks.map(t => `<li><button class="ask holo e-${t.etat}" data-id="${esc(t.id)}"><b>${esc(t.titre)}</b><span>${esc(t.etat === 'fini' ? 'Finie, à lire.' : ligneAction(t))}</span>${t.etat === 'fini' ? '' : `<i>depuis ${duree(t.depuis)}</i>`}</button></li>`).join('')}</ul>` : ''}`) && actif) $(`[data-id="${CSS.escape(actif)}"]`, toi)?.focus({ preventScroll:true });
  }

  const poser = (n, x, y, l) => { n.style.left = x + 'px'; n.style.top = y + 'px'; if (l) n.style.width = l + 'px'; };
  const courbe = (x1, y1, x2, y2) => { const d = (x2 - x1) * .52; return `M${x1} ${y1}C${x1 + d} ${y1} ${x2 - d} ${y2} ${x2} ${y2}`; };
  const coude = (x1, y1, x2, y2, r = 14) => `M${x1} ${y1}V${y2 - r}Q${x1} ${y2} ${x1 + r} ${y2}H${x2}`;
  const cable = (d, sorte, etat, id, prise) => `<g class="e-${etat} ${sorte}" data-id="${esc(id)}">${prise ? `<circle cx="${prise[0]}" cy="${prise[1]}" r="4"/>` : ''}${sorte === 'vif' || sorte === 'retour' ? `<path class="halo" d="${d}"/>` : ''}<path class="fil" d="${d}"/>${sorte === 'vif' || sorte === 'retour' ? `<path class="flux" d="${d}"/>` : ''}</g>`;
  // Sens du courant : de toi ou du chef vers la tâche (vif), ou de la tâche vers toi (retour).
  const sorteToi = t => t.etat === 'attente' ? 'retour' : t.etat === 'travail' ? 'calme' : t.etat === 'programmee' || t.etat === 'pause' ? 'dort' : 'rendu';
  const prise = (b, yT, hT, i, n) => { const ask = toi.querySelector(`[data-id="${CSS.escape(b.t.id)}"]`); return ask ? yT + ask.offsetTop + ask.offsetHeight / 2 : yT + 34 + (hT - 68) * (n > 1 ? i / (n - 1) : .5); };
  const nommer = (g, x, y) => { const z = el(`<span class="zone">${esc(g[0])}</span>`); monde.append(z); poser(z, x, y); return z; };
  // Les tâches arrivent déjà dans l'ordre : groupes de la barre latérale, puis date de création.
  const domaines = l => { const m = new Map(); l.forEach(b => { if (!m.has(b.t.domaine)) m.set(b.t.domaine, []); m.get(b.t.domaine).push(b); }); return [...m]; };

  /** Deux colonnes équilibrées au premier dessin ; ensuite chaque groupe garde la sienne, sauf si un côté s'est vidé. */
  function repartir(groupes, haut) {
    if (groupes.length === 1 && groupes[0][1].length > 1) {   // un seul groupe à l'écran : il se partage
      const [nom, l] = groupes[0], moitie = Math.ceil(l.length / 2); colonnes.clear();
      return [[[nom, l.slice(0, moitie)]], [[nom, l.slice(moitie)]]];
    }
    const noms = new Set(groupes.map(g => g[0])); colonnes.forEach((_, nom) => { if (!noms.has(nom)) colonnes.delete(nom); });
    const placer = () => { const ht = [0, 0]; groupes.forEach(g => { if (colonnes.has(g[0])) ht[colonnes.get(g[0])] += haut(g); });
      groupes.filter(g => !colonnes.has(g[0])).sort((a, b) => haut(b) - haut(a)).forEach(g => { const c = ht[0] <= ht[1] ? 0 : 1; colonnes.set(g[0], c); ht[c] += haut(g); }); };
    placer(); if (groupes.length > 1 && new Set(colonnes.values()).size < 2) { colonnes.clear(); placer(); }
    return [0, 1].map(c => groupes.filter(g => colonnes.get(g[0]) === c));
  }

  function disposer() {
    const W = hote.clientWidth, H = hote.clientHeight; if (!W) return;
    monde.querySelectorAll('.zone').forEach(z => z.remove());
    mode = W >= 1400 ? 'deux' : W >= 860 ? 'cote' : W >= 560 ? 'haut' : 'pile';
    const u = Math.max(0, Math.min(1, (W - 1400) / 200));
    const lT = mode === 'deux' ? 262 + 22 * u : mode === 'cote' ? Math.max(250, Math.min(320, W * .245)) : Math.min(W - 24, 760), lN = mode === 'pile' ? W - 74 : mode === 'haut' ? Math.min(290, W * .43) : mode === 'deux' ? 246 + 18 * u : Math.max(246, Math.min(300, W * .235));
    const lA = mode === 'deux' ? 186 + 20 * u : mode === 'cote' ? Math.min(330, W - lT - lN - 172) : mode === 'haut' ? W - 72 - lN - 42 - 12 : W - 108;
    toi.style.width = lT + 'px'; toi.classList.toggle('large', mode === 'haut');
    blocs.forEach(b => { b.noeud.style.width = lN + 'px'; if (b.equipe) { b.equipe.style.width = lA + 'px'; b.equipe.classList.remove('a-gauche'); } });
    blocs.forEach(b => { b.hn = b.noeud.offsetHeight; b.he = b.equipe ? b.equipe.offsetHeight : 0; b.h = mode === 'pile' ? b.hn + (b.he ? b.he + 12 : 0) : Math.max(b.hn, b.he); });
    const hT = toi.offsetHeight, groupes = domaines(blocs), hG = g => 25 + g[1].reduce((s, b) => s + b.h + 13, -13) + ECART;
    let k = 1, traits = '', hauteur = 0;
    const fil = (b, x, y) => {   // du chef vers son équipe
      if (!b.equipe) return ''; const bords = [...b.equipe.children].map(li => ({ y:b.ye + li.offsetTop + li.offsetHeight / 2, vif:li.classList.contains('agent') }));
      return bords.map((p, i) => cable(b.trace(x, y, p.y), p.vif ? 'vif' : 'rendu', p.vif ? b.vifs[i].etat : 'fini', b.t.id)).join('');
    };

    if (mode === 'deux') {
      const cotes = repartir(groupes, hG), ht = cotes.map(gs => gs.reduce((s, g) => s + hG(g), 0));
      const besoin = Math.max(ht[0], ht[1], hT + ECART) - ECART + 44;
      // Par crans : une équipe qui gagne un agent ne redimensionne pas toute la carte.
      k = 1 + Math.floor(Math.max(0, Math.min(W / (1396 + 130 * u), H / besoin, 1.36) - 1) / .12 + .001) * .12;
      const w = W / k, h = Math.max(H / k, besoin), libre = w - lT - 2 * (lN + lA) - 36, gA = Math.max(66, Math.min(150, libre * .29)), gB = Math.max(46, Math.min(110, libre * .21));
      const xT = w / 2 - lT / 2, yT = Math.max(18, Math.min((hote.scrollTop + H / 2) / k - hT / 2, h - hT - 18)); poser(toi, xT, yT); hauteur = h;
      cotes.forEach((gs, c) => {
        const g0 = c === 0, xN = g0 ? xT - gA - lN : xT + lT + gA, xE = g0 ? xN - gB - lA : xN + lN + gB;
        let y = Math.max(20, h / 2 - (ht[c] - ECART) / 2);
        const tot = gs.reduce((s, g) => s + g[1].length, 0); let rang = 0;
        gs.forEach(g => {
          const z = nommer(g, xN + 34, y + (g[1][0].h - g[1][0].hn) / 2 - 1); y += 25;
          g[1].forEach(b => {
            const cy = y + b.h / 2; b.zone = z; poser(b.noeud, xN, cy - b.hn / 2);
            if (b.equipe) { b.equipe.classList.toggle('a-gauche', g0); b.ye = cy - b.he / 2; poser(b.equipe, xE, b.ye); b.trace = (x, y0, y1) => g0 ? courbe(x, y0, xE + lA + 5, y1) : courbe(x, y0, xE - 5, y1); }
            const yA = prise(b, yT, hT, rang, tot), xP = g0 ? xT - 5 : xT + lT + 5;
            traits += cable(courbe(xP, yA, g0 ? xN + lN : xN - 24, cy), sorteToi(b.t), b.t.etat, b.t.id, [xP, yA]) + fil(b, g0 ? xN - 24 : xN + lN, cy);
            y += b.h + 13; rang++;
          }); y += ECART - 13;
        });
      });
    } else if (mode === 'cote') {
      const besoin = groupes.reduce((s, g) => s + hG(g), 24), h = Math.max(H, besoin); hauteur = h;
      const xN = 20 + lT + 84, xE = xN + lN + 40; let y = Math.max(16, h / 2 - (besoin - 24) / 2), rang = 0;
      const yT = Math.max(16, Math.min(hote.scrollTop + H / 2 - hT / 2, h - hT - 16)); poser(toi, 16, yT);
      groupes.forEach(g => { const z = nommer(g, xN + 34, y + (g[1][0].h - g[1][0].hn) / 2 - 1); y += 25;
        g[1].forEach(b => { const cy = y + b.h / 2; b.zone = z; poser(b.noeud, xN, cy - b.hn / 2);
          if (b.equipe) { b.ye = cy - b.he / 2; poser(b.equipe, xE, b.ye); b.trace = (x, y0, y1) => courbe(x, y0, xE - 5, y1); }
          const yA = prise(b, yT, hT, rang, blocs.length);
          traits += cable(courbe(21 + lT, yA, xN - 24, cy), sorteToi(b.t), b.t.etat, b.t.id, [21 + lT, yA]) + fil(b, xN + lN, cy); y += b.h + 13; rang++; }); y += ECART - 13; });
    } else {
      const xN = mode === 'pile' ? 62 : 72, xE = mode === 'pile' ? 96 : xN + lN + 42; poser(toi, 12, 12); let y = 12 + hT + 20;
      groupes.forEach(g => { const z = nommer(g, xN + 34, y + (mode === 'pile' ? 0 : (g[1][0].h - g[1][0].hn) / 2) - 1); y += 25;
        g[1].forEach(b => { const cy = mode === 'pile' ? y + b.hn / 2 : y + b.h / 2, yb = y; b.zone = z; poser(b.noeud, xN, cy - b.hn / 2);
          if (b.equipe) { b.ye = mode === 'pile' ? y + b.hn + 12 : cy - b.he / 2; poser(b.equipe, xE, b.ye); b.trace = mode === 'pile' ? (x, y0, y1) => coude(xN + 26, yb + b.hn, xE - 5, y1, 10) : (x, y0, y1) => courbe(x, y0, xE - 5, y1); }
          traits += cable(coude(b.t.etat === 'attente' ? 21 : 28, 12 + hT, xN - 24, cy, 9), sorteToi(b.t), b.t.etat, b.t.id) + fil(b, xN + lN, cy); y += b.h + 14; }); y += ECART - 14; });
      hauteur = y;
    }
    monde.style.transform = k === 1 ? '' : `scale(${k.toFixed(3)})`; monde.style.width = W / k + 'px'; monde.style.height = hauteur + 'px';
    monde.style.marginBottom = k === 1 ? '' : hauteur * (k - 1) + 'px';
    svg.setAttribute('width', W / k); svg.setAttribute('height', hauteur);
    // L'ordre du dessin : les câbles calmes dessous, ceux qui t'attendent dessus.
    if (ecrire(svg, traits)) [...svg.children].filter(g => g.matches('.vif')).concat([...svg.children].filter(g => g.matches('.retour'))).forEach(g => svg.append(g));
    marquer();
  }
  function marquer() {
    const id = page.choisie;
    blocs.forEach(b => { const p = !!id && b.t.id !== id; b.noeud.classList.toggle('pale', p); b.equipe?.classList.toggle('pale', p); b.noeud.setAttribute('aria-expanded', b.t.id === id); });
    svg.querySelectorAll('g').forEach(g => g.classList.toggle('pale', !!id && g.dataset.id !== id));
    // Le détail couvre la droite : on décale la carte juste assez pour garder la tâche choisie à l'écran.
    const b = blocs.find(x => x.t.id === id); let dx = 0;
    if (b && hote.clientWidth > 860) { const k = monde.getBoundingClientRect().width / monde.offsetWidth || 1, droite = Math.max(b.noeud.offsetLeft + b.noeud.offsetWidth, b.equipe ? b.equipe.offsetLeft + b.equipe.offsetWidth : 0) * k; dx = Math.min(0, hote.clientWidth - 408 - 24 - droite); }
    monde.style.translate = dx ? dx + 'px 0' : '';
  }
  monde.style.transition = calme ? '' : 'translate .3s ease-out';
  new ResizeObserver(() => { if (!hote.hidden) disposer(); }).observe(hote);
  hote.addEventListener('scroll', () => { if (mode === 'cote' || mode === 'deux') disposer(); }, { passive:true });   // « Toi » reste au milieu de l'écran
  document.fonts?.ready.then(() => { if (!hote.hidden) disposer(); });
  return { maj(estFiltre) { if (estFiltre) colonnes.clear(); construire(); disposer(); }, choix:marquer };
})();
