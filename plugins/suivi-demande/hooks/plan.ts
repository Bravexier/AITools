import type { Etape, Liste } from '../types'

import { couper, texte } from './outils'

/** Les mots de la liste d'étapes que l'application demande à chaque session. */
const ETATS: Readonly<Record<string, Etape['etat']>> = { completed: 'faite', in_progress: 'en_cours', pending: 'programmee' }

/** Date le début et la fin de chaque étape ; une étape redonnée sous le même titre garde les siennes. */
const dater = (etapes: readonly Etape[], avant: readonly Etape[], maintenant: number): Etape[] =>
  etapes.map(({ titre, etat }) => {
    const ancienne = avant.find(autre => autre.titre === titre)
    const debut = etat === 'programmee' ? undefined : (ancienne?.debut ?? (etat === 'en_cours' ? maintenant : undefined))
    const fin = etat !== 'faite' ? undefined : (ancienne?.fin ?? (debut === undefined ? undefined : maintenant))

    return { titre, etat, ...(debut !== undefined && { debut }), ...(fin !== undefined && { fin }) }
  })

const estInachevee = (liste: Liste | undefined) => liste !== undefined && liste.etapes.some(une => une.etat !== 'faite')

/** Applique un appel à la liste d'étapes de l'application : `items` la remplace ; `advance`, `done` et `start` la font avancer. */
export const lireListe = (
  avant: Liste | undefined,
  entree: Readonly<Record<string, unknown>>,
  maintenant: number,
): Liste | undefined => {
  if (Array.isArray(entree.items)) {
    const etapes = entree.items.flatMap((brut: unknown): Etape[] => {
      const { content, status } = (brut ?? {}) as { content?: unknown; status?: unknown }
      const titre = texte(content)

      return titre === undefined ? [] : [{ titre: couper(titre), etat: ETATS[String(status)] ?? 'programmee' }]
    })
    if (etapes.length === 0) return avant
    const intro = texte(entree.intro)
    const estLaSuite = entree.scope === 'continuation' && estInachevee(avant)

    return {
      ...(intro !== undefined && { intro: couper(intro) }),
      depuis: estLaSuite && avant !== undefined ? avant.depuis : maintenant,
      etapes: dater(etapes, avant?.etapes ?? [], maintenant),
    }
  }
  if (avant === undefined) return undefined
  const etapes = avant.etapes.map(une => ({ ...une }))
  for (const rang of Array.isArray(entree.done) ? entree.done : []) {
    const une = etapes[Number(rang) - 1]
    if (une !== undefined) une.etat = 'faite'
  }
  if (entree.advance === true) {
    for (const une of etapes) if (une.etat === 'en_cours') une.etat = 'faite'
    const suivante = etapes.find(une => une.etat === 'programmee')
    if (suivante !== undefined) suivante.etat = 'en_cours'
  }
  const ouverte = etapes[Number(entree.start) - 1]
  if (ouverte !== undefined) ouverte.etat = 'en_cours'

  return { ...avant, etapes: dater(etapes, avant.etapes, maintenant) }
}

/** À la fin normale d'un tour, l'application coche la dernière étape en cours ; pas si un agent travaille encore ou si une question est posée. */
export const finirListe = (liste: Liste | undefined, estRetenue: boolean, maintenant: number): Liste | undefined => {
  const derniere = liste?.etapes.at(-1)
  if (liste === undefined || estRetenue || derniere?.etat !== 'en_cours') return liste

  return { ...liste, etapes: dater([...liste.etapes.slice(0, -1), { ...derniere, etat: 'faite' }], liste.etapes, maintenant) }
}

const empreinte = (liste: Liste | undefined) => JSON.stringify(liste?.etapes.map(une => [une.titre, une.etat]))

/** Le plan a bougé : le travail a repris, avec ou sans réponse du propriétaire. */
export const aAvance = (avant: Liste | undefined, apres: Liste | undefined) =>
  apres !== undefined && empreinte(avant) !== empreinte(apres)

export { estInachevee }

const STATUT = /^(DONE_WITH_CONCERNS|DONE|BLOCKED|NEEDS_CONTEXT)\b\s*[:.,—-]?\s*(.*)$/
/** Un statut cité plus haut dans la réponse n'est pas celui du tour. */
const LIGNES_DE_FIN = 15
const estQuestion = (ligne: string | undefined): ligne is string => ligne !== undefined && /\?[\s"'»”’)\]_]*$/.test(ligne)

/** Ce que la fin d'une réponse demande au propriétaire : sa question finale, un statut `NEEDS_CONTEXT` ou `BLOCKED`. */
export const lireFin = (reponse: string): { question?: string; besoin?: string; blocage?: string } => {
  const lignes = reponse
    .split(/\r?\n/)
    .map(ligne => ligne.replace(/[`*]/g, '').replace(/^[\s>#-]+/, '').trim())
    .filter(ligne => ligne !== '')
    .slice(-LIGNES_DE_FIN)
  const rang = lignes.findLastIndex(ligne => STATUT.test(ligne))
  const [, statut, suite] = STATUT.exec(lignes[rang] ?? '') ?? []
  const question = [lignes.at(-1), rang > 0 ? lignes[rang - 1] : undefined].find(estQuestion)
  const cause = texte(suite) ?? lignes[rang + 1]

  return {
    ...(question !== undefined && { question: couper(question) }),
    ...(statut === 'NEEDS_CONTEXT' && { besoin: couper(cause ?? 'Il manque une information.') }),
    ...(statut === 'BLOCKED' && { blocage: couper(cause ?? 'Bloquée, cause non précisée.') }),
  }
}

/** Les origines d'un message que personne n'a écrit. Toute autre, même inconnue, compte comme le propriétaire. */
const AUTOMATIQUES = new Set([
  'task-notification',
  'scheduled-trigger',
  'peer',
  'peer-send-message',
  'projects-relay',
  'coordinator',
  'observer',
  'observer-activity',
  'auto-continuation',
  'plugin',
])

export const estDuProprietaire = (e: { origin?: { kind: string } | undefined; isMeta?: boolean | undefined; text: string }) =>
  e.isMeta !== true &&
  !AUTOMATIQUES.has(e.origin?.kind ?? '') &&
  !/^\s*<(side-sessions-event|ci-monitor-event|task-notification)\b/.test(e.text)
