import { config } from '../../package.json'
import { getString } from '../utils/locale'
import { canRefreshMetering, refreshMetering } from './metering'

const cardID = 'nutstore-metering-test-card'
const refreshID = 'nutstore-metering-test-refresh'
const reminderTimeID = 'nutstore-metering-test-reminder-time'
const resetReminderID = 'nutstore-metering-test-reset-reminder'

interface MockCardState {
  username?: string
  canUse: boolean
  wasMock: boolean
}

type MockResponse = { fields: Record<string, string | number> } | { status: number, retryAfter?: string }

function mockScenarios() {
  const gib = 1024 ** 3
  const day = 24 * 60 * 60 * 1000
  const free = {
    account_state: 'free',
    used_up_rate: gib / 4,
    free_up_rate: 3 * gib / 4,
    used_down_rate: gib / 2,
    free_down_rate: 5 * gib / 2,
    rate_reset_left_ms: 7 * day,
  }
  const paid = {
    account_state: 'standard_pro_edition',
    storage_quota: 100 * gib,
    used_storage: 40 * gib,
    expire_time: 30 * day,
  }
  return {
    'normal': { fields: free },
    'upload-full': { fields: { ...free, used_up_rate: gib, free_up_rate: 0 } },
    'download-full': { fields: { ...free, used_down_rate: 3 * gib, free_down_rate: 0 } },
    'both-full': { fields: { ...free, used_up_rate: gib, free_up_rate: 0, used_down_rate: 3 * gib, free_down_rate: 0 } },
    'storage-full': { fields: { ...paid, used_storage: paid.storage_quota } },
    'over-quota': { fields: { ...paid, used_storage: 110 * gib } },
    'zero-quota': { fields: { ...paid, used_storage: 0, storage_quota: 0 } },
    'expired': { fields: { ...paid, expire_time: 0 } },
    'team-full': { fields: { ...paid, account_state: 'advanced_team_edition', storage_quota: 50 * gib, used_storage: 50 * gib } },
    'team-expired': { fields: { ...paid, account_state: 'advanced_team_edition', expire_time: 0 } },
    'frozen': { fields: { account_state: 'frozen', expire_time: 0 } },
    'unauthorized': { status: 401 },
    'retry-after': { status: 503, retryAfter: '723' },
    'busy': { status: 503 },
    'unavailable': { status: 500 },
    'offline': { status: 0 },
  } satisfies Record<string, MockResponse>
}

type Scenario = keyof ReturnType<typeof mockScenarios>
const labels = {
  'normal': 'meter-test-normal',
  'upload-full': 'meter-upload-full',
  'download-full': 'meter-download-full',
  'both-full': 'meter-both-full',
  'storage-full': 'meter-full',
  'over-quota': 'meter-test-over-quota',
  'zero-quota': 'meter-zero-quota',
  'expired': 'meter-expired',
  'team-full': 'meter-test-team-full',
  'team-expired': 'meter-test-team-expired',
  'frozen': 'meter-frozen',
  'unauthorized': 'meter-test-unauthorized',
  'retry-after': 'meter-test-retry-after',
  'busy': 'meter-test-busy',
  'unavailable': 'meter-test-unavailable',
  'offline': 'meter-test-offline',
} as const satisfies Record<Scenario, Parameters<typeof getString>[0]>

function readMockMeteringPref(key: 'enabled' | 'scenario' | 'reminders') {
  return Zotero.Prefs.get(`${config.prefsPrefix}.metering-test.${key}`, true)
}

function writeMockMeteringPref(key: 'enabled' | 'scenario' | 'reminders', value: string | boolean) {
  Zotero.Prefs.set(`${config.prefsPrefix}.metering-test.${key}`, value, true)
}

function selectedScenario(): Scenario {
  const saved = readMockMeteringPref('scenario')
  return typeof saved === 'string' && Object.prototype.hasOwnProperty.call(labels, saved)
    ? saved as Scenario
    : 'normal'
}

function getMockMeteringResponse(namespace: string) {
  const response: MockResponse = mockScenarios()[selectedScenario()]
  if ('status' in response) {
    return {
      status: response.status,
      responseXML: null,
      getResponseHeader: (name: string) => name.toLowerCase() === 'retry-after' ? response.retryAfter ?? null : null,
    }
  }

  const fields = Object.entries(response.fields).map(([key, value]) => `<s:${key}>${value}</s:${key}>`).join('')
  const xml = `<s:user xmlns:s="${namespace}">${fields}</s:user>`
  const parser = new DOMParser()
  return { status: 200, responseXML: parser.parseFromString(xml, 'application/xml'), getResponseHeader: () => null }
}

