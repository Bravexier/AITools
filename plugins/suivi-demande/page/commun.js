/* ---------- Outils communs ---------- */
const $ = (s, r = document) => r.querySelector(s);
// Échappe, et pose les espaces insécables du français : « 21 h ? » ne se coupe pas en fin de ligne.
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
  .replace(/ (?=[?!:»%])|(?<=«) |(?<=\d) (?=(?:h|min|jours?)\b)|(?<=\d h) (?=\d)/g, '\u00a0');
const el = html => { const g = document.createElement('template'); g.innerHTML = html.trim(); return g.content.firstElementChild; };
// N'écrit que ce qui a changé : une animation en cours ne repart pas de zéro à chaque nouvelle.
const dernier = new WeakMap();
const ecrire = (n, html) => { if (dernier.get(n) === html) return false; dernier.set(n, html); n.innerHTML = html; return true; };
const calme = matchMedia('(prefers-reduced-motion:reduce)').matches, tactile = matchMedia('(pointer:coarse)').matches;
const aPart = matchMedia('(display-mode:standalone)').matches;   // une fenêtre sans onglets, pour cette page seule
const pluriel = (n, un, des) => n + ' ' + (n > 1 ? des : un);
const duree = m => m < 1 ? 'un instant' : m < 60 ? m + ' min' : m < 1440 ? Math.floor(m / 60) + ' h' + (m % 60 ? ' ' + String(m % 60).padStart(2, '0') : '') : m < 2880 ? 'un jour' : Math.floor(m / 1440) + ' jours';
const heure = ms => { const d = new Date(ms); return d.getHours() + ' h' + (d.getMinutes() ? ' ' + String(d.getMinutes()).padStart(2, '0') : ''); };
const jourDe = ms => { const j = Math.round((new Date(ms).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 864e5); return j === 0 ? '' : j === 1 ? 'demain ' : new Date(ms).toLocaleDateString('fr', j > 0 && j < 7 ? { weekday:'long' } : { day:'numeric', month:'long' }) + ' '; };
const quand = ms => jourDe(ms) + 'à ' + heure(ms);
const finDans = m => { const f = Math.ceil((Date.now() + m * 6e4) / 6e5) * 6e5; return jourDe(f) + 'vers ' + heure(f); };
const nomChef = t => t.chef || 'Claude';
// « equipe-tissus » dans l'équipe de « equipe-chef » : le préfixe commun ne dit rien, il saute.
const nomAgent = (type, t) => { const p = /^([a-z]+-)/.exec(t?.chef ?? '')?.[1]; return (p && type.startsWith(p) ? type.slice(p.length) : type).replace(/-/g, ' '); };
const ETATS = [['attente','t’attendent','t’attend'],['bloque','bloquées','bloquée'],['travail','travaillent','travaille'],['fini','finies, à lire','finie, à lire'],['programmee','programmées','programmée'],['pause','en pause','en pause']];
const RANG = Object.fromEntries(ETATS.map(([e], i) => [e, i]));
const DEMANDES = ['attente','bloque','fini'];
const parUrgence = l => l.slice().sort((a, b) => RANG[a.etat] - RANG[b.etat] || b.depuis - a.depuis);
const faites = t => t.sousTaches.filter(s => s.etat === 'faite').length;
const avancement = t => t.sousTaches.length ? faites(t) / t.sousTaches.length : null;

function ligneEtat(t, entiere) {
  if (sOuvre(t)) return 'Ouverture…';
  if (t.etat === 'attente') return 'T’attend depuis ' + duree(t.depuis);
  if (t.etat === 'bloque') return 'Bloquée depuis ' + duree(t.depuis);
  if (t.etat === 'programmee') return 'Reprend ' + quand(t.reprise);
  if (t.etat === 'fini') return entiere ? 'Finie il y a ' + duree(t.depuis) + ', à lire' : 'Finie, à lire';
  if (t.etat === 'pause') return t.fige ? 'Travaillait il y a ' + duree(t.fige) : 'En pause depuis ' + duree(t.depuis);
  return t.reste ? 'Encore ' + duree(t.reste) + ' environ' : 'Au travail depuis ' + duree(t.depuis);
}
function ligneAction(t) {
  if (t.etat === 'attente') return t.attente;
  if (t.etat === 'bloque') return t.blocage;
  if (t.etat === 'fini') return t.but || 'Son résultat est dans la conversation.';
  if (t.sansGroupe) return 'Range-la dans un groupe pour voir son plan';
  if (!t.sousTaches.length) return t.aFiche ? 'Sans plan déclaré' : t.nuage ? 'Son plan reste dans la session' : 'Plan et équipe non reçus';
  const c = t.sousTaches.filter(s => s.etat === 'en_cours'), s = c[0] || t.sousTaches.find(x => x.etat !== 'faite') || t.livraison.find(x => x.etat !== 'faite');
  return !s ? 'Toutes ses étapes sont faites' : s.court + (c.length > 1 ? ', et ' + pluriel(c.length - 1, 'autre', 'autres') : '');
}

/* La tête-écran de l'androïde ; l'expression double la couleur. */
const VISAGES = {
  travail:'<g class="yeux"><rect class="trait" x="22.5" y="26" width="5.4" height="10.5" rx="2.7"/><rect class="trait" x="36.1" y="26" width="5.4" height="10.5" rx="2.7"/></g><path class="fil" d="M28.5 42.5h7"/>',
  attente:'<rect class="trait" x="21.6" y="23.5" width="6.6" height="12.5" rx="3.3"/><rect class="trait" x="35.8" y="23.5" width="6.6" height="12.5" rx="3.3"/><ellipse class="trait" cx="32" cy="42" rx="3.6" ry="3.2"/>',
  fini:'<path class="fil" d="M21.5 32.5q3.7-6 7.4 0M35.1 32.5q3.7-6 7.4 0M26.5 39q5.5 5.6 11 0"/>',
  bloque:'<path class="fil" d="M22 26.5l6 7m0-7l-6 7M36 26.5l6 7m0-7l-6 7M26 42.5l3-2 3 2 3-2 3 2"/>',
  repos:'<path class="fil" d="M22 32.5h6.5M35.5 32.5H42"/>'
};
VISAGES.pause = VISAGES.repos;
VISAGES.programmee = '<circle class="fil" cx="32" cy="34" r="9.5"/><path class="fil" d="M32 28.5V34l4.2 2.6"/>';
const tete = (etat, claude) => `<svg class="tete e-${etat}${claude ? ' claude' : ''}" viewBox="0 0 64 64" aria-hidden="true">`
  + (etat === 'attente' ? '<g class="main"><rect x="60" y="14" width="9" height="36" rx="4.5"/><rect x="57.6" y="1" width="13.8" height="15" rx="6"/></g>' : '')
  + '<path class="antenne" d="M32 11V6"/><circle class="led" cx="32" cy="4.6" r="3"/><rect class="oreille" x="3.5" y="25" width="10" height="20" rx="5"/><rect class="oreille" x="50.5" y="25" width="10" height="20" rx="5"/>'
  + '<rect class="coque" x="8" y="10" width="48" height="48" rx="14"/><rect class="cadre" x="13" y="16.5" width="38" height="35" rx="9.5"/><rect class="ecran" x="15.4" y="18.9" width="33.2" height="30.2" rx="7.4"/>' + VISAGES[etat] + '</svg>';
/** La même tête en image, pour l'icône de la fenêtre à part : l'application ne prend qu'un PNG. */
function icone() {
  const c = Object.assign(document.createElement('canvas'), { width:256, height:256 }), g = c.getContext('2d');
  const bloc = (couleur, x, y, l, h, r) => { g.fillStyle = couleur; g.beginPath(); g.roundRect(x, y, l, h, r); g.fill(); };
  g.scale(4, 4); g.translate(0, 2);
  bloc('#aab0d2', 30.8, 5, 2.4, 7, 0); bloc('#2fc4ff', 29, 1.6, 6, 6, 3); bloc('#8674dd', 3.5, 25, 10, 20, 5); bloc('#8674dd', 50.5, 25, 10, 20, 5);
  bloc('#b9abff', 8, 10, 48, 48, 14); bloc('#0d1022', 13, 16.5, 38, 35, 9.5); bloc('#2fc4ff', 15.4, 18.9, 33.2, 30.2, 7.4);
  bloc('#071426', 21.8, 25, 6.4, 12, 3.2); bloc('#071426', 35.8, 25, 6.4, 12, 3.2); bloc('#071426', 27, 41.4, 10, 3.2, 1.6);
  return c.toDataURL('image/png');
}
const buste = t => { const p = avancement(t), C = 2 * Math.PI * 34;
  return `<span class="buste e-${t.etat}"><svg class="anneau" viewBox="0 0 72 72" aria-hidden="true"><circle class="fond" cx="36" cy="36" r="34"${p === null ? ' stroke-dasharray="3 7"' : ''}/>${p ? `<circle class="fait" cx="36" cy="36" r="34" stroke-dasharray="${(C * p).toFixed(1)} ${C.toFixed(1)}"/>` : ''}</svg>${tete(t.etat, !t.chef)}</span>`; };
const depuisAgent = (a, t) => a.etat === 'repos' && t.fige ? 'travaillait il y a ' + duree(t.fige) : ({ travail:'au travail depuis ', fini:'a fini il y a ', bloque:'en échec il y a ', repos:'arrêté, lancé il y a ' })[a.etat] + duree(a.depuis);
/** « 8 ont fini, 1 en échec, 2 arrêtés » ; seul, il est nommé. */
function bilanEquipe(t, partis) {
  const n = e => partis.filter(a => a.etat === e).length, fini = n('fini') + t.anciens, rate = n('bloque'), arrete = n('repos'), stop = t.fige ? 'au travail il y a ' + duree(t.fige) : null;
  if (partis.length === 1 && !t.anciens) return nomAgent(partis[0].type, t) + ({ fini:' a fini', bloque:' a échoué' }[partis[0].etat] ?? ', ' + (stop ?? 'arrêté'));
  return [fini && (fini > 1 ? fini + ' ont fini' : 'un a fini'), rate && rate + ' en échec', arrete && arrete + ' ' + (stop ?? (arrete > 1 ? 'arrêtés' : 'arrêté'))].filter(Boolean).join(', ');
}
const ficheAgent = (a, t, entiere) => `<li class="agent e-${a.etat}">${tete(a.etat)}<b>${esc(nomAgent(a.type, t))}</b><span title="${esc(a.mission)}">${esc(a.mission)}${entiere ? (a.mission ? ', ' : '') + depuisAgent(a, t) : ''}</span></li>`;

/* ---------- État de la page ---------- */
let TACHES = [];
const page = { vue:null, choisie:null, etat:'', domaine:'', parLePc:false, demander:async () => { throw new Error('Pas de base'); }, retirer:async () => {} };
const vues = {};
const visibles = () => TACHES.filter(t => (!page.etat || t.etat === page.etat) && (!page.domaine || t.domaine === page.domaine));

function dessinerBarre() {
  const dans = TACHES.filter(t => !page.domaine || t.domaine === page.domaine), hote = $('#comptes'), actif = hote.contains(document.activeElement) && document.activeElement.dataset.etat;
  const change = ecrire(hote, ETATS.map(([e, pl, sg]) => { const n = dans.filter(t => t.etat === e).length;
    return n ? `<button class="e-${e}" data-etat="${e}" aria-pressed="${page.etat === e}">${tete(e, true).replace('<svg', '<svg width="28" height="28"')}<b>${n}</b><span>${n > 1 ? pl : sg}</span></button>` : ''; }).join(''));
  if (change && actif) $(`[data-etat="${actif}"]`, hote)?.focus();
  ecrire($('#domaine'), '<option value="">Tous les groupes</option>' + [...new Set(TACHES.map(t => t.domaine))].map(d => `<option${d === page.domaine ? ' selected' : ''}>${esc(d)}</option>`).join(''));
  $('.domaine').hidden = !TACHES.length;
  $('#tout').hidden = !toutARetirer(visibles()).length; if ($('#menage').open) dessinerMenage();
}
/** Un filtre dont la dernière tâche vient de partir se lève tout seul : jamais d'écran vide par oubli. */
function leverLesFiltresVides() {
  if (page.etat && !visibles().length) page.etat = '';
  if (page.domaine && !visibles().length) page.domaine = '';
}
function filtrer(champ, valeur) {
  page[champ] = valeur; if (champ === 'domaine') page.etat = '';
  if (page.choisie && !visibles().some(t => t.id === page.choisie)) choisir(null);
  dessinerBarre(); vues[page.vue].maj(true);
}
/* La vue 3D n'arrive qu'au premier clic ; si elle ne peut pas démarrer, la Carte reste. */
const charger = attributs => new Promise((ok, non) => { const s = Object.assign(document.createElement('script'), attributs); s.onload = ok; s.onerror = () => non(new Error('Introuvable : ' + s.src)); document.head.append(s); });
const THREE_JS = { src:'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.min.js', integrity:'sha384-qOkzR5Ke/XkQxuGVJ9hpFEpDlcoLtWwVYhnJf06cLIZa2vaIptSqaubivErzmD5O', crossOrigin:'anonymous' };
const DECORS_EN_PLUS = ['iles', 'temple', 'orbite', 'table', 'clairiere'];
let troisD = null;
const preparer3d = () => troisD ??= (async () => {
  const b = $('#vue'); b.disabled = true; b.textContent = 'Chargement…'; $('#panne').hidden = true;
  try {
    if (!window.THREE) await charger(THREE_JS);
    if (!vues.plateau) {
      await charger({ src:'droide.js' }); await charger({ src:'decors/outils.js' });
      // Demandés ensemble, exécutés dans l'ordre du menu. Le Toit de nuit est nécessaire ; un autre qui n'arrive pas manque au menu, rien de plus.
      const decor = nom => charger({ src:`decors/${nom}.js`, async:false });
      await Promise.all([decor('toit'), ...DECORS_EN_PLUS.map(nom => decor(nom).catch(console.error))]);
      await charger({ src:'plateau.js' });
    }
    vues.plateau.preparer(); return true;
  } catch (e) { console.error(e); troisD = null; $('#panne').hidden = false; return false; }
  finally { b.disabled = false; b.textContent = 'Vue 3D'; }
})();
async function montrer(vue, sansAncre) {
  if (vue === 'plateau') { if (!page.vue) montrer('carte', true); if (!await preparer3d()) return; }
  if (!vues[vue]) vue = 'carte';
  if (page.vue === vue) return;
  if (page.vue) { vues[page.vue].cacher?.(); $('#v-' + page.vue).hidden = true; }
  page.vue = vue; $('#v-' + vue).hidden = false; $('#vue').textContent = vue === 'plateau' ? 'Carte' : 'Vue 3D';
  if (!sansAncre) try { history.replaceState(null, '', '#' + vue); } catch {}
  vues[vue].montrer?.(); vues[vue].maj();
}

/* ---------- Détail d'une tâche ---------- */
const ouvertureIci = t => ouvertureDe(t, { agent: navigator.userAgent, tactile, aPart, parLePc: page.parLePc });
/** Vrai si la page est dessinée en ce moment : ni onglet caché, ni cadre mis de côté par l'application. */
const estALEcran = () => new Promise(dire => { const non = setTimeout(dire, 500, false); requestAnimationFrame(() => { clearTimeout(non); dire(true); }); });
let demandee = null;   // la conversation demandée au PC : { id, numero, estManquee }
const sOuvre = t => demandee?.id === t.id && !demandee.estManquee;
function demander(t) {
  if (sOuvre(t)) return;
  const une = demandee = { id:t.id, numero:Date.now().toString(36) + Math.random().toString(36).slice(2), estManquee:false };
  const redire = () => { vues[page.vue].maj(); if (page.choisie) dessinerDetail(); };
  const manquer = () => {
    if (demandee !== une) return;
    une.estManquee = true; redire();
    if (page.choisie === t.id) $('#detail .ouvrir + .note')?.scrollIntoView({ block:'nearest' });   // le message est au bout d'un plan parfois long
  };
  redire();
  page.demander(t.lien, une.numero).catch(manquer);
  // Le PC répond en dix secondes au pire, et n'ouvre plus un clic de quinze : encore devant la page, rien ne s'est ouvert.
  // Si elle a cédé la place, tout va bien.
  setTimeout(async () => { if (await estALEcran()) manquer(); else if (demandee === une) demandee = null; }, 15e3);
}
function ouvrir(t, sobre) {
  const { genre, href, web, adresse } = ouvertureIci(t), classe = 'ouvrir' + (sobre ? ' sobre' : ''), manquee = demandee?.id === t.id && demandee.estManquee;
  const lien = (vers, texte) => `<a class="${classe}" href="${vers}" target="_blank" rel="noopener">${texte}</a>`, nom = `<b>«&nbsp;${esc(t.titre)}&nbsp;»</b>`;
  return {
    relais: (sOuvre(t) ? `<button class="${classe}" aria-busy="true">Ouverture…</button>` : `<button class="${classe}">Ouvrir la conversation</button>`)
      + (manquee ? `<p class="note">Rien ne s’est ouvert ? ${web ? `<a href="${web}" target="_blank" rel="noopener">Ouvre-la sur claude.ai</a>.`
        : href ? `<a href="${href}" target="_blank" rel="noopener">Ouvre Claude Code</a>, ${t.aTitre ? `puis choisis ${nom}` : 'elle est dans la liste'}.`
        : t.sansGroupe ? 'Cherche-la dans la barre latérale, parmi les conversations sans groupe.'
        : '<a class="chercher" href="https://claude.ai/code/search" target="_blank" rel="noopener">Cherche-la</a><span class="copie"> : un clic copie son titre, il reste à le coller.</span>'}</p>`
        : href ? '<p class="note">Elle s’ouvre dans l’application Claude.</p>' : ''),
    recherche: `<a class="${classe} chercher" href="${href}" target="_blank" rel="noopener">Chercher la conversation</a><p class="note copie">Un clic copie son titre et ouvre la recherche : il reste à le coller.</p>`,
    rangee: '<p class="note">Cherche-la dans la barre latérale, parmi les conversations sans groupe.</p>',
    liste: `${lien(href, 'Ouvrir Claude Code')}<p class="note">${t.aTitre ? `Choisis ensuite ${nom} dans la liste` : 'Cette conversation est dans la liste'}${tactile ? ', à l’onglet Code si l’application s’ouvre' : ''}.</p>`
      + (adresse ? '<p class="note">Pour l’ouvrir dans l’application de ce PC, <button class="adresse">copie son adresse</button>.</p>' : ''),
    onglet: `<p class="note">${sobre ? 'Pour la rejoindre' : 'Pour lui répondre'} : onglet <b>Code &lt;&nbsp;&gt;</b> de l’application, ${t.aTitre ? `puis ${nom}` : 'elle est dans la liste'}.</p>`,
    web: `${lien(href, 'Ouvrir la conversation')}<p class="note">Elle s’ouvre sur claude.ai.</p>`,
    cloud: `${lien(href, 'Ouvrir Claude Code')}<p class="note">${t.aTitre ? `Choisis ensuite ${nom} dans la liste` : 'Cette session est dans la liste'}.${t.aFiche ? '' : ' Une fois ouverte dans l’application du PC, elle s’ouvrira aussi d’ici.'}</p>`,
  }[genre];
}
let nonRetiree = null;   // la tâche dont le dernier retrait n'a pas pu s'enregistrer
function retirer(id) {
  const t = TACHES.find(x => x.id === id);
  // Au doigt, un second toucher un peu lent ne compte pas comme un double : il visait encore la tuile, pas le bouton arrivé dessous.
  if (!t?.retrait || performance.now() - clicLe < 500) return;
  nonRetiree = null; tuile = id;   // elle n'est plus là : le second clic d'un double clic ne doit rien atteindre d'autre
  page.retirer(t.retrait).catch(() => {
    nonRetiree = id;
    if (page.choisie && page.choisie !== id) return;   // le volet d'une autre tâche ne change pas sous les yeux
    choisir(id); $('#detail .retirer + .note')?.scrollIntoView({ block:'nearest' });
  });
}
const boutonRetirer = t => `<button class="retirer">Retirer du suivi</button><p class="note">${nonRetiree === t.id ? 'Elle n’a pas pu être retirée. Réessaie dans un instant.'
  : `La conversation n’est pas touchée. Elle revient ici${t.nuage ? '' : ', sans son ancien plan,'} si elle reprend le travail.`}</p>`;
/* « Tout retirer » : ce que montrent les filtres, nommé en entier avant d'être effacé.
   Pendant qu'on la lit, la liste perd les équipes qui reprennent le travail, et n'en gagne aucune. */
let menage = [];
function proposerMenage() {
  menage = toutARetirer(visibles()).map(t => t.id);
  $('#manque').hidden = true; dessinerMenage(); if (!menage.length) return;
  $('#menage').showModal(); $('#menage ul').scrollTop = 0; sansSuite();
}
function dessinerMenage() {
  const d = $('#menage'), liste = toutARetirer(TACHES).filter(t => menage.includes(t.id)), n = liste.length;
  const etat = t => { const dit = ligneEtat(t, true); return dit[0].toLowerCase() + dit.slice(1); };
  menage = liste.map(t => t.id); if (!n) return fermerMenage();
  ecrire($('h2', d), esc(`Retirer ${n > 1 ? n + ' équipes' : 'une équipe'} du suivi ?`));
  ecrire($('p', d), n > 1 ? 'Leurs conversations ne sont pas touchées. Une équipe qui reprend le travail revient ici, sans son ancien plan.' : 'La conversation n’est pas touchée. L’équipe revient ici, sans son ancien plan, si elle reprend le travail.');
  ecrire($('ul', d), liste.map(t => `<li class="e-${t.etat}">${tete(t.etat, !t.chef)}<b>${esc(t.titre)}</b><span>${esc(t.domaine + ', ' + etat(t))}</span></li>`).join(''));
  ecrire($('.oui', d), n > 1 ? `Retirer ces ${n} équipes` : 'Retirer cette équipe');
}
function retirerTout() {
  if (performance.now() - clicLe < 500) return;   // le second coup d'un « Tout retirer » un peu nerveux ne vaut pas accord
  const retraits = TACHES.filter(t => menage.includes(t.id)).map(t => t.retrait);
  fermerMenage(); page.retirer(...retraits).catch(() => { $('#manque').hidden = false; });
}
// Sans attendre l'évènement `close` : le navigateur ne l'envoie qu'à l'image suivante, trop tard sur un ordinateur chargé.
function fermerMenage() { $('#menage').close(); sansSuite(); }
/** Copie sur-le-champ, avant qu'un lien ne change l'écran ; `false` si le navigateur refuse. */
function copier(texte) {
  const avant = document.activeElement, c = el('<textarea readonly aria-hidden="true" tabindex="-1" style="position:fixed;top:0;opacity:0"></textarea>');
  c.value = texte; document.body.append(c); c.select();
  let estCopie = false; try { estCopie = document.execCommand('copy'); } catch {}
  c.remove(); avant?.focus({ preventScroll:true }); return estCopie;
}
function copierAdresse(adresse, bouton) {
  if (copier(adresse)) return void (bouton.closest('p').textContent = 'Adresse copiée : colle-la dans la barre d’adresse du navigateur.');
  const c = el('<input readonly aria-label="Adresse de la conversation">'); c.value = adresse; bouton.parentNode.append(c); c.select();
  bouton.textContent = 'copie l’adresse ci-dessous';
}
const retracer = () => { const m = $('#detail .metro'); if (m && m.clientWidth) tracerLigne(m); };
new ResizeObserver(retracer).observe($('#detail')); document.fonts?.ready.then(retracer);

function detailHtml(t) {
  const mere = TACHES.find(x => x.id === t.parent), n = t.sousTaches.length, dit = t.attente || t.blocage;
  const temps = t.travail != null ? `<b>${duree(t.travail)}</b> de travail${t.reste ? `, encore <b>${duree(t.reste)}</b> environ` : ''}.` : t.creee && !t.nuage ? `Ouverte depuis <b>${duree(Math.floor((Date.now() - t.creee) / 6e4))}</b>.` : '';
  return `<div class="haut">${buste(t)}<div><h2 tabindex="-1">${esc(t.titre)}</h2><p>${esc(t.domaine)}, menée par ${esc(nomChef(t))}${mere ? `, lancée par « ${esc(mere.titre)} »` : ''}</p></div><button class="fermer" aria-label="Fermer le détail"><svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><path d="M3 3l12 12M15 3L3 15" stroke="currentColor" stroke-width="2.2"/></svg></button></div>
    <p class="etat">${esc(ligneEtat(t, true))}</p>${t.but && t.but !== t.titre ? `<p class="but">${esc(t.but)}</p>` : ''}
    ${dit ? `<div class="demande holo"><p>${esc(dit)}</p>${ouvrir(t)}</div>` : ''}
    ${t.sansGroupe ? '<p class="but">Range-la dans un groupe de la barre latérale : son titre, son plan et son équipe s’afficheront ici.</p>' : ''}
    <p class="chiffres">${temps}${t.jauge ? ` Limite de la semaine : <b>${t.jauge[0]}&nbsp;%</b> au départ, <b>${t.jauge[1]}&nbsp;%</b> maintenant.` : ''}</p>
    ${t.sansGroupe ? '' : !t.aFiche ? `<p class="note">${!t.nuage ? 'Plan et équipe non reçus : cette conversation tourne encore avec l’ancienne version du suivi.'
      : `Le PC ne connaît que l’état des sessions cloud : le plan et l’équipe restent dans la session.${t.aTitre ? '' : ' Pour voir les titres, tape <b>/suivi cloud titres</b> dans une conversation du PC.'}`}</p>` : `<h3>${n ? `Plan, ${pluriel(faites(t), 'étape faite', 'étapes faites')} sur ${n}` : 'Plan'}</h3>${ligneHtml(t)}
    <h3>Équipe</h3>${t.agents.length ? `<ul class="equipe">${t.agents.map(a => ficheAgent(a, t, true)).join('')}</ul>${t.anciens ? `<p class="note">Et ${pluriel(t.anciens, 'autre, fini', 'autres, finis')} plus tôt.</p>` : ''}` : `<p class="chiffres">${esc(nomChef(t))} ${t.etat === 'fini' ? 'a travaillé' : 'travaille'} seul.</p>`}`}
    ${dit && !t.retrait ? '' : `<div class="sortie">${dit ? '' : ouvrir(t, true)}${t.retrait ? boutonRetirer(t) : ''}</div>`}`;
}
/** Redessine le volet ouvert si ses nouvelles ont changé, sans perdre ni la position ni le focus. */
function dessinerDetail() {
  const d = $('#detail'), t = TACHES.find(x => x.id === page.choisie);
  if (!t) return choisir(null);
  const haut = d.scrollTop, focus = d.contains(document.activeElement) && ['.fermer', '.ouvrir', '.chercher', '.adresse', '.retirer'].find(s => document.activeElement.matches(s));
  d.className = 'e-' + t.etat;
  if (!ecrire(d, detailHtml(t))) return;
  const lien = $('.ouvrir', d), cherche = $('.chercher', d), adresse = $('.adresse', d), retrait = $('.retirer', d);
  $('.fermer', d).onclick = () => choisir(null);
  if (adresse) adresse.onclick = () => copierAdresse(ouvertureIci(t).adresse, adresse);
  if (lien?.matches('button')) lien.onclick = () => demander(t);
  if (retrait) retrait.onclick = () => retirer(t.id);
  if (cherche) cherche.onclick = () => { $('.copie', d).textContent = (cherche === lien ? '' : '. ') + (copier(t.titre) ? 'Titre copié : colle-le dans la recherche.' : 'Le titre n’a pas pu être copié : tape-le dans la recherche.'); };
  if ($('.metro', d)) tracerLigne($('.metro', d));
  d.scrollTop = haut; if (focus) $(focus, d)?.focus({ preventScroll:true });
}
let retour = null;   // où rendre le focus à la fermeture
function choisir(id, sansVue) {
  const d = $('#detail'), t = TACHES.find(x => x.id === id), change = page.choisie !== id;
  page.choisie = t ? id : null;
  if (!t) { const dedans = d.contains(document.activeElement); d.hidden = true; if (dedans && retour?.isConnected) retour.focus({ preventScroll:true }); if (!sansVue) vues[page.vue].choix?.(null); return; }
  if (d.hidden) retour = document.activeElement;
  d.hidden = false; dessinerDetail(); if (change) d.scrollTop = 0; retracer();
  if (!sansVue) vues[page.vue].choix?.(t);
}

/* ---------- Un robot, sur sa tuile, dans une équipe ou en 3D : un clic ouvre le détail de sa tâche, un double clic sa conversation ----------
   Le premier clic sort le volet et fait bouger la vue : le second peut tomber sur une autre tuile, un bouton, un lien.
   Où qu'il tombe, il revient donc à la tâche du premier, et à elle seule. */
let tuile = null, clicLe = -Infinity;   // la tâche du dernier clic, et son heure
const cliquer = id => { choisir(id); tuile = id; clicLe = performance.now(); };
/** La liste de « Tout retirer » s'ouvre ou se ferme : un second coup visait encore ce qui était là, il ne doit rien atteindre d'autre. */
const sansSuite = () => { tuile = 'rien'; clicLe = performance.now(); };
addEventListener('mousedown', e => { if (e.detail < 2) tuile = null; else if (tuile) e.preventDefault(); }, true);   // sans cela, il choisirait un mot du volet
addEventListener('click', e => {
  if (e.detail < 2 || !tuile) return;
  e.preventDefault(); e.stopPropagation();
  const t = TACHES.find(x => x.id === tuile);
  if (t && ouvertureIci(t).genre === 'relais') demander(t);
}, true);
// Dans le volet, seuls les robots : ailleurs, un double clic choisit un mot.
$('#detail').addEventListener('click', e => { if (e.target.closest('.buste, .bord, .equipe')) tuile = page.choisie; });
