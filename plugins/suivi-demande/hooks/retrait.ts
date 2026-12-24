import type { Agent, EtatApp, Retirees, Retrait, Suivi } from '../types'

import { estAuTravail } from './fiche'
import { nombre, texte } from './outils'

/** Ce que la page peut nommer. Vérifié ici : ces identifiants deviennent des clés de la mémoire du PC. */
const RETIRABLE = /^(?:local_[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}|nuage_[0-9a-f]{6}|cloud_[0-9A-Za-z-]{1,64})$/
/** L'application ne liste que cent conversations : au-delà, une demande ne cache plus rien depuis longtemps. */
const RETENUES_MAX = 300
/** Le téléphone n'a pas l'heure exacte du PC. Une demande datée plus loin attend : appliquée trop tôt, elle cacherait un travail à venir. */
const AVANCE_MS = 15_000

export const lireRetraits = (brut: unknown): Retrait[] =>
  (Array.isArray(brut) ? (brut as unknown[]) : []).flatMap(un => {
    const { id, le } = (un ?? {}) as { id?: unknown; le?: unknown }
    const [nom, date] = [texte(id), nombre(le)]

    return nom === undefined || nom !== id || date === undefined || !RETIRABLE.test(nom) ? [] : [{ id: nom, le: date }]
  })

/** Garde la demande la plus récente de chaque conversation, et dit lesquelles sont à traiter : la page redonne sans cesse les anciennes. */
export const noterLesRetraits = (connues: Retirees, demandes: readonly Retrait[], maintenant: number): { retirees: Retirees; nouvelles: string[] } => {
  const suite: Record<string, number> = { ...connues }
  for (const { id, le } of demandes) if (le <= maintenant + AVANCE_MS) suite[id] = Math.max(le, suite[id] ?? 0)
  const retirees = Object.fromEntries(Object.entries(suite).sort(([, a], [, b]) => b - a).slice(0, RETENUES_MAX))
  const nouvelles = Object.keys(retirees).filter(id => retirees[id] !== connues[id])

  return { retirees: nouvelles.length === 0 ? connues : retirees, nouvelles }
}

/**
 * Retirée tant que rien ne s'y est passé depuis la demande. Au travail, elle ne
 * l'est jamais : l'application change son état avant sa date. La page suit la
 * même règle sur `depuis`, qu'elle voit seule (`tests/cas-retrait.mjs`).
 */
export const estRetiree = ({ id, etat, activite }: { id: string; etat?: EtatApp; activite: number }, retirees: Retirees): boolean =>
  etat !== 'working' && activite <= (retirees[id] ?? -Infinity)

/** Le suivi sans rien de ce qui date d'avant la demande : une conversation qui revient ne ressort pas son ancien plan. */
export const suiviDepuis = (suivi: Suivi, le: number): Suivi => {
  const { demande, declareLe, dernierBut, liste, attente, blocage, coupure } = suivi
  const estVieux = (depuis: number | undefined) => depuis !== undefined && depuis <= le
  if (![demande?.debut, liste?.depuis, attente?.depuis, blocage?.depuis, coupure?.depuis].some(estVieux)) return suivi
  const garde = demande !== null && !estVieux(demande.debut)

  return {
    demande: garde ? demande : null,
    ...(garde && declareLe !== undefined && { declareLe }),
    ...(garde && dernierBut !== undefined && { dernierBut }),
    ...(liste !== undefined && !estVieux(liste.depuis) && { liste }),
    ...(attente !== undefined && !estVieux(attente.depuis) && { attente }),
    ...(blocage !== undefined && !estVieux(blocage.depuis) && { blocage }),
    ...(coupure !== undefined && !estVieux(coupure.depuis) && { coupure }),
  }
}

/** Le moteur redonne tous les agents de la session, même anciens : ceux d'avant la demande n'en reviennent pas, sauf au travail. */
export const agentsDepuis = (agents: readonly Agent[], le: number): Agent[] => agents.filter(un => un.debut > le || estAuTravail(un))
