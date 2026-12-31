import { readSsoCredentials } from '../utils/sso-credentials'
import { ssoEndpoint } from '../utils/sso-pkce'
import { davHost } from './nutstore-sso'

const timers = ChromeUtils.importESModule('resource://gre/modules/Timer.sys.mjs')
const namespace = 'http://ns.jianguoyun.com'
const refreshInterval = 2 * 60 * 60 * 1000
const retryInterval = 60 * 1000
const maxTimerDelay = 2 ** 31 - 1

const plans = {
  free: 'plan-free',
  basic_pro_edition: 'plan-basic',
  standard_pro_edition: 'plan-standard',
  advanced_pro_edition: 'plan-advanced',
  free_trial_team_edition: 'plan-team-trial',
  standard_team_edition: 'plan-team-standard',
  advanced_team_edition: 'plan-team-advanced',
  preminum_team_edition: 'plan-team-premium',
  frozen: 'plan-frozen',
} as const

export function parseMetering(doc: Document, updated = Date.now()) {
  const root = doc.documentElement
  if (root?.namespaceURI !== namespace || root.localName !== 'user')
    throw new Error('Invalid metering response')

  function field(name: string) {
    return doc.getElementsByTagNameNS(namespace, name)[0]?.textContent?.trim()
  }
  function amount(name: string) {
    const value = field(name)
    if (!value || !/^\d+$/.test(value))
      throw new Error('Invalid metering value')
    const parsed = BigInt(value)
    if (parsed > 9223372036854775807n)
      throw new Error('Invalid metering value')
    return parsed
  }
  function traffic(direction: 'up' | 'down') {
    const used = amount(`used_${direction}_rate`)
    const remaining = amount(`free_${direction}_rate`)
    return { used, total: used + remaining, full: remaining === 0n }
  }

  const state = field('account_state')
  if (!state || !Object.prototype.hasOwnProperty.call(plans, state))
    throw new Error('Unknown account state')
  const plan = plans[state as keyof typeof plans]
  if (state === 'frozen')
    return { updated, plan, kind: 'frozen' as const }
  if (state === 'free') {
    const reset = updated + Number(amount('rate_reset_left_ms'))
    return { updated, plan, kind: 'free' as const, up: traffic('up'), down: traffic('down'), reset }
  }

  const total = amount('storage_quota')
  const used = amount('used_storage')
  const remaining = amount('expire_time')
  return {
    updated,
    plan,
    kind: 'paid' as const,
    team: state.endsWith('_team_edition'),
    storage: { used, total, full: used >= total },
    expires: remaining === 0n ? null : updated + Number(remaining),
  }
}

export interface MeteringState {
  username: string
  data?: ReturnType<typeof parseMetering>
  error?: 'meter-unavailable' | 'meter-unauthorized' | 'meter-busy'
}

let state: MeteringState | undefined
let timer: number | undefined
let generation = 0
let cancel: (() => void) | undefined
let verifyingAuthorization = false

export function getMetering(username?: string) {
  return username === undefined || state?.username === username ? state : undefined
}

export function isMeteringConfigurationBlocked() {
  return verifyingAuthorization || state?.error === 'meter-unauthorized'
}

export function stopMetering() {
  generation++
  if (timer !== undefined)
    timers.clearTimeout(timer)
  timer = undefined
  cancel?.()
  cancel = undefined
  state = undefined
  verifyingAuthorization = false
}

export function startMetering(onChange: () => void, reauthorizing = false) {
  stopMetering()
  verifyingAuthorization = reauthorizing
  const session = generation

  function schedule(delay: number) {
    timer = timers.setTimeout(() => {
      if (session !== generation)
        return
      timer = undefined
      if (delay > maxTimerDelay)
        schedule(delay - maxTimerDelay)
      else
        run()
    }, Math.min(delay, maxTimerDelay))
  }

  async function update() {
    // Do not keep the decrypted token in the timer or the UI cache.
    const credentials = await readSsoCredentials(ssoEndpoint)
    if (session !== generation || !credentials)
      return
    const { username, password } = credentials
    const previous = getMetering(username)?.data
    if (!getMetering(username)) {
      state = { username }
      onChange()
    }
    let delay = refreshInterval
    const bytes = new TextEncoder().encode(`${username}:${password}`)
    const auth = btoa(String.fromCharCode(...bytes))
    const options = {
      headers: { Authorization: `Basic ${auth}` },
      anon: true,
      followRedirects: false,
      noCache: true,
      debug: false,
      timeout: 30000,
      errorDelayMax: 0,
      successCodes: false as const,
      requestObserver: (xhr: XMLHttpRequest) => xhr.overrideMimeType('application/xml'),
      cancellerReceiver: (abort: () => void) => {
        if (session === generation)
          cancel = abort
        else
          abort()
      },
    }
    let xhr: XMLHttpRequest | undefined
    try {
      xhr = await Zotero.HTTP.request('GET', `https://${davHost}/nsdav/getMetering`, options)
      if (session !== generation)
        return
      if (xhr.status === 401) {
        state = { username, error: 'meter-unauthorized' }
      }
      else if (xhr.status === 503) {
        const retryAfter = xhr.getResponseHeader('Retry-After')?.trim()
        const milliseconds = Number(retryAfter) * 1000
        delay = retryAfter && /^\d+$/.test(retryAfter) && Number.isSafeInteger(milliseconds)
          ? milliseconds
          : retryInterval
        state = { username, data: previous, error: 'meter-busy' }
      }
      else if (xhr.status === 200 && xhr.responseXML) {
        state = { username, data: parseMetering(xhr.responseXML) }
        verifyingAuthorization = false
      }
      else {
        if (xhr.status === 0)
          delay = retryInterval
        state = { username, data: previous, error: 'meter-unavailable' }
      }
    }
    catch {
      if (session !== generation)
        return
      if (!xhr)
        delay = retryInterval
      state = { username, data: previous, error: 'meter-unavailable' }
    }
    cancel = undefined
    if (state.error !== 'meter-unauthorized')
      schedule(delay)
    onChange()
  }

  function run() {
    void update().catch(() => ztoolkit.log('[Nutstore] Account information unavailable'))
  }
  run()
}
