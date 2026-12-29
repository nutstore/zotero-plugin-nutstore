import { config } from '../../package.json'
import { getElementById, hideElement, showElement } from '../utils/dom'
import { clearStoragePasswordInputValue, getNutstoreWebdavUrl, isNutstoreWebdav, reInitZoteroSync } from '../utils/nutstore'
import { getPref, getPrefWin, setPref } from '../utils/prefs'
import { decryptToken } from '../utils/sso'
import { getWebdavPassword, prepareWebdavConfigurationChange, setWebdavPassword } from '../utils/zotero-compat'

export { registerNutstoreSSOProtocol, unregisterNutstoreSSOProtocol } from './protocol'

export async function updateNutstoreSSOPerfs() {
  const prefWin = getPrefWin()
  if (!prefWin)
    return
  const nutstoreToken = getPref('nutstore-sso-token')

  if (nutstoreToken) {
    const oauthInfo = await decryptToken(nutstoreToken)

    const usernameLabel = getElementById(`${config.addonRef}-sso-username`, prefWin)

    if (!oauthInfo || !usernameLabel)
      return

    usernameLabel.dataset.l10nArgs = JSON.stringify({ username: oauthInfo.username })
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

  const token = getPref('nutstore-sso-token')

  if (!token || typeof token !== 'string') {
    toggleForceFixNutstoreWebdavButton('enabled')
    return
  }

  const oauthInfo = await decryptToken(token)

  if (!oauthInfo) {
    toggleForceFixNutstoreWebdavButton('enabled')
    return
  }

  const currentUsername = Zotero.Prefs.get('sync.storage.username')
  const currentPassword = await getWebdavPassword()

  if (currentUsername !== oauthInfo.username || currentPassword !== oauthInfo.access_token) {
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
    return

  if (status === 'disabled') {
    forceButton.setAttribute('disabled', 'true')
    hideElement(`${config.addonRef}-current-nutstore-webdav-error-container`, prefWin)
    showElement(`${config.addonRef}-current-nutstore-webdav-success-container`, prefWin)
  }
  else {
    // Zotero 11 treats the presence of the XUL disabled attribute as true.
    forceButton.removeAttribute('disabled')
    hideElement(`${config.addonRef}-current-nutstore-webdav-success-container`, prefWin)
    showElement(`${config.addonRef}-current-nutstore-webdav-error-container`, prefWin)
  }
}

export async function clearNutstoreWebdavPerfs() {
  const nutstoreToken = getPref('nutstore-sso-token')
  const oauthInfo = await decryptToken(nutstoreToken)
  if (!oauthInfo)
    return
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
  const nutstoreToken = getPref('nutstore-sso-token')
  if (!nutstoreToken)
    return
  const oauthInfo = await decryptToken(nutstoreToken)
  if (!oauthInfo)
    return

  prepareWebdavConfigurationChange()

  Zotero.Prefs.set('sync.storage.enabled', true)
  Zotero.Prefs.set('sync.storage.protocol', 'webdav')
  Zotero.Prefs.set('sync.storage.scheme', 'https')
  Zotero.Prefs.set('sync.storage.username', oauthInfo.username)
  Zotero.Prefs.set('sync.storage.url', getNutstoreWebdavUrl())
  await setWebdavPassword(oauthInfo.access_token)
  await reInitZoteroSync()

  setPref('nutstore-webdav-force-set', true)
  updateNutstoreSSOPerfs()
}
