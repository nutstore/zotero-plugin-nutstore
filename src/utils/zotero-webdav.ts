import { getPrefWin } from './prefs'
import { prepareWebdavConfigurationChange, setWebdavPassword } from './zotero-compat'

export interface WebdavSettings {
  scheme: string
  url: string
  username: string
  password: string
}

export class FileSyncResetError extends Error {}

class WebdavTargetChangedError extends Error {}

function checkTarget({ scheme, url, username }: WebdavSettings) {
  if (Zotero.Prefs.get('sync.storage.protocol') !== 'webdav'
    || Zotero.Prefs.get('sync.storage.scheme') !== scheme
    || Zotero.Prefs.get('sync.storage.url') !== url
    || Zotero.Prefs.get('sync.storage.username') !== username) {
    throw new WebdavTargetChangedError('WebDAV settings changed during setup')
  }
}

export async function writeWebdavSettings(settings: WebdavSettings) {
  const { url, scheme, username, password } = settings
  const targetChanged = Zotero.Prefs.get('sync.storage.protocol') !== 'webdav'
    || Zotero.Prefs.get('sync.storage.url') !== url

  prepareWebdavConfigurationChange()
  Zotero.Prefs.set('sync.storage.enabled', true)
  Zotero.Prefs.set('sync.storage.protocol', 'webdav')
  Zotero.Prefs.set('sync.storage.scheme', scheme)
  Zotero.Prefs.set('sync.storage.username', username)
  Zotero.Prefs.set('sync.storage.url', url)

  if (targetChanged) {
    try {
      await Zotero.Sync.Storage.Local.resetAllSyncStates(Zotero.Libraries.userLibraryID)
    }
    catch (cause) {
      throw new FileSyncResetError('Failed to reset file sync history', { cause })
    }

    // Zotero's password setter uses the account selected when it is called.
    checkTarget(settings)
  }

  await setWebdavPassword(password)
  checkTarget(settings)

  try {
    await refreshSyncPane(settings)
  }
  catch (error) {
    if (error instanceof WebdavTargetChangedError)
      throw error
    ztoolkit.log('[Nutstore] Settings saved, but the Zotero sync pane could not refresh')
  }
}

// Use the password just saved. The native password field isn't bound to a preference.
async function refreshSyncPane(settings: WebdavSettings) {
  const win = getPrefWin()
  const sync = win?.Zotero_Preferences?.Sync
  if (!win || win.closed || !sync)
    return

  if (Number.parseInt(Zotero.version, 10) >= 10) {
    await sync.updateStorageSettingsUI?.()
    checkTarget(settings)
    const passwordInput = win.document.getElementById('storage-password') as HTMLInputElement | null
    if (passwordInput)
      passwordInput.value = settings.password
    sync.storeLastStorageSettings?.()
    return
  }

  await sync.init?.()
  checkTarget(settings)
}
