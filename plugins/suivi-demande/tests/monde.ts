import { mock } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import type { On } from 'claude-code'

export const OUTIL = 'mcp__suivi-demande__suivre'
export const PLAN = 'mcp__ccd_turn__update_plan'
export const PAGE = 'https://claude.ai/artifact/00000000-0000-4000-8000-000000000000'
export const REGLAGES = JSON.stringify({
  installation: { nom: 'Site de dev', url: 'https://dev.example.test/', motif: '>V(\\d+\\.\\d+\\.\\d+)<' },
})
export const DEPART = 1_000_000
export const ATELIER = { id: 'cg-1', name: 'Atelier' }
export const COFFRE = { id: 'cg-2', name: 'Coffre' }

type Objet = Record<string, unknown>
type Document = { version: number; data: Objet }

/** Une conversation telle que l'application la décrit. */
export const conversation = (id: string, plus: Objet = {}): Objet => ({
  sessionId: id,
  title: `Titre de ${id}`,
  state: 'working',
  live: true,
  isArchived: false,
  lastActivityAt: new Date(DEPART - 5000).toISOString(),
  group: ATELIER,
  ...plus,
})

export type Monde = {
  /** Session cloud (`CLAUDE_CODE_REMOTE=true`) ou, par défaut, une session du PC. */
  estCloud?: boolean
  env?: Record<string, string>
  /** La session elle-même, vue par l'application ; relue à chaque appel. */
  moi?: () => Objet
  /** Les autres conversations. */
  autres?: () => Objet[]
  /** Connues de l'application, mais absentes de sa liste (elle s'arrête à cent). */
  absentes?: () => Objet[]
  /** Ce qui retient la réponse à une question à choix. */
  reponse?: Promise<unknown>
  /** L'application ne répond plus. */
  estMuette?: () => boolean
  agents?: () => Objet[]
  /** Ce que le PC a déjà en mémoire. */
  memoire?: Record<string, unknown>
  /** Les documents déjà écrits par une autre session. */
  base?: Record<string, Document>
  /** Le contenu de `.claude/suivi-demande.json`, et le seul dossier qui le porte. */
  reglages?: string
  depot?: string
  servie?: () => string
  /** Les fichiers locaux lisibles, par chemin POSIX ; `undefined` : fichier absent. */
  fichiers?: Record<string, string | undefined>
  /** Le serveur MCP claude-artifacts manque, refuse avec ce message, ou ne répond jamais. */
  mcp?: 'absent' | 'muet' | { refus: string }
  sansArtifactData?: boolean
}

/** Sous Windows, le moteur rend `/home/user/x` en `C:\home\user\x` : on compare la forme POSIX. */
const posix = (chemin: string) => chemin.replace(/\\/g, '/').replace(/^[A-Za-z]:/, '')

