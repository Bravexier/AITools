import type { EtatApp, Journal, Ligne, Nuage, Retirees } from '../types'

import { couper, texte } from './outils'
import { estRetiree } from './retrait'

/** Une liste incomplète ne prouve aucune absence : la session qu'elle ne donne plus reste montrée ce temps-là, pas davantage. */
const OUBLI_MS = 10 * 60_000
/** Finie, et jamais affichée sur ce PC : lue ailleurs ou laissée de côté, elle cesse d'être à lire. */
const A_LIRE_MS = 24 * 60 * 60_000
/** Ensuite, la fiche qu'une session cloud a pu écrire est effacée de la page. */
const FICHE_MS = 8 * 24 * 60 * 60_000

type Liste = { sessions: { ref: string; statut: string; nom?: string }[]; estComplete: boolean }

/** Le repère d'une session : les six signes par lesquels l'application la désigne dans sa liste. */
export const repereDe = async (session: string): Promise<string> => {
  const empreinte = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`bridge-session:${session}`))

  return [...new Uint8Array(empreinte)].slice(0, 3).map(un => un.toString(16).padStart(2, '0')).join('')
}

/** Les sessions cloud, dans ce que rend l'outil `ListAgents` ; rien s'il est illisible. `estComplete` : aucune n'a pu manquer. */
export const lireLeNuage = (brut: unknown): Liste | undefined => {
  if (typeof brut !== 'object' || brut === null) return undefined
  const { sections, notes, nobodyListed } = brut as { sections?: unknown; notes?: unknown; nobodyListed?: unknown }
  if (!Array.isArray(sections)) return texte(nobodyListed) === undefined ? undefined : { sessions: [], estComplete: true }
  const sessions: Liste['sessions'] = []
  // « cloud_list_failed », « account_list_failed » : ce qui n'a pas pu se lire de ce côté.
  let estComplete = !(Array.isArray(notes) && notes.some(une => /^(?:cloud|account)_/.test(String((une as { kind?: unknown } | null)?.kind))))
  for (const section of sections as ({ total?: unknown; rows?: unknown } | null)[]) {
    const rangs = Array.isArray(section?.rows) ? (section.rows as ({ name?: unknown; ref?: unknown; type?: unknown; status?: unknown } | null)[]) : []
    if (typeof section?.total === 'number' && section.total > rangs.length) estComplete = false
    for (const un of rangs) {
      if (un?.type !== 'cloud') continue
      const [ref, nom] = [texte(un.ref), texte(un.name)]
      if (ref === undefined || !/^[0-9a-f]{6}$/.test(ref)) estComplete = false
      else sessions.push({ ref, statut: texte(un.status) ?? '', ...(nom !== undefined && { nom: couper(nom) }) })
    }
  }

  return { sessions, estComplete }
}

/** L'état d'une session cloud, dans les mots de la page ; rien si elle n'est pas jointe. Un mot inconnu compte comme du travail. */
export const etatDuNuage = (statut: string): EtatApp | undefined => {
  const mot = statut.trim().toLowerCase()
  if (mot === '' || mot === 'offline') return undefined
  if (mot === 'idle') return 'idle'

  return /wait|human|input|action/.test(mot) ? 'needs_input' : 'working'
}

/**
 * Ce que le PC sait des sessions cloud après une nouvelle liste. L'application
 * ne dit que « occupée » ou « au repos » : une fin reste à lire tant que la
 * session n'a pas été affichée ici.
 */
export const suivreLeNuage = (avant: Nuage | undefined, lue: Liste, de: { journal: Journal; avecTitres: boolean; maintenant: number }): Nuage => {
  const { journal, avecTitres, maintenant } = de
  const connues = avant?.sessions ?? {}
  const sessions: Nuage['sessions'] = {}
  // Plus aucune alors qu'on en connaissait : c'est la liste du compte qui manque.
  if (!lue.estComplete || lue.sessions.length === 0) {
    for (const [ref, une] of Object.entries(connues)) if (maintenant - une.vueLe < OUBLI_MS) sessions[ref] = une
  }
  for (const { ref, statut, nom } of lue.sessions) {
    const dit = etatDuNuage(statut)
    delete sessions[ref]
    if (dit === undefined) continue
    const connue = connues[ref]
    const suite = dit === 'idle' && connue !== undefined && connue.etat !== 'idle' ? 'unread' : dit
    const depuis = connue?.etat === suite ? connue.depuis : maintenant
    const vue = journal.vues[ref]
    const estLue = maintenant - depuis > A_LIRE_MS || (vue !== undefined && (vue.le >= depuis || vue.session === journal.affichee))
    sessions[ref] = {
      etat: suite === 'unread' && estLue ? 'idle' : suite,
      depuis,
      creee: connue?.creee ?? maintenant,
      vueLe: maintenant,
      ...(avecTitres && nom !== undefined && { nom }),
    }
  }

  return { luLe: maintenant, sessions, mots: [...new Set(lue.sessions.map(une => couper(une.statut, 40)))].sort() }
}

/**
 * Ce qui en va dans la page : une ligne par session qui travaille, attend ou
 * se relit, un simple compte pour les autres. Au repos, la ligne reste si le PC
 * sait qu'elle a été lue : sa fiche, si elle en a une, se dirait encore à lire.
 */
export const lignesDuNuage = (
  nuage: Nuage,
  journal: Journal,
  de: { avecTitres: boolean; maintenant: number; retirees?: Retirees },
): { lignes: Ligne[]; auRepos: number } => {
  const recentes = Object.entries(nuage.sessions).filter(([, une]) => de.maintenant - une.vueLe < OUBLI_MS)
  // La liste du compte ne dit pas quand une session a bougé : le PC ne date que ses changements d'état.
  const sontRetirees = new Set(recentes.flatMap(([ref, { etat, depuis }]) => (estRetiree({ id: `nuage_${ref}`, etat, activite: depuis }, de.retirees ?? {}) ? [ref] : [])))
  const lignes = recentes.flatMap(([ref, { etat, depuis, creee, nom }]): Ligne[] => {
    if (sontRetirees.has(ref)) return []
    const vue = journal.vues[ref]
    const estLue = depuis > creee || (vue !== undefined && (vue.le >= creee || vue.session === journal.affichee))
    if (etat === 'idle' && (!estLue || de.maintenant - depuis >= FICHE_MS)) return []

    return [
      {
        id: `nuage_${ref}`,
        etat,
        depuis,
        vivante: true,
        creee,
        ...(vue !== undefined && { session: vue.session }),
        ...(de.avecTitres && nom !== undefined && { titre: nom }),
      },
    ]
  })

  return { lignes, auRepos: recentes.filter(([ref, une]) => une.etat === 'idle' || sontRetirees.has(ref)).length }
}
