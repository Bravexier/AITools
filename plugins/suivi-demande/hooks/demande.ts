import type { Cadre, Compteur, Etat, Installation, Jauge, Phase, SousTache } from '../types'

import { nombre, texte } from './outils'

export const ETATS: readonly Etat[] = ['faite', 'en_cours', 'programmee', 'en_attente', 'bloquee']

type Passage = readonly [Phase, string]

/** Les étapes affichées : GitHub seulement en cloud, l'installation seulement si le dépôt la règle. */
export const etapesDe = (un: Cadre): readonly Passage[] => [
  ['analyse', 'Analyse'],
  ['developpement', 'Développement'],
  ['verification', 'Vérification'],
  ...(un.estCloud ? ([['publication', 'Publication'], ['ci', 'CI'], ['fusion', 'Fusion']] as const) : []),
  ...(un.installation !== undefined ? ([['installation', 'Installation']] as const) : []),
]

const compteurDe = (valeur: unknown): Compteur | undefined => {
  if (typeof valeur !== 'object' || valeur === null) return undefined
  const brut = valeur as Record<string, unknown>
  const fichier = texte(brut.fichier)
  const cle = texte(brut.cle)
  if (fichier === undefined || cle === undefined) return undefined
  const totalCle = texte(brut.total_cle)
  const libelle = texte(brut.libelle)
  const decalage =
    typeof brut.decalage === 'number' && Number.isFinite(brut.decalage) && brut.decalage !== 0 ? brut.decalage : undefined

  return {
    fichier,
    cle,
    ...(totalCle !== undefined && { totalCle }),
    ...(libelle !== undefined && { libelle }),
    ...(decalage !== undefined && { decalage }),
  }
}

export const sousTaches = (valeur: unknown): SousTache[] | undefined => {
  if (!Array.isArray(valeur)) return undefined

  return valeur.flatMap((brut: unknown): SousTache[] => {
    if (typeof brut !== 'object' || brut === null) return []
    const une = brut as Record<string, unknown>
    const titre = texte(une.titre)
    if (titre === undefined) return []
    const etat = ETATS.find(connu => connu === une.etat) ?? 'programmee'
    const minutes = nombre(une.minutes)
    const agent = texte(une.agent)
    const compteur = compteurDe(une.compteur)
    const id = texte(une.id)
    const vague = nombre(une.vague) !== undefined && Number(une.vague) >= 1 ? Math.floor(Number(une.vague)) : undefined
    const dependDe = Array.isArray(une.depend_de)
      ? [...new Set(une.depend_de.flatMap(cite => (texte(cite) === undefined ? [] : [texte(cite) as string])))]
      : []
    const avancement = nombre(une.avancement) === undefined ? undefined : Math.min(100, Math.round(Number(une.avancement)))

    return [
      {
        ...(id !== undefined && { id }),
        titre,
        etat,
        ...(vague !== undefined && { vague }),
        ...(dependDe.length > 0 && { dependDe }),
        ...(avancement !== undefined && { avancement }),
        ...(minutes !== undefined && { minutes }),
        ...(agent !== undefined && { agent }),
        ...(compteur !== undefined && { compteur }),
      },
    ]
  })
}

/** Lit un compteur dans le contenu de son fichier ; rien si le JSON est invalide ou n'a pas la valeur. */
export const lireCompteur = (contenu: string, compteur: Compteur): { valeur: number; total?: number } | undefined => {
  let donnees: unknown
  try {
    donnees = JSON.parse(contenu)
  } catch {
    return undefined
  }
  if (typeof donnees !== 'object' || donnees === null) return undefined
  const champs = donnees as Record<string, unknown>
  const brute = champs[compteur.cle]
  if (typeof brute !== 'number' || !Number.isFinite(brute)) return undefined
  const total = compteur.totalCle === undefined ? undefined : nombre(champs[compteur.totalCle])
  const valeur = brute + (compteur.decalage ?? 0)

  // Un fichier qui compte à partir de 0 donne, à la fin, le total lui-même : le décalage ne le dépasse pas.
  return total === undefined ? { valeur } : { valeur: Math.min(valeur, total), total }
}

