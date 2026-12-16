import type { WebDavCredentials } from '@nutstore/sso-js'
import { createAuthSession, DEFAULT_SSO_ENDPOINT, exchangeAuthToken, extractCallbackToken } from '@nutstore/sso-js'

export const ssoEndpoint = DEFAULT_SSO_ENDPOINT

type SaveCredentials = (credentials: WebDavCredentials, isCurrent: () => boolean) => Promise<boolean>
type PkceLoginResult = 'completed' | 'failed' | 'ignored'

class RejectedAuthTokenError extends Error {}

let pendingLogin: ReturnType<typeof createAuthSession> | undefined
let callbackQueue = Promise.resolve()

const fetchExchange: typeof fetch = async (url, init) => {
  if (typeof url !== 'string' || typeof init?.body !== 'string')
    throw new TypeError('Invalid SSO exchange request')

  const options = {
    body: init.body,
    headers: init.headers,
    anon: true,
    followRedirects: false,
    noCache: true,
    logBodyLength: 0,
    debug: false,
    errorDelayMax: 0,
    responseType: 'json',
    successCodes: false as const,
  }
  const xhr = await Zotero.HTTP.request('POST', url, options)
  // Without a session identifier, an authorization rejection may be a stale callback.
  if (xhr.status === 400 || xhr.status === 401 || xhr.status === 403)
    throw new RejectedAuthTokenError()
  if (xhr.status < 200)
    throw new Error('SSO exchange did not return an HTTP response')

  const body = xhr.status >= 300 || xhr.response == null ? null : JSON.stringify(xhr.response)
  return new Response(body, { status: xhr.status })
}

export async function launchOAuthUrl() {
  // The SDK sends the challenge in the browser URL. Keep the verifier in memory.
  const login = createAuthSession({ app: 'zotero', endpoint: ssoEndpoint })
  pendingLogin = login
  try {
    const { url } = await login
    if (pendingLogin === login)
      Zotero.launchURL(url)
  }
  catch (error) {
    if (pendingLogin === login)
      pendingLogin = undefined
    ztoolkit.log('[Nutstore SSO] could not open login URL', error)
  }
}

export async function completePkceLogin(uri: string, saveCredentials: SaveCredentials): Promise<PkceLoginResult> {
  const token = extractCallbackToken(uri)
  const login = pendingLogin
  if (!token || !login)
    return 'ignored'

  const result = callbackQueue.then(() => exchangeCallback(login, token, saveCredentials))
  callbackQueue = result.then(() => undefined, () => undefined)
  return result
}

async function exchangeCallback(login: NonNullable<typeof pendingLogin>, token: string, saveCredentials: SaveCredentials): Promise<PkceLoginResult> {
  const isCurrent = () => pendingLogin === login
  if (!isCurrent())
    return 'ignored'

  let exchangeAccepted = false
  try {
    const { verifier } = await login
    if (!isCurrent())
      return 'ignored'

    const credentials = await exchangeAuthToken({ token, verifier, endpoint: ssoEndpoint, fetcher: fetchExchange })
    exchangeAccepted = true
    return isCurrent() && await saveCredentials(credentials, isCurrent) ? 'completed' : 'ignored'
  }
  catch (error) {
    if (!isCurrent() || error instanceof RejectedAuthTokenError)
      return 'ignored'

    ztoolkit.log('[Nutstore SSO] could not complete login')
    return 'failed'
  }
  finally {
    // An older callback can fail against the current verifier. Keep it for the matching callback.
    if (exchangeAccepted && isCurrent())
      pendingLogin = undefined
  }
}

export function cancelPkceLogin() {
  pendingLogin = undefined
}
