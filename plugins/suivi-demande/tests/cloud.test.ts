import { expect, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'

import type { Fiche } from '../types'
import { DELAI_OUTIL_MS } from '../hooks/base'
import { consigne } from '../hooks/consigne'
import { installationDe } from '../hooks/demande'
import { avancer, demarrer, DEPART, dit, monde, OUTIL, PATIENCE, REGLAGES, REGLE, tour } from './monde'

const DEMANDE = {
  tool: OUTIL,
  nouvelle: true,
  but: 'Ajouter un panneau de suivi',
  sous_taches: [
    { titre: 'Écrire le panneau', etat: 'faite', minutes: 20 },
    { titre: 'Le brancher', etat: 'en_cours', minutes: 10, agent: 'tech-front' },
  ],
} as const

type LeMonde = ReturnType<typeof monde>
const enCloud = (un: LeMonde) => un.doc('sessions/cloud_moteur-1') as unknown as Fiche
const surPc = (un: LeMonde) => un.doc('sessions/local_moi') as unknown as Fiche
const suivre = ($: Engine, plus: Record<string, unknown>) => $.tool.call({ tool: OUTIL, ...plus } as never)

test('en cloud, la session écrit elle-même son titre et son état ; la fusion clôt la demande', PATIENCE, async ($, on) => {
  const un = monde(on, { estCloud: true })
  await demarrer($)
  await suivre($, { ...DEMANDE, branche: 'feature/panneau', phase: 'ci', pr: 7, ci: 'en_cours' })
  expect(enCloud(un)).toMatchObject({
    source: 'cloud',
    titre: 'Ajouter un panneau de suivi',
    domaine: 'depot',
    etat: 'unread',
    github: true,
    demande: { branche: 'feature/panneau', pr: 7, ci: 'en_cours', phase: 'ci' },
  })
  expect(enCloud(un).etapes?.map(({ cle }) => cle)).toEqual(['analyse', 'developpement', 'verification', 'publication', 'ci', 'fusion'])
  expect(enCloud(un).installation).toBeUndefined()

  await tour($, 't1', {
    pendant: async () => {
      await un.temps.advance(5000)
      expect(enCloud(un).etat).toBe('working')
      await $.tool.call({ tool: 'mcp__github__merge_pull_request', owner: 'o', repo: 'r', pullNumber: 7 } as never)
    },
  })
  expect(enCloud(un).demande).toBeUndefined()
  // La demande est close, son but nomme encore la session.
  expect(enCloud(un)).toMatchObject({ titre: 'Ajouter un panneau de suivi', etat: 'unread' })
  // Plus rien n'est demandé à la session : ni publier, ni supprimer une page.
  expect(un.soumis).toEqual([])
  // Le cloud ne voit pas l'application : la liste commune n'est pas à lui.
  expect(un.fois('app/etat')).toBe(0)
})

for (const [cas, env, repere] of [
  ['son identifiant', { CLAUDE_CODE_REMOTE_SESSION_ID: 'cse_ABC' }, 'b689d8'],
  ['un identifiant d’une autre forme', { CLAUDE_CODE_REMOTE_SESSION_ID: 'autre' }, undefined],
  ['aucun identifiant', {}, undefined],
] as const) {
  test(`une session cloud donne le repère par lequel le PC la voit : ${cas}`, PATIENCE, async ($, on) => {
    const un = monde(on, { estCloud: true, env })
    await demarrer($)
    await suivre($, DEMANDE)
    expect(enCloud(un).titre).toBe('Ajouter un panneau de suivi')
    expect(enCloud(un).repere).toBe(repere)
    expect(enCloud(un).session).toBe(repere && 'session_ABC')
  })
}

test('en cloud, un battement par minute de travail, aucun au repos', PATIENCE, async ($, on) => {
  const un = monde(on, { estCloud: true })
  await demarrer($)
  await $.turn.start({ text: 'continue', turnId: 't1' })
  await avancer(un.temps, 10_000)
  const avant = un.ecritures.length
  await avancer(un.temps, 180_000)
  expect(un.ecritures.length - avant).toBe(3)
  await $.turn.complete({ answer: 'Fini.', durationMs: 1, isAborted: false, turnId: 't1', reason: 'answer' } as never)
  const apres = un.ecritures.length
  await avancer(un.temps, 180_000)
  expect(un.ecritures.length).toBe(apres)
})

test('en cloud sans adresse de page, rien ne s’écrit et la réponse le dit', PATIENCE, async ($, on) => {
  const un = monde(on, { estCloud: true, env: { SUIVI_PAGE: '' } })
  await demarrer($)
  expect(dit(await suivre($, DEMANDE))).toMatch(/page : aucune page réglée/)
  expect(un.ecritures).toEqual([])
})

test('sur le PC, ni GitHub ni installation', REGLE, async ($, on) => {
  const un = monde(on, { reglages: REGLAGES })
  await demarrer($)
  await suivre($, { ...DEMANDE, branche: 'feature/ignoree', pr: 12, ci: 'verte', phase: 'publication' })
  expect(surPc(un).demande).toMatchObject({ phase: 'analyse' })
  for (const cle of ['branche', 'pr', 'ci']) expect(cle in (surPc(un).demande ?? {})).toBe(false)
  for (const cle of ['github', 'etapes', 'installation']) expect(cle in surPc(un)).toBe(false)
})

test('les réglages suivent le dépôt de la demande, pas le dossier de la session', PATIENCE, async ($, on) => {
  let servie = '0.5.44'
  const un = monde(on, { estCloud: true, reglages: REGLAGES, depot: '/home/user/site', servie: () => servie })
  await demarrer($)
  await suivre($, DEMANDE)
  expect(enCloud(un).installation).toBeUndefined()

  await suivre($, { depot: '/home/user/site' })
  expect(enCloud(un).installation).toBe('Site de dev')
  expect(enCloud(un).etapes?.at(-1)).toEqual({ cle: 'installation', nom: 'Installation' })

  // Une fusion faite par le propriétaire se déclare : le suivi attend la version, il ne se clôt pas.
  expect(dit(await suivre($, { phase: 'installation', version_cible: '0.5.45' }))).toMatch(/phase installation/)
  await tour($, 't1')
  expect(enCloud(un).demande).toBeDefined()
  servie = '0.5.45'
  await tour($, 't2')
  expect(enCloud(un).demande).toBeUndefined()
})

test('une PR ouverte dans un dépôt voisin fait lire ses réglages', PATIENCE, async ($, on) => {
  const un = monde(on, { estCloud: true, reglages: REGLAGES, depot: '/home/user/site' })
  on('tool.call', { tool: 'mcp__github__create_pull_request' }, () => {
    const lien = 'https://github.com/o/Site/pull/9'

    return { result: lien, text: lien }
  })
  await demarrer($)
  await suivre($, DEMANDE)
  await $.tool.call({ tool: 'mcp__github__create_pull_request', owner: 'o', repo: 'Site', title: 't', head: 'x', base: 'dev' } as never)
  await tour($, 't1')
  expect(enCloud(un).demande?.pr).toBe(9)
  expect(enCloud(un).installation).toBe('Site de dev')
})

test('un dépôt qui règle son site : la fusion ouvre l’installation, la version cible la clôt', PATIENCE, async ($, on) => {
  let servie = '0.5.37'
  const un = monde(on, { estCloud: true, reglages: REGLAGES, servie: () => servie })
  await demarrer($)
  await suivre($, { ...DEMANDE, pr: 7 })
  await $.tool.call({ tool: 'mcp__github__merge_pull_request', owner: 'o', repo: 'r', pullNumber: 7 } as never)
  const sansCible = dit(await suivre($, { reste_minutes: 2 }))
  expect(sansCible).toMatch(/phase installation/)
  expect(sansCible).toMatch(/Donne `version_cible`/)
  expect(enCloud(un).demande).toMatchObject({ versionSite: '0.5.37' })

  // Une version qui monte sans atteindre la cible ne clôt rien : c'est celle d'une autre PR.
  await suivre($, { version_cible: 'v0.5.39' })
  servie = '0.5.38'
  await tour($, 't1')
  expect(enCloud(un).demande).toBeDefined()
  servie = '0.5.39'
  await tour($, 't2')
  expect(enCloud(un).demande).toBeUndefined()
})

test('reprendre la même demande ne remet ni le début ni le temps à zéro', REGLE, async ($, on) => {
  const un = monde(on)
  await demarrer($)
  await suivre($, DEMANDE)
  await tour($, 't1', { durationMs: 120_000 })
  await suivre($, DEMANDE)
  expect(surPc(un).demande).toMatchObject({ travailMs: 120_000, tours: 2, debut: DEPART })
  await suivre($, { ...DEMANDE, but: 'Une autre demande' })
  expect(surPc(un).demande).toMatchObject({ travailMs: 0, tours: 1 })
})

test('le plan passe à la page : vagues, dépendances, avancement, état bloqué', REGLE, async ($, on) => {
  const un = monde(on)
  await demarrer($)
  await suivre($, {
    ...DEMANDE,
    sous_taches: [
      { id: 'modele', titre: 'Modèle', etat: 'faite', vague: 1, minutes: 10 },
      { id: 'page', titre: 'Page', etat: 'en_cours', vague: 2, depend_de: ['modele', 'modele', ''], avancement: 140 },
      { titre: 'Tests', etat: 'bloquee', depend_de: ['page'], vague: 0 },
    ],
  })
  const [modele, page, tests] = surPc(un).demande?.sousTaches ?? []
  expect(modele).toMatchObject({ id: 'modele', vague: 1, etat: 'faite' })
  expect(page).toMatchObject({ id: 'page', vague: 2, dependDe: ['modele'], avancement: 100, etat: 'en_cours' })
  // Une vague invalide est ignorée : la page la déduit des dépendances.
  expect(tests).toMatchObject({ titre: 'Tests', etat: 'bloquee', dependDe: ['page'] })
  expect(tests?.vague).toBeUndefined()
})

const STATUT = '/atelier/voix/statut.json'
const statut = (epoque: number) => JSON.stringify({ epoque, max_epoques: 40 })
const ENTRAINEMENT = {
  ...DEMANDE,
  sous_taches: [
    { titre: 'Entraîner', etat: 'en_cours', compteur: { fichier: STATUT, cle: 'epoque', total_cle: 'max_epoques', libelle: 'Époque', decalage: 1 } },
  ],
}

test('un compteur se relit seul une fois par minute ; un fichier absent ou coupé garde la dernière valeur', REGLE, async ($, on) => {
  const fichiers: Record<string, string | undefined> = { [STATUT]: undefined }
  const un = monde(on, { fichiers })
  const compteur = () => surPc(un).demande?.sousTaches[0]?.compteur
  await demarrer($)
  await suivre($, ENTRAINEMENT)
  expect(compteur()?.valeur).toBeUndefined()

  fichiers[STATUT] = statut(2)
  await un.temps.advance(5000)
  expect(un.lus).toHaveLength(1)
  await avancer(un.temps, 60_000)
  expect(compteur()).toMatchObject({ valeur: 3, total: 40 })

  // Écriture coupée en plein milieu, puis fichier retiré : la valeur lue reste, la fiche n'est pas réécrite.
  const avant = un.fois('sessions/local_moi')
  fichiers[STATUT] = '{"epoque": 3, "max_ep'
  await avancer(un.temps, 60_000)
  fichiers[STATUT] = undefined
  await avancer(un.temps, 60_000)
  expect(un.lus).toHaveLength(4)
  expect(compteur()).toMatchObject({ valeur: 3, total: 40 })
  expect(un.fois('sessions/local_moi')).toBe(avant)

  await suivre($, { sous_taches: ENTRAINEMENT.sous_taches })
  expect(compteur()).toMatchObject({ valeur: 3, total: 40 })
})

test('la jauge du gardien se lit dans son fichier d’état, puis la session peut en donner une', REGLE, async ($, on) => {
  const GARDIEN = '/maison/.claude/gardien/gardien.json'
  const releve = (valeur: number, t: number) => JSON.stringify({ jauge: { valeur, t: new Date(t).toISOString() } })
  const fichiers: Record<string, string | undefined> = { [GARDIEN]: releve(30, 900_000) }
  const un = monde(on, { fichiers, env: { HOME: '/maison' } })
  const jauge = () => surPc(un).demande?.jauge
  await demarrer($)
  await suivre($, DEMANDE)
  expect(jauge()).toMatchObject({ debut: 30, valeur: 30, cumul: 0 })
  fichiers[GARDIEN] = releve(34, 1_050_000)
  await avancer(un.temps, 65_000)
  expect(jauge()).toMatchObject({ debut: 30, valeur: 34 })
  await suivre($, { jauge_hebdo: 36 })
  expect(jauge()).toMatchObject({ debut: 30, valeur: 36 })
})

test('un document déjà écrit par une session précédente : sa version se relit, puis l’écriture passe', REGLE, async ($, on) => {
  // Bug du 2026-12-20 : la version tenue était inconnue du mod, et le refus ne la disait pas.
  const un = monde(on, { base: { 'sessions/local_moi': { version: 99, data: {} } } })
  await demarrer($)
  expect(dit(await suivre($, DEMANDE))).toMatch(/page : à jour/)
  expect(un.appels.includes('db_get')).toBe(true)
  expect(un.ecritures.at(-1)).toMatchObject({ voie: 'mcp', ifVersion: 99 })
  await suivre($, { phase: 'developpement' })
  expect(un.ecritures.at(-1)).toMatchObject({ voie: 'mcp', ifVersion: 100 })
  expect(un.appels.filter(une => une === 'db_get')).toHaveLength(1)
})

test('une relecture sans réponse ne passe pas pour une fiche effacée : la cause se dit, puis l’écriture passe', REGLE, async ($, on) => {
  let estCoupee = false
  const un = monde(on, {
    pendant: op => {
      if (estCoupee && op === 'db_get') throw new Error('lecture coupée')
    },
  })
  await demarrer($)
  await suivre($, DEMANDE)
  // Réécrite ailleurs entre-temps : la version tenue ici ne vaut plus rien.
  un.base.set('sessions/local_moi', { version: 40, data: {} })
  estCoupee = true
  expect(dit(await suivre($, { attente: 'ton avis' }))).toMatch(/page : non écrit : claude-artifacts : /)
  estCoupee = false
  await avancer(un.temps, 15_000)
  expect(un.ecritures.filter(une => une.chemin === 'sessions/local_moi').at(-1)).toMatchObject({ ifVersion: 40 })
  expect(JSON.stringify(un.doc('sessions/local_moi'))).toContain('ton avis')
})

test('effacée ailleurs, et la relecture ne répond pas : l’autre voie ne la fait pas renaître', REGLE, async ($, on) => {
  let estCoupee = false
  const un = monde(on, {
    sansArtifactData: false,
    pendant: op => {
      if (estCoupee && op === 'db_get') throw new Error('lecture coupée')
    },
  })
  await demarrer($)
  await suivre($, DEMANDE)
  un.base.delete('sessions/local_moi')
  estCoupee = true
  expect(dit(await suivre($, { attente: 'ton avis' }))).toMatch(/effacée entre-temps/)
  expect(un.doc('sessions/local_moi')).toBeUndefined()
})

test('une session cloud relancée réécrit la fiche qu’elle avait laissée', PATIENCE, async ($, on) => {
  const un = monde(on, {
    estCloud: true,
    mcp: 'absent',
    sansArtifactData: false,
    base: { 'sessions/cloud_moteur-1': { version: 7, data: { titre: 'Avant la pause' } } },
  })
  await demarrer($)
  await suivre($, DEMANDE)
  expect(un.doc('sessions/cloud_moteur-1')?.titre).toBe(DEMANDE.but)
  expect(un.ecritures.every(une => une.voie === 'artifact')).toBe(true)
})

test('sans le serveur MCP, la page s’écrit par l’outil intégré', PATIENCE, async ($, on) => {
  const un = monde(on, { estCloud: true, mcp: 'absent', sansArtifactData: false, base: { 'sessions/cloud_moteur-1': { version: 4, data: {} } } })
  await demarrer($)
  expect(dit(await suivre($, DEMANDE))).toMatch(/page : à jour/)
  expect(un.ecritures.at(-1)).toMatchObject({ voie: 'artifact', chemin: 'sessions/cloud_moteur-1', ifVersion: 4 })
})

test('quand aucune voie n’écrit, le refus de chacune remonte entier', PATIENCE, async ($, on) => {
  monde(on, { estCloud: true, mcp: { refus: `${'x'.repeat(900)} FIN-DU-REFUS` } })
  await demarrer($)
  const reponse = await suivre($, DEMANDE)
  expect(reponse.deny ?? reponse.isError).toBeUndefined()
  expect(dit(reponse)).toMatch(/non écrit : claude-artifacts : .*x{900} FIN-DU-REFUS.* \| ArtifactData : .+/)
})

test('un serveur qui ne répond jamais ne bloque pas les écritures suivantes', PATIENCE, async ($, on) => {
  // Session du 2026-12-20 : « envoi déjà en cours » est resté vrai, plus rien n'était écrit.
  const un = monde(on, { estCloud: true, mcp: 'muet' })
  await demarrer($)
  const premiere = suivre($, DEMANDE)
  await avancer(un.temps, DELAI_OUTIL_MS + 5000)
  expect(dit(await premiere)).toMatch(/sans réponse après 30 s/)
  await avancer(un.temps, 15_000)
  const seconde = suivre($, { phase: 'developpement' })
  await avancer(un.temps, DELAI_OUTIL_MS * 2 + 5000)
  expect(dit(await seconde)).toMatch(/sans réponse après 30 s/)
})

test('la consigne tient en peu de mots et ne fait gérer aucune page', () => {
  const locale = consigne({ estCloud: false })
  expect(locale.length).toBeLessThan(1200)
  expect(locale).toContain('Ne crée ni n’efface aucune page de suivi')
  expect(/publie|supprime|fusion/i.test(locale)).toBe(false)
  const site = installationDe(REGLAGES)
  const cloud = consigne({ estCloud: true, ...(site !== undefined && { installation: site }) })
  expect(cloud).toContain('version_cible')
  expect(cloud).toContain('Site de dev')
})
