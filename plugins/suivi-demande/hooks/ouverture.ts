import type { Clic, EtatApplication, Ouverture } from '../types'

import { nombre, texte } from './outils'

/** La page se signale au plus une fois par minute quand on s'en sert ; au-delà, elle est laissée de côté. */
const VUE_MS = 3 * 60_000
/** Un clic plus vieux ne s'ouvre plus : le propriétaire est passé à autre chose. */
const CLIC_MS = 15_000
const CONVERSATION = /^local_[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/

export const lireOuverture = (brut: Readonly<Record<string, unknown>>): Ouverture => {
  const [vue, id, le, numero] = [nombre(brut.vue), texte(brut.id), nombre(brut.le), texte(brut.numero)]

  return {
    ...(vue !== undefined && { vue }),
    ...(id !== undefined && le !== undefined && numero !== undefined && { clic: { id, le, numero } }),
  }
}

export const sertEncore = ({ vue }: Ouverture, maintenant: number) => vue !== undefined && Math.abs(maintenant - vue) < VUE_MS

/** Seulement une conversation que la page montre : une cachée ne s'ouvre pas, même si on la nomme. */
export const estOuvrable = ({ id, le }: Clic, etat: EtatApplication | undefined, maintenant: number) =>
  CONVERSATION.test(id) && Math.abs(maintenant - le) < CLIC_MS && etat?.sessions.some(une => une.id === id) === true

/** Le lien officiel de l'application. Il se fabrique ici, à partir d'un identifiant vérifié : il n'est jamais lu dans la base. */
export const lienDe = (id: string) => `claude://claude.ai/epitaxy/${id}`
