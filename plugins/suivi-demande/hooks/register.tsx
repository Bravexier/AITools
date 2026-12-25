import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type {
  Agent,
  Bail,
  Cachees,
  Cadre,
  Clic,
  Conversation,
  Demande,
  EtatApplication,
  Gardees,
  Groupe,
  Installation,
  JaugeSemaine,
  Journal,
  Nuage,
  Retirees,
  Retrait,
  Signal,
  SousTache,
  Suivi,
} from '../types'

import { appeler, appelerOutil, ecrire, effacer, lire, lister } from './base'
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
import { releverLeJournal } from './journal'
import { composerReleve, lireAdresse } from './maison'
import { lignesDuNuage, lireLeNuage, repereDe, suivreLeNuage } from './nuage'
import { nettoyer, nombre, texte } from './outils'
import { estOuvrable, lienDe, lireOuverture, sertEncore } from './ouverture'
import { aAvance, estDuProprietaire, estInachevee, finirListe, lireFin, lireListe } from './plan'
import { agentsDepuis, estRetiree, noterLesRetraits, suiviDepuis } from './retrait'
import {
  composerEtat,
  estCachee,
  fichesAEffacer,
  lireCaches,
  lireConversation,
  lireConversations,
  lireGroupes,
  lireJaugeSemaine,
  lireJson,
  memeEtat,
  prendreBail,
} from './veille'
import type { Noms } from './veille'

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
/** Pendant qu'on se sert de la page, un clic doit répondre ; sinon il suffit de voir qu'on y revient. */
const CLIC_MS = 1000
const GUET_MS = 5000
/** Une base qui refuse n'est pas harcelée. */
const SOUFFLE_MS = 30_000
/** Une maison injoignable ne retarde pas la page. */
const MAISON_MS = 5000
/** Une demande déclarée puis oubliée ne masque pas la suite. */
const OUBLI_MS = 24 * 60 * MINUTE
const MENAGE_MS = 24 * 60 * MINUTE
/** La page ne montre plus une session cloud muette depuis sept jours ; sa fiche part un jour plus tard. */
const CLOUD_MS = 8 * 24 * 60 * MINUTE

// Changer l'étiquette quand la forme d'une valeur change : elle écarte ce
// qu'une version précédente a rangé, qui survit à un rechargement.
const suivi = atom({ plugin: 'suivi-demande', key: 'suivi' } as const, { demande: null }, { shape: 'suivi-4' })
const agents = atom({ plugin: 'suivi-demande', key: 'agents' } as const, [], { shape: 'agents-2' })
const principal = atom({ plugin: 'suivi-demande', key: 'principal' } as const, { estActif: false }, { shape: 'principal-3' })
const cadre = atom({ plugin: 'suivi-demande', key: 'cadre' } as const, { estCloud: false }, { shape: 'cadre-1' })

/** Les réglages du plugin : l'adresse de la page, ce qui ne sort jamais du PC, et le webhook de Home Assistant. */
let reglages: { page?: unknown; caches?: unknown; maison?: unknown } = {}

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

/** Quand la page a retiré cette conversation pour la dernière fois : rien de ce qui date d'avant ne s'y montre plus. */
let retraitVu = -Infinity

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
  const suite = agentsDepuis([...disparus, ...releve], retraitVu).slice(-60)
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

/** Une autre conversation. Supprimée, elle compte comme archivée ; rien si l'application ne répond pas. */
const lireUneAutre = async ($: EngineInterface, id: string): Promise<Conversation | undefined> => {
  const { texte: lu, estErreur } = await appeler($, APPLICATION, 'get_session', { session_id: id })
  if (estErreur) return /not found|no session|unknown session/i.test(lu) ? { id, activite: 0, vivante: false, archivee: true } : undefined
  const une = lireConversation(lu)

  return une === undefined ? undefined : { ...une, vivante: false }
}

const relireLesGroupes = async ($: EngineInterface) => {
  const { texte: lu, estErreur } = await appeler($, 'ccd_sidebar', 'list_groups', {})
  const lus = estErreur ? undefined : lireGroupes(lu)
  groupes = lus ?? groupes

  return lus !== undefined
}

/** Ce qui ne sort pas du PC ; rien si l'application ne dit pas si un groupe nommé existe. */
const lesCachees = async ($: EngineInterface) => {
  const gardees = (await $.store.get('cachees')) as Partial<Gardees> | undefined
  const connus = (await $.store.get('caches:noms')) as Noms | undefined
  let lues = lireCaches(reglages.caches, gardees, groupes, connus)
  if (lues.inconnus.length > 0) {
    if (!(await relireLesGroupes($))) return undefined
    lues = lireCaches(reglages.caches, gardees, groupes, connus)
  }
  if (JSON.stringify(lues.noms) !== JSON.stringify(connus ?? {})) await $.store.set('caches:noms', lues.noms)

  return lues
}

