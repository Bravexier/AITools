/* ---------- La ligne d'une tâche, dans son détail : un plan de métro lu de haut en bas ----------
   En haut ce qui est fait, puis « maintenant », puis ce qui reste. Des étapes menées en même temps dédoublent la voie. */
const STATION = { faite:'fini', en_cours:'travail', programmee:'programmee', en_attente:'attente', bloquee:'bloque' };
const VOIE0 = 13, ECART_VOIES = 15, VOIES_MAX = 5;

/** Qui est à quelle station : ceux que leur mission y rattache ; les autres montent à la station en cours qui n'a personne. */
function passagers(t, ici) {
  const m = new Map(ici.map(s => [s, t.agents.filter(a => a.etape === s.id && a.etat !== 'fini')])), poses = new Set([...m.values()].flat());
  const reste = t.agents.filter(a => !poses.has(a) && a.etat === 'travail'), libre = ici.find(s => !m.get(s).length) || ici[0];
  if (libre && reste.length) m.set(libre, m.get(libre).concat(reste));
  return m;
}

function ligneHtml(t) {
  const tout = [...t.sousTaches, ...t.livraison], de = (...e) => tout.filter(s => e.includes(s.etat)), faits = de('faite'), suite = de('programmee');
  let ici = de('en_cours', 'en_attente', 'bloquee');
  if (!tout.length) ici = [{ etat:{ attente:'en_attente', bloque:'bloquee', fini:'faite', travail:'en_cours' }[t.etat] ?? 'programmee', titre:t.etat === 'fini' ? 'Finie, à lire' : 'Sans plan déclaré', seul:t.etat !== 'fini' }];
  else if (t.etat === 'attente' && !ici.length) ici = [{ etat:'en_attente', titre:'Ta réponse' }];
  else if (t.etat === 'fini' && !ici.length) ici = [{ etat:'faite', titre:'Finie, à lire' }];
  const vagues = [...new Set(suite.map(s => s.vague))].sort((a, b) => a - b).map(v => suite.filter(s => s.vague === v));
  const large = Math.min(VOIES_MAX, Math.max(ici.length, 1, ...vagues.map(v => v.length)));
  const bord = l => l.length ? `<span class="bord">${l.map(a => `<span title="${esc(a.mission || '')}">${tete(a.etat)}${esc(nomAgent(a.type, t))}</span>`).join('')}</span>` : '';
  // Une étape « en cours » dont personne ne s'occupe prend la couleur de sa tâche : elle attend, elle est bloquée ou en pause.
  const couleur = s => s.etat === 'en_cours' && t.etat !== 'travail' ? (t.etat === 'fini' ? 'pause' : t.etat) : STATION[s.etat];
  let g = 0; const rangs = [];
  const poser = (groupe, sorte, corps) => { g++; groupe.forEach((s, i) => rangs.push(`<li class="${sorte}${s.seul ? ' seul' : ''} e-${couleur(s)}${groupe.length > 1 ? (i ? '' : ' ouvre') + (i === groupe.length - 1 ? ' ferme' : '') : ''}" data-g="${g}" data-voie="${Math.min(i, VOIES_MAX - 1)}"><i class="pt"></i>${corps(s, i)}${i ? '<span class="lu">En même temps que la précédente.</span>' : ''}</li>`)); };

  faits.forEach(s => poser([s], 'fait', s => `<span class="nom">${esc(s.titre)}</span><time>${s.temps ? duree(s.temps) : ''}</time>`));
  if (faits.length && (ici.length || vagues.length)) rangs.push(`<li class="mnt"><span>maintenant, ${heure(Date.now())}</span></li>`);
  const m = passagers(t, ici);
  if (ici.length) poser(ici, 'ici', s => { const c = s.compteur, temps = s.passe != null ? `depuis ${duree(s.passe)}${s.minutes ? `, prévu ${duree(s.minutes)}` : ''}` : s.minutes ? `prévu ${duree(s.minutes)}` : '';
    return `<span class="nom">${esc(s.titre)}${temps ? `<small>${temps}</small>` : ''}${c ? `<small class="compte">${c.total ? `<i style="--p:${Math.max(0, Math.min(100, Math.round(c.valeur / c.total * 100)))}%"></i>` : ''}${esc(c.libelle.toLowerCase())} ${c.libelle === 'Avancement' ? c.valeur + '&nbsp;%' : c.valeur + (c.total ? ' sur ' + c.total : '')}</small>` : ''}${bord(m.get(s))}</span>`; });
  vagues.forEach(v => poser(v, 'apres', s => `<span class="nom">${esc(s.titre)}${bord(s.agents.map(type => ({ type, etat:'programmee' })))}</span><time>${s.minutes ? duree(s.minutes) : ''}</time>`));
  const fin = t.reste ? { travail:`Fin <b>${finDans(t.reste)}</b>`, attente:`Encore ${duree(t.reste)} après ta réponse`, bloque:`Encore ${duree(t.reste)} une fois débloquée`, programmee:`Encore ${duree(t.reste)} à la reprise`, pause:`Encore ${duree(t.reste)} à la reprise` }[t.etat] : '';
  if (fin || vagues.length) rangs.push(`<li class="fin" data-g="fin" data-voie="0"><i class="pt"></i><span class="nom">${fin || 'Fin'}</span></li>`);
  return `<div class="metro e-${t.etat}" style="--m:${VOIE0 + (large - 1) * ECART_VOIES + 19}px"><svg aria-hidden="true"></svg><ol>${rangs.join('')}</ol></div>`;
}

