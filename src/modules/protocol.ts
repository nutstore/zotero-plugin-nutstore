import type { ProtocolExtension } from '../utils/protocol'
import { getString } from '../utils/locale'
import { registerCustomProtocolPath, unregisterCustomProtocolPath } from '../utils/protocol'
import { completeOAuth, getSsoLogoutGeneration } from '../utils/sso'

let registeredSSOProtocol: ProtocolExtension | undefined

export function registerNutstoreSSOProtocol(onAuthorized: () => Promise<void>) {
  if (registeredSSOProtocol)
    return

  function handle(uri: nsIURI) {
    void onNutstoreSSOProtocolCall(uri.spec, onAuthorized)
  }

  const protocol = { noContent: true, doAction: handle, newChannel: handle }
  if (registerCustomProtocolPath('nutstore-sync', protocol)) {
    registeredSSOProtocol = protocol
  }
  else {
    ztoolkit.log('[Nutstore SSO] unable to register zotero://nutstore-sync protocol handler')
  }
}

export function unregisterNutstoreSSOProtocol() {
  if (!registeredSSOProtocol)
    return

  unregisterCustomProtocolPath('nutstore-sync', registeredSSOProtocol)
  registeredSSOProtocol = undefined
}

async function onNutstoreSSOProtocolCall(uri: string, onAuthorized: () => Promise<void>) {
  const logoutGeneration = getSsoLogoutGeneration()
  const result = await completeOAuth(uri)
  if (result === 'ignored' || logoutGeneration !== getSsoLogoutGeneration())
    return

  if (result !== 'completed') {
    Zotero.alert(Zotero.getMainWindow(), getString('prefs-title'), getString('sso-login-failed'))
    return
  }

  await onAuthorized()
}
