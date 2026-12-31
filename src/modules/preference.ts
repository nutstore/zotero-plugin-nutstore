import { config } from '../../package.json'
import { getEnhancedConfig } from '../utils/enhanced-config'
import { getString } from '../utils/locale'
import { getPrefWin } from '../utils/prefs'
import { forgetCachedCredentials } from '../utils/sso'
import { isSyncStorageEnabled } from '../utils/ztoolkit'
import { getSsoConfig, login, logout } from './nutstore-sso'
import { registerNutstoreSSOProtocol } from './protocol'
import { confirmAndSave } from './webdav'

let enhanced = false
let activeSetup: { readingFor?: Window } | undefined
let viewRevision = 0

export async function initPreferences() {
  enhanced = Boolean(await getEnhancedConfig())
  if (!enhanced)
    registerNutstoreSSOProtocol(configureNutstoreWebdav)

  Zotero.PreferencePanes.register({
    pluginID: addon.data.config.addonID,
    src: `${rootURI}content/preferences.xhtml`,
    label: getString('prefs-title'),
    image: `chrome://${config.addonRef}/content/icons/favicon.png`,
  })
}

function element(win: Window, id: string) {
  return win.document.getElementById(`${config.addonRef}-${id}`)!
}

function readSettings() {
  return enhanced ? getEnhancedConfig() : getSsoConfig()
}

function setHidden(win: Window, id: string, hidden: boolean) {
  const node = element(win, id)
  if (hidden)
    node.setAttribute('hidden', 'true')
  else
    node.removeAttribute('hidden')
}

function renderAccount(win: Window, username?: string) {
  const signedOut = !enhanced && !username
  setHidden(win, 'sign-in', !signedOut)
  setHidden(win, 'setup', signedOut)
  setHidden(win, 'account', !username)
  element(win, 'username').textContent = username ?? ''
  setHidden(win, 'sso-logout', enhanced)
  setHidden(win, 'client-unavailable', !enhanced || !!username)
  setHidden(win, 'client-tip', !enhanced || !username)
  setHidden(win, 'success', true)
  updateButtons(!!username)
}

function updateButtons(available?: boolean) {
  const prefs = addon.data.prefs
  if (!prefs || prefs.window.closed)
    return
  if (available !== undefined)
    prefs.canConfigure = available

  for (const id of ['configure', 'sso-login', 'sso-logout']) {
    const button = element(prefs.window, id)
    if (activeSetup || (id === 'configure' && !prefs.canConfigure))
      button.setAttribute('disabled', 'true')
    else
      button.removeAttribute('disabled')
  }
}

function showCard(win: Window, enabled: boolean) {
  setHidden(win, 'disabled-storage-warning-groupbox', enabled)
  setHidden(win, 'sync-card', !enabled)
}

export function onPrefsLoad(window: Window, pane: Element) {
  addon.data.prefs = { window, canConfigure: false }

  async function refresh() {
    // The active click already reads and renders the account for this pane.
    if (activeSetup?.readingFor === window)
      return
    const id = ++viewRevision
    const enabled = Boolean(await isSyncStorageEnabled())
    const settings = enabled ? await readSettings() : undefined
    if (id !== viewRevision || window.closed || window !== getPrefWin())
      return
    showCard(window, enabled)
    renderAccount(window, settings?.username)
  }

  if (!enhanced) {
    element(window, 'sso-login').addEventListener('command', () => login(window))
    element(window, 'sso-logout').addEventListener('command', () => {
      if (logout(window)) {
        viewRevision++
        renderAccount(window)
      }
    })
  }
  element(window, 'configure').addEventListener('command', configureNutstoreWebdav)
  pane.addEventListener('showing', refresh)
  pane.addEventListener('unload', () => {
    pane.removeEventListener('showing', refresh)
    if (getPrefWin() === window) {
      viewRevision++
      addon.data.prefs = undefined
      forgetCachedCredentials()
    }
  }, { once: true })
}

async function configureNutstoreWebdav() {
  if (activeSetup)
    return

  const id = ++viewRevision
  const prefs = addon.data.prefs?.window.closed ? undefined : addon.data.prefs
  const win = prefs?.window ?? Zotero.getMainWindow()
  const isCurrentView = () => id === viewRevision && !win.closed

  activeSetup = { readingFor: win }
  updateButtons()
  try {
    const settings = await readSettings()
    if (!isCurrentView())
      return
    if (win === getPrefWin())
      renderAccount(win, settings?.username)
    if (!settings)
      return

    activeSetup.readingFor = undefined
    const canSave = () => !win.closed && (!prefs || (prefs === addon.data.prefs && prefs.canConfigure))
    const saved = await confirmAndSave(win, settings, canSave)
    if (!saved || !isCurrentView() || win !== getPrefWin())
      return

    // Confirmation also re-enables attachment sync if it was disabled during login.
    showCard(win, true)
    setHidden(win, 'success', false)
    win.setTimeout(() => {
      if (isCurrentView())
        setHidden(win, 'success', true)
    }, 3000)
  }
  finally {
    activeSetup = undefined
    updateButtons()
  }
}
