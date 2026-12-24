import { expect, test } from 'claude-code/testing'

import type { EtatApplication } from '../types'
import { repereDe } from '../hooks/nuage'
import { lienDe } from '../hooks/ouverture'
import { ATELIER, bailDe, COFFRE, DEPART, PATIENCE, REGLE, avancer, conversation, demarrer, listeDuCompte, monde, rangee } from './monde'
import type { Monde } from './monde'

const VOISINE = 'local_00000000-0000-4000-8000-00000000000a'
const SECRETE = 'local_00000000-0000-4000-8000-00000000000b'
const ABSENTE = 'local_00000000-0000-4000-8000-00000000000c'
const LIEN = `claude://claude.ai/epitaxy/${VOISINE}`

type LeMonde = ReturnType<typeof monde>
const unPc = (plus: Monde = {}): Monde => ({
  plateforme: 'windows',
  env: { SystemRoot: 'D:\\Systeme' },
  autres: () => [conversation(VOISINE, { group: ATELIER }), conversation(SECRETE, { group: COFFRE })],
  ...plus,
})
/** Ce que la page écrit : elle sert, et un clic si `id` est donné. */
const cliquer = (un: LeMonde, le: number, plus: { id?: string; numero?: string; vue?: number } = {}) =>
  void un.base.set('app/ouvrir', { version: 1, data: { vue: plus.vue ?? le, ...(plus.id !== undefined && { id: plus.id, le, numero: plus.numero ?? 'n1' }) } })
const etatDe = (un: LeMonde) => un.doc('app/etat') as unknown as EtatApplication
const lectures = (un: LeMonde) => un.lectures.filter(une => une === 'app/ouvrir').length

test('un clic dans la page ouvre la conversation sur le PC, une fois et une seule', REGLE, async ($, on) => {
  const un = monde(on, unPc())
  await demarrer($)
  await avancer(un.temps, 10_000)
  expect(etatDe(un).ouvre).toBe(true)
  expect(etatDe(un).ouverte).toBeUndefined()
  expect(un.lances).toEqual([])
  cliquer(un, DEPART + 10_000)
  await avancer(un.temps, 5000)
  cliquer(un, DEPART + 15_000, { id: VOISINE })
  await avancer(un.temps, 1000)
  // Le chemin entier : un programme du même nom, posé dans le dossier de la session, ne passe pas devant.
  expect(un.lances).toEqual([['D:\\Systeme\\explorer.exe', LIEN]])
  // Une fenêtre à part reste visible : seul ce mot lui dit que la conversation s'est ouverte.
  expect(etatDe(un).ouverte).toBe('n1')
  await avancer(un.temps, 10_000)
  expect(un.lances.length).toBe(1)
  cliquer(un, DEPART + 26_000, { id: VOISINE, numero: 'n2' })
  await avancer(un.temps, 2000)
  expect(un.lances.length).toBe(2)
})

test('ne s’ouvre jamais : un vieux clic, une conversation cachée ou inconnue, un identifiant qui n’en est pas un', REGLE, async ($, on) => {
  const un = monde(on, unPc())
  await demarrer($)
  cliquer(un, DEPART - 20_000, { id: VOISINE, numero: 'vieux', vue: DEPART })
  await avancer(un.temps, 12_000)
  const faux = [SECRETE, ABSENTE, 'local_moi', `${VOISINE}/../x`, `${VOISINE} & calc.exe`, 'https://exemple.test/']
  for (const [rang, id] of faux.entries()) {
    cliquer(un, DEPART + 12_000 + rang * 2000, { id, numero: `faux${rang}` })
    await avancer(un.temps, 2000)
  }
  expect(un.lances).toEqual([])
  expect(etatDe(un).ouverte).toBeUndefined()
  expect(lectures(un)).toBeGreaterThan(faux.length)
})

test('Windows tarde à rendre la main : le clic suivant s’ouvre quand même', REGLE, async ($, on) => {
  const un = monde(on, unPc({ estLent: true }))
  await demarrer($)
  await avancer(un.temps, 10_000)
  for (const rang of [0, 1]) {
    cliquer(un, DEPART + 10_000 + rang * 6000, { id: VOISINE, numero: `n${rang}` })
    await avancer(un.temps, 6000)
  }
  expect(un.lances.length).toBe(2)
  expect(etatDe(un).ouverte).toBeUndefined()
})

test('cachée juste avant le clic : le mot envoyé à la page ne la remontre pas', REGLE, async ($, on) => {
  let estCachee = false
  const un = monde(on, unPc({ autres: () => [conversation(VOISINE, { group: ATELIER }), conversation(ABSENTE, { group: estCachee ? COFFRE : ATELIER })] }))
  await demarrer($)
  await avancer(un.temps, 10_000)
  expect(etatDe(un).sessions.some(une => une.id === ABSENTE)).toBe(true)
  cliquer(un, DEPART + 10_000)
  await avancer(un.temps, 5000)
  estCachee = true
  cliquer(un, DEPART + 15_000, { id: VOISINE })
  await avancer(un.temps, 1000)
  expect(etatDe(un).ouverte).toBe('n1')
  expect(etatDe(un).sessions.some(une => une.id === ABSENTE)).toBe(false)
})

test('un clic déjà pris par une autre session, ou avant un rechargement, ne rouvre rien', REGLE, async ($, on) => {
  const un = monde(on, unPc({ memoire: { clic: 'n1' } }))
  await demarrer($)
  await avancer(un.temps, 10_000)
  cliquer(un, DEPART + 10_000, { id: VOISINE })
  await avancer(un.temps, 6000)
  expect(un.lances).toEqual([])
})

