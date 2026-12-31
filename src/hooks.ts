import { stopMetering } from './modules/metering'
import { initPreferences, onPrefsLoad } from './modules/preference'
import { unregisterNutstoreSSOProtocol } from './modules/protocol'
import { initLocale } from './utils/locale'
import { cancelPkceLogin } from './utils/sso-pkce'
import { createZToolkit } from './utils/ztoolkit'

async function onStartup() {
  await Promise.all([
    Zotero.initializationPromise,
    Zotero.unlockPromise,
    Zotero.uiReadyPromise,
  ])

  initLocale()

  await initPreferences()

  await Promise.all(
    Zotero.getMainWindows().map(win => onMainWindowLoad(win)),
  )

  // Mark initialized as true to confirm plugin loading status
  // outside of the plugin (e.g. scaffold testing process)
  addon.data.initialized = true
}

async function onMainWindowLoad(win: _ZoteroTypes.MainWindow): Promise<void> {
  // Create ztoolkit for every window
  addon.data.ztoolkit = createZToolkit()

  // @ts-ignore This is a moz feature
  win.MozXULElement.insertFTLIfNeeded(
    `${addon.data.config.addonRef}-mainWindow.ftl`,
  )
}

async function onMainWindowUnload(win: _ZoteroTypes.MainWindow): Promise<void> {
  ztoolkit.log('onMainWindowUnload', win)
  ztoolkit.unregisterAll()
}

function onShutdown(): void {
  stopMetering()
  cancelPkceLogin()
  unregisterNutstoreSSOProtocol()
  ztoolkit.unregisterAll()
  // Remove addon object
  addon.data.alive = false
  // @ts-expect-error - Plugin instance is not typed
  delete Zotero[addon.data.config.addonInstance]
}

export default {
  onStartup,
  onShutdown,
  onMainWindowLoad,
  onMainWindowUnload,
  onPrefsLoad,
}
