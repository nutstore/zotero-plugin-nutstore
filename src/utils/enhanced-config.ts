import type { WebdavSettings } from './zotero-webdav'

function nonEmpty(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

export async function getEnhancedConfig(): Promise<WebdavSettings | undefined> {
  if (!Zotero.isWin)
    return

  try {
    const home = ztoolkit.getGlobal('FileUtils').getDir('Home', []).path
    const path = PathUtils.join(home, 'AppData', 'Roaming', 'Nutstore', 'Zotero', 'appsettings.json')
    const data = await IOUtils.readJSON(path) as {
      WebDavServer?: { Scheme?: unknown, Url?: unknown, Credentials?: { Username?: unknown, Password?: unknown } }
    }
    const { Scheme: scheme, Url, Credentials } = data?.WebDavServer ?? {}
    if (typeof Url !== 'string')
      return
    // Match Zotero's onStorageSettingsChange URL cleanup before accepting the target.
    const url = Url.trim().replace(/(^https?:\/\/|^:?\/\/|\/zotero\/?$|\/$)/g, '')
    const { Username: username, Password: password } = Credentials ?? {}
    if ((scheme === 'http' || scheme === 'https') && nonEmpty(url) && nonEmpty(username) && nonEmpty(password))
      return { scheme, url, username, password }
  }
  catch {
    // The desktop client may be absent or still updating the file.
  }
}
