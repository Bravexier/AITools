import type { EtatApplication, Ligne, Suivi } from '../types'

/** Au-delà, la carte d'un tableau de bord n'est plus une liste qu'on lit d'un coup d'œil. */
const CONVERSATIONS_MAX = 40

/** Dans l'ordre où ils se lisent : ce qui attend le propriétaire d'abord. */
const ORDRE = ['attente', 'bloque', 'travail', 'fini'] as const
export type EtatMaison = (typeof ORDRE)[number]
/** Ce que Home Assistant reçoit : de quoi écrire une ligne par conversation, rien de son contenu. */
export type Releve = { vuLe: number; sessions: { titre: string; etat: EtatMaison; depuis: number }[] }

/** L'adresse du webhook ; rien si le réglage est vide ou n'est pas une adresse. */
export const lireAdresse = (brute: unknown) => {
  const adresse = typeof brute === 'string' ? brute.trim() : ''

  return /^https?:\/\/[^\s/]+\/\S+$/.test(adresse) ? adresse : undefined
}

/**
 * L'état montré, d'après les mêmes règles que la page. Rien : au repos ou en
 * pause. Un signal plus vieux que le travail en cours date du tour d'avant.
 */
const etatDe = ({ etat, depuis }: Ligne, suivi: Partial<Suivi> = {}): { etat: EtatMaison; depuis: number } | undefined => {
  const { attente, blocage, coupure } = suivi
  const compte = (signal: { depuis: number } | undefined) => signal !== undefined && (etat !== 'working' || signal.depuis > depuis)
  if (etat === 'failed') return { etat: 'bloque', depuis }
  if (coupure !== undefined && compte(coupure)) return { etat: 'bloque', depuis: coupure.depuis }
  if (etat === 'needs_input') return { etat: 'attente', depuis }
  if (blocage !== undefined && compte(blocage)) return { etat: 'bloque', depuis: blocage.depuis }
  if (attente !== undefined && compte(attente)) return { etat: 'attente', depuis: attente.depuis }
  if (etat === 'working') return { etat: 'travail', depuis }

  return etat === 'unread' ? { etat: 'fini', depuis } : undefined
}

/** `suivis` : ce que le PC garde des conversations qui ont une question ou un obstacle, par identifiant. */
export const composerReleve = ({ vuLe, sessions }: EtatApplication, suivis: ReadonlyMap<string, Partial<Suivi>>): Releve => ({
  vuLe,
  sessions: sessions
    .flatMap(une => {
      const montre = etatDe(une, suivis.get(une.id))
      const titre = une.titre ?? (une.id.startsWith('nuage_') ? 'Session cloud' : 'Conversation sans groupe')

      return montre === undefined ? [] : [{ titre, ...montre }]
    })
    .sort((a, b) => ORDRE.indexOf(a.etat) - ORDRE.indexOf(b.etat) || b.depuis - a.depuis)
    .slice(0, CONVERSATIONS_MAX),
})
