import { readSsoCredentials, saveSsoCredentials } from './sso-credentials'
import { completePkceLogin, ssoEndpoint } from './sso-pkce'

export { clearSsoCredentials as clearSavedCredentials } from './sso-credentials'
export { cancelPkceLogin, launchOAuthUrl } from './sso-pkce'

export function completeOAuth(uri: string) {
  return completePkceLogin(uri, ({ username, access_token }, isCurrent) => {
    return saveSsoCredentials(ssoEndpoint, { username, password: access_token }, isCurrent)
  })
}

export function findSavedCredentials() {
  return readSsoCredentials(ssoEndpoint)
}
