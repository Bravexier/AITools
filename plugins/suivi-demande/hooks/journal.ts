import type { EngineInterface } from 'claude-code'

import type { Journal } from '../types'

import { repereDe } from './nuage'
import { texte } from './outils'

/** Le moteur n'en rend pas plus à la fois. */
const MORCEAU = 4 * 1024 * 1024
/** Relu à chaque reprise : une ligne coupée en deux s'y retrouve entière. */
const RECOUVREMENT = 500
/** « 2026-12-23 03:16:43 » : l'heure de sa première ligne reconnaît un fichier, même renommé. */
const TETE = 19
const VUES_MAX = 500

const AFFICHAGE = /^(\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d).*setFocusedSession: sessionId=(\S+)\r?\n/gm

/** Les conversations que l'application a affichées, dans l'ordre ; sans `session`, elle n'en affichait plus aucune. Son heure est celle de la machine. */
export const lireLesAffichages = (lu: string): { session?: string; le: number }[] =>
  [...lu.matchAll(AFFICHAGE)].map(([, jour, heure, session]) => ({
    ...(session !== undefined && session !== 'null' && { session }),
    le: Date.parse(`${jour}T${heure}`),
  }))

/**
 * Le journal de l'application, seul endroit du PC qui nomme les sessions
 * cloud qu'il affiche. Seul ce qui s'y est ajouté depuis la dernière fois est
 * lu ; il n'en est gardé que des identifiants et des heures.
 */
export async function releverLeJournal($: EngineInterface, avant: Journal): Promise<Journal> {
  const dossier = texte(await $.env.get('LOCALAPPDATA').catch(() => undefined))
  if (dossier === undefined) return avant
  const fichiers: { chemin: string; tete: string; taille: number }[] = []
  for (let rang = 0; rang < 10; rang += 1) {
    const chemin = `${dossier}\\Claude\\logs\\main${rang === 0 ? '' : rang}.log`
    const taille = (await $.fs.stat(chemin).catch(() => undefined))?.size
    const tete = taille === undefined ? undefined : await $.fs.read(chemin, { offset: 0, length: TETE }).catch(() => undefined)
    if (taille === undefined || typeof tete !== 'string') break
    fichiers.push({ chemin, tete, taille })
  }
  // Seulement les fichiers présents : un fichier disparu ne se relira plus.
  const lus: Journal['lus'] = {}
  const vues = { ...avant.vues }
  let { affichee } = avant
  for (const { chemin, tete, taille } of fichiers.sort((a, b) => (a.tete < b.tete ? -1 : 1))) {
    const deja = avant.lus[tete] ?? 0
    let ou = Math.max(0, deja - RECOUVREMENT)
    while (deja < taille && ou < taille) {
      const morceau = await $.fs.read(chemin, { offset: ou, length: MORCEAU }).catch(() => undefined)
      if (typeof morceau !== 'string') return { lus: { ...avant.lus, ...lus }, vues, ...(affichee !== undefined && { affichee }) }
      for (const { session, le } of lireLesAffichages(morceau)) {
        affichee = session
        if (session?.startsWith('session_') === true) vues[await repereDe(session)] = { session, le }
      }
      ou += MORCEAU - RECOUVREMENT
    }
    lus[tete] = taille
  }

  return {
    lus,
    vues: Object.fromEntries(Object.entries(vues).sort(([, a], [, b]) => b.le - a.le).slice(0, VUES_MAX)),
    ...(affichee !== undefined && { affichee }),
  }
}