export function readMockReminderLog() {
  return readMockMeteringPref('reminders')
}

export function writeMockReminderLog(json: string) {
  writeMockMeteringPref('reminders', json)
}

export function getMockMeteringRequest(namespace: string) {
  if (readMockMeteringPref('enabled') === true)
    return () => getMockMeteringResponse(namespace)
}

function mockReminderTimes() {
  const stored = readMockReminderLog()
  try {
    const parsed = JSON.parse(typeof stored === 'string' ? stored : '{}') as Record<string, unknown>
    return new Map(Object.entries(parsed))
  }
  catch {
    return new Map<string, unknown>()
  }
}

function canRefreshMockMetering({ canUse, wasMock }: MockCardState) {
  return canUse && canRefreshMetering() && (wasMock || readMockMeteringPref('enabled') === true)
}

export function mountMockMeteringCard(pane: Element, getState: () => MockCardState) {
  const doc = pane.ownerDocument!
  doc.getElementById(cardID)?.remove()
  function element<K extends keyof HTMLElementTagNameMap>(tag: K) {
    return doc.createElementNS('http://www.w3.org/1999/xhtml', tag) as HTMLElementTagNameMap[K]
  }

  const card = element('div')
  card.id = cardID
  card.className = 'nutstore-sync'
  card.style.marginBlockStart = '12px'
  const content = element('div')
  content.className = 'nutstore-content'
  const title = element('h3')
  title.textContent = getString('meter-test-title')
  const hint = element('p')
  hint.textContent = getString('meter-test-hint')
  const controls = element('div')
  controls.className = 'nutstore-meter-row'
  const toggleLabel = element('label')
  const toggle = element('input')
  toggle.type = 'checkbox'
  toggle.checked = readMockMeteringPref('enabled') === true
  toggleLabel.append(toggle, getString('meter-test-enable'))
  const select = element('select')
  select.setAttribute('aria-label', getString('meter-test-scenario'))
  for (const [key, label] of Object.entries(labels)) {
    const option = element('option')
    option.value = key
    option.textContent = getString(label)
    select.append(option)
  }
  select.value = selectedScenario()
  select.disabled = !toggle.checked
  const button = element('button')
  button.id = refreshID
  button.type = 'button'
  button.textContent = getString('meter-test-refresh')
  const reminderControls = element('div')
  reminderControls.className = 'nutstore-meter-row'
  const reminderTime = element('span')
  reminderTime.id = reminderTimeID
  reminderTime.setAttribute('role', 'status')
  const resetReminder = element('button')
  resetReminder.id = resetReminderID
  resetReminder.type = 'button'
  resetReminder.textContent = getString('meter-test-reset-reminder')

  toggle.addEventListener('change', () => {
    writeMockMeteringPref('enabled', toggle.checked)
    select.disabled = !toggle.checked
    updateMockMeteringCard(doc, getState())
  })
  select.addEventListener('change', () => writeMockMeteringPref('scenario', select.value))
  button.addEventListener('click', () => {
    if (canRefreshMockMetering(getState()))
      refreshMetering()
  })
  resetReminder.addEventListener('click', () => {
    const { username, canUse } = getState()
    if (!username || !canUse || !canRefreshMetering())
      return

    const times = mockReminderTimes()
    if (times.delete(username))
      writeMockReminderLog(JSON.stringify(Object.fromEntries(times)))
    updateMockMeteringCard(doc, getState())
  })
  controls.append(toggleLabel, select, button)
  reminderControls.append(reminderTime, resetReminder)
  content.append(title, hint, controls, reminderControls)
  card.append(content)
  pane.append(card)
  updateMockMeteringCard(doc, getState())
}

export function updateMockMeteringCard(doc: Document, state: MockCardState) {
  const button = doc.getElementById(refreshID) as HTMLButtonElement | null
  if (!button)
    return
  button.disabled = !canRefreshMockMetering(state)

  const recorded = state.username ? mockReminderTimes().get(state.username) : undefined
  const time = typeof recorded === 'number' && Number.isSafeInteger(recorded) && recorded >= 0 ? new Date(recorded) : undefined
  const formatted = time && !Number.isNaN(time.getTime())
    ? time.toLocaleString(Zotero.locale, { dateStyle: 'short', timeStyle: 'short' })
    : undefined
  const indicator = doc.getElementById(reminderTimeID)!
  indicator.textContent = formatted
    ? getString('meter-test-last-reminder', { args: { time: formatted } })
    : getString('meter-test-no-reminder')
  const reset = doc.getElementById(resetReminderID) as HTMLButtonElement
  reset.disabled = !formatted || !state.canUse || !canRefreshMetering()
}
