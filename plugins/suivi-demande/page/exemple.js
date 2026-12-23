/* ---------- Données inventées ----------
   Pour voir la page depuis le disque (`index.html?n=8`, `?vieux`, `?vide`), sans base ni compte. Jamais publiées. */
function exemple(demande = new URLSearchParams(location.search)) {
  const M = 60e3, H = 60 * M, t = Date.now(), n = Number(demande.get('n') ?? 9);
  const agent = (type, description, statut, debut, fin) => ({ id: type + debut, type, description, statut, debut: t - debut * M, ...(fin !== undefined && { fin: t - fin * M }) });
  const etape = (titre, etat, debut, fin) => ({ titre, etat, ...(debut !== undefined && { debut: t - debut * M }), ...(fin !== undefined && { fin: t - fin * M }) });
  const tour = min => ({ estActif: true, debutTour: t - min * M }), repos = { estActif: false };
  const cas = [
    { l: { groupe: 'Jeu vidéo', titre: 'Décor du village', etat: 'working', depuis: 14 }, f: { chef: 'chef-decor', principal: tour(14), anciens: 6,
      demande: { but: 'Refaire la place du marché, avec ses étals et sa lumière du soir.', debut: t - 3 * H, travailMs: 96 * M, tours: 12, phase: 'developpement', jauge: { debut: 31, valeur: 38, cumul: 0, t },
        sousTaches: [
          { id: 'V1', titre: 'Fiches de référence', etat: 'faite', vague: 1, minutes: 15, passeMs: 12 * M },
          { id: 'V2', titre: 'Étals et toiles', etat: 'en_cours', vague: 2, minutes: 40, depuis: t - 14 * M },
          { id: 'V3', titre: 'Pavés et rigoles', etat: 'en_cours', vague: 2, minutes: 30, depuis: t - 9 * M },
          { id: 'V4', titre: 'Lanternes et lumière du soir', etat: 'en_cours', vague: 2, minutes: 35, depuis: t - 14 * M },
          { id: 'V5', titre: 'Assembler la place', etat: 'programmee', vague: 3, minutes: 30, dependDe: ['V2', 'V3', 'V4'] },
          { id: 'V6', titre: 'Captures et relecture', etat: 'programmee', vague: 4, minutes: 20, agent: 'decor-critique' } ] },
      agents: [agent('decor-tissus', 'V2 : toiles rayées', 'running', 13), agent('decor-bois', 'V2 : bois des étals', 'running', 12), agent('decor-sol', 'V3 : pavés usés', 'running', 9), agent('decor-lumiere', 'V4 : lanternes à huile', 'running', 13), agent('decor-reference', 'V1 : marchés du Sud', 'completed', 40, 28), agent('decor-reference', 'V1 : couleurs du soir', 'completed', 39, 29)] } },
    { l: { groupe: 'Maison', titre: 'Volets du soir', etat: 'unread', depuis: 47 }, f: { principal: repos,
      attente: { texte: 'Je ferme à la tombée du jour, ou toujours à 21 h ?', depuis: t - 47 * M, origine: 'question' },
      liste: { intro: 'Je règle la fermeture des volets.', depuis: t - H, etapes: [etape('Lire l’horaire actuel', 'faite', 60, 57), etape('Comparer avec le coucher du soleil', 'faite', 57, 48), etape('Écrire le nouvel horaire', 'en_cours', 48)] } } },
    { l: { groupe: 'Site de l’association', titre: 'Page d’accueil', etat: 'working', depuis: 3 }, f: { principal: tour(3),
      liste: { intro: 'Je refais la page d’accueil.', depuis: t - 9 * M, etapes: [etape('Relire la page', 'faite', 9, 7), etape('Dessiner le bandeau', 'faite', 7, 3), etape('Écrire la mise en page', 'en_cours', 3), etape('Vérifier au téléphone', 'programmee')] } } },
    { l: { groupe: 'Site de l’association', titre: 'Dons en ligne', etat: 'unread', depuis: 130 }, f: { principal: repos,
      blocage: { texte: 'La clé du service de paiement a expiré.', depuis: t - 130 * M, origine: 'statut' },
      demande: { but: 'Recevoir les dons par carte.', debut: t - 4 * H, travailMs: 52 * M, tours: 4, phase: 'developpement', sousTaches: [
        { id: 'D1', titre: 'Formulaire', etat: 'faite', vague: 1, passeMs: 31 * M }, { id: 'D2', titre: 'Paiement', etat: 'bloquee', vague: 2, minutes: 25 }, { id: 'D3', titre: 'Reçu par courriel', etat: 'programmee', vague: 3, minutes: 15 } ] } } },
    { l: { groupe: 'Voyage', titre: 'Itinéraire au Japon', etat: 'unread', depuis: 22 }, f: { principal: repos,
      liste: { intro: 'Je compare trois itinéraires de dix jours.', depuis: t - 50 * M, etapes: [etape('Comparer les trajets', 'faite', 50, 34), etape('Écrire le programme', 'faite', 34, 22)] },
      agents: [agent('Explore', 'Horaires des trains', 'completed', 48, 40)] } },
    { l: { groupe: 'Musique', titre: 'Mixage du troisième titre', etat: 'idle', depuis: 200 }, f: { principal: repos,
      demande: { but: 'Finir le mixage quand le studio se libère.', debut: t - 5 * H, travailMs: 18 * M, tours: 2, phase: 'developpement', reprise: t + 9 * H, sousTaches: [
        { id: 'M1', titre: 'Préparer les pistes', etat: 'faite', passeMs: 18 * M }, { id: 'M2', titre: 'Mixer', etat: 'programmee', minutes: 50 } ] } } },
    { l: { groupe: 'Jeu vidéo', titre: 'Voix du forgeron', etat: 'working', depuis: 300 }, f: { principal: repos,
      demande: { but: 'Donner une voix grave au forgeron.', debut: t - 6 * H, travailMs: 25 * M, tours: 5, phase: 'developpement', sousTaches: [
        { id: 'F1', titre: 'Choisir les extraits', etat: 'faite', vague: 1, passeMs: 14 * M },
        { id: 'F2', titre: 'Entraîner la voix', etat: 'en_cours', vague: 2, minutes: 420, depuis: t - 300 * M, compteur: { fichier: '/invente', cle: 'epoque', libelle: 'Époque', valeur: 27, total: 40 } },
        { id: 'F3', titre: 'Écouter et choisir', etat: 'programmee', vague: 3, minutes: 10 } ] } } },
    { l: { etat: 'working', depuis: 1 }, f: { principal: tour(1) } },
    { l: { groupe: 'Site de l’association', titre: 'Traduction en anglais', etat: 'idle', depuis: 1700 }, f: { principal: repos,
      liste: { intro: 'Je traduis les pages.', depuis: t - 1760 * M, etapes: [etape('Traduire les menus', 'faite', 1750, 1740), etape('Traduire les articles', 'en_cours', 1740)] } } },
  ];
  const sessions = [], fiches = {};
  for (let i = 0; i < n; i++) {
    const { l, f } = cas[i % cas.length], id = `local_00000000-0000-4000-8000-${String(i).padStart(12, '0')}`;
    sessions.push({ id, vivante: true, ...l, depuis: t - l.depuis * M, creee: t - (900 - i) * M, ...(i >= cas.length && l.titre && { titre: l.titre + ' ' + (1 + Math.floor(i / cas.length)) }) });
    fiches[id] = { forme: 2, source: 'app', agents: [], anciens: 0, majLe: t, ...f };
  }
  const nuage = (repere, etat, depuis, plus) => ({ id: 'nuage_' + repere, etat, depuis: t - depuis * M, creee: t - (depuis + 5) * M, vivante: true, ...plus });
  if (demande.has('cloud')) sessions.push(nuage('0c10d1', 'working', 20), nuage('0c10d2', 'working', 7, { session: 'session_00Exemple00Exemple' }), nuage('0c10d3', 'unread', 25));
  if (demande.has('cloud')) fiches.cloud_1 = { forme: 2, source: 'cloud', repere: '0c10d1', session: 'session_01Exemple01Exemple', titre: 'Export en PDF', domaine: 'Site de l’association', etat: 'working', principal: tour(6), agents: [], anciens: 0, majLe: t, github: true,
    etapes: ['analyse', 'developpement', 'verification', 'publication', 'ci', 'fusion'].map(cle => ({ cle, nom: cle })),
    demande: { but: 'Exporter le programme en PDF.', debut: t - H, travailMs: 20 * M, tours: 2, phase: 'ci', pr: 12, ci: 'en_cours', sousTaches: [{ titre: 'Générer le fichier', etat: 'faite', passeMs: 14 * M }, { titre: 'Bouton d’export', etat: 'faite', passeMs: 6 * M }] } };
  return { app: { forme: 2, vuLe: t - (demande.has('vieux') ? 12 : 0) * M, groupes: ['Maison', 'Site de l’association', 'Jeu vidéo', 'Voyage', 'Musique'], auRepos: 14, sessions, ...(demande.has('cloud') && { nuage: { luLe: t, auRepos: 33 } }),
    jauge: { pourcent: 38, luLe: t, remiseAZero: t + 50 * H } }, fiches };
}