/** Cachée, ou lancée par une conversation cachée, de proche en proche. Dans le doute, elle l'est. */
const estInterdite = async ($: EngineInterface, une: Conversation, cachees: Cachees) => {
  let ici: Conversation | undefined = une
  for (let pas = 0; pas < 5; pas += 1) {
    if (ici === undefined || estCachee(ici, cachees)) return true
    if (ici.parent === undefined) return false
    ici = await lireUneAutre($, ici.parent)
  }

  return false
}

/** Ce que la page montre des sessions cloud : leur état seul, leur titre aussi, ou rien. */
type ReglageDuNuage = 'oui' | 'titres' | 'non'
const reglageDuNuage = async ($: EngineInterface): Promise<ReglageDuNuage> => {
  const garde = await $.store.get('nuage')

  return garde === 'titres' || garde === 'non' ? garde : 'oui'
}

/** Ce que `/suivi` a gardé, tel quel : s'il change avant l'envoi, ce qui allait partir n'en a plus le droit. */
const empreinteDesGardees = async ($: EngineInterface) => JSON.stringify([await $.store.get('cachees'), await $.store.get('nuage')])

/** Ce que la page a retiré du suivi, gardé pour toutes les conversations du PC. */
const lesRetirees = async ($: EngineInterface) => ((await $.store.get('retirees')) ?? {}) as Retirees

const refusDesCachees = (inconnus: readonly string[]) =>
  inconnus.length > 0
    ? `rien n’est écrit : le réglage \`caches\` nomme un groupe inconnu (${inconnus.join(', ')})`
    : 'rien n’est écrit : le réglage `caches` est vide (écris `aucun` s’il n’y a rien à cacher)'

/** Ce que le PC garde d'une conversation. */
type Garde = { suivi: Suivi; agents: Agent[] }

let derniereSauvegarde = ''
let estRestauree = false

/** Garde la fiche au-delà d'un redémarrage : `$.state` ne survit qu'à un rechargement du mod. `retenue:` dit au veilleur qu'elle a encore quelque chose à montrer. */
const garder = async ($: EngineInterface, id: string, garde: Garde) => {
  await $.store.set(`fiche:${id}`, garde)
  if (aQuelqueChoseADire(garde.suivi)) await $.store.set(`retenue:${id}`, 1)
  else await $.store.delete(`retenue:${id}`)
}

