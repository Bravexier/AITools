/** Au-delà, un texte est coupé : la page montre une phrase, pas un paragraphe. */
export const LONGUEUR_MAX = 300

export const texte = (valeur: unknown) =>
  typeof valeur === 'string' && valeur.trim() !== '' ? valeur.trim() : undefined

export const nombre = (valeur: unknown) =>
  typeof valeur === 'number' && Number.isFinite(valeur) && valeur >= 0 ? valeur : undefined

export const couper = (valeur: string, max = LONGUEUR_MAX) => (valeur.length > max ? `${valeur.slice(0, max - 1)}…` : valeur)

/** Un chemin du PC, sous Windows (dossiers à espaces compris), en réseau, ou à la façon d'Unix. */
const CHEMINS = [
  /(?<!\w)[A-Za-z]:\\+(?:[^\\/:*?"<>|\r\n]+\\+)*[^\\/:*?"<>|,;\s]*/g,
  /(?<!\w)[A-Za-z]:\/(?!\/)[^\\:*?"<>|,;\s]*/g,
  /\\\\(?:[^\\/:*?"<>|\r\n]+\\+)+[^\\/:*?"<>|,;\s]*/g,
  /(?<![\w:/.~-])(?:~|\/(?:home|Users|root|mnt|[a-z]))\/[^\s:*?"<>|,;]*/g,
]
/** Les clés les plus courantes, et ce qui suit « mot de passe : ». */
const CLES = /\b(?:sk-[\w-]{16,}|gh[pousr]_\w{16,}|github_pat_\w{16,}|xox[abprs]-[\w-]{10,}|AKIA[0-9A-Z]{12,}|AIza[\w-]{20,}|eyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]+)/g
const ANNONCES = /\b(mot de passe|password|token|api[ _-]?key)(\s*[:=]\s*)\S+/gi

const dernierNom = (chemin: string) => chemin.split(/[\\/]/).filter(Boolean).at(-1) ?? ''

/** Ce qui sort du PC passe par ici : d'un chemin il ne reste que le dernier nom, d'une clé rien. */
export const nettoyer = <T>(valeur: T): T => {
  if (typeof valeur === 'string') {
    const sansChemin = CHEMINS.reduce((dit, forme) => dit.replace(forme, dernierNom), valeur as string)

    return sansChemin.replace(CLES, '•••').replace(ANNONCES, '$1$2•••') as T
  }
  if (Array.isArray(valeur)) return valeur.map(une => nettoyer(une)) as T
  if (typeof valeur !== 'object' || valeur === null) return valeur

  return Object.fromEntries(Object.entries(valeur).map(([cle, une]) => [cle, nettoyer(une)])) as T
}
