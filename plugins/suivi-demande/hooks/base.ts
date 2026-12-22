import type { EngineInterface } from 'claude-code'

import { nettoyer } from './outils'

/**
 * Le temps laissé à chaque appel : au-delà, il compte pour un refus « sans
 * réponse ». Un outil resté en suspens bloquait sinon toute la file.
 */
export const DELAI_OUTIL_MS = 30_000
const SERVEUR = 'claude-artifacts'

type Donnees = Readonly<Record<string, unknown>>
/** `texte` : le premier bloc, un résumé pour la base ; `suite` : les blocs d'après, dont les documents lus. */
type Reponse = { texte: string; suite?: string; estErreur: boolean }
/** `estTranche` : refusé pour de bon, l'autre voie n'est pas à essayer. */
export type Resultat = { estEcrit: boolean; detail: string; estTranche?: true }
/** Demandé juste avant l'envoi : ce qui attendait son tour a pu être caché entre-temps. */
export type Permis = () => Promise<boolean>
const REFUSE: Resultat = { estEcrit: false, detail: 'rien n’est écrit : ce contenu vient d’être caché', estTranche: true }
/** Un document déjà écrit d'ici et qui n'existe plus a été effacé exprès : il ne renaît pas sans être rejugé. */
const EFFACEE: Resultat = { ...REFUSE, detail: 'effacée entre-temps' }

/** Une exception, un refus ou un silence devient une réponse en erreur : jamais une panne du suivi. */
async function limiter($: EngineInterface, travail: () => Promise<Reponse>): Promise<Reponse> {
  // L'horloge du moteur, pas `setTimeout` : elle suit l'horloge simulée des tests.
  let minuteur: unknown
  const muet = new Promise<Reponse>(resoudre => {
    minuteur = $.clock.after(DELAI_OUTIL_MS, () =>
      resoudre({ texte: `sans réponse après ${DELAI_OUTIL_MS / 1000} s`, estErreur: true }),
    )
  })
  try {
    return await Promise.race([travail(), muet])
  } catch (erreur) {
    return { texte: erreur instanceof Error ? erreur.message : String(erreur), estErreur: true }
  } finally {
    if (typeof minuteur === 'function') (minuteur as () => void)()
  }
}

/** Appelle un outil d'un serveur MCP de la session et rend ses textes. */
export async function appeler($: EngineInterface, serveur: string, outil: string, args: Donnees): Promise<Reponse> {
  return limiter($, async () => {
    const { content, isError } = await $.mcp.call(serveur, outil, { ...args })
    const blocs = content.flatMap(bloc => {
      const { text } = bloc as { text?: unknown }

      return bloc.type === 'text' && typeof text === 'string' ? [text] : []
    })

    return { texte: blocs[0] ?? '', suite: blocs.slice(1).join('\n'), estErreur: isError }
  })
}

/** Les objets JSON d'une réponse du serveur : la réponse entière, ou un par ligne ; les balises autour sont sautées. */
const objetsDans = (contenu: string) =>
  [...new Set([contenu, ...contenu.split('\n')])].flatMap(ligne => {
    try {
      const lu: unknown = JSON.parse(ligne)

      return typeof lu === 'object' && lu !== null ? [lu as Record<string, unknown>] : []
    } catch {
      return []
    }
  })

/** La version d'un document dans une réponse du serveur : à la racine, ou dans `results[0]`. */
export const versionDans = (contenu: string): number | undefined =>
  objetsDans(contenu)
    .flatMap(lu => [lu.version, (lu.results as { version?: unknown }[] | undefined)?.[0]?.version])
    .find((une): une is number => Number.isInteger(une))

const PAGES_MAX = 20

/** Ce que la base tient vraiment dans une collection ; rien si elle ne répond pas en entier. */
export async function lister($: EngineInterface, adresse: string, collection: string): Promise<{ id: string; modifie: number }[] | undefined> {
  const lus: { id: string; modifie: number }[] = []
  let cursor = ''
  for (let page = 0; page < PAGES_MAX; page += 1) {
    const reponse = await appeler($, SERVEUR, 'db_list', { slug: adresse, collection, limit: 25, ...(cursor !== '' && { cursor }) })
    if (reponse.estErreur) return undefined
    const objets = objetsDans(`${reponse.texte}\n${reponse.suite ?? ''}`)
    for (const { id, updatedAt } of objets) {
      if (typeof id === 'string') lus.push({ id, modifie: Date.parse(String(updatedAt)) })
    }
    const suivant = objets.find(un => 'nextCursor' in un)?.nextCursor
    if (typeof suivant !== 'string' || suivant === '') return lus
    cursor = suivant
  }

  return lus
}

/** La dernière version connue de chaque document : un document existant exige la sienne pour être réécrit. */
const versions = new Map<string, number>()

