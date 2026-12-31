import { getString } from '../utils/locale'
import { clearSavedCredentials, findSavedCredentials, launchOAuthUrl } from '../utils/sso'

let nextLoginAt = 0

export async function getSsoConfig() {
  const credentials = await findSavedCredentials()
  if (!credentials)
    return

  const url = addon.data.env === 'development' ? 'dav-demo.jianguoyun.com/dav' : 'dav.jianguoyun.com/dav'
  return { scheme: 'https', url, ...credentials }
}

export async function login(window: Window) {
  const now = Date.now()
  if (now < nextLoginAt)
    return

  nextLoginAt = now + 2000
  if (await launchOAuthUrl() === 'open-failed')
    Zotero.alert(window.closed ? Zotero.getMainWindow() : window, getString('prefs-title'), getString('sso-login-failed'))
}

export function logout(window: Window) {
  const choice = Zotero.Prompt.confirm({
    window,
    title: getString('sso-logout-title'),
    text: getString('sso-logout-confirm-message'),
    button0: getString('sso-logout'),
    button1: getString('cancel'),
  })
  if (choice !== 0)
    return

  try {
    clearSavedCredentials()
    return true
  }
  catch {
    Zotero.alert(window, getString('prefs-title'), getString('sso-logout-failed'))
  }
}
