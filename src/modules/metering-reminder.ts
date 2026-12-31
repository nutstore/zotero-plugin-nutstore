import type { MeteringState } from './metering'
import { getString } from '../utils/locale'
import { getPref, setPref } from '../utils/prefs'
import { readMockReminderLog, writeMockReminderLog } from './metering-mock'
import { getAccountWarning } from './metering-warning'
import { davHost } from './nutstore-sso'

const { setTimeout } = ChromeUtils.importESModule('resource://gre/modules/Timer.sys.mjs')
const reminderInterval = 72 * 60 * 60 * 1000
const reminderPref = 'metering-reminders'
let promptOpen = false
let pendingPrompt: (() => void) | undefined
let handledState: MeteringState | undefined

function readReminderTimes(stored: unknown) {
  try {
    const saved = JSON.parse(typeof stored === 'string' && stored ? stored : '{}') as Record<string, unknown>
    return new Map(Object.entries(saved).filter((entry): entry is [string, number] =>
      typeof entry[1] === 'number' && Number.isSafeInteger(entry[1]) && entry[1] >= 0,
    ))
  }
  catch {
    return new Map<string, number>()
  }
}

function usesNutstoreWebdav(username: string) {
  const url = Zotero.Prefs.get('sync.storage.url')
  const host = typeof url === 'string' ? url.trim().split('/', 1)[0]?.toLowerCase() : undefined
  return Zotero.Prefs.get('sync.storage.protocol') === 'webdav'
    && Zotero.Prefs.get('sync.storage.scheme') === 'https'
    && (host === davHost || host === `${davHost}:443`)
    && Zotero.Prefs.get('sync.storage.username') === username
}

export function updateMeteringReminder(state: MeteringState, getCurrentState: () => MeteringState | undefined, canPrompt: () => boolean, onDismiss?: () => void) {
  const { data, error, username } = state
  if (!data || error || state === handledState || getCurrentState() !== state)
    return

  const readTimes = () => readReminderTimes(__TEST_BUILD__ && state.simulated ? readMockReminderLog() : getPref(reminderPref))
  const saveTimes = (times: Map<string, number>) => {
    const json = JSON.stringify(Object.fromEntries(times))
    if (__TEST_BUILD__ && state.simulated)
      writeMockReminderLog(json)
    else
      setPref(reminderPref, json)
  }
  const warning = getAccountWarning(data)
  if (!warning) {
    const times = readTimes()
    if (times.delete(username))
      saveTimes(times)
    return
  }

  if (promptOpen) {
    handledState = state
    return
  }
  if (!canPrompt())
    return

  const alreadyQueued = !!pendingPrompt
  pendingPrompt = () => {
    if (getCurrentState() !== state || !canPrompt())
      return

    if (promptOpen || !usesNutstoreWebdav(username)
      || !Zotero.Prefs.get('sync.storage.enabled') || !Zotero.Sync.Runner.enabled) {
      return
    }
    const win = Zotero.getMainWindow()
    if (!win || win.closed)
      return

    const now = Date.now()
    const times = readTimes()
    const lastReminder = times.get(username)
    if (lastReminder !== undefined && now - lastReminder < reminderInterval)
      return

    for (const [account, time] of times) {
      if (now - time >= reminderInterval)
        times.delete(account)
    }
    times.set(username, now)
    const { title, description, action } = warning
    const dismiss = getString('meter-reminder-dismiss')
    promptOpen = true
    try {
      saveTimes(times)
      handledState = state
      const choice = Zotero.Prompt.confirm({
        window: win,
        title,
        text: `${getString('meter-reminder-impact')}\n\n${description}`,
        button0: action?.label ?? dismiss,
        button1: action ? dismiss : undefined,
        defaultButton: action ? 1 : 0,
      })
      if (choice === 0 && action) {
        const current = getCurrentState()
        if (current?.username === username && current.data && !current.error) {
          const currentAction = getAccountWarning(current.data)?.action
          if (currentAction?.url === action.url && currentAction.label === action.label)
            Zotero.launchURL(currentAction.url)
        }
      }
    }
    finally {
      promptOpen = false
      onDismiss?.()
    }
  }

  if (!alreadyQueued) {
    setTimeout(() => {
      const show = pendingPrompt
      pendingPrompt = undefined
      try {
        show?.()
      }
      catch {
        ztoolkit.log('[Nutstore] Could not show account reminder')
      }
    }, 0)
  }
}