const memeLecture = (a: Compteur, b: Compteur) =>
  a.fichier === b.fichier && a.cle === b.cle && a.totalCle === b.totalCle && a.decalage === b.decalage

/** Une sous-tâche redonnée garde la dernière lecture de son compteur, s'il lit toujours la même chose. */
export const garderLesLectures = (liste: SousTache[] | undefined, avant: readonly SousTache[] = []) =>
  liste?.map(une => {
    const compteur = une.compteur
    if (compteur === undefined) return une
    const lu = avant.find(autre => autre.compteur !== undefined && memeLecture(autre.compteur, compteur))?.compteur
    if (lu?.valeur === undefined) return une

    return { ...une, compteur: { ...compteur, valeur: lu.valeur, ...(lu.total !== undefined && { total: lu.total }) } }
  })

const cleDe = (une: SousTache) => une.id ?? une.titre

/**
 * Le temps passé « en cours » se mesure ici : une sous-tâche qui y entre note son début, une qui en sort
 * ajoute la période à `passeMs`. Une sous-tâche redonnée garde ses mesures (même id, ou même titre).
 */
export const mesurerLesTemps = (liste: SousTache[], avant: readonly SousTache[], maintenant: number): SousTache[] =>
  liste.map(une => {
    const ancienne = avant.find(autre => cleDe(autre) === cleDe(une))
    const passeMs = ancienne?.passeMs ?? 0
    const depuis = ancienne?.depuis
    const { depuis: _d, passeMs: _p, ...reste } = une
    if (une.etat === 'en_cours') {
      return { ...reste, depuis: depuis ?? maintenant, ...(passeMs > 0 && { passeMs }) }
    }
    const total = passeMs + (depuis === undefined ? 0 : Math.max(0, maintenant - depuis))

    return { ...reste, ...(total > 0 && { passeMs: total }) }
  })

/** Ajoute un relevé de la jauge hebdomadaire ; une baisse de plus de 5 points est une remise à zéro. */
export const noterJauge = (jauge: Jauge | undefined, valeur: number, t: number): Jauge => {
  if (jauge === undefined) return { debut: valeur, valeur, cumul: 0, t }
  if (t < jauge.t) return jauge
  if (valeur < jauge.valeur - 5) return { debut: 0, valeur, cumul: jauge.cumul + jauge.valeur - jauge.debut, t }

  return { ...jauge, valeur, t }
}

export const estPlusRecente = (version: string, reference: string) => {
  const a = version.split('.').map(Number)
  const b = reference.split('.').map(Number)
  for (let i = 0; i < Math.max(a.length, b.length); i += 1) {
    if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0)
  }

  return false
}

/** La demande est installée quand le site sert sa version, ou une plus récente : une version voisine plus ancienne ne compte pas. */
export const estInstallee = (versionServie: string, versionCible: string) => !estPlusRecente(versionCible, versionServie)

/** Lit le bloc `installation` des réglages d'un dépôt ; rien si le fichier ne le donne pas en entier. */
export const installationDe = (contenu: string): Installation | undefined => {
  try {
    const bloc = (JSON.parse(contenu) as { installation?: Record<string, unknown> }).installation
    const url = texte(bloc?.url)
    const motif = texte(bloc?.motif)
    if (url === undefined || motif === undefined || !url.startsWith('https://')) return undefined
    new RegExp(motif)
    const note = texte(bloc?.consigne)

    return { nom: texte(bloc?.nom) ?? 'le site', url, motif, ...(note !== undefined && { consigne: note }) }
  } catch {
    return undefined
  }
}

/** Lit `{"jauge": {"valeur": 42.5, "t": "<ISO>"}}` ; rien si le fichier ne la porte pas. */
export const lireJaugeDuGardien = (contenu: string): { valeur: number; t: number } | undefined => {
  try {
    const jauge = (JSON.parse(contenu) as { jauge?: { valeur?: unknown; t?: unknown } }).jauge
    const valeur = nombre(jauge?.valeur)
    const t = typeof jauge?.t === 'string' ? Date.parse(jauge.t) : NaN
    if (valeur === undefined || valeur > 100 || !Number.isFinite(t)) return undefined

    return { valeur, t }
  } catch {
    return undefined
  }
}
