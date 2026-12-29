/**
 * Compatibility helpers for Zotero's WebDAV storage controller.
 */

interface WebDavControllerLegacy {
  password: string
}

interface WebDavControllerModern {
  getPassword: () => Promise<string>
  setPassword: (password: string) => Promise<void>
}

/**
 * Read the WebDAV password using the async getter when available,
 * falling back to the legacy password property.
 */
export async function getWebdavPassword(): Promise<string> {
  const controller = Zotero.Sync.Runner.getStorageController('webdav')

  if ('getPassword' in controller && typeof controller.getPassword === 'function') {
    return await (controller as WebDavControllerModern).getPassword()
  }

  return (controller as WebDavControllerLegacy).password
}

/**
 * Write the WebDAV password using the async setter when available,
 * falling back to the legacy password property.
 */
export async function setWebdavPassword(password: string): Promise<void> {
  const controller = Zotero.Sync.Runner.getStorageController('webdav')

  if ('setPassword' in controller && typeof controller.setPassword === 'function') {
    await (controller as WebDavControllerModern).setPassword(password)
  }
  else {
    (controller as WebDavControllerLegacy).password = password
  }
}

/**
 * Discard a cached WebDAV controller before changing its settings.
 *
 * Zotero caches storage controllers. Zotero 10 resets this cache when the
 * WebDAV server settings change, so the next password write uses a controller
 * created from the new preferences. The optional calls preserve the existing
 * behavior on older Zotero versions where either method is unavailable.
 */
export function prepareWebdavConfigurationChange(): void {
  const runner = Zotero.Sync.Runner as typeof Zotero.Sync.Runner & {
    resetStorageController?: (mode: 'webdav') => void
  }
  const controller = runner.getStorageController('webdav')

  controller.clearCachedCredentials?.()
  Zotero.Prefs.set('sync.storage.verified', false)
  runner.resetStorageController?.('webdav')
}
