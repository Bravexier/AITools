import type { EngineInterface } from 'claude-code'

/**
 * Le temps laissé à chaque appel : au-delà, il compte pour un refus « sans
 * réponse ». Un outil resté en suspens bloquait sinon toute la file.
 */
export const DELAI_OUTIL_MS = 30_000
const SERVEUR = 'claude-artifacts'

type Donnees = Readonly<Record<string, unknown>>
type Reponse = { texte: string; estErreur: boolean }
export type Resultat = { estEcrit: boolean; detail: string }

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

/** Appelle un outil d'un serveur MCP de la session et rend son premier texte. */
export async function appeler($: EngineInterface, serveur: string, outil: string, args: Donnees): Promise<Reponse> {
  return limiter($, async () => {
    const { content, isError } = await $.mcp.call(serveur, outil, { ...args })
    const premier = content.find(bloc => bloc.type === 'text') as { text?: unknown } | undefined

    return { texte: typeof premier?.text === 'string' ? premier.text : '', estErreur: isError }
  })
}

/** La version d'un document dans une réponse du serveur : à la racine, ou dans `results[0]`. */
export const versionDans = (contenu: string): number | undefined => {
  try {
    const lu = JSON.parse(contenu) as { version?: unknown; results?: { version?: unknown }[] }

    return [lu.version, lu.results?.[0]?.version].find((une): une is number => Number.isInteger(une))
  } catch {
    return undefined
  }
}

/** La dernière version connue de chaque document : un document existant exige la sienne pour être réécrit. */
const versions = new Map<string, number>()

/** `null` pour effacer le document. */
async function parMcp($: EngineInterface, adresse: string, chemin: string, data: Donnees | null): Promise<Resultat> {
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
  let reponse = await tenter(versions.get(cle))
  if (reponse.estErreur && /version_mismatch|ifVersion/.test(reponse.texte)) {
    // Écrit par une session précédente, ou par un autre veilleur : la version courante se relit, puis on réécrit.
    const lecture = await appeler($, SERVEUR, 'db_get', { slug: adresse, path: chemin })
    reponse = await tenter(versionDans(lecture.texte))
  }
  if (reponse.estErreur) return { estEcrit: false, detail: `${SERVEUR} : ${reponse.texte.replace(/\s+/g, ' ').trim() || 'aucune réponse'}` }
  const version = data === null ? undefined : versionDans(reponse.texte)
  if (version === undefined) versions.delete(cle)
  else versions.set(cle, version)

  return { estEcrit: true, detail: 'à jour' }
}

/** L'outil intégré des sessions cloud qui n'ont pas le serveur MCP. Son refus nomme la version courante. */
async function parArtifact($: EngineInterface, adresse: string, chemin: string, data: Donnees | null): Promise<Resultat> {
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
  let reponse = await tenter(versions.get(cle))
  if (reponse.estErreur && actuelle(reponse) !== undefined) reponse = await tenter(actuelle(reponse))
  if (reponse.estErreur) return { estEcrit: false, detail: `ArtifactData : ${reponse.texte.replace(/\s+/g, ' ').trim() || 'aucune réponse'}` }
  const version = data === null ? undefined : actuelle(reponse)
  if (version === undefined) versions.delete(cle)
  else versions.set(cle, version)

  return { estEcrit: true, detail: 'à jour' }
}

/** La voie qui a marché la dernière fois est tentée la première. */
let voies: readonly ('mcp' | 'artifact')[] = ['mcp', 'artifact']

async function envoyer($: EngineInterface, adresse: string, chemin: string, data: Donnees | null): Promise<Resultat> {
  const refus: string[] = []
  for (const une of voies) {
    const resultat = await (une === 'mcp' ? parMcp($, adresse, chemin, data) : parArtifact($, adresse, chemin, data))
    if (resultat.estEcrit) {
      voies = [une, ...voies.filter(autre => autre !== une)]
      return resultat
    }
    refus.push(resultat.detail)
  }

  // Chaque refus entier : le couper cachait la cause.
  return { estEcrit: false, detail: `non écrit : ${refus.join(' | ')}` }
}

/** Une écriture à la fois ; une seconde pour le même document, pas encore partie, remplace la première. */
let file: Promise<unknown> = Promise.resolve()
const enAttente = new Map<string, { data: Donnees | null; promesse: Promise<Resultat> }>()

function mettreEnFile($: EngineInterface, adresse: string, chemin: string, data: Donnees | null): Promise<Resultat> {
  const cle = `${adresse} ${chemin}`
  const deja = enAttente.get(cle)
  if (deja !== undefined) {
    deja.data = data
    return deja.promesse
  }
  const place = { data, promesse: Promise.resolve({ estEcrit: false, detail: '' }) }
  place.promesse = file.then(() => {
    enAttente.delete(cle)
    return envoyer($, adresse, chemin, place.data)
  })
  enAttente.set(cle, place)
  file = place.promesse.catch(() => undefined)

  return place.promesse
}

export function ecrire($: EngineInterface, adresse: string, chemin: string, data: Donnees): Promise<Resultat> {
  return mettreEnFile($, adresse, chemin, data)
}

export function effacer($: EngineInterface, adresse: string, chemin: string): Promise<Resultat> {
  return mettreEnFile($, adresse, chemin, null)
}
