import { clearSsoCredentials, readSsoCredentials, saveSsoCredentials } from './sso-credentials'
import { cancelPkceLogin, completePkceLogin, ssoEndpoint } from './sso-pkce'

export { launchOAuthUrl } from './sso-pkce'

export function completeOAuth(uri: string) {
  return completePkceLogin(uri, ({ username, access_token }, isCurrent) => {
    return saveSsoCredentials(ssoEndpoint, { username, password: access_token }, isCurrent)
  })
}

export function findSavedCredentials() {
  return readSsoCredentials(ssoEndpoint)
}

export function clearSavedCredentials() {
  cancelPkceLogin()
  return clearSsoCredentials(ssoEndpoint)
}
