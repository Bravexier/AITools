import { expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import type { On } from 'claude-code'

import {
  lireJaugeDuGardien,
  mesurerLesTemps,
  noterJauge,
  estInstallee,
  estPlusRecente,
  etapesDe,
  installationDe,
  lireCompteur,
  DELAI_OUTIL_MS,
  slugDe,
  voiesOffertes,
} from '../hooks/register'

const OUTIL = 'mcp__suivi-demande__suivre'
const PAGE = 'https://claude.ai/code/artifact/00000000-0000-4000-8000-000000000000'
const REGLAGES = JSON.stringify({
  installation: { nom: 'Site de dev', url: 'https://dev.example.test/', motif: '>V(\\d+\\.\\d+\\.\\d+)<' },
})
type Monde = {
  /** Session cloud (`CLAUDE_CODE_REMOTE=true`) ou locale. */
  estCloud: boolean
  /** Le contenu de `.claude/suivi-demande.json`, s'il existe. */
  reglages?: string
  /** Le seul dossier qui porte ces réglages ; partout quand il n'est pas donné. */
  depot?: string
  /** La version que sert le site d'installation. */
  servie?: () => string
  /** Les fichiers locaux lisibles, par chemin POSIX ; la valeur `undefined` : fichier absent. */
  fichiers?: Record<string, string | undefined>
  /** Variables d'environnement données, par nom ; les autres suivent `estCloud`. */
  env?: Record<string, string>
  /** Session sans l'outil `ArtifactData` : seul le serveur MCP claude-artifacts écrit dans la page. */
  sansArtifactData?: boolean
  /** Session sans aucune voie d'écriture : les deux outils refusent. */
  sansEcriture?: boolean
  /** Le document `suivi/etat` existe déjà à cette version, et le refus de `db_write` ne la dit pas : seul `db_get` la donne. */
  versionMcpCachee?: number
  /** `db_write` ne répond jamais (outil différé resté en suspens). */
  mcpMuet?: boolean
  /** Longueur du refus de `db_write`, pour vérifier qu'il remonte entier. */
  refusLong?: number
}

/** Sous Windows, le moteur rend `/home/user/x` en `C:\home\user\x` : on compare la forme POSIX. */
const posix = (chemin: string) => chemin.replace(/\\/g, '/').replace(/^[A-Za-z]:/, '')

/** Tient lieu de moteur sous le plugin, et note ce que le plugin lui demande. */
const monde = (on: On, un: Monde) => {
  const ecritures: Record<string, unknown>[] = []
  const soumis: string[] = []
  const fermes: string[] = []
  const lus: string[] = []
  /** Les panneaux que le mod a ouverts : aucun, le suivi n'est que la page. */
  const ouverts: string[] = []
  const temps = mock.clock(on, { now: 1_000_000 })
  mock.store(on)
  on('session.id', () => ({ value: 'session-de-test' }))
  on('session.cwd', () => ({ value: '/depot' }))
  on('session.root', () => ({ value: '/depot' }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('env.get', (_, e) => {
    const nom = Object.values(e as Record<string, unknown>).find(v => typeof v === 'string' && un.env?.[v] !== undefined)

    return { value: typeof nom === 'string' ? un.env?.[nom] : un.estCloud ? 'true' : undefined }
  })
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
  on('agent.list', () => ({ value: [] }))
  on('tool.register', () => ({ value: { tool: OUTIL } }))
  on('command.register', () => ({ value: { command: 'suivi' } }))
  on('ui.open', (_, e) => {
    ouverts.push(e.id)

    return { value: { isPlaced: true } }
  })
  on('ui.close', (_, e) => {
    fermes.push(e.id)

    return { value: undefined }
  })
  on('ui.toast', () => ({ value: undefined }))
  on('prompt.submit', (_, e) => {
    soumis.push(e.text)

    return { text: e.text }
  })
  // Les outils de la session, tels que `$.tool.list()` les rend.
  on('tool.list', () => ({
    value: [
      ...(un.sansArtifactData ? [] : [{ name: 'ArtifactData', description: 'Base d’une page', mcp: false }]),
      { name: 'mcp__claude-artifacts__db_write', description: 'Écrit dans la base', mcp: true },
      { name: OUTIL, description: 'Suivi', mcp: true },
    ],
  }))
  on('tool.call', { tool: 'ArtifactData' }, (_, e) => {
    if (un.sansArtifactData || un.sansEcriture)
      throw new Error(
        'suivi-demande: $.tool.call: no tool named "ArtifactData" in this session. The MCP server \'claude-artifacts\' replaced the built-in Artifact tools here. Call its tools instead, such as mcp__claude-artifacts__db_get; $.tool.list() gives their names. Their arguments and results differ.',
      )
    ecritures.push(e as Record<string, unknown>)

    const dit = `committed; now at version ${ecritures.length + 1}`

    return { result: dit, text: dit }
  })
  // Le serveur MCP claude-artifacts, tel qu'il répond : une version par document, un refus qui porte la courante.
  let versionMcp = un.versionMcpCachee ?? 0
  const lectures: Record<string, unknown>[] = []
  on('tool.call', { tool: 'mcp__claude-artifacts__db_get' }, (_, e) => {
    lectures.push(e as Record<string, unknown>)
    const dit = JSON.stringify({ path: 'suivi/etat', version: versionMcp, data: { demande: null } })

    return { result: dit, text: dit }
  })
  on('tool.call', { tool: 'mcp__claude-artifacts__db_write' }, (_, e) => {
    if (un.mcpMuet) return new Promise<never>(() => undefined)
    const { slug } = e as unknown as { slug: string }
    // Le serveur attend l'identifiant de la page, jamais son adresse entière.
    if (un.sansEcriture || slug.includes('/')) {
      const message = un.refusLong === undefined ? `no artifact ${slug}` : `${'x'.repeat(un.refusLong)} FIN-DU-REFUS`
      const refus = JSON.stringify({ error: { code: 'not_found', status: 404, message } })

      return { result: refus, text: refus }
    }
    const op = (e as unknown as { ops: { op: string; path: string; data: unknown; ifVersion?: number }[] }).ops[0]!
    if (versionMcp > 0 && op.ifVersion !== versionMcp) {
      // Avec `versionMcpCachee`, le refus ne dit pas la version courante (forme vue le 2026-12-20).
      const refus = JSON.stringify({
        error: un.versionMcpCachee === undefined
          ? { code: 'version_mismatch', status: 409, version: versionMcp }
          : { code: 'precondition_failed', status: 412, message: 'ifVersion required for an existing document' },
      })

      return { result: refus, text: refus }
    }
    versionMcp += 1
    ecritures.push({ ...op, voie: 'mcp', slug })
    const dit = JSON.stringify({ results: [{ version: versionMcp }] })

    return { result: dit, text: dit }
  })
  on('tool.call', { tool: 'mcp__github__merge_pull_request' }, () => ({ result: 'merged', text: 'merged' }))
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  on('turn.complete', (_, e) => ({ text: e.answer }))

  return { ecritures, soumis, fermes, ouverts, temps, lus, lectures }
}

const DEMANDE = {
  tool: OUTIL,
  nouvelle: true,
  but: 'Ajouter un panneau de suivi',
  sous_taches: [
    { titre: 'Écrire le panneau', etat: 'faite', minutes: 20 },
    { titre: 'Le brancher', etat: 'en_cours', minutes: 10, agent: 'tech-front' },
    { titre: 'Le publier', etat: 'programmee', minutes: 5 },
  ],
} as const

const COMMANDE = { command: 'suivi', origin: { kind: 'composer' }, presentation: { isFullscreen: false, columns: 80 } } as const

const demarrer = ($: Engine) => $.session.start({ cwd: '/depot', surface: 'desktop', isInteractive: true })

/** Ce que l'outil de suivi a répondu à la session. */
const dit = (reponse: { result?: unknown; text?: string | undefined }) => String(reponse.result ?? reponse.text ?? '')

const tour = async ($: Engine, turnId: string, durationMs = 0) => {
  await $.turn.start({ text: 'continue', turnId })
  await $.turn.complete({ answer: '', durationMs, isAborted: false, turnId, reason: 'answer' })
}

test('les versions, les étapes et les réglages se calculent', () => {
  expect(estPlusRecente('0.5.34', '0.5.33')).toBe(true)
  expect(estPlusRecente('0.6.0', '0.5.99')).toBe(true)
  expect(estInstallee('0.5.38', '0.5.38')).toBe(true)
  expect(estInstallee('0.5.39', '0.5.38')).toBe(true)
  expect(estInstallee('0.5.37', '0.5.38')).toBe(false)

  const site = installationDe(REGLAGES)
  expect(etapesDe({ estCloud: false }).map(([cle]) => cle)).toEqual(['analyse', 'developpement', 'verification'])
  expect(etapesDe({ estCloud: true }).map(([cle]) => cle)).toEqual([
    'analyse',
    'developpement',
    'verification',
    'publication',
    'ci',
    'fusion',
  ])
  expect(site?.nom).toBe('Site de dev')
  expect(etapesDe({ estCloud: true, ...(site !== undefined && { installation: site }) }).at(-1)?.[0]).toBe(
    'installation',
  )
  expect(installationDe('{}')).toBeUndefined()
  expect(installationDe('pas du json')).toBeUndefined()
  expect(installationDe(JSON.stringify({ installation: { url: 'https://x.test/', motif: '(' } }))).toBeUndefined()
  expect(installationDe(JSON.stringify({ installation: { url: 'http://x.test/', motif: 'V(.)' } }))).toBeUndefined()
})

test('un agent ne tient pas le suivi : son appel est refusé, celui de la session passe', async ($, on) => {
  // Bug du 2026-11-20 : le hook `tool.offer` n'existe pas sur le moteur 2.1.326,
  // le module ne se chargeait pas du tout.
  monde(on, { estCloud: false })
  await demarrer($)

  const agent = await $.tool.call({ ...DEMANDE, agentId: 'agent-1' })
  expect(agent.deny).toMatch(/session principale/)

  const session = await $.tool.call(DEMANDE)
  expect(session.deny ?? session.isError).toBeUndefined()
})

test('en local aussi, le suivi n’est que la page : jamais de panneau texte, ni GitHub', async ($, on) => {
  // Bug du 2026-11-21 : en local, le panneau texte s'ouvrait en plus de la page publiée ; le propriétaire ne veut que la page.
  const { ecritures, soumis, fermes, ouverts } = monde(on, { estCloud: false })
  await demarrer($)
  // Un panneau texte resté d'une version précédente se referme au démarrage.
  expect(fermes).toEqual(['suivi-demande'])

  const sans = await $.tool.call({ tool: OUTIL, phase: 'developpement' })
  expect(sans.deny ?? sans.isError).toBeTruthy()

  const cree = await $.tool.call({ ...DEMANDE, branche: 'feature/ignoree', pr: 12, ci: 'verte' })
  expect(cree.deny ?? cree.isError).toBeUndefined()
  expect(dit(cree)).toMatch(/aucune page reliée/)
  expect(dit(cree)).not.toMatch(/panneau/)

  const reliee = await $.tool.call({ tool: OUTIL, page: PAGE })
  expect(dit(reliee)).toMatch(/page à jour/)
  const envoye = ecritures.at(-1)?.data as {
    demande: { but: string; branche?: string; pr?: number; sousTaches: { titre: string; agent?: string }[] }
    etapes: [string, string][]
    github: boolean
  }
  expect(envoye.demande.but).toBe('Ajouter un panneau de suivi')
  expect(envoye.demande.sousTaches[1]).toMatchObject({ titre: 'Le brancher', agent: 'tech-front' })
  expect(envoye.github).toBe(false)
  expect(envoye.demande.branche).toBeUndefined()
  expect(envoye.demande.pr).toBeUndefined()
  expect(envoye.etapes.map(([cle]) => cle)).toEqual(['analyse', 'developpement', 'verification'])

  // Une étape de GitHub n'existe pas en local : elle est ignorée.
  const publiee = await $.tool.call({ tool: OUTIL, phase: 'publication' })
  expect(dit(publiee)).toMatch(/phase analyse/)

  const ouvert = await $.command.run({ ...COMMANDE, args: '' })
  expect(ouvert.text).toBe(`Le suivi est sur la page ${PAGE}`)

  await $.turn.start({ text: 'clos', turnId: 't1' })
  const clos = await $.tool.call({ tool: OUTIL, phase: 'terminee' })
  expect(dit(clos)).toMatch(/Supprime la page de suivi/)
  await $.turn.complete({ answer: '', durationMs: 0, isAborted: false, turnId: 't1', reason: 'answer' })
  expect(soumis).toEqual([])
  expect(ouverts).toEqual([])
})

test('en cloud : la page est demandée, tenue à jour, et la fusion clôt le suivi', async ($, on) => {
  const { ecritures, soumis } = monde(on, { estCloud: true })
  await demarrer($)

  const cree = await $.tool.call({ ...DEMANDE, branche: 'feature/panneau-de-suivi' })
  expect(dit(cree)).toMatch(/aucune page reliée/)
  expect(ecritures).toEqual([])

  const reliee = await $.tool.call({ tool: OUTIL, page: PAGE, phase: 'ci', pr: 7, ci: 'en_cours' })
  expect(dit(reliee)).toMatch(/page à jour/)
  expect(ecritures).toHaveLength(1)
  const envoye = ecritures[0]?.data as {
    demande: { but: string; branche: string; pr: number; phase: string }
    etapes: [string, string][]
    github: boolean
    installation?: string
  }
  expect(ecritures[0]?.url).toBe(PAGE)
  expect(envoye.demande.branche).toBe('feature/panneau-de-suivi')
  expect(envoye.demande.pr).toBe(7)
  expect(envoye.github).toBe(true)
  expect(envoye.installation).toBeUndefined()
  expect(envoye.etapes.map(([cle]) => cle)).toEqual(['analyse', 'developpement', 'verification', 'publication', 'ci', 'fusion'])

  await $.turn.start({ text: 'fusionne', turnId: 't1' })
  await $.tool.call({ tool: 'mcp__github__merge_pull_request', owner: 'o', repo: 'r', pullNumber: 7 })
  const derniere = ecritures.at(-1)?.data as { demande: unknown; cloture?: { but: string; motif: string } }
  expect(derniere.demande).toBeNull()
  expect(derniere.cloture?.motif).toBe('PR fusionnée')
  // La suppression n'est demandée qu'à la fin du tour : pendant, la demande attendrait le tour lui-même.
  expect(soumis).toEqual([])
  await $.turn.complete({ answer: '', durationMs: 1000, isAborted: false, turnId: 't1', reason: 'answer' })
  expect(soumis).toHaveLength(1)
  expect(soumis[0]).toMatch(/Supprime la page de suivi/)
  expect(soumis[0]).toContain(PAGE)

  // La page est détachée : la demande suivante en redemande une.
  const suivante = await $.tool.call({ ...DEMANDE, but: 'Autre demande' })
  expect(dit(suivante)).toMatch(/aucune page reliée/)
})

test('les réglages suivent le dépôt de la demande, pas le dossier de la session', async ($, on) => {
  let servie = '0.5.44'
  const { ecritures, soumis } = monde(on, {
    estCloud: true,
    reglages: REGLAGES,
    depot: '/home/user/maverickcenter',
    servie: () => servie,
  })
  await demarrer($)

  // La session est partie d'un autre dossier : pas d'installation tant que le dépôt n'est pas nommé.
  await $.tool.call({ ...DEMANDE, page: PAGE })
  const sans = ecritures.at(-1)?.data as { installation?: string }
  expect(sans.installation).toBeUndefined()

  await $.tool.call({ tool: OUTIL, depot: '/home/user/maverickcenter' })
  const avec = ecritures.at(-1)?.data as { installation?: string; etapes: [string, string][] }
  expect(avec.installation).toBe('Site de dev')
  expect(avec.etapes.at(-1)?.[0]).toBe('installation')

  // Une fusion faite par le propriétaire se déclare : le suivi attend alors la version, il ne se clôt pas.
  const fusionnee = await $.tool.call({ tool: OUTIL, phase: 'installation', version_cible: '0.5.45' })
  expect(dit(fusionnee)).toMatch(/phase installation/)
  await tour($, 't1')
  expect(soumis).toEqual([])
  servie = '0.5.45'
  await tour($, 't2')
  expect(soumis).toHaveLength(1)
})

test('une PR ouverte dans un dépôt voisin fait lire ses réglages', async ($, on) => {
  const { ecritures } = monde(on, {
    estCloud: true,
    reglages: REGLAGES,
    depot: '/home/user/maverickcenter',
  })
  on('tool.call', { tool: 'mcp__github__create_pull_request' }, () => {
    const dit = 'https://github.com/o/MaverickCenter/pull/9'

    return { result: dit, text: dit }
  })
  await demarrer($)
  await $.tool.call({ ...DEMANDE, page: PAGE })

  await $.tool.call({
    tool: 'mcp__github__create_pull_request',
    owner: 'o',
    repo: 'MaverickCenter',
    title: 't',
    head: 'feature/x',
    base: 'dev',
  })
  await tour($, 't1')
  const apres = ecritures.at(-1)?.data as { installation?: string; demande: { pr: number; phase: string } }
  expect(apres.demande.pr).toBe(9)
  expect(apres.installation).toBe('Site de dev')
})

test('/suivi mène à la page : il la fait publier, puis donne son adresse', async ($, on) => {
  const { ecritures, soumis, temps } = monde(on, { estCloud: true })
  await demarrer($)

  const sansPage = await $.command.run({ ...COMMANDE, args: '' })
  expect(sansPage.text).toMatch(/en cours de publication/)
  expect(sansPage.text).not.toMatch(/Suivi ouvert/)
  // La demande part au battement suivant, pas depuis la commande.
  expect(soumis).toEqual([])
  await temps.advance(5000)
  expect(soumis).toHaveLength(1)
  expect(soumis[0]).toMatch(/page\/suivi-demande\.html/)

  // La page se relie même sans demande en cours.
  const reliee = await $.tool.call({ tool: OUTIL, page: PAGE })
  expect(dit(reliee)).toMatch(/Page reliée/)
  expect(ecritures).toHaveLength(1)

  const avecPage = await $.command.run({ ...COMMANDE, args: '' })
  expect(avecPage.text).toContain(PAGE)
  expect(soumis).toHaveLength(1)

  // /suivi clore demande lui-même la suppression : la sortie d'une commande ne lance pas de tour.
  await $.tool.call({ ...DEMANDE })
  const clos = await $.command.run({ ...COMMANDE, args: 'clore' })
  expect(clos.text).toMatch(/Suivi clos/)
  await temps.advance(5000)
  expect(soumis).toHaveLength(2)
  expect(soumis[1]).toMatch(/Supprime la page de suivi/)
  expect(soumis[1]).toContain(PAGE)

  // Une page reliée sans demande : /suivi clore la fait supprimer aussi.
  const sansRien = await $.command.run({ ...COMMANDE, args: 'clore' })
  expect(sansRien.text).toMatch(/rien à clore/)
  await $.tool.call({ tool: OUTIL, page: PAGE })
  const pageSeule = await $.command.run({ ...COMMANDE, args: 'clore' })
  expect(pageSeule.text).toMatch(/supprime la page/)
  await temps.advance(5000)
  expect(soumis).toHaveLength(3)
  expect(soumis[2]).toContain(PAGE)
})

test('reprendre la même demande ne remet ni le début ni le temps à zéro', async ($, on) => {
  const { ecritures } = monde(on, { estCloud: true })
  await demarrer($)
  await $.tool.call({ ...DEMANDE, page: PAGE })
  await tour($, 't1', 120_000)

  await $.tool.call({ ...DEMANDE })
  const reprise = ecritures.at(-1)?.data as { demande: { travailMs: number; tours: number; debut: number } }
  expect(reprise.demande.travailMs).toBe(120_000)
  expect(reprise.demande.tours).toBe(2)
  expect(reprise.demande.debut).toBe(1_000_000)

  await $.tool.call({ ...DEMANDE, but: 'Une autre demande' })
  const neuve = ecritures.at(-1)?.data as { demande: { travailMs: number; tours: number } }
  expect(neuve.demande.travailMs).toBe(0)
  expect(neuve.demande.tours).toBe(1)
})

test('un dépôt qui règle son site : la fusion ouvre l’installation, la version cible la clôt', async ($, on) => {
  let servie = '0.5.37'
  const { ecritures, soumis } = monde(on, { estCloud: true, reglages: REGLAGES, servie: () => servie })
  await demarrer($)
  await $.tool.call({ ...DEMANDE, page: PAGE, pr: 7 })

  await $.tool.call({ tool: 'mcp__github__merge_pull_request', owner: 'o', repo: 'r', pullNumber: 7 })
  expect(soumis).toEqual([])

  const sansCible = await $.tool.call({ tool: OUTIL, reste_minutes: 2 })
  expect(dit(sansCible)).toMatch(/phase installation/)
  expect(dit(sansCible)).toMatch(/Donne `version_cible`/)
  const enCours = ecritures.at(-1)?.data as { demande: { versionSite: string }; installation: string; etapes: [string, string][] }
  expect(enCours.installation).toBe('Site de dev')
  expect(enCours.demande.versionSite).toBe('0.5.37')
  expect(enCours.etapes.at(-1)?.[0]).toBe('installation')

  // Une version qui monte sans atteindre la cible ne clôt rien : c'est celle d'une autre PR.
  await $.tool.call({ tool: OUTIL, version_cible: 'v0.5.39' })
  servie = '0.5.38'
  await tour($, 't1')
  expect(soumis).toEqual([])

  servie = '0.5.39'
  await tour($, 't2')
  expect(soumis).toHaveLength(1)
  expect(soumis[0]).toContain(PAGE)
  const derniere = ecritures.at(-1)?.data as { demande: unknown; cloture?: { motif: string } }
  expect(derniere.demande).toBeNull()
  expect(derniere.cloture?.motif).toBe('Site de dev sert V0.5.39')
})

const STATUT = '/atelier/francise/statut.json'
const ENTRAINEMENT = {
  tool: OUTIL,
  nouvelle: true,
  but: 'Entraîner la voix francisée',
  sous_taches: [
    {
      titre: 'Entraîner le modèle',
      etat: 'en_cours',
      compteur: { fichier: STATUT, cle: 'epoque', total_cle: 'max_epoques', libelle: 'Époque', decalage: 1 },
    },
  ],
} as const
const statut = (epoque: number, fini = false) =>
  JSON.stringify({ epoque, max_epoques: 40, duree_epoque_s: 1500, fini })

/** Le compteur de la dernière écriture de la page. */
const compteurDeLaPage = (ecritures: Record<string, unknown>[]) =>
  (ecritures.at(-1)?.data as { demande: { sousTaches: { compteur?: { valeur?: number; total?: number } }[] } })
    .demande.sousTaches[0]?.compteur

test('un compteur se lit dans un fichier JSON, décalage compris, sans dépasser le total', () => {
  const reglage = { fichier: STATUT, cle: 'epoque', totalCle: 'max_epoques', libelle: 'Époque', decalage: 1 }
  expect(lireCompteur(statut(6), reglage)).toEqual({ valeur: 7, total: 40 })
  // À la fin de l'entraînement, le fichier donne le total lui-même : 40/40, pas 41/40.
  expect(lireCompteur(statut(40, true), reglage)).toEqual({ valeur: 40, total: 40 })
  expect(lireCompteur(statut(6), { fichier: STATUT, cle: 'epoque' })).toEqual({ valeur: 6 })
  expect(lireCompteur('{"epoque": "six"}', reglage)).toBeUndefined()
  expect(lireCompteur('{"autre": 3}', reglage)).toBeUndefined()
  expect(lireCompteur('{"epoque": 6, "max_ep', reglage)).toBeUndefined()
  expect(lireCompteur('null', reglage)).toBeUndefined()
  expect(lireCompteur('', reglage)).toBeUndefined()
})

test('le compteur se relit seul une fois par minute, sans tour de la session, et la page le montre', async ($, on) => {
  const fichiers: Record<string, string | undefined> = { [STATUT]: statut(6) }
  const { ecritures, temps, lus } = monde(on, { estCloud: false, fichiers })
  await demarrer($)

  const cree = await $.tool.call({ ...ENTRAINEMENT, page: PAGE })
  expect(dit(cree)).toMatch(/page à jour/)
  expect(lus).toHaveLength(1)
  expect(compteurDeLaPage(ecritures)).toMatchObject({ valeur: 7, total: 40 })

  // L'époque avance pendant que la session est inactive : aucun tour ne commence.
  fichiers[STATUT] = statut(7)
  await temps.advance(5000)
  expect(lus).toHaveLength(1)
  expect(compteurDeLaPage(ecritures)).toMatchObject({ valeur: 7, total: 40 })

  await temps.advance(55_000)
  expect(lus).toHaveLength(2)
  expect(compteurDeLaPage(ecritures)).toMatchObject({ valeur: 8, total: 40 })

  // Une valeur qui n'a pas bougé ne réécrit pas la page.
  const avant = ecritures.length
  await temps.advance(60_000)
  expect(lus).toHaveLength(3)
  expect(ecritures).toHaveLength(avant)
})

test('un fichier absent ou un JSON invalide ne casse rien : la dernière valeur reste', async ($, on) => {
  const fichiers: Record<string, string | undefined> = { [STATUT]: undefined }
  const { ecritures, temps, lus } = monde(on, { estCloud: false, fichiers })
  await demarrer($)

  // Le fichier n'existe pas encore : l'entraînement n'a pas commencé.
  const cree = await $.tool.call({ ...ENTRAINEMENT, page: PAGE })
  expect(cree.deny ?? cree.isError).toBeUndefined()
  expect(compteurDeLaPage(ecritures)?.valeur).toBeUndefined()

  fichiers[STATUT] = statut(2)
  await temps.advance(60_000)
  expect(compteurDeLaPage(ecritures)).toMatchObject({ valeur: 3, total: 40 })

  // Écriture coupée en plein milieu, puis fichier retiré : la valeur lue reste.
  fichiers[STATUT] = '{"epoque": 3, "max_ep'
  await temps.advance(60_000)
  expect(compteurDeLaPage(ecritures)).toMatchObject({ valeur: 3, total: 40 })
  fichiers[STATUT] = undefined
  await temps.advance(60_000)
  expect(lus).toHaveLength(4)
  expect(compteurDeLaPage(ecritures)).toMatchObject({ valeur: 3, total: 40 })

  // La session redonne ses sous-tâches avant la lecture suivante : le compteur garde sa valeur.
  await $.tool.call({ tool: OUTIL, sous_taches: ENTRAINEMENT.sous_taches, reste_minutes: 600 })
  expect(lus).toHaveLength(4)
  expect(compteurDeLaPage(ecritures)).toMatchObject({ valeur: 3, total: 40 })
})

test('sans l’outil ArtifactData, la page s’écrit par le serveur MCP claude-artifacts', async ($, on) => {
  // Bug du 2026-12-05 : dans une session qui n'a que le serveur MCP claude-artifacts, relier la page faisait
  // échouer l'appel de l'outil (« no hook answered this call ») et la page restait vide.
  const { ecritures } = monde(on, { estCloud: true, sansArtifactData: true })
  await demarrer($)
  await $.tool.call(DEMANDE)

  const reliee = await $.tool.call({ tool: OUTIL, page: PAGE })
  expect(reliee.deny ?? reliee.isError).toBeUndefined()
  expect(dit(reliee)).toMatch(/page à jour/)
  expect(ecritures.at(-1)).toMatchObject({ voie: 'mcp', op: 'set', path: 'suivi/etat', slug: '00000000-0000-4000-8000-000000000000' })
  expect((ecritures.at(-1)?.data as { demande: { but: string } }).demande.but).toBe('Ajouter un panneau de suivi')

  // L'écriture suivante porte la version que le serveur a rendue.
  const suite = await $.tool.call({ tool: OUTIL, phase: 'developpement' })
  expect(dit(suite)).toMatch(/page à jour/)
  expect(ecritures.at(-1)).toMatchObject({ voie: 'mcp', ifVersion: 1 })
  expect(ecritures.filter(une => une.voie === 'mcp')).toHaveLength(2)
})

test('un document déjà écrit : la version courante se relit par db_get, puis l’écriture passe', async ($, on) => {
  // Session MaverickCenter du 2026-12-20 : suivi/etat était à la version 99, la page venait d'être reliée
  // (version inconnue du mod), et le refus de db_write ne portait pas la version courante.
  const { ecritures, lectures } = monde(on, { estCloud: true, sansArtifactData: true, versionMcpCachee: 99 })
  await demarrer($)
  const reliee = await $.tool.call({ ...DEMANDE, page: PAGE })
  expect(dit(reliee)).toMatch(/page à jour/)
  expect(lectures.at(-1)).toMatchObject({ slug: '00000000-0000-4000-8000-000000000000', path: 'suivi/etat' })
  expect(ecritures.at(-1)).toMatchObject({ voie: 'mcp', ifVersion: 99 })
  const suite = await $.tool.call({ tool: OUTIL, phase: 'developpement' })
  expect(dit(suite)).toMatch(/page à jour/)
  expect(ecritures.at(-1)).toMatchObject({ voie: 'mcp', ifVersion: 100 })
})

test('le refus de chaque voie remonte entier, jamais coupé', async ($, on) => {
  monde(on, { estCloud: true, sansEcriture: true, refusLong: 900 })
  await demarrer($)
  const reponse = await $.tool.call({ ...DEMANDE, page: PAGE })
  expect(dit(reponse)).toMatch(/ArtifactData : .+ \| mcp__claude-artifacts__db_write : .*x{900} FIN-DU-REFUS/)
})

/** Avance l'horloge simulée par pas d'une seconde : un minuteur posé en cours de route se déclenche aussi. */
const avancer = async (temps: { advance: (ms: number) => Promise<unknown> }, ms: number) => {
  for (let fait = 0; fait < ms; fait += 1000) await temps.advance(1000)
}

test('un outil d’écriture qui ne répond jamais ne bloque pas les écritures suivantes', async ($, on) => {
  // Session du 2026-12-20 : « envoi déjà en cours » est resté vrai, plus rien n'était écrit.
  const { temps } = monde(on, { estCloud: true, sansArtifactData: true, mcpMuet: true })
  await demarrer($)
  const premiere = $.tool.call({ ...DEMANDE, page: PAGE })
  await avancer(temps, DELAI_OUTIL_MS)
  await premiere
  expect(dit(await premiere)).toMatch(/page NON mise à jour : .*db_write : sans réponse après 30 s/)
  // La file n'est pas restée bloquée : l'écriture suivante est tentée, et échoue à son tour au délai.
  const seconde = $.tool.call({ tool: OUTIL, phase: 'developpement' })
  // Au plus une écriture du battement passe devant : deux délais suffisent, pas une file sans fin.
  await avancer(temps, DELAI_OUTIL_MS * 2)
  expect(dit(await seconde)).toMatch(/page NON mise à jour : .*sans réponse après 30 s/)
})

test('le slug d’une page et les voies d’écriture se déduisent', () => {
  expect(slugDe(PAGE)).toBe('00000000-0000-4000-8000-000000000000')
  expect(slugDe('https://claude.ai/artifact/GJzASWrGhaq5Z8fjB3TZ7t/?x=1#a')).toBe('GJzASWrGhaq5Z8fjB3TZ7t')
  expect(slugDe('GJzASWrGhaq5Z8fjB3TZ7t')).toBe('GJzASWrGhaq5Z8fjB3TZ7t')
  // Session cloud du 2026-12-19 : pas d'ArtifactData, le serveur claude-artifacts seul.
  expect(voiesOffertes(['Read', 'mcp__claude-artifacts__db_get', 'mcp__claude-artifacts__db_write'])).toEqual({
    artifact: false,
    mcp: 'mcp__claude-artifacts__db_write',
  })
  expect(voiesOffertes(['ArtifactData', 'Read'])).toEqual({ artifact: true })
  expect(voiesOffertes(['ArtifactData', 'mcp__claude_artifacts__db_write'])).toEqual({
    artifact: true,
    mcp: 'mcp__claude_artifacts__db_write',
  })
  // Liste vide, ou aucune des deux voies : on tente les deux.
  expect(voiesOffertes([])).toEqual({ artifact: true, mcp: 'mcp__claude-artifacts__db_write' })
  expect(voiesOffertes(['Read'])).toEqual({ artifact: true, mcp: 'mcp__claude-artifacts__db_write' })
})

test('sans ArtifactData listé, la page ne le tente pas ; un échec montre le refus de chaque voie', async ($, on) => {
  // Bug du 2026-12-19 : le slug passé était l'adresse entière, et le refus du serveur MCP restait caché
  // derrière celui d'ArtifactData, coupé à 300 caractères.
  const { ecritures } = monde(on, { estCloud: true, sansArtifactData: true })
  await demarrer($)
  await $.tool.call({ ...DEMANDE, page: PAGE })
  expect(ecritures.every(une => une.voie === 'mcp')).toBe(true)
  expect(ecritures).toHaveLength(1)
})

test('quand aucune voie n’écrit, la réponse cite les deux refus', async ($, on) => {
  monde(on, { estCloud: true, sansEcriture: true })
  await demarrer($)
  const reponse = await $.tool.call({ ...DEMANDE, page: PAGE })
  expect(reponse.deny ?? reponse.isError).toBeUndefined()
  expect(dit(reponse)).toMatch(/page NON mise à jour : ArtifactData : .*\| mcp__claude-artifacts__db_write : .*not_found/)
})

test('le plan passe à la page : vagues, dépendances, avancement, état bloqué', async ($, on) => {
  const { ecritures } = monde(on, { estCloud: false })
  await demarrer($)
  await $.tool.call({
    tool: OUTIL,
    nouvelle: true,
    but: 'Plan en vagues',
    page: PAGE,
    sous_taches: [
      { id: 'modele', titre: 'Modèle', etat: 'faite', vague: 1, minutes: 10 },
      { id: 'page', titre: 'Page', etat: 'en_cours', vague: 2, depend_de: ['modele', 'modele', ''], avancement: 140 },
      { titre: 'Tests', etat: 'bloquee', depend_de: ['page'], vague: 0 },
    ],
  })
  const taches = (ecritures.at(-1)?.data as { demande: { sousTaches: Record<string, unknown>[] } }).demande.sousTaches
  expect(taches[0]).toMatchObject({ id: 'modele', vague: 1, etat: 'faite' })
  expect(taches[1]).toMatchObject({ id: 'page', vague: 2, dependDe: ['modele'], avancement: 100, etat: 'en_cours' })
  // Une vague invalide est ignorée : la page la déduit des dépendances.
  expect(taches[2]).toMatchObject({ titre: 'Tests', etat: 'bloquee', dependDe: ['page'] })
  expect(taches[2]?.vague).toBeUndefined()
})

test('le temps passé en cours se mesure par sous-tâche', () => {
  const debut = mesurerLesTemps([{ id: 'a', titre: 'A', etat: 'en_cours' }], [], 1_000)
  expect(debut[0]).toMatchObject({ depuis: 1_000 })
  const encore = mesurerLesTemps([{ id: 'a', titre: 'A renommée', etat: 'en_cours' }], debut, 5_000)
  expect(encore[0]).toMatchObject({ depuis: 1_000 })
  const finie = mesurerLesTemps([{ id: 'a', titre: 'A', etat: 'faite' }], encore, 61_000)
  expect(finie[0]).toMatchObject({ passeMs: 60_000 })
  expect(finie[0]?.depuis).toBeUndefined()
  const reprise = mesurerLesTemps([{ id: 'a', titre: 'A', etat: 'en_cours' }], finie, 100_000)
  expect(reprise[0]).toMatchObject({ depuis: 100_000, passeMs: 60_000 })
  // Ce que la session donnerait elle-même n'est pas pris : seul le mod mesure.
  const imposee = mesurerLesTemps([{ titre: 'B', etat: 'programmee', passeMs: 999 }], [], 0)
  expect(imposee[0]?.passeMs).toBeUndefined()
})

test('la jauge hebdomadaire : départ, relevés, remise à zéro', () => {
  const depart = noterJauge(undefined, 40, 1)
  expect(depart).toEqual({ debut: 40, valeur: 40, cumul: 0, t: 1 })
  const suite = noterJauge(depart, 46.5, 2)
  expect(suite).toEqual({ debut: 40, valeur: 46.5, cumul: 0, t: 2 })
  expect(noterJauge(suite, 50, 1)).toBe(suite)
  // Jeudi 16 h : la jauge repart de zéro, les 6,5 points déjà pris restent comptés.
  expect(noterJauge(suite, 2, 3)).toEqual({ debut: 0, valeur: 2, cumul: 6.5, t: 3 })
  expect(lireJaugeDuGardien('{"jauge": {"valeur": 42.4, "t": "2026-12-06T10:00:00+00:00"}}')).toEqual({
    valeur: 42.4,
    t: Date.parse('2026-12-06T10:00:00Z'),
  })
  for (const contenu of ['', '{}', '{"jauge": null}', '{"jauge": {"valeur": 140, "t": "2026-12-06T10:00:00Z"}}']) {
    expect(lireJaugeDuGardien(contenu)).toBeUndefined()
  }
})

test('la jauge du gardien se lit dans son fichier d’état, puis la session peut en donner une', async ($, on) => {
  // L'horloge du test part de 1 000 000 ms : les relevés du gardien sont datés autour.
  const GARDIEN = '/maison/.claude/gardien/gardien.json'
  const fichiers: Record<string, string | undefined> = {
    [GARDIEN]: JSON.stringify({ palier: 'normal', jauge: { valeur: 30, t: new Date(900_000).toISOString() } }),
  }
  const { ecritures, temps } = monde(on, { estCloud: false, fichiers, env: { HOME: '/maison' } })
  await demarrer($)
  await $.tool.call({ ...DEMANDE, page: PAGE })
  const jauge = () => (ecritures.at(-1)?.data as { demande: { jauge?: Record<string, number> } }).demande.jauge
  expect(jauge()).toMatchObject({ debut: 30, valeur: 30, cumul: 0 })

  fichiers[GARDIEN] = JSON.stringify({ jauge: { valeur: 34, t: new Date(1_050_000).toISOString() } })
  await temps.advance(60_000)
  expect(jauge()).toMatchObject({ debut: 30, valeur: 34 })

  await $.tool.call({ tool: OUTIL, jauge_hebdo: 36 })
  expect(jauge()).toMatchObject({ debut: 30, valeur: 36 })
})
