import type { WebdavSettings } from '../utils/zotero-webdav'
import { getString } from '../utils/locale'
import { writeWebdavSettings } from '../utils/zotero-webdav'

export async function confirmAndSave(win: Window, settings: WebdavSettings, isCurrent: () => boolean) {
  const choice = Zotero.Prompt.confirm({
    window: win,
    title: getString('configure-title'),
    text: getString('configure-message', { args: { username: settings.username } }),
    button0: getString('configure'),
    button1: getString('cancel'),
  })
  if (choice !== 0 || !isCurrent())
    return false

  try {
    await writeWebdavSettings(settings)
    return true
  }
  catch {
    Zotero.alert(win.closed ? Zotero.getMainWindow() : win, getString('prefs-title'), getString('configure-failed'))
    return false
  }
}