test('lue chaque seconde pendant qu’on se sert de la page, toutes les cinq secondes sinon', REGLE, async ($, on) => {
  const un = monde(on, unPc())
  await demarrer($)
  await avancer(un.temps, 10_000)
  let avant = lectures(un)
  await avancer(un.temps, 20_000)
  expect(lectures(un) - avant).toBeLessThanOrEqual(5)
  cliquer(un, DEPART + 30_000)
  await avancer(un.temps, 5000)
  avant = lectures(un)
  await avancer(un.temps, 20_000)
  expect(lectures(un) - avant).toBeGreaterThanOrEqual(18)
  // Trois minutes sans un geste : la page est laissée de côté.
  await avancer(un.temps, 180_000)
  avant = lectures(un)
  await avancer(un.temps, 20_000)
  expect(lectures(un) - avant).toBeLessThanOrEqual(5)
})

test('la base refuse : elle n’est pas harcelée', REGLE, async ($, on) => {
  let estEnPanne = false
  const un = monde(on, unPc({ pendant: op => { if (estEnPanne && op === 'db_get') throw new Error('rate limited') } }))
  await demarrer($)
  await avancer(un.temps, 10_000)
  cliquer(un, DEPART + 10_000)
  await avancer(un.temps, 5000)
  estEnPanne = true
  const avant = un.appels.filter(une => une === 'db_get').length
  await avancer(un.temps, 30_000)
  expect(un.appels.filter(une => une === 'db_get').length - avant).toBeLessThanOrEqual(2)
  // Un clic fait pendant la panne est trop vieux quand elle se lève ; le suivant s'ouvre.
  estEnPanne = false
  await avancer(un.temps, 31_000)
  cliquer(un, DEPART + 76_000, { id: VOISINE })
  await avancer(un.temps, 2000)
  expect(un.lances).toEqual([['D:\\Systeme\\explorer.exe', LIEN]])
})

test('une session qui ne veille pas ne lit pas la page', REGLE, async ($, on) => {
  const un = monde(on, unPc({ memoire: { 'veille:bail': bailDe('local_b', DEPART + 60_000) } }))
  await demarrer($)
  cliquer(un, DEPART, { id: VOISINE })
  await avancer(un.temps, 10_000)
  expect(lectures(un)).toBe(0)
  expect(un.lances).toEqual([])
})

for (const plateforme of ['macos', 'linux', undefined]) {
  test(`ailleurs que sous Windows (${plateforme}) : la page ne le propose pas, rien ne s’ouvre`, REGLE, async ($, on) => {
    const un = monde(on, unPc({ plateforme: plateforme as string }))
    await demarrer($)
    await avancer(un.temps, 10_000)
    cliquer(un, DEPART + 10_000, { id: VOISINE })
    await avancer(un.temps, 6000)
    expect(etatDe(un).ouvre).toBeUndefined()
    // Le document se lit quand même : la page y demande aussi ses retraits.
    expect(lectures(un)).toBeGreaterThan(0)
    expect(un.lances).toEqual([])
  })
}

test('une session cloud s’ouvre par l’identifiant que le PC a retenu, jamais par celui que donne le clic', REGLE, async ($, on) => {
  const session = 'session_01AbCdEfGhJkMnPqRsTuVwXy'
  const repere = await repereDe(session)
  const un = monde(
    on,
    unPc({
      nuage: () => listeDuCompte([repere, 'bbbbbb', 'cccccc'].map(ref => rangee(ref, 'busy'))),
      memoire: { 'veille:journal': { lus: {}, vues: { [repere]: { session, le: 1 }, cccccc: { session: 'session_01AutreQueSonRepere', le: 1 } } } },
    }),
  )
  await demarrer($)
  await avancer(un.temps, 20_000)
  expect(etatDe(un).sessions.filter(une => une.id.startsWith('nuage_')).length).toBe(3)
  let maintenant = DEPART + 20_000
  const essayer = async (id: string) => {
    cliquer(un, maintenant, { id, numero: `n${maintenant}` })
    await avancer(un.temps, 6000)
    maintenant += 6000
  }
  // Jamais affichée ici, mal retenue, absente de la page, ou mal nommée.
  for (const id of ['nuage_bbbbbb', 'nuage_cccccc', 'nuage_dddddd', session, `nuage_${repere}/../x`, `nuage_${repere} & calc.exe`]) await essayer(id)
  expect(un.lances).toEqual([])
  await essayer(`nuage_${repere}`)
  expect(un.lances).toEqual([['D:\\Systeme\\explorer.exe', `claude://claude.ai/epitaxy/${session}`]])
  expect(etatDe(un).ouverte).toBe(`n${maintenant - 6000}`)
})

test('le lien d’une session cloud : un nom et un identifiant bien formés, et l’empreinte du second redonne le premier', async () => {
  const [bon, piege] = ['session_01AbCdEfGhJkMnPqRsTuVwXy', 'session_01AbCdEfGhJk&calc.exe']
  const [repere, repereDuPiege] = [await repereDe(bon), await repereDe(piege)]
  const journal = { lus: {}, vues: { [repere]: { session: bon, le: 1 }, [repereDuPiege]: { session: piege, le: 1 }, cccccc: { session: bon, le: 1 } } }
  expect(await lienDe(`nuage_${repere}`, journal)).toBe(`claude://claude.ai/epitaxy/${bon}`)
  for (const id of [`nuage_${repereDuPiege}`, 'nuage_cccccc', 'nuage_dddddd']) expect([id, await lienDe(id, journal)]).toEqual([id, undefined])
})

test('dans le cloud : rien à ouvrir', PATIENCE, async ($, on) => {
  const un = monde(on, unPc({ estCloud: true }))
  await demarrer($)
  cliquer(un, DEPART, { id: VOISINE })
  await avancer(un.temps, 12_000)
  expect(lectures(un)).toBe(0)
  expect(un.lances).toEqual([])
})
