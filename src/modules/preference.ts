import { config } from '../../package.json'
import { getEnhancedConfig } from '../utils/enhanced-config'
import { getString } from '../utils/locale'
import { getPrefWin } from '../utils/prefs'
import { forgetCachedCredentials } from '../utils/sso'
import { isSyncStorageEnabled } from '../utils/ztoolkit'
import { getMetering, isMeteringConfigurationBlocked, startMetering, stopMetering } from './metering'
import { getMockMeteringRequest, mountMockMeteringCard, updateMockMeteringCard } from './metering-mock'
import { updateMeteringReminder } from './metering-reminder'
import { renderUsage } from './metering-view'
import { getSsoConfig, login, logout } from './nutstore-sso'
import { registerNutstoreSSOProtocol } from './protocol'
import { confirmAndSave } from './webdav'

let enhanced = false
let activeSetup: { readingFor?: Window } | undefined
let viewRevision = 0
let authorizationRevision = 0

export async function initPreferences() {
  enhanced = Boolean(await getEnhancedConfig())
  if (!enhanced) {
    const options = __TEST_BUILD__ ? { responseOverride: getMockMeteringRequest, onProgress: updateMockControls } : undefined
    startMetering(onMeteringChange, false, options)
    registerNutstoreSSOProtocol(async () => {
      authorizationRevision++
      const reauthorizing = isMeteringConfigurationBlocked()
      startMetering(onMeteringChange, reauthorizing, options)
      if (reauthorizing) {
        refreshMetering()
        const win = getPrefWin()
        if (win && !win.closed)
          await refreshAccount(win)
      }
      else {
        await configureNutstoreWebdav()
      }
    })
  }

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

function refreshMetering() {
  const win = getPrefWin()
  if (!win || win.closed || enhanced)
    return
  const username = element(win, 'username').textContent
  const state = username ? getMetering(username) : undefined
  const data = state?.data
  const plan = data && (!state?.error || data.kind !== 'frozen') ? getString(data.plan) : ''
  setHidden(win, 'plan', !plan)
  setHidden(win, 'updated', !data)
  setHidden(win, 'metering', !state)
  element(win, 'plan').textContent = plan
  const time = data && new Date(data.updated).toLocaleString(Zotero.locale, { dateStyle: 'short', timeStyle: 'short' })
  element(win, 'updated').textContent = time ? getString('meter-updated', { args: { time } }) : ''
  renderUsage(element(win, 'metering'), state, () => {
    if (!activeSetup)
      void login(win)
  })
  updateButtons()
}

function onMeteringChange() {
  refreshMetering()
  checkMeteringReminder()
}

function checkMeteringReminder() {
  const state = getMetering()
  if (!state)
    return
  try {
    updateMeteringReminder(state, getMetering, () => !activeSetup, __TEST_BUILD__ ? updateMockControls : undefined)
  }
  catch {
    ztoolkit.log('[Nutstore] Could not show account reminder')
  }
}

function renderAccount(win: Window, username?: string) {
  const signedOut = !enhanced && !username
  setHidden(win, 'sign-in', !signedOut)
  setHidden(win, 'setup', signedOut)
  setHidden(win, 'account', !username)
  element(win, 'username').textContent = username ?? ''
  setHidden(win, 'account-label', !enhanced)
  refreshMetering()
  setHidden(win, 'sso-logout', enhanced)
  setHidden(win, 'client-unavailable', !enhanced || !!username)
  setHidden(win, 'client-tip', !enhanced || !username)
  setHidden(win, 'success', true)
  updateButtons(!!username)
}

function mockCardState(win: Window) {
  const username = element(win, 'username').textContent || undefined
  return { username, canUse: !activeSetup && !!username, wasMock: getMetering()?.simulated === true }
}

function updateMockControls() {
  const win = getPrefWin()
  if (win && !win.closed)
    updateMockMeteringCard(win.document, mockCardState(win))
}

function updateButtons(available?: boolean) {
  const prefs = addon.data.prefs
  if (!prefs || prefs.window.closed)
    return
  if (available !== undefined)
    prefs.canConfigure = available

  const reauthorize = element(prefs.window, 'metering').querySelector<HTMLButtonElement>('.nutstore-reauthorize')
  if (reauthorize)
    reauthorize.disabled = Boolean(activeSetup)

  for (const id of ['configure', 'sso-login', 'sso-logout']) {
    const button = element(prefs.window, id)
    if (activeSetup || (id === 'configure' && (!prefs.canConfigure || (!enhanced && isMeteringConfigurationBlocked()))))
      button.setAttribute('disabled', 'true')
    else
      button.removeAttribute('disabled')
  }
  if (__TEST_BUILD__)
    updateMockControls()
}

function showCard(win: Window, enabled: boolean, signedIn = false) {
  setHidden(win, 'disabled-storage-warning-groupbox', enabled)
  setHidden(win, 'sync-card', !enabled && !signedIn)
  setHidden(win, 'configure', !enabled)
}

async function refreshAccount(win: Window) {
  const id = ++viewRevision
  const enabled = Boolean(await isSyncStorageEnabled())
  const settings = enabled || !enhanced ? await readSettings() : undefined
  if (id !== viewRevision || win.closed || win !== getPrefWin())
    return
  showCard(win, enabled, !!settings?.username)
  renderAccount(win, settings?.username)
}

export function onPrefsLoad(window: Window, pane: Element) {
  addon.data.prefs = { window, canConfigure: false }

  function refresh() {
    // The active click already reads and renders the account for this pane.
    if (activeSetup?.readingFor === window)
      return
    void refreshAccount(window)
  }

  if (!enhanced) {
    if (__TEST_BUILD__)
      mountMockMeteringCard(pane, () => mockCardState(window))
    element(window, 'sso-login').addEventListener('command', () => login(window))
    element(window, 'sso-logout').addEventListener('command', () => {
      if (logout(window)) {
        stopMetering()
        authorizationRevision++
        viewRevision++
        renderAccount(window)
        refresh()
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
  if (activeSetup || (!enhanced && isMeteringConfigurationBlocked()))
    return

  const id = ++viewRevision
  const authorization = authorizationRevision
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
    if (!settings || (!enhanced && isMeteringConfigurationBlocked()))
      return

    activeSetup.readingFor = undefined
    const canSave = () => !win.closed
      && (enhanced || (authorization === authorizationRevision && !isMeteringConfigurationBlocked()))
      && (!prefs || (prefs === addon.data.prefs && prefs.canConfigure))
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
    checkMeteringReminder()
    if (__TEST_BUILD__)
      updateMockControls()
  }
}
