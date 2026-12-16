import { config } from '../../package.json'
import { getElementById, hideElement, setElementVisibility, showElement } from '../utils/dom'
import { clearStoragePasswordInputValue, getNutstoreWebdavUrl, isNutstoreWebdav, reInitZoteroSync } from '../utils/nutstore'
import { getPref, getPrefWin, setPref } from '../utils/prefs'
import { findSavedCredentials } from '../utils/sso'
import { getWebdavPassword, prepareWebdavConfigurationChange, setWebdavPassword } from '../utils/zotero-compat'

export { registerNutstoreSSOProtocol, unregisterNutstoreSSOProtocol } from './protocol'

let ssoLoginFailed = false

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

function toggleForceFixNutstoreWebdavButton(status: 'enabled' | 'disabled') {
  const prefWin = getPrefWin()
  if (!prefWin)
    return
  const forceButton = getElementById(`${config.addonRef}-force-fix-nutstore-webdav-button`, prefWin)
  if (!forceButton)
    return;
  (forceButton as HTMLButtonElement).setAttribute('disabled', status === 'disabled' ? 'true' : 'false')

  if (status === 'disabled') {
    hideElement(`${config.addonRef}-current-nutstore-webdav-error-container`, prefWin)
    showElement(`${config.addonRef}-current-nutstore-webdav-success-container`, prefWin)
  }
  else {
    hideElement(`${config.addonRef}-current-nutstore-webdav-success-container`, prefWin)
    showElement(`${config.addonRef}-current-nutstore-webdav-error-container`, prefWin)
  }
}

export async function clearNutstoreWebdavPerfs() {
  const forceSet = getPref('nutstore-webdav-force-set')
  if (!forceSet)
    return

  if (!isNutstoreWebdav())
    return

  prepareWebdavConfigurationChange()

  Zotero.Prefs.set('sync.storage.username', '')
  Zotero.Prefs.set('sync.storage.url', '')
  await setWebdavPassword('')

  clearStoragePasswordInputValue()
}

export async function forceSetNutstoreWebdavPerfs() {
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