const sauver = async ($: EngineInterface) => {
  const id = await identifiant($)
  if (id === undefined || !estRestauree) return
  const garde: Garde = { suivi: await read($, suivi), agents: (await read($, agents)).slice(-40) }
  const empreinte = JSON.stringify(garde)
  if (empreinte === derniereSauvegarde) return
  await garder($, id, garde)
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
  const garde = (await $.store.get(`fiche:${id}`)) as Partial<Garde> | undefined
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

/** Retirée dans la page : son ancien plan s'oublie ici aussi, sinon il reviendrait avec elle. */
const oublierLeRetire = async ($: EngineInterface) => {
  const id = await identifiant($)
  const le = id === undefined ? undefined : (await lesRetirees($))[id]
  if (le === undefined || le <= retraitVu) return
  retraitVu = le
  await update($, suivi, etat => suiviDepuis(etat, le))
  // Le veilleur a vidé ce que le PC en gardait : ce qui est venu depuis s'y range de nouveau.
  derniereSauvegarde = ''
}

const domaineDuCloud = async ($: EngineInterface) =>
  texte(await $.env.get('SUIVI_DOMAINE').catch(() => undefined)) ??
  (await $.session.root().catch(() => '')).split(/[\\/]/).filter(Boolean).at(-1) ??
  'Cloud'

/** L'identifiant que porte l'adresse de cette session cloud sur claude.ai, et le repère par lequel le PC la voit. */
const identiteDuCloud = async ($: EngineInterface) => {
  const lu = texte(await $.env.get('CLAUDE_CODE_REMOTE_SESSION_ID').catch(() => undefined))
  const id = /^cse_([0-9A-Za-z]+)$/.exec(lu ?? '')?.[1]
  const session = `session_${id}`

  return id === undefined ? {} : { session, repere: await repereDe(session) }
}

let dernierBrut = ''
let dernierEnvoi = ''
let dernierDetail = 'rien n’a encore été écrit'
let prochainEssai = -Infinity
let derniereIdentite = -Infinity

let estMoiCachee = false
let estMoiRetiree = false

const CACHEE = 'conversation cachée : rien n’est écrit'
const RETIREE = 'retirée du suivi dans la page, elle y revient dès qu’elle reprend le travail'
const MUETTE = 'rien n’est écrit : l’application ne répond pas'

/**
 * Écrit `sessions/<id>` si elle a changé ; rend ce qu'il faut en dire. La
 * marque locale `ecrite:<id>` dit au veilleur qu'une fiche est dans la base :
 * « nue » (ni titre, ni plan, ni équipe) ou « pleine ». Qui efface la retire.
 */
const ecrireMaFiche = async ($: EngineInterface): Promise<string> => {
  const adresse = await adresseDeLaPage($)
  if (adresse === undefined) return (dernierDetail = 'aucune page réglée')
  const maintenant = await $.clock.now()
  const id = await identifiant($)
  if (id === undefined || !estRestauree || maintenant < prochainEssai) return dernierDetail
  const marque = `ecrite:${id}`
  if (dernierEnvoi !== '' && (await $.store.get(marque)) === undefined) {
    // Le veilleur l'a effacée : elle se réécrit si elle en a de nouveau le droit.
    dernierEnvoi = ''
    dernierBrut = ''
  }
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
  // Retirée pendant une question, elle se remet au travail sans que rien ne bouge ici : seule l'application le dit.
  const delai = estMoiRetiree && tour.estActif ? 0 : MINUTE
  const doitSeRelire = !un.estCloud && (moi?.groupe == null || estMoiCachee || estMoiRetiree) && maintenant - derniereIdentite >= delai
  if (brut === dernierBrut && !doitSeRelire) return dernierDetail
  // Lu avant de juger : ce qui change ensuite annule l'envoi.
  const gardees = await empreinteDesGardees($)
  let estNue = false
  if (un.estCloud) {
    // Le cloud n'a ni groupes ni réglage : seule la commande y cache.
    const { conversations = [] } = ((await $.store.get('cachees')) ?? {}) as Partial<Gardees>
    estMoiCachee = conversations.includes(id)
  } else {
    // Relue avant chaque écriture : la conversation a pu passer dans un groupe caché.
    const soi = await seLire($)
    derniereIdentite = maintenant
    if (soi?.groupe === undefined) {
      prochainEssai = maintenant + (soi === undefined ? MINUTE : VEILLE_MS)
      return (dernierDetail = soi === undefined ? MUETTE : 'rien n’est écrit : groupe pas encore connu')
    }
    moi = soi
    const lues = await lesCachees($)
    if (lues?.estSur !== true) {
      prochainEssai = maintenant + MINUTE
      return (dernierDetail = lues === undefined ? MUETTE : refusDesCachees(lues.inconnus))
    }
    estMoiCachee = await estInterdite($, soi, lues.cachees)
    // Un tour qui commence la ramène, même si l'application ne l'a pas encore vu.
    estMoiRetiree = estRetiree(soi, { [soi.id]: retraitVu }) && (tour.debutTour ?? -Infinity) <= retraitVu
    estNue = soi.groupe === null
  }
  if (estMoiCachee || estMoiRetiree) {
    dernierBrut = brut
    dernierEnvoi = ''
    return (dernierDetail = estMoiCachee ? CACHEE : RETIREE)
  }
  const { agentType } = (await $.session.info().catch(() => ({}))) as { agentType?: string }
  const identite = un.estCloud ? await identiteDuCloud($) : {}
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
        ...identite,
      },
    }),
    estAllegee: estNue,
  })
  const empreinte = JSON.stringify(fiche) + (un.estCloud && tour.estActif ? Math.floor(maintenant / MINUTE) : '')
  if (empreinte !== dernierEnvoi) {
    // Avant l'envoi : si la réponse se perd, le veilleur sait quand même qu'une fiche est peut-être partie.
    if (!estNue || (await $.store.get(marque)) === undefined) await $.store.set(marque, 'pleine')
    const permis = async () => (await empreinteDesGardees($)) === gardees
    const { estEcrit, detail } = await ecrire($, adresse, `sessions/${id}`, { ...fiche, majLe: maintenant }, permis)
    if (!estEcrit) {
      prochainEssai = maintenant + VEILLE_MS
      return (dernierDetail = detail)
    }
    // Et de nouveau après : un effacement a pu la retirer pendant l'envoi.
    await $.store.set(marque, estNue ? 'nue' : 'pleine')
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

let nuage: Nuage | undefined
let journal: Journal = { lus: {}, vues: {} }
let nuageLu = -Infinity
let nuageGarde = { empreinte: '', le: -Infinity }

/** Le numéro du dernier clic servi : la page attend ce mot pour savoir que la conversation s'est ouverte. */
let ouverte: string | undefined

/** Ce qui ouvre un lien sur ce PC ; rien ailleurs que sous Windows, le seul système essayé. */
const lanceur = async ($: EngineInterface) => {
  const { platform } = (await $.session.info().catch(() => ({}))) as { platform?: string }
  if (platform !== 'windows') return undefined

  // Le chemin entier : sans lui, un `explorer.exe` posé dans le dossier de la session passerait devant.
  return `${texte(await $.env.get('SystemRoot').catch(() => undefined)) ?? 'C:\\Windows'}\\explorer.exe`
}

const lacherLeBail = async ($: EngineInterface) => {
  if (!estVeilleur) return
  estVeilleur = false
  const { value, version } = await $.store.get('veille:bail', { isVersioned: true })
  if ((value as Bail | undefined)?.par === moi?.id) await $.store.delete('veille:bail', { ifVersion: version })
}

let inventaireLe = -Infinity
/** Conversations absentes de la liste, qui s'arrête à cent : à relire une à une, quelques-unes par passage. */
let aVerifier: string[] = []

/**
 * Compare avec ce que la base tient vraiment, toutes les dix minutes : une
 * fiche sans marque en retrouve une, et se fait juger comme les autres.
 */
const faireLInventaire = async ($: EngineInterface, adresse: string, ecrites: Set<string>, retirees: Retirees, maintenant: number) => {
  if (maintenant - inventaireLe < GROUPES_MS) return false
  const tenues = await lister($, adresse, 'sessions')
  // Sans réponse, nouvel essai dans une minute : pas à chaque passage.
  inventaireLe = tenues === undefined ? maintenant - GROUPES_MS + MINUTE : maintenant
  if (tenues === undefined) return false
  for (const { id, modifie } of tenues) {
    if (id.startsWith('local_') && !ecrites.has(id)) {
      await $.store.set(`ecrite:${id}`, 'pleine')
      ecrites.add(id)
    } else if (id.startsWith('cloud_') && (maintenant - modifie > CLOUD_MS || modifie <= (retirees[id] ?? -Infinity))) {
      await effacer($, adresse, `sessions/${id}`)
    }
  }

  return true
}

/** Efface les fiches qui n'ont plus le droit d'être là, et oublie ce que le PC gardait des conversations archivées ou supprimées. */
const faireLeMenage = async (
  $: EngineInterface,
  adresse: string,
  de: { toutes: readonly Conversation[]; cachees: Cachees; retirees: Retirees; estSur: boolean; cles: readonly string[]; maintenant: number },
) => {
  const { toutes, cachees, retirees, estSur, cles, maintenant } = de
  const presentes = new Map(toutes.map(une => [une.id, une]))
  const absentes = (ids: Iterable<string>) => [...ids].filter(id => !presentes.has(id) && !aVerifier.includes(id))
  const ecrites = new Set(cles.flatMap(cle => /^ecrite:(local_.+)$/.exec(cle)?.[1] ?? []))
  if (await faireLInventaire($, adresse, ecrites, retirees, maintenant)) aVerifier.unshift(...absentes(ecrites))
  const dernier = await $.store.get('veille:menage')
  if (typeof dernier !== 'number' || maintenant - dernier >= MENAGE_MS) {
    await $.store.set('veille:menage', maintenant)
    aVerifier.push(...absentes(new Set(cles.flatMap(cle => /^(?:fiche|retenue):(local_.+)$/.exec(cle)?.[1] ?? []))))
  }
  const relues: Conversation[] = []
  for (const id of aVerifier.splice(0, 5)) {
    const lue = await lireUneAutre($, id)
    if (lue !== undefined) relues.push(lue)
  }

  const marques = new Map<string, unknown>()
  const estSansGroupe = (id: string) => (presentes.get(id) ?? relues.find(une => une.id === id))?.groupe === null
  // La marque ne se lit que là où elle compte : une fiche nue peut rester sans groupe, une pleine non.
  for (const id of ecrites) marques.set(id, estSansGroupe(id) ? await $.store.get(`ecrite:${id}`) : 'pleine')
  const ecartees = estSur ? fichesAEffacer([...toutes, ...relues], cachees, marques, retirees) : [...ecrites]
  const restees = new Set<string>()
  for (const id of ecartees) {
    if ((await effacer($, adresse, `sessions/${id}`)).estEcrit) await $.store.delete(`ecrite:${id}`)
    else restees.add(id)
  }
  for (const { id, archivee } of relues) {
    if (!archivee || restees.has(id)) continue
    await $.store.delete(`retenue:${id}`)
    await $.store.delete(`fiche:${id}`)
  }
}

/** Les mères trop anciennes pour la liste, relues toutes les dix minutes. */
const meres = new Map<string, { lue: Conversation; t: number }>()

/** Ajoute les mères que la liste ne donne pas : ce qu'elles cachent l'est aussi. Mère illisible : sa fille redevient de groupe inconnu, donc pas montrée. */
const avecLesMeres = async ($: EngineInterface, liste: readonly Conversation[], maintenant: number) => {
  const toutes = [...liste]
  for (let rang = 0; rang < toutes.length; rang += 1) {
    const une = toutes[rang] as Conversation
    const { parent } = une
    if (parent === undefined || toutes.some(autre => autre.id === parent)) continue
    const connue = meres.get(parent)
    const lue = connue !== undefined && maintenant - connue.t < GROUPES_MS ? connue.lue : await lireUneAutre($, parent)
    if (lue === undefined) {
      const { groupe: _inconnu, ...floue } = une
      toutes[rang] = floue
      continue
    }
    if (lue !== connue?.lue) meres.set(parent, { lue, t: maintenant })
    toutes.push(lue)
  }

  return toutes
}

let dernierReleve = ''
let releveLe = -Infinity

/**
 * Envoie la liste à Home Assistant, si le réglage `maison` donne son webhook :
 * à chaque changement, sinon une fois par minute. Une panne attend la minute
 * suivante, et n'empêche jamais la page de s'écrire.
 */
const prevenirLaMaison = async ($: EngineInterface, etat: EtatApplication, retenues: ReadonlySet<string>, permis: () => Promise<boolean>) => {
  const adresse = lireAdresse(reglages.maison)
  if (adresse === undefined) return
  const suivis = new Map<string, Partial<Suivi>>()
  for (const { id } of etat.sessions) {
    const garde = retenues.has(id) ? ((await $.store.get(`fiche:${id}`)) as Partial<Garde> | undefined) : undefined
    if (garde?.suivi !== undefined) suivis.set(id, garde.suivi)
  }
  const releve = nettoyer(composerReleve(etat, suivis))
  const empreinte = JSON.stringify(releve.sessions)
  const souci = await $.store.get('maison:souci')
  if (etat.vuLe - releveLe < MINUTE && (empreinte === dernierReleve || souci !== undefined)) return
  if (!(await permis())) return
  releveLe = etat.vuLe
  const refus = await $.http
    .fetch(adresse, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(releve), timeoutMs: MAISON_MS })
    .then(({ ok, status }) => (ok ? undefined : `refus ${status}`))
    // Le message d'erreur peut citer l'adresse, qui vaut un mot de passe : il ne se garde pas.
    .catch(() => 'injoignable')
  if (refus === undefined) {
    dernierReleve = empreinte
    if (souci !== undefined) await $.store.delete('maison:souci')
  } else await $.store.set('maison:souci', refus)
}

