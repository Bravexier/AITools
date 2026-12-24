// Un navigateur sans fenêtre, piloté par son protocole de débogage : aucune dépendance.
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as dodo } from 'node:timers/promises'

const WINDOWS = ['ProgramFiles', 'ProgramFiles(x86)'].flatMap(p => ['Microsoft/Edge/Application/msedge.exe', 'Google/Chrome/Application/chrome.exe'].map(n => join(process.env[p] ?? '', n)))
const AILLEURS = ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/microsoft-edge']
/** Edge ou Chrome à sa place habituelle, ou le programme que nomme la variable NAVIGATEUR. */
export const PROGRAMME = [process.env.NAVIGATEUR, ...WINDOWS, ...AILLEURS].find(c => c && existsSync(c))
export const PAGE = new URL('../../page/index.html', import.meta.url).href
const TELEPHONE = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36'

/** Parle à une cible du navigateur ; `erreurs` garde ce que la page a laissé échapper. */
async function relier(adresse) {
  const ws = new WebSocket(adresse), attentes = new Map(), erreurs = []; let dernier = 0
  await new Promise((ok, non) => { ws.onopen = ok; ws.onerror = () => non(new Error('Le navigateur ne répond pas')) })
  ws.onmessage = ({ data }) => {
    const { id, result, error, method, params } = JSON.parse(data)
    if (id) { const a = attentes.get(id); attentes.delete(id); return error ? a.non(new Error(error.message)) : a.ok(result) }
    if (method === 'Runtime.exceptionThrown') erreurs.push(params.exceptionDetails.exception?.description ?? params.exceptionDetails.text)
    if (method === 'Runtime.consoleAPICalled' && params.type === 'error') erreurs.push(params.args.map(a => a.value ?? a.description).join(' '))
  }
  return { erreurs, dire: (method, params = {}) => new Promise((ok, non) => { attentes.set(++dernier, { ok, non }); ws.send(JSON.stringify({ id: dernier, method, params })) }) }
}

/** `aPart` : une fenêtre sans onglets, celle d'un raccourci `--app=` ; elle ne tient qu'une page. */
export async function lancer({ aPart = false } = {}) {
  const profil = mkdtempSync(join(tmpdir(), 'suivi-essais-')), carnet = join(profil, 'DevToolsActivePort')
  // Sans extensions : dans un profil neuf, Chrome télécharge celles que d'autres logiciels déclarent sur l'ordinateur, et laisse 9 Mo dans Temp si on le ferme avant la fin.
  // Et ce qu'il écrirait encore dans Temp part avec le profil.
  const env = { ...process.env, TMP: profil, TEMP: profil }
  const programme = spawn(PROGRAMME, ['--headless=new', '--disable-extensions', '--remote-debugging-port=0', `--user-data-dir=${profil}`, '--no-first-run', '--no-default-browser-check', '--mute-audio', '--hide-scrollbars', '--ignore-gpu-blocklist', aPart ? '--app=data:text/html,essai' : 'about:blank'], { stdio: 'ignore', env }), fin = once(programme, 'exit')
  for (let i = 0; i < 300 && !existsSync(carnet); i++) await dodo(100)
  const port = readFileSync(carnet, 'utf8').split('\n')[0].trim(), http = (chemin, options) => fetch(`http://127.0.0.1:${port}/json/${chemin}`, options)

  /** Ouvre la page sur ses données inventées. `souvenirs` : ce que la page retrouve d'une visite précédente. `aides` : un script posé avant ceux de la page. */
  async function ouvrir({ demande = '?n=9', vue = '#plateau', largeur = 1280, hauteur = 720, tel = false, calme = false, souvenirs = {}, aides = '' } = {}) {
    const cible = aPart ? (await (await http('list')).json()).find(c => c.type === 'page') : await (await http('new?about:blank', { method: 'PUT' })).json(), { dire, erreurs } = await relier(cible.webSocketDebuggerUrl)
    await dire('Page.enable'); await dire('Runtime.enable')
    await dire('Emulation.setDeviceMetricsOverride', { width: largeur, height: hauteur, deviceScaleFactor: tel ? 2 : 1, mobile: tel })
    if (tel) { await dire('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 }); await dire('Emulation.setUserAgentOverride', { userAgent: TELEPHONE }) }
    await dire('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: calme ? 'reduce' : 'no-preference' }] })
    // Les souvenirs ne se posent qu'à l'ouverture : une page rechargée garde ce qu'elle a elle-même retenu.
    let { identifier } = await dire('Page.addScriptToEvaluateOnNewDocument', { source: `localStorage.clear(); Object.assign(localStorage, ${JSON.stringify(souvenirs)})` })
    const recharger = async () => { if (identifier) await dire('Page.removeScriptToEvaluateOnNewDocument', { identifier }); identifier = null; await dire('Page.reload') }
    await dire('Page.addScriptToEvaluateOnNewDocument', { source: aides })
    /** Exécute une fonction dans la page et rend son résultat. */
    const faire = async (f, ...a) => {
      const r = await dire('Runtime.evaluate', { expression: `(${f})(...${JSON.stringify(a)})`, awaitPromise: true, returnByValue: true, userGesture: true })
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text)
      return r.result.value
    }
    await dire('Page.navigate', { url: PAGE + demande + vue })
    return { faire, dire, erreurs, recharger, fermer: () => http('close/' + cible.id),
      /** L'image affichée, réduite à 64 × 36 points : assez pour dire si deux vues se ressemblent. */
      async photo() {
        const { data } = await dire('Page.captureScreenshot', { format: 'png' })
        return faire(async image => { const b = await createImageBitmap(await (await fetch('data:image/png;base64,' + image)).blob()), c = new OffscreenCanvas(64, 36).getContext('2d'); c.drawImage(b, 0, 0, 64, 36); return [...c.getImageData(0, 0, 64, 36).data].filter((_, i) => i % 4 < 3) }, data)
      } }
  }
  // Sur un ordinateur chargé, le navigateur est lent à naître, à mourir, puis à lâcher son dossier : on l'attend chaque fois.
  return { ouvrir, numero: programme.pid, async fermer() { programme.kill(); await fin; rmSync(profil, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }) } }
}