/** Tient lieu de moteur, d'application et de base sous le plugin, et note ce qui en sort. */
export const monde = (on: On, un: Monde = {}) => {
  const base = new Map<string, Document>(Object.entries(un.base ?? {}))
  const ecritures: { op: string; chemin: string; data?: Objet; voie: string; ifVersion?: number }[] = []
  const appels: string[] = []
  const soumis: string[] = []
  const lus: string[] = []
  const temps = mock.clock(on, { now: DEPART })
  mock.store(on, un.memoire ?? {})
  mock.env(on, {
    ...(un.estCloud === true ? { CLAUDE_CODE_REMOTE: 'true', SUIVI_PAGE: PAGE } : { CLAUDE_CODE_HOST_SESSION_ID: 'local_moi' }),
    ...un.env,
  })
  on('session.id', () => ({ value: 'moteur-1' }))
  on('session.cwd', () => ({ value: '/depot' }))
  on('session.root', () => ({ value: '/depot' }))
  on('session.info', () => ({ value: { agentType: 'chef-d-atelier' } }) as never)
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.end', () => ({ sessionId: 'moteur-1' }))
  on('fs.read', (_, e) => {
    const chemin = posix(e.path)
    if (un.fichiers !== undefined && chemin in un.fichiers) {
      lus.push(chemin)
      const contenu = un.fichiers[chemin]

      return contenu === undefined ? { deny: 'ENOENT' } : { value: contenu }
    }

    return un.reglages === undefined || (un.depot !== undefined && !chemin.startsWith(`${un.depot}/`))
      ? { deny: 'ENOENT' }
      : { value: un.reglages }
  })
  on('http.fetch', () => ({
    value: { ok: true, status: 200, headers: {}, text: `<span>V${un.servie?.() ?? '0.0.0'}</span>` },
  }))
  on('agent.list', () => ({ value: un.agents?.() ?? [] }) as never)
  on('tool.register', () => ({ value: { tool: OUTIL } }))
  on('command.register', () => ({ value: { command: 'suivi' } }))
  on('ui.toast', () => ({ value: undefined }))
  on('prompt.submit', (_, e) => {
    soumis.push(e.text)

    return { text: e.text }
  })
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  on('turn.complete', (_, e) => ({ text: e.answer }))
  on('tool.call', { tool: PLAN } as never, () => ({ result: 'fait', text: 'fait' }))
  on('tool.call', { tool: 'mcp__github__merge_pull_request' }, () => ({ result: 'merged', text: 'merged' }))
  on('tool.call', { tool: 'AskUserQuestion' }, async () => {
    await un.reponse

    return { result: 'fait', text: 'fait' } as never
  })

  /** La base : une version par document, celle qu'on croit écraser est exigée. */
  const ecrire = (voie: string, op: string, chemin: string, data: Objet | undefined, ifVersion: number | undefined) => {
    const tenu = base.get(chemin)
    // L'effacement aussi exige la version d'un document existant.
    if (tenu !== undefined && ifVersion !== tenu.version) return { conflit: tenu.version }
    ecritures.push({ op, chemin, voie, ...(data !== undefined && { data }), ...(ifVersion !== undefined && { ifVersion }) })
    if (op === 'delete') {
      base.delete(chemin)
      return { version: 0 }
    }
    const version = (tenu?.version ?? 0) + 1
    base.set(chemin, { version, data: data ?? {} })

    return { version }
  }
  const dire = (texte: unknown, isError = false) =>
    ({ value: { content: [{ type: 'text', text: typeof texte === 'string' ? texte : JSON.stringify(texte) }], isError } }) as never

  on('mcp.call', (_, e) => {
    const { server, tool, args } = e as unknown as { server: string; tool: string; args: Objet }
    appels.push(tool)
    if (server === 'claude-artifacts') {
      if (un.mcp === 'absent') throw new Error('no MCP server named "claude-artifacts"')
      if (un.mcp === 'muet') return new Promise<never>(() => undefined)
      if (un.mcp !== undefined) return dire({ error: { code: 'not_found', message: un.mcp.refus } }, true)
      if (args.slug !== PAGE) return dire({ error: { code: 'not_found', message: `no artifact ${String(args.slug)}` } }, true)
      if (tool === 'db_get') {
        const tenu = base.get(String(args.path))

        return dire({ path: args.path, exists: tenu !== undefined, version: tenu?.version })
      }
      const op = (args.ops as { op: string; path: string; data?: Objet; ifVersion?: number }[])[0]!
      const fait = ecrire('mcp', op.op, op.path, op.data, op.ifVersion)

      // Forme réelle du refus : il ne dit pas la version courante.
      return 'conflit' in fait
        ? dire({ error: { code: 'version_mismatch', message: 'ifVersion does not match' } }, true)
        : dire({ results: [{ version: fait.version }] })
    }
    if (un.estCloud === true || un.estMuette?.() === true) throw new Error(`no MCP server named "${server}"`)
    const soi = un.moi?.() ?? conversation('local_moi')
    if (tool === 'list_sessions') return dire(un.autres?.() ?? [])
    if (tool === 'list_groups') {
      return dire([
        { ...COFFRE, session_count: 1, order: 2 },
        { ...ATELIER, session_count: 3, order: 1 },
      ])
    }
    if (tool === 'get_usage') {
      return dire({
        plan: { windows: [{ label: 'Weekly · all models', percentUsed: 42, resetsAt: '2030-01-31T16:00:00Z' }] },
      })
    }
    // `get_session` donne la date de création, et ne dit pas si la conversation est vivante.
    const demandee = args.session_id === 'self' ? soi : [...(un.autres?.() ?? []), ...(un.absentes?.() ?? [])].find(une => une.sessionId === args.session_id)
    if (demandee === undefined) return dire(`Session ${String(args.session_id)} not found`, true)
    const { live: _live, ...lue } = demandee

    return dire({ createdAt: new Date(DEPART - 3_600_000).toISOString(), ...lue })
  })
  on('tool.call', { tool: 'ArtifactData' }, (_, e) => {
    if (un.sansArtifactData !== false) throw new Error('no tool named "ArtifactData" in this session')
    const { action, collection, doc_id, data, if_version } = e as unknown as {
      action: string
      collection: string
      doc_id: string
      data?: Objet
      if_version?: number
    }
    const fait = ecrire('artifact', action, `${collection}/${doc_id}`, data, if_version)
    const dit = 'conflit' in fait ? `not written: the document is now at version ${fait.conflit}` : `committed; now at version ${fait.version}`

    return { result: dit, text: dit }
  })

  return {
    base,
    ecritures,
    appels,
    soumis,
    lus,
    temps,
    /** Le contenu d'un document de la base, tel que la page le lit. */
    doc: (chemin: string) => base.get(chemin)?.data as Objet | undefined,
    /** Le nombre d'écritures d'un document. */
    fois: (chemin: string) => ecritures.filter(une => une.chemin === chemin).length,
  }
}

export const demarrer = ($: Engine) => $.session.start({ cwd: '/depot', surface: 'desktop', isInteractive: true })

/** Un tour de la session principale, avec ce qu'elle y fait et ce qu'elle répond. */
export const tour = async (
  $: Engine,
  turnId: string,
  de: { reponse?: string; raison?: 'answer' | 'aborted' | 'error' | 'refusal'; durationMs?: number; pendant?: () => Promise<unknown> } = {},
) => {
  await $.turn.start({ text: 'continue', turnId })
  await de.pendant?.()
  const reason = de.raison ?? 'answer'
  await $.turn.complete({
    answer: de.reponse ?? '',
    durationMs: de.durationMs ?? 0,
    isAborted: reason === 'aborted',
    turnId,
    reason,
  } as never)
}

/** Avance l'horloge par pas d'une seconde : un minuteur posé en cours de route se déclenche aussi. */
export const avancer = async (temps: { advance: (ms: number) => Promise<unknown> }, ms: number) => {
  for (let fait = 0; fait < ms; fait += 1000) await temps.advance(1000)
}

/** Ce que l'outil a répondu à la session. */
export const dit = (reponse: { result?: unknown; text?: string | undefined }) => String(reponse.result ?? reponse.text ?? '')