/**
 * Une session élue lit l'application au nom de toutes et écrit `app/etat` : une
 * session arrêtée ne peut pas dire son état. `deForce` : une conversation vient
 * d'être cachée, la page se corrige sans attendre le tour de veille. Rend ce
 * qui a empêché d'écrire.
 */
const veiller = async ($: EngineInterface, deForce = false): Promise<string | undefined> => {
  const maintenant = await $.clock.now()
  const adresse = await adresseDeLaPage($)
  if (adresse === undefined || (await read($, cadre)).estCloud) return undefined
  if (!deForce && (maintenant < auReposJusqua || maintenant - derniereVeille < VEILLE_MS)) return undefined
  derniereVeille = maintenant
  const id = await identifiant($)
  if (id === undefined) return MUETTE
  const { value, version } = await $.store.get('veille:bail', { isVersioned: true })
  const bail = prendreBail(deForce ? undefined : (value as Bail | undefined), id, maintenant)
  if (bail === undefined || !(await $.store.set('veille:bail', bail, { ifVersion: version })).isSet) {
    estVeilleur = false
    // De force, c'est qu'une autre session vient de le prendre à l'instant : elle lira la liste des cachées toute neuve.
    return deForce ? 'une autre conversation la met à jour' : undefined
  }
  if (!estVeilleur) {
    // Il prend la suite d'un autre : il repart de ce qui a été écrit, dates comprises.
    estVeilleur = true
    avant = (await $.store.get('veille:etat')) as EtatApplication | undefined
    creations = ((await $.store.get('veille:creations')) as Record<string, number> | undefined) ?? {}
    nuage = (await $.store.get('veille:nuage')) as Nuage | undefined
    journal = ((await $.store.get('veille:journal')) as Journal | undefined) ?? journal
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
    return MUETTE
  }
  echecs = 0
  moi = soi
  if (maintenant - groupesLus >= GROUPES_MS && (await relireLesGroupes($))) groupesLus = maintenant
  if (maintenant - jaugeLue >= JAUGE_MS) {
    jaugeLue = maintenant
    const lue = await appeler($, APPLICATION, 'get_usage', {})
    jauge = (lue.estErreur ? undefined : lireJaugeSemaine(lue.texte, maintenant)) ?? jauge
  }
  // Lu avant de juger : ce qui change ensuite annule l'envoi.
  const gardees = await empreinteDesGardees($)
  const lues = await lesCachees($)
  if (lues === undefined) return MUETTE
  const { cachees, estSur } = lues
  // Réglage douteux : une page déjà remplie se vide, une page jamais écrite le reste.
  if (!estSur && avant === undefined) return refusDesCachees(lues.inconnus)

  const toutes = await avecLesMeres($, [soi, ...liste.filter(une => une.id !== soi.id)], maintenant)
  if (soi.creee !== undefined) creations[soi.id] ??= soi.creee
  const ouvre = (await lanceur($)) !== undefined
  const reglage = await reglageDuNuage($)
  const retirees = await lesRetirees($)
  const duNuage =
    nuage === undefined || nuage.luLe === 0 || reglage === 'non'
      ? undefined
      : { luLe: nuage.luLe, ...lignesDuNuage(nuage, journal, { avecTitres: reglage === 'titres', retirees, maintenant }) }
  const cles = await $.store.keys()
  const retenues = new Set(cles.filter(cle => cle.startsWith('retenue:')).map(cle => cle.slice('retenue:'.length)))
  const composer = () =>
    composerEtat(toutes, {
      groupes,
      cachees,
      retenues,
      retirees,
      creations,
      maintenant,
      ouvre,
      enDoute: !estSur,
      ...(avant !== undefined && { avant }),
      ...(jauge !== undefined && { jauge }),
      ...(ouverte !== undefined && { ouverte }),
      ...(duNuage !== undefined && { nuage: duNuage }),
    })
  let etat = composer()
  // La liste ne donne pas la date de création : elle se lit une fois par conversation, quelques-unes par passage.
  const sansDate = etat.sessions.filter(une => une.creee === undefined).slice(0, 4)
  if (sansDate.length > 0) {
    for (const une of sansDate) creations[une.id] = (await lireUneAutre($, une.id))?.creee ?? une.depuis
    await $.store.set('veille:creations', creations)
    etat = composer()
  }
  const aChange = !memeEtat(avant, etat)
  let souci: string | undefined
  /** Un passage trop lent, dont le bail est échu ou repris, n'écrit pas un état périmé. */
  const permis = async () =>
    (await $.clock.now()) < bail.jusqua &&
    ((await $.store.get('veille:bail')) as Bail | undefined)?.par === id &&
    (await empreinteDesGardees($)) === gardees
  if (aChange || maintenant - dernierBattement >= MINUTE) {
    const { estEcrit, detail } = await ecrire($, adresse, 'app/etat', etat, permis)
    if (estEcrit) {
      dernierBattement = maintenant
      avant = etat
      if (aChange) await $.store.set('veille:etat', etat)
      if ((await $.store.get('veille:souci')) !== undefined) await $.store.delete('veille:souci')
    } else {
      souci = detail
      // Gardé pour `/suivi`, qui se tape souvent dans une autre conversation que celle qui veille.
      await $.store.set('veille:souci', detail)
    }
  }
  await prevenirLaMaison($, etat, retenues, permis)
  await faireLeMenage($, adresse, { toutes, cachees, retirees, estSur, cles, maintenant })

  return souci
}

