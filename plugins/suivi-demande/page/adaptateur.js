/* ---------- De la base à la carte ----------
   Transforme les documents écrits par le plugin (`app/etat`, `sessions/<id>`) en tâches à dessiner.
   Aucun accès à la page ici : tout se teste avec `node --test`. Les textes restent bruts, la page les échappe. */
(() => {
  const MINUTE = 60e3, JOUR = 1440 * MINUTE;
  /** Au-delà, on ne sait plus si le PC travaille encore. */
  const VIEUX_MS = 3 * MINUTE;
  /** Une tâche en pause, ou finie dans le cloud, reste sept jours. */
  const GARDE_MS = 7 * JOUR;
  const SANS_GROUPE = 'Sans groupe', CLOUD = 'Cloud';
  /** Les deux façons de nommer une session cloud : le repère que le PC lui connaît, et son identifiant sur claude.ai. */
  const NUAGE = /^nuage_[0-9a-f]{6}$/, SESSION = /^session_[0-9A-Za-z]{8,64}$/;

  const liste = v => Array.isArray(v) ? v.filter(x => x && typeof x === 'object') : [];
  const texte = v => v == null || v === '' ? null : String(v);
  const nombre = v => Number.isFinite(v) ? v : null;
  const minutes = ms => Math.max(0, Math.floor(ms / MINUTE));
  const court = s => s.length > 58 ? s.slice(0, 56).replace(/\s+\S*$/, '') + '…' : s;
  const auTravail = a => ['running', 'pending', 'waiting'].includes(a.statut);

  /** Des nouvelles trop vieilles : la page le dit, et plus personne n'est montré au travail. */
  function fraicheur(app, maintenant) {
    const age = maintenant - (app?.vuLe ?? 0);
    return { estPerimee: age > VIEUX_MS, minutes: minutes(age) };
  }

  /** La table des états : la première ligne vraie gagne. Rien : la conversation est au repos. */
  function etatDe(l, f, inacheve, maintenant) {
    if (l.etat === 'failed' || f?.coupure) return 'bloque';
    if (l.etat === 'needs_input') return 'attente';
    if (l.etat === 'working' && (!f || f.principal?.estActif)) return 'travail';
    if (f?.blocage) return 'bloque';
    if (f?.attente) return 'attente';
    if (l.etat === 'working' || (l.vivante && liste(f?.agents).some(auTravail))) return 'travail';
    if (l.etat === 'unread') return 'fini';
    if (l.etat !== 'idle') return null;
    if (f?.demande?.reprise > maintenant) return 'programmee';
    return inacheve && maintenant - l.depuis < GARDE_MS ? 'pause' : null;
  }

  /** La vague de chaque étape : donnée, sinon celle qui suit ses dépendances, sinon l'une après l'autre. */
  function vaguer(etapes) {
    const par = new Map(etapes.flatMap(s => [[s.titre, s], [s.id, s]]));
    const estDecrit = etapes.some(s => s.vague || s.dependDe.length);
    const vagueDe = (s, vus) => s.vague || 1 + Math.max(0, ...s.dependDe.map(d => par.get(d)).filter(d => d && !vus.includes(d)).map(d => vagueDe(d, [...vus, d])));
    const vagues = etapes.map((s, i) => estDecrit ? vagueDe(s, [s]) : i + 1);
    return etapes.map((s, i) => ({ ...s, vague: vagues[i] }));
  }

  const compteurDe = s => {
    const c = s.compteur;
    if (c && Number.isFinite(c.valeur)) return { libelle: String(c.libelle || c.cle || 'Fait'), valeur: c.valeur, total: nombre(c.total) };
    return Number.isFinite(s.avancement) ? { libelle: 'Avancement', valeur: s.avancement, total: 100 } : null;
  };

  /** Le plan déclaré l'emporte ; à défaut, la liste d'étapes de l'application. `ecoule` : temps déjà passé sur l'étape en cours. */
  function etapesDe(f, maintenant) {
    const declarees = liste(f?.demande?.sousTaches);
    if (declarees.length) {
      return vaguer(declarees.map(s => {
        const titre = String(s.titre ?? ''), passe = (nombre(s.passeMs) ?? 0) + (Number.isFinite(s.depuis) ? maintenant - s.depuis : 0);
        return { id: String(s.id || titre), titre, court: court(titre), etat: s.etat, vague: nombre(s.vague), dependDe: Array.isArray(s.dependDe) ? s.dependDe.map(String) : [],
          minutes: nombre(s.minutes), ecoule: s.etat === 'en_cours' ? minutes(passe) : null, temps: s.etat === 'faite' ? minutes(passe) || null : null,
          agents: String(s.agent ?? '').split(/\s*[,+]\s*/).filter(Boolean), compteur: compteurDe(s) };
      }));
    }
    return liste(f?.liste?.etapes).map((s, i) => {
      const titre = String(s.titre ?? '');
      return { id: 'étape ' + (i + 1), titre, court: court(titre), etat: s.etat, vague: i + 1, dependDe: [], minutes: null, agents: [], compteur: null,
        ecoule: s.etat === 'en_cours' && Number.isFinite(s.debut) ? minutes(maintenant - s.debut) : null,
        temps: s.etat === 'faite' && Number.isFinite(s.debut) && Number.isFinite(s.fin) ? minutes(s.fin - s.debut) || null : null };
    });
  }

  /** Ce qui reste : le plus long de chaque vague. L'estimation de la session ne sert que si une étape n'a pas de durée. */
  function resteDe(etapes, demande) {
    const aFaire = etapes.filter(s => s.etat !== 'faite');
    if (!aFaire.length) return null;
    if (!aFaire.every(s => s.minutes)) return nombre(demande?.resteMinutes) || null;
    const parVague = new Map();
    aFaire.forEach(s => parVague.set(s.vague, Math.max(parVague.get(s.vague) ?? 0, s.minutes - (s.ecoule ?? 0))));
    return [...parVague.values()].reduce((somme, m) => somme + m, 0) || null;
  }

  /** PR, CI, fusion et installation, quand la session suit GitHub : des stations après le plan, hors de son compte. */
  function livraisonDe(f) {
    const d = f?.demande, cles = liste(f?.etapes).map(e => e.cle), ici = cles.indexOf(d?.phase);
    if (!f?.github || !d) return [];
    const nom = { publication: d.pr ? 'PR n° ' + d.pr : 'Ouvrir la PR', ci: 'CI', fusion: 'Fusion',
      installation: `Installation${d.versionCible ? ' de la ' + d.versionCible : ''}${f.installation ? ' sur ' + f.installation : ''}` };
    return cles.filter(cle => cle in nom).map(cle => {
      const rang = cles.indexOf(cle), etat = cle === 'ci' && d.ci === 'rouge' ? 'bloquee' : rang < ici || (cle === 'ci' && d.ci === 'verte') ? 'faite' : rang === ici ? 'en_cours' : 'programmee';
      return { id: cle, titre: nom[cle], court: nom[cle], etat, vague: 1000 + rang, agents: [], dependDe: [], minutes: null, passe: null, temps: null, compteur: null };
    });
  }

  /** Un agent se rattache à l'étape dont sa mission porte l'identifiant (« K2 : le fond »), sinon à celle qui le nomme. */
  function equipeDe(f, etapes, vivante, maintenant) {
    const ids = etapes.map(s => s.id).sort((a, b) => b.length - a.length);
    return liste(f?.agents).map(a => {
      const dit = String(a.description ?? ''), type = String(a.type ?? 'agent');
      const id = ids.find(i => dit.toLowerCase().startsWith(i.toLowerCase()) && /^\s*[:.,–—-]\s*\S/.test(dit.slice(i.length)));
      const etat = auTravail(a) ? (vivante ? 'travail' : 'repos') : a.statut === 'completed' ? 'fini' : a.statut === 'failed' ? 'bloque' : 'repos';
      return { type, etat, mission: id === undefined ? dit : dit.slice(id.length).replace(/^\s*[:.,–—-]\s*/, ''),
        etape: id ?? etapes.find(s => s.agents.includes(type) && s.etat !== 'faite')?.id ?? null,
        depuis: minutes(maintenant - (auTravail(a) ? a.debut : a.fin ?? a.debut)), vif: auTravail(a), ordre: auTravail(a) ? a.debut : -(a.fin ?? a.debut) };
      // Montré arrêté parce que le PC se tait, un agent garde sa place : rien ne saute quand les nouvelles reviennent.
    }).sort((a, b) => b.vif - a.vif || a.ordre - b.ordre).map(({ vif, ordre, ...a }) => a);
  }

  const dire = {
    attente: f => texte(f?.attente?.texte) ?? 'Une autorisation ou une question, dans la conversation.',
    bloque: (f, l) => l.etat === 'failed' || f?.coupure
      ? f?.coupure?.raison === 'refusal' ? 'Le dernier tour s’est arrêté sur un refus.' : 'Le dernier tour s’est arrêté sur une erreur.'
      : texte(f?.blocage?.texte) ?? 'Un obstacle, dans la conversation.',
  };

  /** `silence` : minutes sans nouvelles, si c'est trop long pour croire encore à un travail en cours. */
  function tacheDe(l, f, silence, maintenant) {
    let etapes = etapesDe(f, maintenant);
    let etat = etatDe(l, f, etapes.some(s => s.etat !== 'faite'), maintenant);
    if (!etat) return null;
    const fige = etat === 'travail' ? silence : null; if (fige) etat = 'pause';
    const d = f?.demande, enTour = etat === 'travail' && f?.principal?.estActif && Number.isFinite(f.principal.debutTour);
    // Le temps d'une étape ne court que si quelqu'un travaille.
    const reste = resteDe(etapes, d); etapes = etapes.map(({ ecoule, ...s }) => ({ ...s, passe: etat === 'travail' ? ecoule : null }));
    const debut = { attente: l.etat === 'needs_input' ? null : f?.attente?.depuis, bloque: l.etat === 'failed' ? null : f?.coupure?.depuis ?? f?.blocage?.depuis, travail: enTour ? f.principal.debutTour : null }[etat];
    const j = d?.jauge, titre = texte(l.titre), nuage = !l.id.startsWith('local_'), groupe = texte(l.groupe) ?? (nuage ? CLOUD : null);
    return {
      // `lien` : ce que le PC sait ouvrir. D'une session cloud, il faut qu'il ait lui-même retenu l'identifiant.
      id: l.id, lien: !nuage || SESSION.test(l.session) ? l.id : null, nuage, session: [l.session, f?.session].find(s => SESSION.test(s)) ?? null, etat, fige, aFiche: !!f,
      titre: titre ?? (nuage ? 'Session cloud' : groupe ? 'Sans titre' : 'Conversation à ranger'), aTitre: !!titre, domaine: groupe ?? SANS_GROUPE, sansGroupe: !groupe,
      chef: texte(f?.chef), creee: nombre(l.creee) ?? nombre(l.depuis) ?? 0, parent: texte(l.parent),
      but: texte(d?.but) ?? texte(f?.liste?.intro), depuis: minutes(maintenant - (nombre(debut) ?? nombre(l.depuis) ?? maintenant)),
      attente: etat === 'attente' ? dire.attente(f) : null, blocage: etat === 'bloque' ? dire.bloque(f, l) : null, reprise: etat === 'programmee' ? d.reprise : null,
      travail: Number.isFinite(d?.travailMs) ? minutes(d.travailMs + (enTour ? maintenant - f.principal.debutTour : 0)) : null, reste,
      jauge: j && !j.cumul && Math.round(j.debut) !== Math.round(j.valeur) ? [Math.round(j.debut), Math.round(j.valeur)] : null,
      sousTaches: etapes, livraison: livraisonDe(f), agents: equipeDe(f, etapes, l.vivante && !silence, maintenant), anciens: nombre(f?.anciens) ?? 0,
    };
  }

  /** Ce que le PC accepte de retirer : la même forme que dans `hooks/retrait.ts`. */
  const RETIRABLE = /^(?:local_[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}|nuage_[0-9a-f]{6}|cloud_[0-9A-Za-z-]{1,64})$/, RETRAITS_MAX = 100;
  /** Les demandes de retrait, une par conversation, la plus récente d'abord. Le PC retient celles qu'il a lues : les plus anciennes peuvent partir. */
  function retraitsDe(...listes) {
    const par = new Map();
    for (const { id, le } of listes.flatMap(liste)) if (RETIRABLE.test(id) && Number.isFinite(le)) par.set(id, Math.max(le, par.get(id) ?? 0));
    return [...par].map(([id, le]) => ({ id, le })).sort((a, b) => b.le - a.le).slice(0, RETRAITS_MAX);
  }

  /** Les tâches à montrer, dans un ordre qui ne dépend jamais de leur état : groupes de la barre latérale, puis date de création. */
  function tachesDe(app, fiches, maintenant, retraits) {
    const silence = vu => maintenant - vu > VIEUX_MS ? minutes(maintenant - vu) : null;
    // Retirée tant que rien ne s'y est passé depuis la demande. Au travail, elle ne l'est jamais, sauf si le PC se tait : son état ne prouve alors plus rien.
    const demandes = new Map(retraitsDe(retraits).map(r => [r.id, r.le])), estAvant = (id, date) => (nombre(date) ?? 0) <= (demandes.get(id) ?? -Infinity);
    const estRetiree = (l, muet) => (l.etat !== 'working' || muet) && estAvant(l.id, l.depuis);
    const par = Object.fromEntries(Object.entries(fiches ?? {}).filter(([id, f]) => !estAvant(id, f?.majLe)));
    // Une session cloud se voit de deux côtés : le PC dit son état, et sa fiche, si le suivi y est installé, dit le reste. Son repère les réunit ; la fiche la plus récente l'emporte.
    // Au repos d'après le PC, son équipe ne travaille que si la fiche vient de le dire. Le titre de l'application passe d'abord : c'est celui de la barre latérale.
    const nomDe = (id, f) => id.startsWith('cloud_') && f?.source === 'cloud' && NUAGE.test('nuage_' + f.repere) ? 'nuage_' + f.repere : id;
    const cloud = new Map(Object.entries(par).filter(([id, f]) => id.startsWith('cloud_') && f?.source === 'cloud' && maintenant - f.majLe < GARDE_MS)
      .sort(([, a], [, b]) => a.majLe - b.majLe).map(([id, f]) => [nomDe(id, f), f]));
    /** De quoi la retirer entière : une session cloud a pu laisser plusieurs fiches, et la précédente prendrait la place de la dernière.
        `le` : la date la plus récente connue d'elle, au cas où l'horloge d'ici retarde. */
    const retraitDe = l => {
      const siennes = Object.entries(par).filter(([id, f]) => nomDe(id, f) === l.id), ids = [...new Set([l.id, ...siennes.map(([id]) => id)])];
      return ids.every(id => RETIRABLE.test(id)) ? { ids, le: Math.max(...[app?.vuLe, l.depuis, ...siennes.map(([, f]) => f?.majLe)].map(v => nombre(v) ?? 0)) } : null;
    };
    const voir = (l, f, muet) => {
      const t = tacheDe(l, f, muet, maintenant);
      return t && { ...t, retrait: t.etat === 'travail' || l.etat === 'working' && !muet ? null : retraitDe(l) };
    };
    const vues = liste(app?.sessions).filter(l => typeof l.id === 'string').map(l => {
      const estDuCloud = NUAGE.test(l.id), muet = silence((estDuCloud ? app.nuage?.luLe : app.vuLe) ?? 0);
      if (estRetiree(l, muet)) return null;   // une fiche que le cloud aurait écrite depuis se présentera seule
      if (!estDuCloud) return voir(l, par[l.id], muet);
      const f = cloud.get(l.id); cloud.delete(l.id);
      return voir(f ? { ...l, titre: l.titre ?? f.titre, groupe: f.domaine, vivante: l.etat === 'working' || !silence(f.majLe) } : l, f, muet);
    });
    // Sans ligne, une fiche du cloud se présente seule. Une fiche du PC, elle, n'est alors jamais montrée.
    const seules = [...cloud].map(([id, f]) => voir(
      { id, titre: f.titre, groupe: f.domaine, etat: f.etat, depuis: f.majLe, creee: f.demande?.debut ?? f.liste?.depuis ?? f.majLe, vivante: true }, f, silence(f.majLe)));
    const taches = [...vues, ...seules].filter(Boolean), ordre = Array.isArray(app?.groupes) ? app.groupes : [];
    const rang = t => t.sansGroupe ? 1e6 : ordre.includes(t.domaine) ? ordre.indexOf(t.domaine) : 1e5;
    return taches.sort((a, b) => rang(a) - rang(b) || a.domaine.localeCompare(b.domaine, 'fr') || a.creee - b.creee || (a.id < b.id ? -1 : 1));
  }

  const CONVERSATION = /^local_[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
  /** Comment rejoindre une conversation, là où la page est ouverte. Claude ne laisse une page suivre que des liens `https` :
      le lien `claude://` d'une conversation est refusé dans l'application, dans un navigateur et sur un téléphone.
      - Application de l'ordinateur : la page demande au PC de l'ouvrir (`parLePc`), à défaut elle ouvre la recherche.
      - Application du téléphone : les conversations sont dans l'onglet d'à côté, il suffit de dire laquelle.
      - Navigateur : un lien mène à leur liste. Rien n'est demandé au PC, dont l'écran changerait à distance ; sur un
        ordinateur, l'adresse de la conversation peut se coller dans la barre du navigateur. Elle n'est jamais lue dans les
        données : elle se fabrique à partir d'un identifiant dont la forme est vérifiée.
      - Fenêtre sans onglets d'un navigateur (`aPart`), celle d'un raccourci : posée exprès à côté des conversations, elle
        demande au PC comme l'application ; `href`, la liste, lui reste si rien ne s'ouvre.
      Une session cloud a, elle, une adresse `https` (`web`), que toute page peut suivre : il suffit de connaître son identifiant. */
  function ouvertureDe(t, { agent, tactile, aPart, parLePc }) {
    const href = 'https://claude.ai/code', estAppli = /\b(?:Electron|Claude(?:Desktop)?)\//.test(agent), relaie = parLePc && !tactile && (estAppli || aPart);
    if (estAppli && tactile) return { genre: 'onglet' };
    if (t.nuage) {
      if (!SESSION.test(t.session)) return { genre: 'cloud', href };
      const web = href + '/' + t.session;
      return relaie && NUAGE.test(t.lien) ? { genre: 'relais', ...(!estAppli && { href }), web } : { genre: 'web', href: web };
    }
    const estConnue = CONVERSATION.test(t.lien);
    if (relaie && estConnue) return { genre: 'relais', ...(!estAppli && { href }) };
    if (!estAppli) return { genre: 'liste', href, ...(estConnue && !tactile && { adresse: 'claude://claude.ai/epitaxy/' + t.lien }) };
    return t.sansGroupe ? { genre: 'rangee' } : { genre: 'recherche', href: 'https://claude.ai/code/search' };
  }

  /** Ce que « Tout retirer » propose : les vertes et les grises. Ce qui travaillait quand le PC s'est tu est gris aussi, mais travaille peut-être encore : jamais en bloc. */
  const toutARetirer = taches => taches.filter(t => t.retrait && !t.fige && ['fini', 'programmee', 'pause'].includes(t.etat));

  Object.assign(globalThis, { tachesDe, fraicheur, ouvertureDe, retraitsDe, toutARetirer });
})();