// Le tracé se cale sur les rangs une fois posés : un titre long prend deux lignes, la voie suit.
function tracerLigne(hote) {
  const svg = $('svg', hote), lis = [...hote.querySelectorAll('li[data-g]')]; if (!lis.length) return;
  const x = v => VOIE0 + v * ECART_VOIES, yDe = li => li.offsetTop + $('.pt', li).offsetTop + $('.pt', li).offsetHeight / 2;
  const groupes = [...new Set(lis.map(l => l.dataset.g))].map(g => lis.filter(l => l.dataset.g === g));
  let traits = '', points = '', sortie = null, seul = lis.length === 1;
  const trait = (d, c) => { if (c !== 'vif') traits += `<path class="${c}" d="${d}"/>`; else traits += `<path class="vif" d="${d}"/><path class="flux" d="${d}"/>`; };
  groupes.forEach(gr => {
    const sorte = gr[0].classList.contains('fait') ? 'fait' : gr[0].classList.contains('ici') ? 'ici' : 'apres';
    const etat = li => [...li.classList].find(c => c.startsWith('e-')), entree = sorte === 'fait' ? 'fait' : sorte === 'ici' ? 'vif' : 'apres';
    if (gr.length === 1) {
      const y = yDe(gr[0]); if (sortie !== null) trait(`M${x(0)} ${sortie}V${y}`, entree); else if (seul) trait(`M${x(0)} ${y}V${y + 40}`, 'inconnu'); sortie = y;
    } else {
      const haut = gr[0].offsetTop + 2, der = gr[gr.length - 1], bas = der.offsetTop + der.offsetHeight - 1;
      if (sortie !== null) trait(`M${x(0)} ${sortie}V${haut}`, entree);
      gr.slice().reverse().forEach(li => { const v = +li.dataset.voie, y = yDe(li), xv = x(v);   // la voie principale en dernier, donc dessus
        trait(v ? `M${xv} ${y}V${bas - 15}C${xv} ${bas - 6} ${x(0)} ${bas - 9} ${x(0)} ${bas}` : `M${xv} ${y}V${bas}`, 'apres');
        trait(v ? `M${x(0)} ${haut}C${x(0)} ${haut + 9} ${xv} ${haut + 6} ${xv} ${haut + 15}V${y}` : `M${xv} ${haut}V${y}`, entree); });
      sortie = bas;
    }
    gr.forEach(li => { const cx = x(+li.dataset.voie), cy = yDe(li);
      points += li.classList.contains('fin') ? `<path class="bout" d="M${cx - 8} ${cy}h16"/>` : sorte === 'fait' ? `<circle class="fait" cx="${cx}" cy="${cy}" r="4.6"/>` : sorte === 'ici' ? `<circle class="aura ${etat(li)}" cx="${cx}" cy="${cy}" r="13"/><circle class="ici ${etat(li)}" cx="${cx}" cy="${cy}" r="7"/>` : `<circle class="apres" cx="${cx}" cy="${cy}" r="5.4"/>`; });
  });
  svg.setAttribute('width', hote.clientWidth); svg.setAttribute('height', hote.clientHeight); svg.innerHTML = traits + points;
}