/** Le PC garde ce qu'il sait du cloud pour le veilleur suivant : à chaque changement, sinon toutes les cinq minutes. */
const garderLeNuage = async ($: EngineInterface, suite: Nuage, maintenant: number) => {
  nuage = suite
  const { luLe: _luLe, sessions, ...reste } = suite
  const sansHeure = Object.entries(sessions).map(([ref, { vueLe: _vueLe, ...une }]) => [ref, une])
  const empreinte = JSON.stringify([reste, sansHeure, journal.vues, journal.affichee])
  if (empreinte === nuageGarde.empreinte && maintenant - nuageGarde.le < JAUGE_MS) return
  nuageGarde = { empreinte, le: maintenant }
  await $.store.set('veille:journal', journal)
  await $.store.set('veille:nuage', suite)
}

/**
 * Les sessions cloud. L'application ne les donne pas avec ses conversations,
 * mais la liste des sessions du compte dit de chacune si elle travaille. À
 * part de la veille : cette liste vient du réseau, et peut ne jamais répondre.
 */
const guetterLeNuage = async ($: EngineInterface) => {
  if (!estVeilleur || (await $.clock.now()) - nuageLu < MINUTE) return
  nuageLu = await $.clock.now()
  const reglage = await reglageDuNuage($)
  if (reglage === 'non') return
  const reponse = await appelerOutil($, 'ListAgents')
  // `/suivi cloud` a changé pendant que la liste arrivait : elle ne vaut plus.
  if ((await reglageDuNuage($)) !== reglage) return
  const lue = reponse.estErreur ? undefined : lireLeNuage(lireJson(reponse.texte))
  const maintenant = await $.clock.now()
  if (lue === undefined) {
    const souci = `la liste du compte ne se lit pas (${reponse.estErreur ? reponse.texte : 'réponse inconnue'})`
    return garderLeNuage($, { ...(nuage ?? { luLe: 0, sessions: {}, mots: [] }), souci }, maintenant)
  }
  journal = await releverLeJournal($, journal)
  await garderLeNuage($, suivreLeNuage(nuage, lue, { journal, avecTitres: reglage === 'titres', maintenant }), maintenant)
}

