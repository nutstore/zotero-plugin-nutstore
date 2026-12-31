import { clearPref, getPref, setPref } from './prefs'

export interface SavedSsoCredentials {
  username: string
  password: string
}

const savedCredentialsPref = 'nutstore-sso-token'
const encryptedCredentialsPrefix = 'pkce-v1:'

function getSecretDecoderRing() {
  const classes = Components.classes as typeof Components.classes & {
    '@mozilla.org/security/sdr;1': {
      getService: (id: typeof Components.interfaces.nsISecretDecoderRing) => nsISecretDecoderRing
    }
  }
  return classes['@mozilla.org/security/sdr;1'].getService(Components.interfaces.nsISecretDecoderRing)
}

export async function saveSsoCredentials(endpoint: string, { username, password }: SavedSsoCredentials, canSave: () => boolean) {
  const data = JSON.stringify({ endpoint, username, password })
  const [encrypted] = await getSecretDecoderRing().asyncEncryptStrings([data]) as string[]
  if (!encrypted)
    throw new Error('SSO credential encryption returned no data')

  if (!canSave())
    return false

  const saved = encryptedCredentialsPrefix + encrypted
  setPref(savedCredentialsPref, saved)
  if (getPref(savedCredentialsPref) !== saved)
    throw new Error('SSO credentials could not be saved')

  return true
}

export async function readSsoCredentials(endpoint: string): Promise<SavedSsoCredentials | undefined> {
  const saved = getPref(savedCredentialsPref)
  if (!saved?.startsWith(encryptedCredentialsPrefix))
    return

  try {
    const encrypted = saved.slice(encryptedCredentialsPrefix.length)
    const [data] = await getSecretDecoderRing().asyncDecryptStrings([encrypted]) as string[]
    const record = JSON.parse(data) as Partial<SavedSsoCredentials & { endpoint: string }> | null
    if (record?.endpoint === endpoint && typeof record.username === 'string' && record.username && typeof record.password === 'string' && record.password)
      return { username: record.username, password: record.password }
  }
  catch {
    ztoolkit.log('[Nutstore SSO] could not read saved credentials')
  }
}

export function clearSsoCredentials() {
  clearPref(savedCredentialsPref)
  if (getPref(savedCredentialsPref))
    throw new Error('SSO credentials are still saved after logout')
}
