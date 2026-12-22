import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type {
  Agent,
  Bail,
  Cachees,
  Cadre,
  Conversation,
  Demande,
  EtatApplication,
  Groupe,
  Installation,
  JaugeSemaine,
  Signal,
  SousTache,
  Suivi,
} from '../types'

import { appeler, ecrire, effacer } from './base'
import { consigne, OUTIL, REGLAGES, schema } from './consigne'
import {
  estInstallee,
  etapesDe,
  garderLesLectures,
  installationDe,
  lireCompteur,
  lireJaugeDuGardien,
  mesurerLesTemps,
  noterJauge,
  sousTaches,
} from './demande'
import { aQuelqueChoseADire, composerFiche, estAuTravail } from './fiche'
import { nombre, texte } from './outils'
import { aAvance, estDuProprietaire, estInachevee, finirListe, lireFin, lireListe } from './plan'
import {
  composerEtat,
  estCachee,
  fichesAEffacer,
  lireCaches,
  lireConversation,
  lireConversations,
  lireGroupes,
  lireJaugeSemaine,
  memeEtat,
  prendreBail,
} from './veille'

const MOD = 'suivi-demande'
/** La liste d'étapes que l'application demande à chaque session. */
const PLAN = 'mcp__ccd_turn__update_plan'
const APPLICATION = 'ccd_session_mgmt'

const MINUTE = 60_000
const BATTEMENT_MS = 5000
const VEILLE_MS = 10_000
const GROUPES_MS = 10 * MINUTE
const JAUGE_MS = 5 * MINUTE
/** Après trois lectures ratées de suite, une session laisse la veille à une autre. */
const ECHECS_MAX = 3
const REPOS_MS = 5 * MINUTE
/** Une demande déclarée puis oubliée ne masque pas la suite. */
const OUBLI_MS = 24 * 60 * MINUTE
const MENAGE_MS = 24 * 60 * MINUTE

// Changer l'étiquette quand la forme d'une valeur change : elle écarte ce
// qu'une version précédente a rangé, qui survit à un rechargement.
const suivi = atom({ plugin: 'suivi-demande', key: 'suivi' } as const, { demande: null }, { shape: 'suivi-4' })
const agents = atom({ plugin: 'suivi-demande', key: 'agents' } as const, [], { shape: 'agents-2' })
const principal = atom({ plugin: 'suivi-demande', key: 'principal' } as const, { estActif: false }, { shape: 'principal-3' })
const cadre = atom({ plugin: 'suivi-demande', key: 'cadre' } as const, { estCloud: false }, { shape: 'cadre-1' })

/** Les réglages du plugin : l'adresse de la page, et ce qui ne sort jamais du PC. */
let reglages: { page?: unknown; caches?: unknown } = {}

/** Où tourne la session et ce que le dépôt règle. Sans GitHub (session locale), pas d'installation non plus. */
const etablirLeCadre = async ($: EngineInterface, depots: readonly (string | undefined)[] = []) => {
  const estCloud = (await $.env.get('CLAUDE_CODE_REMOTE').catch(() => undefined)) === 'true'
  let installation: Installation | undefined
  if (estCloud) {
    // Le dépôt de la demande d'abord, puis le dossier de la session.
    const dossiers = [
      ...depots,
      await $.session.cwd().catch(() => undefined),
      await $.session.root().catch(() => undefined),
    ]
    for (const dossier of dossiers) {
      if (dossier === undefined || installation !== undefined) continue
      installation = await $.fs
        .read(`${dossier}/${REGLAGES}`)
        .then(installationDe)
        .catch(() => undefined)
    }
  }
  const etabli: Cadre = { estCloud, ...(installation !== undefined && { installation }) }
  await update($, cadre, () => etabli)

  return etabli
}

const versionServie = async ($: EngineInterface, site: Installation) => {
  try {
    const reponse = await $.http.fetch(site.url)

    return reponse.ok ? new RegExp(site.motif).exec(reponse.text)?.[1] : undefined
  } catch {
    return undefined
  }
}

const modifier = ($: EngineInterface, changer: (demande: Demande) => Demande) =>
  update($, suivi, etat => (etat.demande === null ? etat : { ...etat, demande: changer(etat.demande) }))

/** Un fichier de compteur n'est pas relu avant ce délai. */
const RELECTURE_MS = 60_000
const derniereLecture = new Map<string, number>()
/** Clé de `derniereLecture` pour l'état du gardien. */
const GARDIEN = '<gardien>'

/** Le fichier d'état du gardien (plugin consommation), qui garde la dernière jauge relevée. */
const etatDuGardien = async ($: EngineInterface) => {
  // Le moteur veut le nom de chaque variable écrit en toutes lettres à l'appel.
  const dossier = texte(await $.env.get('GARDIEN_DOSSIER').catch(() => undefined))
  if (dossier !== undefined) return `${dossier}/gardien.json`
  const config = texte(await $.env.get('CLAUDE_CONFIG_DIR').catch(() => undefined))
  if (config !== undefined) return `${config}/gardien/gardien.json`
  const maison =
    texte(await $.env.get('HOME').catch(() => undefined)) ??
    texte(await $.env.get('USERPROFILE').catch(() => undefined))

  return maison === undefined ? undefined : `${maison}/.claude/gardien/gardien.json`
}