/**
 * « Ouvrir la conversation », dans la page : l'application refuse ce lien à une
 * page, pas au PC. La page le demande donc par la base, et le veilleur l'ouvre.
 */
const ouvrir = async ($: EngineInterface, clic: Clic, maintenant: number) => {
  const programme = await lanceur($)
  if (programme === undefined || !estOuvrable(clic, avant, maintenant)) return
  const lien = await lienDe(clic.id, journal)
  if (lien === undefined) return
  // Réservé dans la mémoire du PC : ni la lecture suivante, ni une autre session, ni un rechargement ne le rejouent.
  const { value, version } = await $.store.get('clic', { isVersioned: true })
  if (value === clic.numero || !(await $.store.set('clic', clic.numero, { ifVersion: version })).isSet) return
  // Sans l'attendre : un clic suivant ne doit pas patienter derrière lui. Son code de sortie ne dit rien :
  // l'explorateur rend 1 même quand le lien s'est ouvert.
  void (async () => {
    await $.process.run([programme, lien])
    ouverte = clic.numero
    // Par le chemin habituel, qui relit ce qui est caché : réécrire le dernier état connu pourrait remontrer un titre.
    await veiller($, true)
  })().catch(() => undefined)
}

/**
 * « Retirer du suivi », dans la page : la ligne, la fiche et ce que le PC en
 * gardait s'en vont. La conversation n'est pas touchée ; elle revient seule,
 * si elle reprend le travail.
 */
