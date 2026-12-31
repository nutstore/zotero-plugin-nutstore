import type { SavedSsoCredentials } from './sso-credentials'
import { clearSsoCredentials, readSsoCredentials, saveSsoCredentials } from './sso-credentials'
import { cancelPkceLogin, completePkceLogin, ssoEndpoint } from './sso-pkce'

export { launchOAuthUrl } from './sso-pkce'

let current: SavedSsoCredentials | undefined
let cacheGeneration = 0
let logoutGeneration = 0

export function getSsoLogoutGeneration() {
  return logoutGeneration
}

export function completeOAuth(uri: string) {
  return completePkceLogin(uri, async ({ username, access_token }, isCurrent) => {
    const credentials = { username, password: access_token }
    if (!await saveSsoCredentials(ssoEndpoint, credentials, isCurrent) || !isCurrent())
      return false
    current = credentials
    return true
  })
}

export async function findSavedCredentials() {
  if (!current) {
    const generation = cacheGeneration
    const saved = await readSsoCredentials(ssoEndpoint)
    if (generation === cacheGeneration)
      current ??= saved
  }
  return current
}

export function forgetCachedCredentials() {
  cacheGeneration++
  current = undefined
}

export function clearSavedCredentials() {
  logoutGeneration++
  cancelPkceLogin()
  clearSsoCredentials()
  forgetCachedCredentials()
}