/** Au plus une fois par minute, comme les compteurs. */
const releverLaJauge = async ($: EngineInterface) => {
  const { demande } = await read($, suivi)
  if (demande === null) return
  const maintenant = await $.clock.now()
  if (maintenant - (derniereLecture.get(GARDIEN) ?? -Infinity) < RELECTURE_MS) return
  derniereLecture.set(GARDIEN, maintenant)
  const chemin = await etatDuGardien($)
  const contenu = chemin === undefined ? undefined : await $.fs.read(chemin).catch(() => undefined)
  const lue = typeof contenu === 'string' ? lireJaugeDuGardien(contenu) : undefined
  if (lue === undefined || (demande.jauge !== undefined && lue.t <= demande.jauge.t)) return
  await modifier($, une => ({ ...une, jauge: noterJauge(une.jauge, lue.valeur, lue.t) }))
}

/**
 * Relit les fichiers des compteurs, chacun au plus une fois par minute. Un
 * fichier absent ou illisible ne change rien : la dernière valeur reste.
 */
const releverLesCompteurs = async ($: EngineInterface) => {
  const { demande } = await read($, suivi)
  if (demande === null) return
  const maintenant = await $.clock.now()
  const fichiers = [...new Set(demande.sousTaches.flatMap(une => (une.compteur === undefined ? [] : [une.compteur.fichier])))]
  const contenus = new Map<string, string>()
  for (const fichier of fichiers) {
    if (maintenant - (derniereLecture.get(fichier) ?? -Infinity) < RELECTURE_MS) continue
    derniereLecture.set(fichier, maintenant)
    const contenu = await $.fs.read(fichier).catch(() => undefined)
    if (typeof contenu === 'string') contenus.set(fichier, contenu)
  }
  if (contenus.size === 0) return

  const relire = (une: SousTache): SousTache => {
    const { compteur } = une
    const contenu = compteur === undefined ? undefined : contenus.get(compteur.fichier)
    if (compteur === undefined || contenu === undefined) return une
    const lu = lireCompteur(contenu, compteur)
    if (lu === undefined || (lu.valeur === compteur.valeur && lu.total === compteur.total)) return une
    const { valeur: _avant, total: _ancien, ...reglage } = compteur

    return { ...une, compteur: { ...reglage, ...lu } }
  }
  // Rien n'est écrit si aucune valeur n'a bougé : la page n'est pas réécrite pour rien.
  const { demande: actuelle } = await read($, suivi)
  if (actuelle !== null && actuelle.sousTaches.some(une => relire(une) !== une)) {
    await modifier($, une => ({ ...une, sousTaches: une.sousTaches.map(relire) }))
  }
}

const releverLesAgents = async ($: EngineInterface) => {
  const liste = await $.agent.list()
  const maintenant = await $.clock.now()
  const avant = await read($, agents)
  const releve: Agent[] = liste.map(un => {
    const ancien = avant.find(autre => autre.id === un.id)
    const releves: Agent = {
      id: un.id,
      type: un.type,
      description: un.description,
      statut: un.status,
      debut: un.startTime,
      ...(un.parentId !== undefined && { parentId: un.parentId }),
    }

    return estAuTravail(releves) ? releves : { ...releves, fin: ancien?.fin ?? maintenant }
  })
  // Ceux d'avant un redémarrage : le moteur ne les connaît plus, ils ne travaillent plus.
  const disparus = avant
    .filter(un => !releve.some(autre => autre.id === un.id))
    .map(un => (estAuTravail(un) ? { ...un, statut: 'killed', fin: maintenant } : un))
  const suite = [...disparus, ...releve].slice(-60)
  if (JSON.stringify(avant) !== JSON.stringify(suite)) await update($, agents, () => suite)
}

/** La conversation telle que l'application la voit ; absente tant qu'elle n'a pas répondu. */
let moi: Conversation | undefined
let groupes: readonly Groupe[] = []

/** Où la fiche s'écrit. Sur le PC l'identifiant de l'application ; dans le cloud celui du moteur. */
const identifiant = async ($: EngineInterface): Promise<string | undefined> => {
  if ((await read($, cadre)).estCloud) return `cloud_${await $.session.id()}`

  return moi?.id ?? texte(await $.env.get('CLAUDE_CODE_HOST_SESSION_ID').catch(() => undefined))
}