const retirer = async ($: EngineInterface, demandes: readonly Retrait[], maintenant: number) => {
  const { retirees, nouvelles } = noterLesRetraits(await lesRetirees($), demandes, maintenant)
  if (nouvelles.length === 0) return
  for (const id of nouvelles) {
    const le = retirees[id] ?? -Infinity
    const garde = (await $.store.get(`fiche:${id}`)) as Partial<Garde> | undefined
    if (garde?.suivi !== undefined) await garder($, id, { suivi: suiviDepuis(garde.suivi, le), agents: agentsDepuis(garde.agents ?? [], le) })
  }
  // Notée après : arrêté en chemin, le PC reprend la demande entière.
  await $.store.set('retirees', retirees)
  // La fiche d'une session cloud part à l'inventaire : il n'attend pas son tour.
  if (nouvelles.some(id => id.startsWith('cloud_'))) inventaireLe = -Infinity
  await veiller($, true)
}

let prochainGuet = -Infinity

/** Ce que la page demande au PC, par le seul document qu'elle écrit. */
const guetterLaPage = async ($: EngineInterface) => {
  if (!estVeilleur || (await $.clock.now()) < prochainGuet) return
  const adresse = await adresseDeLaPage($)
  if (adresse === undefined) return
  const lu = await lire($, adresse, 'app/ouvrir')
  // Relevée après la lecture, qui a pu traîner.
  const maintenant = await $.clock.now()
  const { clic, retraits, ...ouverture } = lireOuverture(lu ?? {})
  prochainGuet = maintenant + (lu === undefined ? SOUFFLE_MS : sertEncore(ouverture, maintenant) ? 0 : GUET_MS)
  if (clic !== undefined) await ouvrir($, clic, maintenant)
  await retirer($, retraits, maintenant)
}

