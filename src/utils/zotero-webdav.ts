import { getPrefWin } from './prefs'
import { prepareWebdavConfigurationChange, setWebdavPassword } from './zotero-compat'

export interface WebdavSettings {
  scheme: string
  url: string
  username: string
  password: string
}

export class FileSyncResetError extends Error {}

// Match Zotero's onStorageSettingsChange URL cleanup.
function normalizeUrl(url: string) {
  return url.trim().replace(/(^https?:\/\/|^:?\/\/|\/zotero\/?$|\/$)/g, '')
}

export async function writeWebdavSettings(settings: WebdavSettings) {
  const url = normalizeUrl(settings.url)
  const targetChanged = Zotero.Prefs.get('sync.storage.protocol') !== 'webdav'
    || Zotero.Prefs.get('sync.storage.url') !== url

  Zotero.Prefs.set('sync.storage.enabled', true)
  Zotero.Prefs.set('sync.storage.protocol', 'webdav')
  Zotero.Prefs.set('sync.storage.scheme', settings.scheme)
  Zotero.Prefs.set('sync.storage.username', settings.username)
  Zotero.Prefs.set('sync.storage.url', url)

  if (targetChanged) {
    try {
      await Zotero.Sync.Storage.Local.resetAllSyncStates(Zotero.Libraries.userLibraryID)
    }
    catch (cause) {
      throw new FileSyncResetError('Failed to reset file sync history', { cause })
    }
  }

  prepareWebdavConfigurationChange()
  await setWebdavPassword(settings.password)

  try {
    await refreshSyncPane(settings.password)
  }
  catch {
    ztoolkit.log('[Nutstore] Settings saved, but the Zotero sync pane could not refresh')
  }
}

// Use the password just saved. The native password field isn't bound to a preference.
async function refreshSyncPane(password: string) {
  const win = getPrefWin()
  const sync = win?.Zotero_Preferences?.Sync
  if (!win || win.closed || !sync)
    return

  if (Number.parseInt(Zotero.version, 10) >= 10) {
    await sync.updateStorageSettingsUI?.()
    const passwordInput = win.document.getElementById('storage-password') as HTMLInputElement | null
    if (passwordInput)
      passwordInput.value = password
    sync.storeLastStorageSettings?.()
    return
  }

  await sync.init?.()
}
