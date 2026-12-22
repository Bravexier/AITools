/** Au-delà, un texte est coupé : la page montre une phrase, pas un paragraphe. */
export const LONGUEUR_MAX = 300

export const texte = (valeur: unknown) =>
  typeof valeur === 'string' && valeur.trim() !== '' ? valeur.trim() : undefined

export const nombre = (valeur: unknown) =>
  typeof valeur === 'number' && Number.isFinite(valeur) && valeur >= 0 ? valeur : undefined

export const couper = (valeur: string, max = LONGUEUR_MAX) => (valeur.length > max ? `${valeur.slice(0, max - 1)}…` : valeur)