/** Relève ce qui a bougé et l'écrit : au battement, et aux bornes de chaque tour, où une session cloud est sûre d'être éveillée. */
const mettreAJour = async ($: EngineInterface) => {
  await restaurer($)
  await oublierLeRetire($)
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

/** Ce qu'il en est des sessions cloud, pour `/suivi` : lu dans la mémoire du PC, une autre conversation veille peut-être. */
const etatDuCloud = async ($: EngineInterface) => {
  const reglage = await reglageDuNuage($)
  if (reglage === 'non') return 'pas montrées (`/suivi cloud` les montre)'
  const { luLe = 0, sessions = {}, mots = [], souci } = ((await $.store.get('veille:nuage')) ?? {}) as Partial<Nuage>
  if (souci !== undefined) return souci
  if (luLe === 0) return 'pas encore lues'

  return `${Object.keys(sessions).length} connues, ${reglage === 'titres' ? 'avec' : 'sans'} leur titre ; états reçus : ${mots.join(', ') || 'aucun'}`
}

/** Ce qu'il en est de Home Assistant, pour `/suivi`. Il répond « reçu » même à un webhook inconnu : envoyé ne prouve pas affiché. */
const etatDeLaMaison = async ($: EngineInterface) => {
  if (texte(reglages.maison) === undefined) return []
  if (lireAdresse(reglages.maison) === undefined) return ['Home Assistant : le réglage `maison` n’est pas une adresse de webhook.']

  return [`Home Assistant : ${texte(await $.store.get('maison:souci')) ?? 'liste envoyée'}.`]
}

const etatDuSuivi = async ($: EngineInterface) => {
  const adresse = await adresseDeLaPage($)
  if (adresse === undefined) return 'Aucune page réglée : donne son adresse au réglage `page` du plugin.'
  const bail = (await $.store.get('veille:bail')) as Bail | undefined
  const { estCloud } = await read($, cadre)
  const lues = estCloud ? undefined : await lesCachees($)
  const souci = texte(await $.store.get('veille:souci'))

  return [
    `Page : ${adresse}`,
    `Cette conversation : ${await mettreAJour($)}.`,
    ...(estCloud ? [] : [`Liste des conversations : ${souci ?? 'à jour'}.`, `Sessions cloud : ${await etatDuCloud($)}.`, ...(await etatDeLaMaison($))]),
    `Lecture de l’application : ${bail === undefined || bail.jusqua < (await $.clock.now()) ? 'personne en ce moment' : bail.par === (await identifiant($)) ? 'cette conversation' : 'une autre conversation'}.`,
    estCloud
      ? 'Cachées : dans le cloud, seule `/suivi cacher` cache, et cette session seulement.'
      : lues === undefined
        ? `Cachées : ${MUETTE}.`
        : lues.estSur
          ? `Cachées : ${lues.cachees.groupes.length} groupe(s), ${lues.cachees.conversations.length} conversation(s).`
          : `Cachées : ${refusDesCachees(lues.inconnus)}.`,
  ].join('\n')
}

/** `/suivi cacher`, `cacher groupe`, `montrer` : ce que le propriétaire garde sur son PC. */
const reglerLesCachees = async ($: EngineInterface, ordre: string): Promise<string> => {
  const { estCloud } = await read($, cadre)
  const soi = estCloud ? undefined : await seLire($)
  const id = soi?.id ?? (await identifiant($))
  const groupe = soi?.groupe
  // Le groupe se lit maintenant ou pas du tout : le dernier connu n'est peut-être plus le sien.
  if (id === undefined || (soi === undefined && !estCloud && ordre !== 'cacher')) return 'L’application ne répond pas : rien n’a changé.'
  if (ordre === 'cacher groupe' && groupe == null) return 'Cette conversation n’est dans aucun groupe : `/suivi cacher` la cache seule.'
  const gardees: Gardees = { groupes: [], conversations: [], ...((await $.store.get('cachees')) as Partial<Gardees> | undefined) }
  const sans = (liste: readonly string[], un: string | undefined) => liste.filter(autre => autre !== un)
  const suite: Gardees =
    ordre === 'montrer'
      ? { groupes: sans(gardees.groupes, groupe?.id), conversations: sans(gardees.conversations, id) }
      : ordre === 'cacher'
        ? { ...gardees, conversations: [...sans(gardees.conversations, id), id] }
        : { ...gardees, groupes: [...sans(gardees.groupes, groupe?.id), ...(groupe == null ? [] : [groupe.id])] }
  await $.store.set('cachees', suite)
  dernierBrut = ''
  const adresse = await adresseDeLaPage($)
  if (ordre !== 'montrer' && adresse !== undefined) {
    // La fiche d'abord, puis toute la page : la ligne et les autres fiches du groupe partent avec elle.
    if ((await effacer($, adresse, `sessions/${id}`)).estEcrit) await $.store.delete(`ecrite:${id}`)
    dernierEnvoi = ''
  }
  const souci = await veiller($, true)
  const encore = souci === undefined ? '' : ` La page n’est pas encore corrigée (${souci}) : nouvel essai dans quelques secondes.`
  if (ordre === 'cacher groupe') return `Tout ce groupe est caché de la page.${encore}`
  if (ordre === 'cacher') return `Cette conversation est cachée de la page.${encore}`
  const lues = soi === undefined ? undefined : await lesCachees($)
  if (soi !== undefined && lues !== undefined && (await estInterdite($, soi, lues.cachees))) {
    return 'Toujours cachée : le réglage `caches` du plugin la nomme, elle, son groupe, ou la conversation qui l’a lancée.'
  }
  if (soi !== undefined && estRetiree(soi, await lesRetirees($))) return `Rien ne la cache, mais elle est ${RETIREE}.`

  return `Cette conversation s’affiche de nouveau dans la page${suite.groupes.length < gardees.groupes.length ? ', avec tout son groupe' : ''}.`
}

/** `/suivi cloud`, `cloud titres`, `cloud non` : tout ou rien, la liste du compte ne dit pas à quel groupe appartient une session. */
const reglerLeNuage = async ($: EngineInterface, reglage: ReglageDuNuage): Promise<string> => {
  if ((await read($, cadre)).estCloud) return 'À taper dans une conversation du PC : c’est lui qui montre les sessions cloud.'
  await $.store.set('nuage', reglage)
  nuageLu = -Infinity
  if (reglage === 'non') {
    nuage = undefined
    nuageGarde = { empreinte: '', le: -Infinity }
    await $.store.delete('veille:nuage')
  }
  const souci = await veiller($, true)
  const encore = souci === undefined ? '' : ` La page n’est pas encore corrigée (${souci}) : nouvel essai dans quelques secondes.`
  if (reglage === 'non') return `Les sessions cloud ne sont plus dans la page.${encore}`
  if (reglage === 'titres') return `Les sessions cloud s’affichent avec leur titre, toutes : il arrive dans la minute. \`/suivi cloud\` le retire.${encore}`

  return `Les sessions cloud s’affichent sans leur titre.${encore}`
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
      description:
        'Donner la page de suivi ; `cacher`, `cacher groupe` ou `montrer` cette conversation ; `clore` la demande ; sessions cloud : `cloud`, `cloud titres`, `cloud non`',
      argumentHint: '[cacher | cacher groupe | montrer | clore | cloud | cloud titres | cloud non]',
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
    // À part du battement : un clic n'attend pas la lecture de l'application.
    let estAuGuet = false
    $.clock.every(CLIC_MS, () => {
      if (estAuGuet) return
      estAuGuet = true
      void guetterLaPage($)
        .catch(() => undefined)
        .finally(() => {
          estAuGuet = false
        })
    })
    let estAuNuage = false
    $.clock.every(BATTEMENT_MS, () => {
      if (estAuNuage) return
      estAuNuage = true
      void guetterLeNuage($)
        .catch(() => undefined)
        .finally(() => {
          estAuNuage = false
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
    const cloud = ({ cloud: 'oui', 'cloud titres': 'titres', 'cloud non': 'non' } as const)[ordre]
    if (cloud !== undefined) return { text: await reglerLeNuage($, cloud) }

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
