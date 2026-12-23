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

/** Appelle un outil intégré de la session et rend son résultat, en JSON. */
export async function appelerOutil($: EngineInterface, tool: string): Promise<Reponse> {
  return limiter($, async () => {
    const rendu = (await $.tool.call({ tool } as never)) as unknown as { deny?: string; text?: string; result?: unknown; isError?: boolean }
    const estErreur = rendu.deny !== undefined || rendu.isError === true

    return { texte: estErreur ? (rendu.deny ?? rendu.text ?? '') : (JSON.stringify(rendu.result) ?? ''), estErreur }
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

/** La version d'un document dans une réponse : à la racine d'un objet, dans `results[0]`, ou en toutes lettres pour l'outil intégré. */
export const versionDans = (contenu: string): number | undefined =>
  [
    ...objetsDans(contenu).flatMap(lu => [lu.version, (lu.results as { version?: unknown }[] | undefined)?.[0]?.version]),
    Number(/committed.*now at version (\d+)/.exec(contenu)?.[1]),
  ].find((une): une is number => Number.isInteger(une))

/** Le serveur lit tous les liens d'une page, mais refuse d'écrire par certains ; l'identifiant qu'ils portent passe partout. */
const slugDe = (adresse: string) => /[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/i.exec(adresse)?.[0] ?? adresse

/** Un document tel que la base le tient : vide s'il n'existe pas, rien si elle ne répond pas. */
export async function lire($: EngineInterface, adresse: string, chemin: string): Promise<Donnees | undefined> {
  const reponse = await appeler($, SERVEUR, 'db_get', { slug: slugDe(adresse), path: chemin })

  return reponse.estErreur ? undefined : (objetsDans(reponse.suite ?? '')[0] ?? {})
}

const PAGES_MAX = 20

/** Ce que la base tient vraiment dans une collection ; rien si elle ne répond pas en entier. */
export async function lister($: EngineInterface, adresse: string, collection: string): Promise<{ id: string; modifie: number }[] | undefined> {
  const lus: { id: string; modifie: number }[] = []
  let cursor = ''
  for (let page = 0; page < PAGES_MAX; page += 1) {
    const reponse = await appeler($, SERVEUR, 'db_list', { slug: slugDe(adresse), collection, limit: 25, ...(cursor !== '' && { cursor }) })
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

/** Une façon d'atteindre la base : `tenter` écrit par-dessus la version donnée, `relire` rend le document tel qu'il s'y trouve. */
type Voie = {
  nom: string
  tenter: (version: number | undefined) => Promise<Reponse>
  relire: () => Promise<Reponse>
}

const uneLigne = (dit: string) => dit.replace(/\s+/g, ' ').trim()

/** Le serveur MCP de l'application. `data` : `null` pour effacer. */
function parMcp($: EngineInterface, adresse: string, chemin: string, data: Donnees | null): Voie {
  const slug = slugDe(adresse)

  return {
    nom: SERVEUR,
    tenter: ifVersion =>
      appeler($, SERVEUR, 'db_write', {
        slug,
        ops: [{ op: data === null ? 'delete' : 'set', path: chemin, ...(data !== null && { data }), ...(ifVersion !== undefined && { ifVersion }) }],
      }),
    relire: () => appeler($, SERVEUR, 'db_get', { slug, path: chemin }),
  }
}

/** L'outil intégré : la seule voie d'une session cloud. */
function parArtifact($: EngineInterface, adresse: string, chemin: string, data: Donnees | null): Voie {
  const [collection = '', doc_id = ''] = chemin.split('/')
  const demander = (action: 'get' | 'set' | 'delete', plus: Donnees = {}) =>
    limiter($, async () => {
      const rendu = (await $.tool.call({ tool: 'ArtifactData', action, url: adresse, collection, doc_id, ...plus })) as unknown as {
        deny?: string
        text?: string
        isError?: boolean
      }

      return { texte: rendu.deny ?? rendu.text ?? '', estErreur: rendu.deny !== undefined || rendu.isError === true }
    })

  return {
    nom: 'ArtifactData',
    tenter: if_version =>
      demander(data === null ? 'delete' : 'set', { ...(data !== null && { data }), ...(if_version !== undefined && { if_version }) }),
    relire: () => demander('get'),
  }
}

async function ecrirePar(voie: Voie, cle: string, estEffacement: boolean, permis?: Permis): Promise<Resultat> {
  const connue = versions.get(cle)
  let reponse = await voie.tenter(connue)
  if (reponse.estErreur && /version_mismatch|ifVersion/.test(reponse.texte)) {
    // Écrit par une session précédente, ou par un autre veilleur : la version courante se relit, puis on réécrit.
    reponse = await voie.relire()
    if (!reponse.estErreur) {
      // Pas avant : sans la version connue, l'autre voie referait naître un document effacé.
      versions.delete(cle)
      const courante = versionDans(reponse.texte)
      if (!estEffacement && connue !== undefined && courante === undefined) return EFFACEE
      if (permis !== undefined && !(await permis())) return REFUSE
      reponse = await voie.tenter(courante)
    }
  }
  if (reponse.estErreur) return { estEcrit: false, detail: `${voie.nom} : ${uneLigne(reponse.texte) || 'aucune réponse'}` }
  const version = estEffacement ? undefined : versionDans(reponse.texte)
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
    const voie = une === 'mcp' ? parMcp($, adresse, chemin, data) : parArtifact($, adresse, chemin, data)
    const resultat = await ecrirePar(voie, `${adresse} ${chemin}`, data === null, permis)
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
