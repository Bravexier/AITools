import type { Agent, Cadre, Demande, DemandeMontree, Fiche, Principal, Suivi } from '../types'

import { etapesDe } from './demande'
import { couper } from './outils'
import { estInachevee } from './plan'

const AGENTS_MAX = 40
const ETAPES_MAX = 60
/** Un agent parti juste avant que la demande soit déclarée en fait partie. */
const MARGE_MS = 5 * 60_000

export const estAuTravail = (un: Agent) => un.statut === 'running' || un.statut === 'pending' || un.statut === 'waiting'

/** Ce qui doit rester visible quand la conversation est au repos : une question, un obstacle, une reprise, un plan inachevé. */
export const aQuelqueChoseADire = ({ demande, liste, attente, blocage, coupure }: Suivi) =>
  attente !== undefined ||
  blocage !== undefined ||
  coupure !== undefined ||
  demande?.reprise !== undefined ||
  estInachevee(liste) ||
  (demande?.sousTaches.some(une => une.etat !== 'faite') ?? false)

/** Le dossier du dépôt et le fichier d'un compteur ne regardent que la machine : ils n'en sortent pas. */
const couperLaDemande = ({ depot: _depot, ...demande }: Demande): DemandeMontree => ({
  ...demande,
  but: couper(demande.but),
  sousTaches: demande.sousTaches.slice(0, ETAPES_MAX).map(({ compteur, ...une }) => ({
    ...une,
    titre: couper(une.titre),
    ...(compteur !== undefined && {
      compteur: {
        libelle: compteur.libelle ?? compteur.cle,
        ...(compteur.valeur !== undefined && { valeur: compteur.valeur }),
        ...(compteur.total !== undefined && { total: compteur.total }),
      },
    }),
  })),
})

/** Le document `sessions/<id>`. Allégé pour une conversation sans groupe : ni titre, ni plan, ni équipe. */
export const composerFiche = (de: {
  suivi: Suivi
  agents: readonly Agent[]
  principal: Principal
  cadre: Cadre
  chef?: string
  /** Seulement dans le cloud, que le veilleur ne voit que de loin. */
  cloud?: { titre: string; domaine: string; etat: 'working' | 'unread'; repere?: string; session?: string }
  estAllegee: boolean
}): Omit<Fiche, 'majLe'> => {
  const { demande, liste, attente, blocage, coupure } = de.suivi
  const base = {
    forme: 2 as const,
    source: de.cloud === undefined ? ('app' as const) : ('cloud' as const),
    ...(de.chef !== undefined && { chef: de.chef }),
    principal: de.principal,
  }
  if (de.estAllegee) return { ...base, agents: [], anciens: 0 }
  const depuis = (demande?.debut ?? liste?.depuis ?? 0) - MARGE_MS
  const equipe = de.agents.filter(un => estAuTravail(un) || un.debut >= depuis)
  const montres = [...equipe]
    .sort((a, b) => Number(estAuTravail(b)) - Number(estAuTravail(a)) || (b.fin ?? b.debut) - (a.fin ?? a.debut))
    .slice(0, AGENTS_MAX)

  return {
    ...base,
    ...(de.cloud !== undefined && { ...de.cloud, titre: couper(de.cloud.titre) }),
    ...(demande !== null && { demande: couperLaDemande(demande) }),
    ...(liste !== undefined && { liste: { ...liste, etapes: liste.etapes.slice(0, ETAPES_MAX) } }),
    ...(attente !== undefined && { attente: { ...attente, texte: couper(attente.texte) } }),
    ...(blocage !== undefined && { blocage: { ...blocage, texte: couper(blocage.texte) } }),
    ...(coupure !== undefined && { coupure }),
    agents: montres.map(un => ({ ...un, description: couper(un.description) })),
    anciens: equipe.length - montres.length,
    ...(de.cadre.estCloud && { github: true, etapes: etapesDe(de.cadre).map(([cle, nom]) => ({ cle, nom })) }),
    ...(de.cadre.installation !== undefined && { installation: de.cadre.installation.nom }),
  }
}