/** `null` pour effacer le document. */
async function parMcp($: EngineInterface, adresse: string, chemin: string, data: Donnees | null, permis?: Permis): Promise<Resultat> {
  const cle = `${adresse} ${chemin}`
  const tenter = (ifVersion: number | undefined) =>
    appeler($, SERVEUR, 'db_write', {
      slug: adresse,
      ops: [
        {
          op: data === null ? 'delete' : 'set',
          path: chemin,
          ...(data !== null && { data }),
          ...(ifVersion !== undefined && { ifVersion }),
        },
      ],
    })
  const connue = versions.get(cle)
  let reponse = await tenter(connue)
  if (reponse.estErreur && /version_mismatch|ifVersion/.test(reponse.texte)) {
    // Écrit par une session précédente, ou par un autre veilleur : la version courante se relit, puis on réécrit.
    versions.delete(cle)
    const lecture = await appeler($, SERVEUR, 'db_get', { slug: adresse, path: chemin })
    const courante = versionDans(lecture.texte)
    if (data !== null && connue !== undefined && courante === undefined) return EFFACEE
    if (permis !== undefined && !(await permis())) return REFUSE
    reponse = await tenter(courante)
  }
  if (reponse.estErreur) return { estEcrit: false, detail: `${SERVEUR} : ${reponse.texte.replace(/\s+/g, ' ').trim() || 'aucune réponse'}` }
  const version = data === null ? undefined : versionDans(reponse.texte)
  if (version === undefined) versions.delete(cle)
  else versions.set(cle, version)

  return { estEcrit: true, detail: 'à jour' }
}

/** L'outil intégré des sessions cloud qui n'ont pas le serveur MCP. Son refus nomme la version courante. */
async function parArtifact($: EngineInterface, adresse: string, chemin: string, data: Donnees | null, permis?: Permis): Promise<Resultat> {
  const cle = `${adresse} ${chemin}`
  const [collection = '', doc = ''] = chemin.split('/')
  const tenter = (version: number | undefined) =>
    limiter($, async () => {
      const rendu = (await $.tool.call({
        tool: 'ArtifactData',
        action: data === null ? 'delete' : 'set',
        url: adresse,
        collection,
        doc_id: doc,
        ...(data !== null && { data }),
        ...(version !== undefined && { if_version: version }),
      })) as unknown as { deny?: string; text?: string; result?: unknown }
      const dit = rendu.deny ?? rendu.text ?? String(rendu.result ?? '')

      return { texte: dit, estErreur: rendu.deny !== undefined || !/committed/.test(dit) }
    })
  const actuelle = (reponse: Reponse) => {
    const trouvee = /now at version (\d+)/.exec(reponse.texte)?.[1]

    return trouvee === undefined ? undefined : Number(trouvee)
  }
  const connue = versions.get(cle)
  let reponse = await tenter(connue)
  if (reponse.estErreur && actuelle(reponse) !== undefined) {
    versions.delete(cle)
    if (data !== null && connue !== undefined && actuelle(reponse) === 0) return EFFACEE
    if (permis !== undefined && !(await permis())) return REFUSE
    reponse = await tenter(actuelle(reponse))
  }
  if (reponse.estErreur) return { estEcrit: false, detail: `ArtifactData : ${reponse.texte.replace(/\s+/g, ' ').trim() || 'aucune réponse'}` }
  const version = data === null ? undefined : actuelle(reponse)
  if (version === undefined) versions.delete(cle)
  else versions.set(cle, version)

  return { estEcrit: true, detail: 'à jour' }
}

/** La voie qui a marché la dernière fois est tentée la première. */
let voies: readonly ('mcp' | 'artifact')[] = ['mcp', 'artifact']

async function envoyer($: EngineInterface, adresse: string, chemin: string, data: Donnees | null, permis?: Permis): Promise<Resultat> {
  const refus: string[] = []
  for (const une of voies) {
    if (permis !== undefined && !(await permis())) return REFUSE
    const resultat = await (une === 'mcp' ? parMcp($, adresse, chemin, data, permis) : parArtifact($, adresse, chemin, data, permis))
    if (resultat.estTranche === true) return resultat
    if (resultat.estEcrit) {
      voies = [une, ...voies.filter(autre => autre !== une)]
      return resultat
    }
    refus.push(resultat.detail)
  }

  // Chaque refus entier : le couper cachait la cause.
  return { estEcrit: false, detail: `non écrit : ${refus.join(' | ')}` }
}

type Place = { data: Donnees | null; permis: Permis | undefined; promesse: Promise<Resultat> }

/** Une écriture à la fois ; une seconde pour le même document, pas encore partie, remplace la première. */
let file: Promise<unknown> = Promise.resolve()
const enAttente = new Map<string, Place>()

function mettreEnFile($: EngineInterface, adresse: string, chemin: string, data: Donnees | null, permis?: Permis): Promise<Resultat> {
  const cle = `${adresse} ${chemin}`
  const deja = enAttente.get(cle)
  // Un effacement demandé ne se remplace pas : ce qui s'écrit ensuite passe derrière lui.
  if (deja !== undefined && (deja.data !== null || data === null)) {
    deja.data = data
    deja.permis = permis
    return deja.promesse
  }
  const place: Place = { data, permis, promesse: Promise.resolve(REFUSE) }
  place.promesse = file.then(() => {
    if (enAttente.get(cle) === place) enAttente.delete(cle)
    return envoyer($, adresse, chemin, place.data, place.permis)
  })
  enAttente.set(cle, place)
  file = place.promesse.catch(() => undefined)

  return place.promesse
}

/** La seule sortie du PC : tout ce qui part est nettoyé ici. */
export function ecrire($: EngineInterface, adresse: string, chemin: string, data: Donnees, permis?: Permis): Promise<Resultat> {
  return mettreEnFile($, adresse, chemin, nettoyer(data), permis)
}

export function effacer($: EngineInterface, adresse: string, chemin: string): Promise<Resultat> {
  return mettreEnFile($, adresse, chemin, null)
}