/** L'adresse de la page : le réglage du plugin sur le PC, `SUIVI_PAGE` dans le cloud. Sans elle, rien n'est écrit. */
const adresseDeLaPage = async ($: EngineInterface) => {
  const brute = (await read($, cadre)).estCloud ? await $.env.get('SUIVI_PAGE').catch(() => undefined) : reglages.page

  return texte(brute)?.replace(/[?#].*$/, '')
}

const seLire = async ($: EngineInterface) => {
  const { texte: lu, estErreur } = await appeler($, APPLICATION, 'get_session', { session_id: 'self' })

  return estErreur ? undefined : lireConversation(lu)
}

const relireLesGroupes = async ($: EngineInterface) => {
  const { texte: lu, estErreur } = await appeler($, 'ccd_sidebar', 'list_groups', {})
  groupes = (estErreur ? undefined : lireGroupes(lu)) ?? groupes
}

const lesCachees = async ($: EngineInterface) => {
  const gardees = (await $.store.get('cachees')) as Partial<Cachees> | undefined
  const lues = lireCaches(reglages.caches, gardees, groupes)
  if (lues.inconnus.length === 0) return lues
  await relireLesGroupes($)

  return lireCaches(reglages.caches, gardees, groupes)
}

const refusDesCachees = (inconnus: readonly string[]) =>
  inconnus.length > 0
    ? `rien n’est écrit : le réglage \`caches\` nomme un groupe inconnu (${inconnus.join(', ')})`
    : 'rien n’est écrit : le réglage `caches` est vide (écris `aucun` s’il n’y a rien à cacher)'

let derniereSauvegarde = ''
let estRestauree = false

/** Garde la fiche au-delà d'un redémarrage : `$.state` ne survit qu'à un rechargement du mod. `retenue:` dit au veilleur qu'elle a encore quelque chose à montrer. */
const sauver = async ($: EngineInterface) => {
  const id = await identifiant($)
  if (id === undefined || !estRestauree) return
  const garde = { suivi: await read($, suivi), agents: (await read($, agents)).slice(-40) }
  const empreinte = JSON.stringify(garde)
  if (empreinte === derniereSauvegarde) return
  await $.store.set(`fiche:${id}`, garde)
  if (aQuelqueChoseADire(garde.suivi)) await $.store.set(`retenue:${id}`, 1)
  else await $.store.delete(`retenue:${id}`)
  derniereSauvegarde = empreinte
}

/** Reprend la fiche gardée, avant toute écriture : une session redémarrée n'efface pas sa question en attente. */
const restaurer = async ($: EngineInterface) => {
  if (estRestauree) return
  const id = await identifiant($)
  if (id === undefined) return
  const actuel = await read($, suivi)
  estRestauree = true
  if (actuel.demande !== null || actuel.liste !== undefined || actuel.attente !== undefined) return
  const garde = (await $.store.get(`fiche:${id}`)) as { suivi?: Suivi; agents?: Agent[] } | undefined
  if (garde?.suivi !== undefined) {
    const { suivi: ancien, agents: equipe = [] } = garde
    await update($, suivi, () => ancien)
    await update($, agents, () => equipe)

    return
  }
  // La demande tenue par la version 1.3.2. Sa page n'est ni reprise ni supprimée.
  const ancienne = (await $.store.get(`suivi:${await $.session.id()}`)) as
    | { demande?: (Demande & { attente?: string }) | null }
    | undefined
  const demande = ancienne?.demande
  if (demande == null || typeof demande.tours !== 'number') return
  const { attente, ...reste } = demande
  const maintenant = await $.clock.now()
  await update($, suivi, () => ({
    demande: reste,
    declareLe: maintenant,
    ...(attente !== undefined && { attente: { texte: attente, depuis: maintenant, origine: 'declaree' as const } }),
  }))
}

const domaineDuCloud = async ($: EngineInterface) =>
  texte(await $.env.get('SUIVI_DOMAINE').catch(() => undefined)) ??
  (await $.session.root().catch(() => '')).split(/[\\/]/).filter(Boolean).at(-1) ??
  'Cloud'

let dernierBrut = ''
let dernierEnvoi = ''
let dernierDetail = 'rien n’a encore été écrit'
let prochainEssai = -Infinity
let derniereIdentite = -Infinity

/** Écrit `sessions/<id>` si elle a changé ; rend ce qu'il faut en dire. */
const ecrireMaFiche = async ($: EngineInterface): Promise<string> => {
  const adresse = await adresseDeLaPage($)
  if (adresse === undefined) return (dernierDetail = 'aucune page réglée')
  const maintenant = await $.clock.now()
  if (!estRestauree || maintenant < prochainEssai) return dernierDetail
  const un = await read($, cadre)
  const etat = await read($, suivi)
  const equipe = await read($, agents)
  const tour = await read($, principal)
  // Dans le cloud, un battement par minute de travail : personne d'autre ne dit que la session vit.
  const brut = JSON.stringify([
    etat,
    equipe,
    tour,
    // Rangée dans un groupe, une conversation montre enfin son titre et son plan.
    moi?.groupe?.id ?? null,
    un.estCloud && tour.estActif ? Math.floor(maintenant / MINUTE) : 0,
  ])
  const attendUnGroupe = !un.estCloud && moi?.groupe == null && maintenant - derniereIdentite >= MINUTE
  if (brut === dernierBrut && !attendUnGroupe) return dernierDetail

  if (!un.estCloud) {
    // Relue avant chaque écriture : la conversation a pu passer dans un groupe caché.
    moi = await seLire($)
    derniereIdentite = maintenant
    if (moi?.groupe === undefined) {
      prochainEssai = maintenant + (moi === undefined ? MINUTE : VEILLE_MS)
      return (dernierDetail = moi === undefined ? 'rien n’est écrit : l’application ne répond pas' : 'rien n’est écrit : groupe pas encore connu')
    }
    const { cachees, inconnus } = await lesCachees($)
    if (cachees === undefined) {
      prochainEssai = maintenant + MINUTE
      return (dernierDetail = refusDesCachees(inconnus))
    }
    if (estCachee(moi, cachees)) {
      dernierBrut = brut
      return (dernierDetail = 'conversation cachée : rien n’est écrit')
    }
  }
  const { agentType } = (await $.session.info().catch(() => ({}))) as { agentType?: string }
  const fiche = composerFiche({
    suivi: etat,
    agents: equipe,
    principal: tour,
    cadre: un,
    ...(agentType !== undefined && { chef: agentType }),
    ...(un.estCloud && {
      cloud: {
        titre: etat.demande?.but ?? etat.liste?.intro ?? etat.dernierBut ?? 'Session cloud',
        domaine: await domaineDuCloud($),
        etat: tour.estActif || equipe.some(estAuTravail) ? ('working' as const) : ('unread' as const),
      },
    }),
    estAllegee: !un.estCloud && moi?.groupe === null,
  })
  const empreinte = JSON.stringify(fiche) + (un.estCloud && tour.estActif ? Math.floor(maintenant / MINUTE) : '')
  if (empreinte !== dernierEnvoi) {
    const id = (await identifiant($)) ?? ''
    const { estEcrit, detail } = await ecrire($, adresse, `sessions/${id}`, { ...fiche, majLe: maintenant })
    if (!estEcrit) {
      prochainEssai = maintenant + VEILLE_MS
      return (dernierDetail = detail)
    }
    if (dernierEnvoi === '') await $.store.set(`ecrite:${id}`, 1)
    dernierEnvoi = empreinte
  }
  dernierBrut = brut

  return (dernierDetail = 'à jour')
}

let estVeilleur = false
let derniereVeille = -Infinity
let dernierBattement = -Infinity
let echecs = 0
let auReposJusqua = -Infinity
let avant: EtatApplication | undefined
let jauge: JaugeSemaine | undefined
let groupesLus = -Infinity
let jaugeLue = -Infinity
let creations: Record<string, number> = {}

const lacherLeBail = async ($: EngineInterface) => {
  if (!estVeilleur) return
  estVeilleur = false
  const { value, version } = await $.store.get('veille:bail', { isVersioned: true })
  if ((value as Bail | undefined)?.par === moi?.id) await $.store.delete('veille:bail', { ifVersion: version })
}

/** Oublie tout ce que le PC garde d'une conversation dont la fiche est partie. */
const oublier = async ($: EngineInterface, id: string, prefixes: readonly string[]) => {
  for (const prefixe of prefixes) await $.store.delete(`${prefixe}:${id}`)
}

/** Une fois par jour : les fiches des conversations archivées ou supprimées, confirmées une à une par l'application. */
const faireLeMenage = async ($: EngineInterface, adresse: string, presentes: ReadonlySet<string>, cles: readonly string[], maintenant: number) => {
  const dernier = await $.store.get('veille:menage')
  if (typeof dernier === 'number' && maintenant - dernier < MENAGE_MS) return
  await $.store.set('veille:menage', maintenant)
  const connues = new Set(cles.flatMap(cle => /^(?:fiche|ecrite|retenue):(local_.+)$/.exec(cle)?.[1] ?? []))
  for (const id of [...connues].filter(une => !presentes.has(une)).slice(0, 20)) {
    const { texte: lu, estErreur } = await appeler($, APPLICATION, 'get_session', { session_id: id })
    const estPartie = estErreur ? /not found|no session|unknown session/i.test(lu) : lireConversation(lu)?.archivee === true
    if (!estPartie) continue
    if (cles.includes(`ecrite:${id}`) && !(await effacer($, adresse, `sessions/${id}`)).estEcrit) continue
    await oublier($, id, ['ecrite', 'retenue', 'fiche'])
  }
}

/** Une session élue lit l'application au nom de toutes et écrit `app/etat` : une session arrêtée ne peut pas dire son état. */
const veiller = async ($: EngineInterface) => {
  const maintenant = await $.clock.now()
  const adresse = await adresseDeLaPage($)
  if (adresse === undefined || (await read($, cadre)).estCloud) return
  if (maintenant < auReposJusqua || maintenant - derniereVeille < VEILLE_MS) return
  derniereVeille = maintenant
  const id = await identifiant($)
  if (id === undefined) return
  const { value, version } = await $.store.get('veille:bail', { isVersioned: true })
  const bail = prendreBail(value as Bail | undefined, id, maintenant)
  if (bail === undefined || !(await $.store.set('veille:bail', bail, { ifVersion: version })).isSet) {
    estVeilleur = false
    return
  }
  if (!estVeilleur) {
    // Il prend la suite d'un autre : il repart de ce qui a été écrit, dates comprises.
    estVeilleur = true
    avant = (await $.store.get('veille:etat')) as EtatApplication | undefined
    creations = ((await $.store.get('veille:creations')) as Record<string, number> | undefined) ?? {}
  }

  const reponse = await appeler($, APPLICATION, 'list_sessions', { limit: 100 })
  const liste = reponse.estErreur ? undefined : lireConversations(reponse.texte)
  // La liste ne contient jamais la session qui la demande.
  const soi = await seLire($)
  if (liste === undefined || soi === undefined) {
    echecs += 1
    if (echecs >= ECHECS_MAX) {
      echecs = 0
      auReposJusqua = maintenant + REPOS_MS
      await lacherLeBail($)
    }
    return
  }
  echecs = 0
  moi = soi
  if (maintenant - groupesLus >= GROUPES_MS) {
    groupesLus = maintenant
    await relireLesGroupes($)
  }
  if (maintenant - jaugeLue >= JAUGE_MS) {
    jaugeLue = maintenant
    const lue = await appeler($, APPLICATION, 'get_usage', {})
    jauge = (lue.estErreur ? undefined : lireJaugeSemaine(lue.texte, maintenant)) ?? jauge
  }
  const { cachees } = await lesCachees($)
  if (cachees === undefined) return

  const toutes = [soi, ...liste.filter(une => une.id !== soi.id)]
  if (soi.creee !== undefined) creations[soi.id] ??= soi.creee
  const cles = await $.store.keys()
  const avecPrefixe = (prefixe: string) => cles.filter(cle => cle.startsWith(prefixe)).map(cle => cle.slice(prefixe.length))
  const composer = () =>
    composerEtat(toutes, {
      groupes,
      cachees,
      retenues: new Set(avecPrefixe('retenue:')),
      creations,
      maintenant,
      ...(avant !== undefined && { avant }),
      ...(jauge !== undefined && { jauge }),
    })
  let etat = composer()
  // La liste ne donne pas la date de création : elle se lit une fois par conversation, quelques-unes par passage.
  const sansDate = etat.sessions.filter(une => une.creee === undefined).slice(0, 4)
  if (sansDate.length > 0) {
    for (const une of sansDate) {
      const lue = await appeler($, APPLICATION, 'get_session', { session_id: une.id })
      creations[une.id] = (lue.estErreur ? undefined : lireConversation(lue.texte)?.creee) ?? une.depuis
    }
    await $.store.set('veille:creations', creations)
    etat = composer()
  }
  const aChange = !memeEtat(avant, etat)
  if (aChange || maintenant - dernierBattement >= MINUTE) {
    const { estEcrit } = await ecrire($, adresse, 'app/etat', etat)
    if (estEcrit) {
      dernierBattement = maintenant
      avant = etat
      if (aChange) await $.store.set('veille:etat', etat)
    }
  }
  for (const une of fichesAEffacer(toutes, cachees, avecPrefixe('ecrite:'))) {
    if ((await effacer($, adresse, `sessions/${une}`)).estEcrit) await oublier($, une, ['ecrite'])
  }
  await faireLeMenage($, adresse, new Set(toutes.map(une => une.id)), cles, maintenant)
}

/** Relève ce qui a bougé et l'écrit : au battement, et aux bornes de chaque tour, où une session cloud est sûre d'être éveillée. */
const mettreAJour = async ($: EngineInterface) => {
  await restaurer($)
  await releverLesAgents($)
  await sauver($)

  return await ecrireMaFiche($)
}

const signal = (dit: string, depuis: number, origine: Signal['origine']): Signal => ({ texte: dit, depuis, origine })

const sansSignaux = ({ attente: _a, blocage: _b, ...reste }: Suivi): Suivi => reste

/** Clôt la demande déclarée. La conversation, elle, reste à lire tant que l'application le dit. */
const cloturer = async ($: EngineInterface, motif: string) => {
  const { demande } = await read($, suivi)
  if (demande === null) return
  await update($, suivi, etat => ({ ...sansSignaux(etat), demande: null, dernierBut: demande.but }))
  $.ui.toast(`Demande close : ${motif}.`)
  await mettreAJour($)
}

const entrerEnInstallation = async ($: EngineInterface, site: Installation) => {
  const version = await versionServie($, site)
  await modifier($, demande => ({
    ...demande,
    phase: 'installation',
    ...(version !== undefined && { versionSite: version }),
  }))
}

/** Clôt quand le site sert la version cible. Jamais sur un signal indirect : sans version cible, rien n'est constaté. */
const guetterLInstallation = async ($: EngineInterface) => {
  const site = (await read($, cadre)).installation
  const { demande } = await read($, suivi)
  if (site === undefined || demande === null || demande.phase !== 'installation') return
  const version = await versionServie($, site)
  if (version === undefined) return
  if (demande.versionCible !== undefined && estInstallee(version, demande.versionCible)) {
    await cloturer($, `${site.nom} sert V${version}`)
  } else if (demande.versionSite !== version) {
    await modifier($, une => ({ ...une, versionSite: version }))
  }
}

const etatDuSuivi = async ($: EngineInterface) => {
  const adresse = await adresseDeLaPage($)
  if (adresse === undefined) return 'Aucune page réglée : donne son adresse au réglage `page` du plugin.'
  const bail = (await $.store.get('veille:bail')) as Bail | undefined
  const { cachees, inconnus } = (await read($, cadre)).estCloud ? { cachees: undefined, inconnus: [] } : await lesCachees($)

  return [
    `Page : ${adresse}`,
    `Cette conversation : ${await mettreAJour($)}.`,
    `Lecture de l’application : ${bail === undefined || bail.jusqua < (await $.clock.now()) ? 'personne en ce moment' : bail.par === (await identifiant($)) ? 'cette conversation' : 'une autre conversation'}.`,
    cachees === undefined
      ? `Cachées : ${refusDesCachees(inconnus)}.`
      : `Cachées : ${cachees.groupes.length} groupe(s), ${cachees.conversations.length} conversation(s).`,
  ].join('\n')
}

/** `/suivi cacher`, `cacher groupe`, `montrer` : ce que le propriétaire garde sur son PC. */
const reglerLesCachees = async ($: EngineInterface, ordre: string): Promise<string> => {
  moi = (await seLire($)) ?? moi
  if (moi === undefined) return 'L’application ne répond pas : rien n’a changé.'
  const { id, groupe } = moi
  const gardees = { groupes: [], conversations: [], ...((await $.store.get('cachees')) as Partial<Cachees> | undefined) } as Cachees
  const sans = (liste: readonly string[], un: string | undefined) => liste.filter(autre => autre !== un)
  dernierBrut = ''
  derniereVeille = -Infinity
  if (ordre === 'montrer') {
    await $.store.set('cachees', { groupes: sans(gardees.groupes, groupe?.id), conversations: sans(gardees.conversations, id) })
    const { cachees } = await lesCachees($)

    return cachees !== undefined && estCachee(moi, cachees)
      ? 'Toujours cachée : le réglage `caches` du plugin la nomme, elle ou son groupe.'
      : 'Cette conversation s’affiche de nouveau dans la page.'
  }
  if (ordre === 'cacher groupe') {
    if (groupe == null) return 'Cette conversation n’est dans aucun groupe : `/suivi cacher` la cache seule.'
    await $.store.set('cachees', { ...gardees, groupes: [...sans(gardees.groupes, groupe.id), groupe.id] })
  } else {
    await $.store.set('cachees', { ...gardees, conversations: [...sans(gardees.conversations, id), id] })
  }
  const adresse = await adresseDeLaPage($)
  if (adresse !== undefined && (await effacer($, adresse, `sessions/${id}`)).estEcrit) await oublier($, id, ['ecrite'])
  dernierEnvoi = ''

  return ordre === 'cacher groupe' ? 'Tout ce groupe est caché de la page.' : 'Cette conversation est cachée de la page.'
}

/** Un travail programmé : une date ISO avec son fuseau, sinon elle serait lue à l'heure de la machine. */
const lireReprise = (valeur: unknown) => {
  const brute = texte(valeur)
  const lue = brute !== undefined && /T.*(Z|[+-]\d\d:?\d\d)$/.test(brute) ? Date.parse(brute) : NaN

  return Number.isFinite(lue) ? lue : undefined
}

export const register: Register = (on, options) => {
  reglages = (options ?? {}) as typeof reglages

  on('session.start', async ($, e, next) => {
    await etablirLeCadre($)
    await restaurer($)
    const un = await etablirLeCadre($, [(await read($, suivi)).demande?.depot])
    await $.tool.register({
      name: 'suivre',
      description:
        'Tient le plan d’une demande longue du propriétaire dans sa page de suivi. À appeler au début (`nouvelle`, `but`, `sous_taches`), puis à chaque changement : sous-tâches et durées estimées, attente, blocage, reprise. Seuls les champs donnés changent.',
      inputSchema: schema(un),
      isDeferred: false,
    })
    await $.command.register({
      name: 'suivi',
      description: 'Donner la page de suivi ; `cacher`, `cacher groupe` ou `montrer` cette conversation ; `clore` la demande',
      argumentHint: '[cacher | cacher groupe | montrer | clore]',
    })

    let battement = 0
    let estOccupe = false
    $.clock.every(BATTEMENT_MS, () => {
      // Un passage lent (application muette) n'est pas doublé par le suivant.
      if (estOccupe) return
      estOccupe = true
      battement += 1
      void (async () => {
        await releverLesCompteurs($)
        await releverLaJauge($)
        await mettreAJour($)
        await veiller($)
        if (battement % 12 === 0) await guetterLInstallation($)
      })()
        .catch(() => undefined)
        .finally(() => {
          estOccupe = false
        })
    })

    return next(e)
  })

  on('session.end', async ($, e, next) => {
    if (e.reason === 'clear') {
      // L'identifiant de l'application reste le même : la fiche se vide, elle ne change pas de nom.
      await update($, suivi, () => ({ demande: null }))
      await update($, agents, () => [])
      await update($, principal, () => ({ estActif: false }))
      await mettreAJour($).catch(() => undefined)
    } else {
      await lacherLeBail($).catch(() => undefined)
    }

    return next(e)
  })

  on('command.run', { command: 'suivi' }, async ($, e) => {
    const ordre = e.args.trim().toLowerCase().replace(/\s+/g, ' ')
    if (ordre === 'clore') {
      if ((await read($, suivi)).demande === null) return { text: 'Aucune demande déclarée : rien à clore.' }
      await cloturer($, 'à ta demande')

      return { text: 'Demande close.' }
    }
    if (ordre === 'cacher' || ordre === 'cacher groupe' || ordre === 'montrer') return { text: await reglerLesCachees($, ordre) }

    return { text: await etatDuSuivi($) }
  })

  on('prompt.compose', async ($, e, next) => {
    const compose = await next(e)
    // La consigne ne va qu'à qui a l'outil : la session principale, pas ses agents.
    if (!e.tools.some(nom => nom.endsWith('__suivre'))) return compose

    return { ...compose, sections: [...compose.sections, { id: MOD, text: consigne(await read($, cadre)), scope: 'session' }] }
  })

  // Un vrai message du propriétaire répond à ce qui l'attendait ; un réveil automatique, non.
  on('prompt.submit', async ($, e, next) => {
    const remis = await next(e)
    if (estDuProprietaire(e) && e.command?.name !== 'suivi') {
      await update($, suivi, etat => {
        const { liste, ...reste } = sansSignaux(etat)

        return estInachevee(liste) && liste !== undefined ? { ...reste, liste } : reste
      })
    }

    return remis
  })

  // Seule la session principale tient le suivi : l'appel d'un agent est refusé.
  on('tool.call', { tool: OUTIL }, ($, e, next) =>
    e.agentId !== undefined ? { deny: 'Seule la session principale tient le suivi de la demande.' } : next(e),
  )

  on('tool.call', { tool: PLAN }, async ($, e, next) => {
    const rendu = await next(e)
    if (e.agentId !== undefined || rendu.deny !== undefined || rendu.isError === true) return rendu
    const entree = e as unknown as Record<string, unknown>
    const maintenant = await $.clock.now()
    const { debutTour = maintenant } = await read($, principal)
    await update($, suivi, etat => {
      const liste = lireListe(etat.liste, entree, maintenant)
      if (liste === undefined || !aAvance(etat.liste, liste)) return etat
      const estOubliee = Array.isArray(entree.items) && maintenant - (etat.declareLe ?? 0) > OUBLI_MS
      // Une attente d'un tour précédent est réglée si le travail avance de nouveau.
      const base = (etat.attente?.depuis ?? 0) < debutTour && (etat.blocage?.depuis ?? 0) < debutTour ? sansSignaux(etat) : etat

      return { ...base, liste, ...(estOubliee && { demande: null }) }
    })

    return rendu
  })

  on('turn.start', async ($, e, next) => {
    if (e.agentId === undefined) {
      const debutTour = await $.clock.now()
      await update($, principal, () => ({ estActif: true, debutTour }))
      await update($, suivi, ({ coupure: _finie, ...etat }) => ({
        ...etat,
        demande: etat.demande === null ? null : { ...etat.demande, tours: etat.demande.tours + 1 },
      }))
      await guetterLInstallation($).catch(() => undefined)
    }
    void mettreAJour($).catch(() => undefined)

    return next(e)
  })

  on('turn.complete', async ($, e, next) => {
    if (e.agentId === undefined) {
      const maintenant = await $.clock.now()
      await update($, principal, () => ({ estActif: false }))
      await releverLesAgents($).catch(() => undefined)
      const { question, besoin, blocage } = e.reason === 'answer' ? lireFin(e.answer) : {}
      const attendu = question ?? besoin
      const estAuRepos = e.reason === 'answer' && !(await read($, agents)).some(estAuTravail)
      await update($, suivi, etat => {
        // Une question d'un tour précédent, encore sans réponse, retient aussi la dernière étape.
        const estRetenue = [attendu, blocage, etat.attente, etat.blocage].some(un => un !== undefined)
        const liste = finirListe(etat.liste, !estAuRepos || estRetenue, maintenant)

        return {
          ...etat,
          demande: etat.demande === null ? null : { ...etat.demande, travailMs: etat.demande.travailMs + e.durationMs },
          ...(liste !== undefined && { liste }),
          ...(attendu !== undefined && { attente: signal(attendu, maintenant, question === undefined ? 'statut' : 'question') }),
          ...(blocage !== undefined && { blocage: signal(blocage, maintenant, 'statut') }),
          ...((e.reason === 'error' || e.reason === 'refusal') && { coupure: { raison: e.reason, depuis: maintenant } }),
        }
      })
      // Dernière écriture avant que la session s'endorme : elle est attendue.
      await mettreAJour($).catch(() => undefined)
    } else {
      void releverLesAgents($).catch(() => undefined)
    }

    return next(e)
  })

  on('agent.spawn', async ($, e, next) => {
    const lance = await next(e)
    void mettreAJour($).catch(() => undefined)

    return lance
  })

  on('tool.call', { tool: 'AskUserQuestion' }, async ($, e, next) => {
    const posee = texte((e as unknown as { questions?: { question?: unknown }[] }).questions?.[0]?.question)
    const attente = signal(posee ?? 'Une question dans la conversation.', await $.clock.now(), 'question')
    await update($, suivi, etat => ({ ...etat, attente }))
    void mettreAJour($).catch(() => undefined)
    try {
      return await next(e)
    } finally {
      await update($, suivi, etat => {
        const { attente: actuelle, ...reste } = etat

        return actuelle?.depuis === attente.depuis ? reste : etat
      })
    }
  })

  on('tool.call', { tool: 'mcp__github__create_pull_request' }, async ($, e, next) => {
    const cree = await next(e)
    const numero = /\/pull\/(\d+)/.exec(cree.text ?? '')?.[1]
    if (cree.deny === undefined && cree.isError !== true && numero !== undefined && (await read($, cadre)).estCloud) {
      await modifier($, demande => ({ ...demande, pr: Number(numero), phase: 'ci', ci: 'en_cours' }))
      // Une PR ouverte dans un dépôt cloné à côté du dossier de la session : ses réglages sont cherchés là.
      const depot = texte((e as { repo?: unknown }).repo)
      const { demande } = await read($, suivi)
      if (depot !== undefined && demande !== null && demande.depot === undefined) {
        const parents = [await $.session.root().catch(() => undefined), '/home/user']
        const voisins = parents.flatMap(parent =>
          parent === undefined ? [] : [`${parent}/${depot}`, `${parent}/${depot.toLowerCase()}`],
        )
        await etablirLeCadre($, voisins)
      }
    }

    return cree
  })

  on('tool.call', { tool: 'mcp__github__merge_pull_request' }, async ($, e, next) => {
    const fusionne = await next(e)
    const un = await read($, cadre)
    if (fusionne.deny !== undefined || fusionne.isError === true || !un.estCloud) return fusionne
    if (un.installation !== undefined) {
      await entrerEnInstallation($, un.installation)
    } else {
      await cloturer($, 'PR fusionnée')
    }

    return fusionne
  })

  on('tool.run', { tool: OUTIL }, async ($, e) => {
    const maintenant = await $.clock.now()
    const connu = await read($, suivi)
    const ancienne = connu.demande
    const estCloud = (await read($, cadre)).estCloud
    const depot = estCloud ? (texte(e.depot) ?? (e.nouvelle === true ? undefined : ancienne?.depot)) : undefined
    // Les réglages suivent le dépôt de la demande : relus quand il est donné, et à chaque nouvelle demande.
    const un =
      texte(e.depot) !== undefined || e.nouvelle === true ? await etablirLeCadre($, [depot]) : await read($, cadre)
    const butDonne = texte(e.but)
    // `nouvelle` avec le même but rétablit le suivi : ni le début ni le temps mesuré ne repartent de zéro.
    const base = e.nouvelle === true && butDonne !== undefined && butDonne !== ancienne?.but ? null : ancienne
    const but = butDonne ?? base?.but
    if (but === undefined) return { deny: 'Donne `but` : aucune demande n’est suivie pour l’instant.' }

    const lues = garderLesLectures(sousTaches(e.sous_taches), ancienne?.sousTaches)
    const liste = lues === undefined ? undefined : mesurerLesTemps(lues, base?.sousTaches ?? [], maintenant)
    const jaugeDonnee = nombre(e.jauge_hebdo) !== undefined && Number(e.jauge_hebdo) <= 100 ? Number(e.jauge_hebdo) : undefined
    const resteMinutes = nombre(e.reste_minutes)
    const phase =
      e.phase === 'terminee' ? ('terminee' as const) : etapesDe(un).find(([cle]) => cle === e.phase)?.[0]
    const branche = un.estCloud ? texte(e.branche) : undefined
    const pr = un.estCloud ? nombre(e.pr) : undefined
    const ci = un.estCloud ? (['en_cours', 'verte', 'rouge'] as const).find(une => une === e.ci) : undefined
    const versionCible =
      un.installation === undefined ? undefined : /^[vV]?(\d+(?:\.\d+)+)$/.exec(texte(e.version_cible) ?? '')?.[1]
    const { reprise: prevue, ...depart }: Demande = base ?? {
      but,
      debut: maintenant,
      travailMs: 0,
      tours: 1,
      sousTaches: [],
      phase: 'analyse',
    }
    const reprise = typeof e.reprise === 'string' ? lireReprise(e.reprise) : prevue
    const demande: Demande = {
      ...depart,
      but,
      ...(liste !== undefined && { sousTaches: liste }),
      ...(resteMinutes !== undefined && { resteMinutes }),
      ...(depot !== undefined && { depot }),
      ...(phase !== undefined && { phase }),
      ...(branche !== undefined && { branche }),
      ...(pr !== undefined && { pr }),
      ...(versionCible !== undefined && { versionCible }),
      ...(ci !== undefined && { ci }),
      ...(reprise !== undefined && { reprise }),
      ...(jaugeDonnee !== undefined && { jauge: noterJauge(depart.jauge, jaugeDonnee, maintenant) }),
    }
    /** Un signal donné remplace l'ancien, une chaîne vide le lève, un champ absent n'y touche pas. */
    const donne = (valeur: unknown, tenu: Signal | undefined) => {
      if (typeof valeur !== 'string') return tenu
      const dit = texte(valeur)

      return dit === undefined ? undefined : dit === tenu?.texte ? tenu : signal(dit, maintenant, 'declaree')
    }
    const attente = donne(e.attente, connu.attente)
    const blocage = donne(e.blocage, connu.blocage)
    await update($, suivi, etat => ({
      ...sansSignaux(etat),
      demande,
      declareLe: maintenant,
      ...(attente !== undefined && { attente }),
      ...(blocage !== undefined && { blocage }),
    }))
    if (demande.phase === 'terminee') {
      await cloturer($, 'terminée')

      return { result: 'Demande close.' }
    }
    // Un compteur nouveau est lu tout de suite ; les autres gardent leur rythme d'une lecture par minute.
    await releverLesCompteurs($).catch(() => undefined)
    // Une nouvelle demande relève la jauge tout de suite : c'est son point de départ.
    if (base === null) derniereLecture.delete(GARDIEN)
    await releverLaJauge($).catch(() => undefined)
    if (un.installation !== undefined && demande.phase === 'installation' && ancienne?.phase !== 'installation') {
      await entrerEnInstallation($, un.installation)
    }
    const envoi = await mettreAJour($)
    const faites = demande.sousTaches.filter(une => une.etat === 'faite').length
    const manque = [
      ...(demande.phase === 'installation' && demande.versionCible === undefined
        ? ['Donne `version_cible` pour que l’installation soit constatée.']
        : []),
      ...(texte(e.reprise) !== undefined && reprise === undefined
        ? ['`reprise` ignorée : donne une date ISO 8601 avec son fuseau.']
        : []),
    ]

    return {
      result: [`Suivi à jour : ${faites}/${demande.sousTaches.length} sous-tâches faites, phase ${demande.phase} ; page : ${envoi}.`, ...manque].join(' '),
    }
  })
}
