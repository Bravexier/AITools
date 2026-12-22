import { expect, test } from 'claude-code/testing'

import { aAvance, estDuProprietaire, finirListe, lireFin, lireListe } from '../hooks/plan'

const T = 1_000_000
const etats = (liste: ReturnType<typeof lireListe>) => liste?.etapes.map(une => une.etat)
const TROIS = {
  intro: 'Je construis la page.',
  scope: 'first_task',
  items: [
    { content: 'Lire', status: 'completed' },
    { content: 'Écrire', status: 'in_progress' },
    { content: 'Vérifier', status: 'pending' },
  ],
}

test('la liste d’étapes de l’application se suit : remplacement, avance, étapes nommées', () => {
  const liste = lireListe(undefined, TROIS, T)
  expect(liste).toEqual({
    intro: 'Je construis la page.',
    depuis: T,
    etapes: [
      { titre: 'Lire', etat: 'faite' },
      { titre: 'Écrire', etat: 'en_cours', debut: T },
      { titre: 'Vérifier', etat: 'programmee' },
    ],
  })
  const suite = lireListe(liste, { advance: true }, T + 9000)
  expect(suite?.etapes[1]).toEqual({ titre: 'Écrire', etat: 'faite', debut: T, fin: T + 9000 })
  expect(suite?.etapes[2]).toEqual({ titre: 'Vérifier', etat: 'en_cours', debut: T + 9000 })
  // `done` et `start` comptent à partir de 1.
  expect(etats(lireListe(liste, { done: [2], start: 3 }, T))).toEqual(['faite', 'faite', 'en_cours'])
  expect(lireListe(undefined, { advance: true }, T)).toBe(undefined)
  expect(lireListe(liste, { items: [] }, T)).toBe(liste)
})

test('une liste redonnée garde les durées mesurées, et le début si c’est la suite', () => {
  const liste = lireListe(undefined, TROIS, T)
  const suite = lireListe(liste, { ...TROIS, scope: 'continuation' }, T + 5000)
  expect(suite?.depuis).toBe(T)
  expect(suite?.etapes[1]?.debut).toBe(T)
  expect(lireListe(liste, { ...TROIS, scope: 'new_task' }, T + 5000)?.depuis).toBe(T + 5000)
})

test('fin de tour : la dernière étape se coche, sauf si quelque chose la retient ; jamais une étape du milieu', () => {
  const milieu = lireListe(undefined, TROIS, T)
  expect(finirListe(milieu, false, T)).toBe(milieu)
  const fin = lireListe(milieu, { advance: true }, T)
  expect(etats(finirListe(fin, false, T + 1))).toEqual(['faite', 'faite', 'faite'])
  expect(finirListe(fin, true, T + 1)).toBe(fin)
  expect(finirListe(undefined, false, T)).toBe(undefined)
})

test('le plan avance quand une étape change d’état, pas quand il est redonné tel quel', () => {
  const liste = lireListe(undefined, TROIS, T)
  expect(aAvance(liste, lireListe(liste, { done: [], start: 2 }, T + 1))).toBe(false)
  expect(aAvance(liste, lireListe(liste, { advance: true }, T + 1))).toBe(true)
  expect(aAvance(undefined, liste)).toBe(true)
})

test('la question finale se lit, même suivie d’un statut', () => {
  expect(lireFin('Voilà.\n\n**Tu valides ce plan ?**')).toEqual({ question: 'Tu valides ce plan ?' })
  expect(lireFin('Voilà.\n\nTu valides ce plan ?\n\n`DONE_WITH_CONCERNS` : deux risques\n- un\n- deux')).toEqual({
    question: 'Tu valides ce plan ?',
  })
  expect(lireFin('`DONE` : vérifié.\n\nJe l’envoie ?')).toEqual({ question: 'Je l’envoie ?' })
  expect(lireFin('Pourquoi ? Parce que le fichier manquait.\n\nC’est corrigé.')).toEqual({})
  expect(lireFin('')).toEqual({})
})

test('un arrêt se lit avec sa cause ; un statut cité loin plus haut n’en est pas un', () => {
  expect(lireFin('Rien de livré.\n\nBLOCKED : la carte graphique est prise')).toEqual({ blocage: 'la carte graphique est prise' })
  expect(lireFin('`NEEDS_CONTEXT`\n- l’adresse du site')).toEqual({ besoin: 'l’adresse du site' })
  expect(lireFin('NEEDS_CONTEXT')).toEqual({ besoin: 'Il manque une information.' })
  expect(lireFin(['BLOCKED : ancien', ...Array.from({ length: 20 }, (_, i) => `ligne ${i}`)].join('\n'))).toEqual({})
  expect(lireFin('Le statut BLOCKED existe aussi.')).toEqual({})
})

test('un vrai message se distingue d’un réveil automatique ; dans le doute, c’est le propriétaire', () => {
  for (const kind of ['composer', 'bridge', 'sdk', 'unclassified', 'inconnue']) {
    expect(estDuProprietaire({ origin: { kind }, text: 'ok' })).toBe(true)
  }
  expect(estDuProprietaire({ text: 'ok' })).toBe(true)
  for (const kind of ['task-notification', 'scheduled-trigger', 'peer', 'plugin']) {
    expect(estDuProprietaire({ origin: { kind }, text: 'ok' })).toBe(false)
  }
  expect(estDuProprietaire({ origin: { kind: 'sdk' }, isMeta: true, text: 'ok' })).toBe(false)
  expect(estDuProprietaire({ origin: { kind: 'sdk' }, text: '<side-sessions-event>fini</side-sessions-event>' })).toBe(false)
})
