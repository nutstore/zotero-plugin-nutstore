import type { SavedSsoCredentials } from '../utils/sso-credentials'
import { config } from '../../package.json'
import { getElementById, hideElement, setElementVisibility, showElement } from '../utils/dom'
import { clearStoragePasswordInputValue, getNutstoreWebdavUrl, hasNutstoreWebdavConfiguration, isNutstoreWebdav, reInitZoteroSync } from '../utils/nutstore'
import { getPref, getPrefWin, setPref } from '../utils/prefs'
import { cancelPkceLogin, clearSavedCredentials, findSavedCredentials } from '../utils/sso'
import { getWebdavPassword, prepareWebdavConfigurationChange, setWebdavPassword } from '../utils/zotero-compat'

export { registerNutstoreSSOProtocol, unregisterNutstoreSSOProtocol } from './protocol'

let ssoLoginFailed = false
let ssoLogoutInProgress = false

export function setNutstoreSSOLoginFailed(failed: boolean) {
  ssoLoginFailed = failed
  updateSSOLoginFailureVisibility()
}

function updateSSOLoginFailureVisibility() {
  const prefWin = getPrefWin()
  if (!prefWin)
    return

  const message = getElementById(`${config.addonRef}-sso-login-failed`, prefWin)
  if (message)
    setElementVisibility(message, ssoLoginFailed, prefWin)
}

export async function updateNutstoreSSOPerfs() {
  const prefWin = getPrefWin()
  if (!prefWin)
    return
  updateSSOLoginFailureVisibility()
  const credentials = await findSavedCredentials()
  if (credentials) {
    const usernameLabel = getElementById(`${config.addonRef}-sso-username`, prefWin)

    if (!usernameLabel)
      return

    usernameLabel.dataset.l10nArgs = JSON.stringify({ username: credentials.username })
    hideElement(`${config.addonRef}-sso-unauthorized-container`, prefWin)
    showElement(`${config.addonRef}-sso-authorized-container`, prefWin)

    updateForceButtonEnabled()
  }
  else {
    showElement(`${config.addonRef}-sso-unauthorized-container`, prefWin)
    hideElement(`${config.addonRef}-sso-authorized-container`, prefWin)

    updateForceButtonEnabled()
  }
}

async function updateForceButtonEnabled() {
  const isNSWebdav = isNutstoreWebdav()
  if (!isNSWebdav) {
    toggleForceFixNutstoreWebdavButton('enabled')
    return
  }

  const credentials = await findSavedCredentials()
  if (!credentials) {
    toggleForceFixNutstoreWebdavButton('enabled')
    return
  }

  const currentUsername = Zotero.Prefs.get('sync.storage.username')
  const currentPassword = await getWebdavPassword()

  if (currentUsername !== credentials.username || currentPassword !== credentials.password) {
    toggleForceFixNutstoreWebdavButton('enabled')
  }
  else {
    toggleForceFixNutstoreWebdavButton('disabled')
  }
}

function setForceFixButtonDisabled(prefWin: Window, disabled: boolean) {
  const forceButton = getElementById(`${config.addonRef}-force-fix-nutstore-webdav-button`, prefWin)
  forceButton?.setAttribute('disabled', String(disabled))
}

function toggleForceFixNutstoreWebdavButton(status: 'enabled' | 'disabled') {
  const prefWin = getPrefWin()
  if (!prefWin)
    return

  setForceFixButtonDisabled(prefWin, ssoLogoutInProgress || status === 'disabled')
  if (status === 'disabled') {
    hideElement(`${config.addonRef}-current-nutstore-webdav-error-container`, prefWin)
    showElement(`${config.addonRef}-current-nutstore-webdav-success-container`, prefWin)
  }
  else {
    hideElement(`${config.addonRef}-current-nutstore-webdav-success-container`, prefWin)
    showElement(`${config.addonRef}-current-nutstore-webdav-error-container`, prefWin)
  }
}

export async function logoutNutstoreSSO(): Promise<boolean> {
  if (ssoLogoutInProgress)
    return true

  ssoLogoutInProgress = true
  try {
    const prefWin = getPrefWin()
    if (prefWin)
      setForceFixButtonDisabled(prefWin, true)

    return await clearNutstoreSSOSession()
  }
  finally {
    ssoLogoutInProgress = false
    void updateForceButtonEnabled()
  }
}

async function clearNutstoreSSOSession(): Promise<boolean> {
  cancelPkceLogin()
  let credentials: SavedSsoCredentials | undefined
  try {
    credentials = await findSavedCredentials()
  }
  catch {
    ztoolkit.log('[Nutstore SSO] could not read saved credentials during logout')
  }
  finally {
    clearSavedCredentials()
  }

  try {
    if (!getPref('nutstore-webdav-force-set') || !hasNutstoreWebdavConfiguration())
      return true

    if (!credentials)
      return false

    await clearNutstoreWebdavPerfs(credentials)
    return true
  }
  catch {
    ztoolkit.log('[Nutstore SSO] could not clear WebDAV configuration')
    return false
  }
}

async function clearNutstoreWebdavPerfs({ username, password }: SavedSsoCredentials) {
  const matchesAccount = () => Zotero.Prefs.get('sync.storage.username') === username && hasNutstoreWebdavConfiguration()
  if (!matchesAccount())
    return

  const currentPassword = await getWebdavPassword()
  if (currentPassword !== password || !matchesAccount())
    return

  await setWebdavPassword('')
  const remainingPassword = await getWebdavPassword()
  if (!matchesAccount())
    return
  if (remainingPassword)
    throw new Error('WebDAV password is still saved after logout')

  prepareWebdavConfigurationChange()
  Zotero.Prefs.set('sync.storage.username', '')
  Zotero.Prefs.set('sync.storage.url', '')

  clearStoragePasswordInputValue()
}

export async function forceSetNutstoreWebdavPerfs() {
  if (ssoLogoutInProgress)
    return

  const credentials = await findSavedCredentials()
  if (!credentials)
    return

  prepareWebdavConfigurationChange()

  Zotero.Prefs.set('sync.storage.enabled', true)
  Zotero.Prefs.set('sync.storage.protocol', 'webdav')
  Zotero.Prefs.set('sync.storage.scheme', 'https')
  Zotero.Prefs.set('sync.storage.username', credentials.username)
  Zotero.Prefs.set('sync.storage.url', getNutstoreWebdavUrl())
  await setWebdavPassword(credentials.password)
  await reInitZoteroSync()

  setPref('nutstore-webdav-force-set', true)
  updateNutstoreSSOPerfs()
}
