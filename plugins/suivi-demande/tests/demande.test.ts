import { expect, test } from 'claude-code/testing'

import {
  estInstallee,
  estPlusRecente,
  etapesDe,
  installationDe,
  lireCompteur,
  lireJaugeDuGardien,
  mesurerLesTemps,
  noterJauge,
} from '../hooks/demande'

const REGLAGES = JSON.stringify({
  installation: { nom: 'Site de dev', url: 'https://dev.example.test/', motif: '>V(\\d+\\.\\d+\\.\\d+)<' },
})

test('les versions, les étapes et les réglages se calculent', () => {
  expect(estPlusRecente('0.5.34', '0.5.33')).toBe(true)
  expect(estPlusRecente('0.6.0', '0.5.99')).toBe(true)
  expect(estInstallee('0.5.38', '0.5.38')).toBe(true)
  expect(estInstallee('0.5.39', '0.5.38')).toBe(true)
  expect(estInstallee('0.5.37', '0.5.38')).toBe(false)

  const site = installationDe(REGLAGES)
  expect(etapesDe({ estCloud: false }).map(([cle]) => cle)).toEqual(['analyse', 'developpement', 'verification'])
  expect(etapesDe({ estCloud: true }).map(([cle]) => cle)).toEqual([
    'analyse',
    'developpement',
    'verification',
    'publication',
    'ci',
    'fusion',
  ])
  expect(site?.nom).toBe('Site de dev')
  expect(etapesDe({ estCloud: true, ...(site !== undefined && { installation: site }) }).at(-1)?.[0]).toBe(
    'installation',
  )
  expect(installationDe('{}')).toBeUndefined()
  expect(installationDe('pas du json')).toBeUndefined()
  expect(installationDe(JSON.stringify({ installation: { url: 'https://x.test/', motif: '(' } }))).toBeUndefined()
  expect(installationDe(JSON.stringify({ installation: { url: 'http://x.test/', motif: 'V(.)' } }))).toBeUndefined()
})

const STATUT = '/atelier/francise/statut.json'
const statut = (epoque: number, fini = false) => JSON.stringify({ epoque, max_epoques: 40, duree_epoque_s: 1500, fini })

test('un compteur se lit dans un fichier JSON, décalage compris, sans dépasser le total', () => {
  const reglage = { fichier: STATUT, cle: 'epoque', totalCle: 'max_epoques', libelle: 'Époque', decalage: 1 }
  expect(lireCompteur(statut(6), reglage)).toEqual({ valeur: 7, total: 40 })
  // À la fin de l'entraînement, le fichier donne le total lui-même : 40/40, pas 41/40.
  expect(lireCompteur(statut(40, true), reglage)).toEqual({ valeur: 40, total: 40 })
  expect(lireCompteur(statut(6), { fichier: STATUT, cle: 'epoque' })).toEqual({ valeur: 6 })
  expect(lireCompteur('{"epoque": "six"}', reglage)).toBeUndefined()
  expect(lireCompteur('{"autre": 3}', reglage)).toBeUndefined()
  expect(lireCompteur('{"epoque": 6, "max_ep', reglage)).toBeUndefined()
  expect(lireCompteur('null', reglage)).toBeUndefined()
  expect(lireCompteur('', reglage)).toBeUndefined()
})

test('le temps passé en cours se mesure par sous-tâche', () => {
  const debut = mesurerLesTemps([{ id: 'a', titre: 'A', etat: 'en_cours' }], [], 1_000)
  expect(debut[0]).toMatchObject({ depuis: 1_000 })
  const encore = mesurerLesTemps([{ id: 'a', titre: 'A renommée', etat: 'en_cours' }], debut, 5_000)
  expect(encore[0]).toMatchObject({ depuis: 1_000 })
  const finie = mesurerLesTemps([{ id: 'a', titre: 'A', etat: 'faite' }], encore, 61_000)
  expect(finie[0]).toMatchObject({ passeMs: 60_000 })
  expect(finie[0]?.depuis).toBeUndefined()
  const reprise = mesurerLesTemps([{ id: 'a', titre: 'A', etat: 'en_cours' }], finie, 100_000)
  expect(reprise[0]).toMatchObject({ depuis: 100_000, passeMs: 60_000 })
  // Ce que la session donnerait elle-même n'est pas pris : seul le mod mesure.
  const imposee = mesurerLesTemps([{ titre: 'B', etat: 'programmee', passeMs: 999 }], [], 0)
  expect(imposee[0]?.passeMs).toBeUndefined()
})

test('la jauge hebdomadaire : départ, relevés, remise à zéro', () => {
  const depart = noterJauge(undefined, 40, 1)
  expect(depart).toEqual({ debut: 40, valeur: 40, cumul: 0, t: 1 })
  const suite = noterJauge(depart, 46.5, 2)
  expect(suite).toEqual({ debut: 40, valeur: 46.5, cumul: 0, t: 2 })
  expect(noterJauge(suite, 50, 1)).toBe(suite)
  // Jeudi 16 h : la jauge repart de zéro, les 6,5 points déjà pris restent comptés.
  expect(noterJauge(suite, 2, 3)).toEqual({ debut: 0, valeur: 2, cumul: 6.5, t: 3 })
  expect(lireJaugeDuGardien('{"jauge": {"valeur": 42.4, "t": "2026-12-06T10:00:00+00:00"}}')).toEqual({
    valeur: 42.4,
    t: Date.parse('2026-12-06T10:00:00Z'),
  })
  for (const contenu of ['', '{}', '{"jauge": null}', '{"jauge": {"valeur": 140, "t": "2026-12-06T10:00:00Z"}}']) {
    expect(lireJaugeDuGardien(contenu)).toBeUndefined()
  }
})
