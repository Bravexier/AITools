/**
 * La règle du retrait, la même des deux côtés : la page la suit sur le début de
 * l'état, le plugin sur la dernière activité. Chaque cas : l'état que donne
 * l'application, l'écart entre cette date et la demande, et si elle est retirée.
 *
 * @type {readonly (readonly ['needs_input' | 'failed' | 'working' | 'unread' | 'idle', number, boolean])[]}
 */
export const CAS = [
  ['unread', -1, true],
  ['unread', 0, true],
  ['unread', 1, false],
  ['idle', -1, true],
  ['idle', 1, false],
  ['needs_input', -1, true],
  ['needs_input', 1, false],
  ['failed', 0, true],
  ['failed', 1, false],
  // Elle travaille : rien ne la retire, même si sa date n'a pas encore bougé.
  ['working', -1, false],
  ['working', 0, false],
  ['working', 1, false],
]

/** Ce que la page propose de retirer, et que le PC accepte. */
export const IDENTIFIANTS = /** @type {const} */ ([
  ['local_0a1b2c3d-1111-4222-8333-444455556666', true],
  ['nuage_0a1b2c', true],
  ['cloud_8D5b-1', true],
  ['local_moi', false],
  ['local_0A1B2C3D-1111-4222-8333-444455556666', false],
  ['nuage_0a1b2', false],
  ['cloud_', false],
  ['cloud_a/b', false],
  ['cloud_ab ', false],
  ['app/etat', false],
])
