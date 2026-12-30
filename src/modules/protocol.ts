import type { ProtocolExtension } from '../utils/protocol'
import { getString } from '../utils/locale'
import { registerCustomProtocolPath, unregisterCustomProtocolPath } from '../utils/protocol'
import { completeOAuth } from '../utils/sso'
import { forceSetNutstoreWebdavPerfs, updateNutstoreSSOPerfs } from './nutstore-sso'

const SSO_CALLBACK_PATHS = [
  'nutstore-sync',
  'nutstore-sync/sso',
] as const

class SSOProtocol implements ProtocolExtension {
  noContent = true
  doAction(uri: nsIURI) {
    void onNutstoreSSOProtocolCall(uri.spec)
  }

  newChannel(uri: nsIURI) {
    this.doAction(uri)
  }
}

let registeredSSOProtocol: SSOProtocol | undefined
let registeredSSOCallbackPaths: string[] = []

export function registerNutstoreSSOProtocol() {
  if (registeredSSOProtocol)
    return

  const protocol = new SSOProtocol()
  registeredSSOCallbackPaths = SSO_CALLBACK_PATHS.filter(path =>
    registerCustomProtocolPath(path, protocol, { replace: true }),
  )

  if (registeredSSOCallbackPaths.length) {
    registeredSSOProtocol = protocol
  }
  else {
    ztoolkit.log('[Nutstore SSO] unable to register Nutstore protocol handlers')
  }
}

export function unregisterNutstoreSSOProtocol() {
  if (!registeredSSOProtocol)
    return

  for (const path of registeredSSOCallbackPaths)
    unregisterCustomProtocolPath(path, registeredSSOProtocol)

  registeredSSOCallbackPaths = []
  registeredSSOProtocol = undefined
}

async function onNutstoreSSOProtocolCall(uri: string) {
  if (await completeOAuth(uri)) {
    updateNutstoreSSOPerfs()

    const confirm = Zotero.Prompt.confirm({
      window: Zotero.getMainWindow(),
      title: getString('nutstore-webdav'),
      text: getString('auto-write-nutstore-webdav-text'),
      button0: getString('auto-write-nutstore-webdav-text-button0'),
      button1: getString('auto-write-nutstore-webdav-text-button1'),
    })

    if (confirm === 0) {
      forceSetNutstoreWebdavPerfs()
    }
    else {
      updateNutstoreSSOPerfs()
    }
  }
}
