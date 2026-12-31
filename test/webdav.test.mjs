// Run with node --test test/webdav.test.mjs. No Zotero profile is used.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
// eslint-disable-next-line test/no-import-node-test -- Standalone Node tests run outside the Zotero test harness.
import { it } from 'node:test'
import { setImmediate } from 'node:timers/promises'
import { runInNewContext } from 'node:vm'
import * as sdk from '@nutstore/sso-js'
import ts from 'typescript'

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8')

function loadModule(path, context, imports) {
  const source = ts.transpile(read(`../src/${path}.ts`), { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 })
  const exports = {}
  runInNewContext(source, { ...context, exports, require: id => imports[id] }, { filename: path })
  return exports
}

it('discarding the credential cache invalidates a pending decryption without logging out', async () => {
  const pending = Promise.withResolvers()
  let reads = 0
  const sso = loadModule('utils/sso', {}, {
    './sso-pkce': {},
    './sso-credentials': {
      readSsoCredentials: () => ++reads === 1 ? pending.promise : { username: 'fresh' },
    },
  })
  const generation = sso.getSsoLogoutGeneration()
  const first = sso.findSavedCredentials()
  sso.forgetCachedCredentials()
  pending.resolve({ username: 'stale' })
  assert.equal(await first, undefined)
  assert.equal(sso.getSsoLogoutGeneration(), generation)
  assert.equal((await sso.findSavedCredentials()).username, 'fresh')
  assert.equal(reads, 2)
})

it('reports rejected callbacks once per login and accepts the next valid callback', async () => {
  const alerts = []
  let protocol
  let completed = 0
  let status
  const context = {
    Response,
    ztoolkit: { log() {} },
    Zotero: {
      launchURL() {},
      getMainWindow() {},
      alert: (_, title, message) => alerts.push(message),
      HTTP: { request: async () => ({ status, response: { username: 'demo', userid: '1', access_token: 'test' } }) },
    },
  }
  const login = loadModule('utils/sso-pkce', context, {
    '@nutstore/sso-js': { ...sdk, createAuthSession: async () => ({ url: 'https://example.com', verifier: 'test' }) },
  })
  const handler = loadModule('modules/protocol', context, {
    '../utils/locale': { getString: key => key },
    '../utils/protocol': { registerCustomProtocolPath: (_, value) => (protocol = value) },
    '../utils/sso': {
      getSsoLogoutGeneration: () => 0,
      completeOAuth: uri => login.completePkceLogin(uri, async () => true),
    },
  })
  handler.registerNutstoreSSOProtocol(() => completed++)
  const callback = token => protocol.doAction({ spec: `zotero://nutstore-sync?token=${token}` })
  for (const code of [400, 401, 403, 500]) {
    await login.launchOAuthUrl()
    status = code
    callback('old')
    callback('old')
    await setImmediate()
    assert.deepEqual(alerts.splice(0), ['sso-login-failed'])
    status = 200
    callback('valid')
    callback('valid')
    await setImmediate()
    assert.deepEqual(alerts, [])
  }
  assert.equal(completed, 4)
})

function setup(client) {
  const writes = []
  const prompts = []
  const prefs = { 'sync.storage.enabled': true }
  const controller = {
    clearCachedCredentials() { writes.push('clear') },
    async setPassword(value) { writes.push(value) },
  }
  const config = JSON.parse(read('../package.json')).config
  const context = {
    addon: { data: { config, env: 'production' } },
    ChromeUtils: { importESModule: () => context.Zotero },
    TextEncoder,
    btoa,
    credentials: { username: 'sso@example.com', password: 'sso-password' },
    rootURI: '',
    ztoolkit: { getGlobal: () => ({ getDir: () => ({ path: 'home' }) }) },
    PathUtils: { join: () => 'appsettings.json' },
    IOUtils: { readJSON: async () => client },
    Zotero: {
      isWin: true,
      locale: 'en-US',
      setTimeout(fn, ms) {
        context.timer = { fn, ms }
        return 1
      },
      clearTimeout() { context.timer = undefined },
      HTTP: { request: async () => ({ status: 503, getResponseHeader: () => null }) },
      launchURL(url) { context.launchedURL = url },
      PreferencePanes: { register() {} },
      Prompt: {
        confirm({ text }) {
          prompts.push(text)
          return context.choice
        },
      },
      Prefs: {
        get: key => prefs[key],
        set(key, value) {
          writes.push(key)
          prefs[key] = value
        },
      },
      Libraries: { userLibraryID: 42 },
      Sync: {
        Runner: { getStorageController: () => controller },
        Storage: { Local: { async resetAllSyncStates(id) { writes.push(`reset:${id}`) } } },
      },
    },
    choice: 1,
  }

  // Load the actual pane, file reader and storage writer with isolated host APIs.
  const imports = {
    './protocol': { registerNutstoreSSOProtocol(fn) { context.authorized = fn } },
    '../utils/sso-pkce': { ssoEndpoint: 'test' },
    '../utils/sso-credentials': { readSsoCredentials: () => context.credentials },
    '../../package.json': { config },
    '../utils/locale': { getString: (key, options) => options?.args.username ?? key },
    '../utils/ztoolkit': { isSyncStorageEnabled: () => prefs['sync.storage.enabled'] },
    '../utils/sso': {
      findSavedCredentials: () => context.credentials,
      launchOAuthUrl() { context.loginAttempts = (context.loginAttempts ?? 0) + 1 },
      clearSavedCredentials() { context.credentials = undefined },
      forgetCachedCredentials() {},
    },
  }
  const load = path => loadModule(path, context, imports)
  imports['../utils/prefs'] = imports['./prefs'] = load('utils/prefs')
  imports['./zotero-compat'] = load('utils/zotero-compat')
  imports['../utils/zotero-webdav'] = load('utils/zotero-webdav')
  imports['../utils/enhanced-config'] = load('utils/enhanced-config')
  imports['./nutstore-sso'] = load('modules/nutstore-sso')
  imports['./metering'] = load('modules/metering')
  imports['./metering-view'] = load('modules/metering-view')
  imports['./webdav'] = load('modules/webdav')
  const ui = load('modules/preference')
  const nodes = {}
  const doc = {
    getElementById: id => nodes[id.slice(config.addonRef.length + 1)],
    createElementNS: (_, tag) => ({
      tag,
      style: {},
      children: [],
      append(node) { this.children.push(node) },
      replaceChildren() { this.children = [] },
      querySelector(selector) {
        for (const child of this.children) {
          const match = child.className === selector.slice(1) ? child : child.querySelector(selector)
          if (match)
            return match
        }
        return null
      },
      addEventListener(key, fn) { this[key] = fn },
    }),
  }
  for (const [, id] of read('../addon/content/preferences.xhtml').matchAll(/id="__addonRef__-([^"]+)"/g)) {
    nodes[id] = {
      ...doc.createElementNS(null, id),
      ownerDocument: doc,
      setAttribute(key, value) { this[key] = value },
      removeAttribute(key) { delete this[key] },
      addEventListener(key, fn) { this[key] = fn },
    }
  }
  const pane = new EventTarget()
  const win = {
    document: doc,
    setTimeout() {},
  }
  return {
    context,
    controller,
    writes,
    prompts,
    prefs,
    nodes,
    async open() {
      await ui.initPreferences()
      ui.onPrefsLoad(win, pane)
    },
    async show() {
      pane.dispatchEvent(new Event('showing'))
      await setImmediate()
    },
  }
}

for (const enhanced of [false, true]) {
  it(`${enhanced ? 'Client' : 'SSO'} writes only once after explicit confirmation`, async () => {
    const client = enhanced ? JSON.parse(read('./fixtures/enhanced/appsettings.json')) : null
    const { context, writes, prompts, prefs, nodes, open, show } = setup(client)
    await open()
    await show()
    await show()
    assert.equal(prompts.length, 0)
    await nodes.configure.command()
    assert.equal(prompts.length, 1)
    assert.deepEqual(writes, [])

    if (client) {
      client.WebDavServer.Url = '127.0.0.1:9090/dav'
      client.WebDavServer.Credentials = { Username: 'new@example.com', Password: 'new-password' }
    }
    context.choice = 0
    prefs['sync.storage.protocol'] = enhanced ? 'webdav' : 'zotero'
    prefs['sync.storage.url'] = enhanced ? '127.0.0.1:8080/dav' : 'dav.jianguoyun.com/dav'
    await Promise.all([nodes.configure.command(), nodes.configure.command()])
    assert.equal(prompts.length, 2)
    assert.equal(prompts[1], enhanced ? 'new@example.com' : 'sso@example.com')
    assert.equal(prefs['sync.storage.username'], prompts[1])
    assert.equal(prefs['sync.storage.url'], enhanced ? '127.0.0.1:9090/dav' : 'dav.jianguoyun.com/dav')
    assert.equal(writes.at(-1), enhanced ? 'new-password' : 'sso-password')
    assert.equal(writes.filter(key => key === 'clear').length, 1)
    assert.deepEqual(writes.filter(key => key.startsWith('reset:')), ['reset:42'])
    assert.equal(writes[writes.indexOf('sync.storage.url') + 1], 'reset:42')
    assert.equal(writes[0], 'clear')
    assert.equal(writes[1], 'sync.storage.verified')
    assert.equal(nodes.configure.disabled, undefined)
    writes.length = 0
    await nodes.configure.command()
    assert.ok(!writes.includes('reset:42'))
    assert.equal(writes.at(-1), enhanced ? 'new-password' : 'sso-password')
  })
}

it('resets file sync when the stored WebDAV path ends in /zotero and the new path does not', async () => {
  const client = JSON.parse(read('./fixtures/enhanced/appsettings.json'))
  const { context, prefs, writes, nodes, open, show } = setup(client)
  prefs['sync.storage.protocol'] = 'webdav'
  prefs['sync.storage.url'] = `${client.WebDavServer.Url}/zotero`
  await open()
  await show()
  context.choice = 0
  await nodes.configure.command()
  assert.equal(prefs['sync.storage.url'], client.WebDavServer.Url)
  assert.deepEqual(writes.filter(key => key.startsWith('reset:')), ['reset:42'])
})

it('updates credentials without resetting an equivalent WebDAV target', async () => {
  const client = JSON.parse(read('./fixtures/enhanced/appsettings.json'))
  const { context, prefs, writes, nodes, open, show } = setup(client)
  const { Url, Credentials } = client.WebDavServer
  prefs['sync.storage.protocol'] = 'webdav'
  prefs['sync.storage.url'] = Url
  client.WebDavServer.Url = ` http://${Url}/zotero/ `
  Credentials.Password = 'replacement'
  await open()
  await show()
  context.choice = 0
  await nodes.configure.command()
  assert.equal(prefs['sync.storage.url'], Url)
  assert.ok(!writes.includes('reset:42'))
  assert.equal(writes.at(-1), 'replacement')
})

it('clears cached credentials and verification even if the history reset fails', async () => {
  const { context, prefs, writes, nodes, open, show } = setup()
  prefs['sync.storage.verified'] = true
  const alerts = []
  context.Zotero.alert = (_, title, message) => alerts.push(message)
  context.Zotero.Sync.Storage.Local.resetAllSyncStates = async () => {
    throw new Error('reset failed')
  }
  await open()
  await show()
  context.choice = 0
  await nodes.configure.command()
  assert.deepEqual(alerts, ['file-sync-reset-failed'])
  assert.equal(prefs['sync.storage.verified'], false)
  assert.ok(writes.includes('clear'))
  assert.equal(prefs['sync.storage.url'], 'dav.jianguoyun.com/dav')
  assert.ok(!writes.includes('sso-password'))
  assert.equal(nodes.success.hidden, 'true')
  assert.equal(nodes.configure.disabled, undefined)
})

it('does not save a password if native settings change during the reset', async () => {
  const { context, prefs, writes, nodes, open, show } = setup()
  const alerts = []
  context.Zotero.alert = (_, title, message) => alerts.push(message)
  await open()
  await show()
  context.choice = 0
  for (const [field, value] of Object.entries({
    protocol: 'zotero',
    scheme: 'http',
    url: 'other.example.com',
    username: 'other',
  })) {
    prefs['sync.storage.protocol'] = 'zotero'
    const pending = Promise.withResolvers()
    context.Zotero.Sync.Storage.Local.resetAllSyncStates = () => pending.promise
    const saving = nodes.configure.command()
    await setImmediate()
    prefs[`sync.storage.${field}`] = value
    pending.resolve()
    await saving
    assert.deepEqual(alerts.splice(0), ['configure-failed'], field)
    assert.equal(prefs[`sync.storage.${field}`], value)
    assert.ok(!writes.includes('sso-password'))
    assert.equal(nodes.success.hidden, 'true')
  }
})

for (const stage of ['password save', 'pane refresh']) {
  it(`keeps the new account's password field intact when switching during ${stage}`, async () => {
    const { context, controller, prefs, nodes, open, show } = setup()
    const alerts = []
    const pending = Promise.withResolvers()
    context.Zotero.version = '10.0.11'
    context.Zotero.alert = (_, title, message) => alerts.push(message)
    await open()
    await show()
    const win = context.addon.data.prefs.window
    const field = { value: 'other-password' }
    const getElement = win.document.getElementById
    win.document.getElementById = id => id === 'storage-password' ? field : getElement(id)
    const sync = { updateStorageSettingsUI() {} }
    win.Zotero_Preferences = { Sync: sync }
    if (stage === 'password save')
      controller.setPassword = () => pending.promise
    else
      sync.updateStorageSettingsUI = () => pending.promise
    context.choice = 0
    const saving = nodes.configure.command()
    await setImmediate()
    prefs['sync.storage.username'] = 'other@example.com'
    pending.resolve()
    await saving
    assert.equal(field.value, 'other-password')
    assert.deepEqual(alerts, ['configure-failed'])
    assert.equal(nodes.success.hidden, 'true')
    assert.equal(nodes.configure.disabled, undefined)

    await nodes.configure.command()
    assert.equal(field.value, 'sso-password')
    assert.equal(nodes.success.hidden, undefined)
  })
}

it('blocks SSO account switching until setup finishes, including across pane refreshes', async () => {
  const { context, nodes, open, show } = setup()
  const pending = Promise.withResolvers()
  context.Zotero.Sync.Storage.Local.resetAllSyncStates = () => pending.promise
  await open()
  await show()
  context.choice = 0
  const saving = nodes.configure.command()
  await setImmediate()
  assert.equal(nodes['sso-logout'].disabled, 'true')
  assert.equal(nodes['sso-login'].disabled, 'true')
  context.Zotero.HTTP.request = async () => ({ status: 401 })
  context.timer.fn()
  await setImmediate()
  let reauthorize = nodes.metering.querySelector('.nutstore-reauthorize')
  assert.equal(reauthorize.disabled, true)
  reauthorize.click()
  assert.equal(context.loginAttempts, undefined)
  await show()
  assert.equal(nodes['sso-logout'].disabled, 'true')
  reauthorize = nodes.metering.querySelector('.nutstore-reauthorize')
  assert.equal(reauthorize.disabled, true)
  pending.resolve()
  await saving
  assert.equal(nodes['sso-logout'].disabled, undefined)
  assert.equal(nodes['sso-login'].disabled, undefined)
  assert.equal(reauthorize.disabled, false)
  reauthorize.click()
  assert.equal(context.loginAttempts, 1)
})

it('rejects desktop URLs that become empty before prompting or writing preferences', async () => {
  const client = JSON.parse(read('./fixtures/enhanced/appsettings.json'))
  const { context, nodes, open, show, prompts, writes } = setup(client)
  await open()
  context.choice = 0
  for (const url of ['http://', 'https://', '/', ' /zotero/ ']) {
    await show()
    client.WebDavServer.Url = url
    await nodes.configure.command()
    assert.equal(nodes['client-unavailable'].hidden, undefined, url)
    assert.equal(nodes.configure.disabled, 'true')
    client.WebDavServer.Url = '127.0.0.1:9090/dav'
  }
  assert.deepEqual(prompts, [])
  assert.deepEqual(writes, [])
})

it('invalid client settings cannot reuse old credentials and recover on showing', async () => {
  const client = JSON.parse(read('./fixtures/enhanced/appsettings.json'))
  const { open, show, nodes, writes, prompts } = setup(client)
  await open()
  await show()
  client.WebDavServer.Credentials.Password = ''
  await nodes.configure.command()
  assert.equal(nodes.username.textContent, '')
  assert.equal(nodes.configure.disabled, 'true')
  assert.equal(nodes['client-unavailable'].hidden, undefined)
  client.WebDavServer.Credentials.Password = 'replacement'
  await show()
  assert.equal(nodes.configure.disabled, undefined)
  assert.deepEqual(prompts, [])
  assert.deepEqual(writes, [])
})

it('ignores a stale showing result after a newer click finds no configuration', async () => {
  const client = JSON.parse(read('./fixtures/enhanced/appsettings.json'))
  const { open, show, nodes, context, prompts, writes } = setup(client)
  await open()
  await show()
  const pending = Promise.withResolvers()
  context.IOUtils.readJSON = () => pending.promise
  await show()
  context.IOUtils.readJSON = async () => null
  await nodes.configure.command()
  pending.resolve(client)
  await setImmediate()
  assert.equal(nodes.username.textContent, '')
  assert.equal(nodes.configure.disabled, 'true')
  assert.equal(nodes['client-unavailable'].hidden, undefined)
  assert.deepEqual(prompts, [])
  assert.deepEqual(writes, [])
})

it('showing the pane during a client read keeps the active configuration request', async () => {
  const client = JSON.parse(read('./fixtures/enhanced/appsettings.json'))
  const { open, show, nodes, context, prompts, writes } = setup(client)
  await open()
  await show()
  const pending = Promise.withResolvers()
  context.IOUtils.readJSON = () => pending.promise
  context.choice = 0
  const configuring = nodes.configure.command()
  await show()
  assert.equal(nodes.configure.disabled, 'true')
  pending.resolve(client)
  await configuring
  await setImmediate()
  assert.deepEqual(prompts, [client.WebDavServer.Credentials.Username])
  assert.equal(writes.filter(key => key === 'clear').length, 1)
  assert.equal(nodes.configure.disabled, undefined)
  assert.equal(nodes.success.hidden, undefined)
})

it('finishing a save respects the latest unavailable state', async () => {
  const client = JSON.parse(read('./fixtures/enhanced/appsettings.json'))
  const { open, show, nodes, context, controller } = setup(client)
  await open()
  await show()
  const pending = Promise.withResolvers()
  controller.setPassword = () => pending.promise
  context.choice = 0
  const saving = nodes.configure.command()
  await setImmediate()
  context.IOUtils.readJSON = async () => null
  await show()
  pending.resolve()
  await saving
  assert.equal(nodes['client-unavailable'].hidden, undefined)
  assert.equal(nodes.configure.disabled, 'true')
  assert.equal(nodes.success.hidden, 'true')
  context.IOUtils.readJSON = async () => client
  await show()
  assert.equal(nodes.configure.disabled, undefined)
})

function meteringResponse(fields) {
  const namespaceURI = 'http://ns.jianguoyun.com'
  return {
    status: 200,
    responseXML: {
      documentElement: { namespaceURI, localName: 'user' },
      getElementsByTagNameNS(ns, key) {
        return ns === namespaceURI && key in fields ? [{ textContent: String(fields[key]) }] : []
      },
    },
  }
}

const free = {
  account_state: 'free',
  used_up_rate: 1073741824,
  free_up_rate: 0,
  used_down_rate: 0,
  free_down_rate: 3221225472,
  rate_reset_left_ms: 604800000,
}

it('refreshes SSO usage on a timer even with storage disabled and never on pane showing', async () => {
  const { context, prefs, nodes, open, show, writes } = setup()
  prefs['sync.storage.enabled'] = false
  const calls = []
  const responses = [
    meteringResponse(free),
    { status: 503, getResponseHeader: header => header === 'Retry-After' ? '723' : null },
    { status: 503, getResponseHeader: () => null },
    { status: 503, getResponseHeader: () => 'invalid' },
    meteringResponse(free),
    { status: 500 },
  ]
  context.Zotero.HTTP.request = async (...args) => {
    calls.push(args)
    return responses.shift()
  }
  await open()
  await show()
  await show()
  assert.equal(calls.length, 1)
  const [method, url, options] = calls[0]
  assert.equal(method, 'GET')
  assert.equal(url, 'https://dav.jianguoyun.com/nsdav/getMetering')
  assert.equal(options.headers.Authorization, `Basic ${btoa('sso@example.com:sso-password')}`)
  assert.equal(options.followRedirects, false)
  assert.equal(context.timer.ms, 7200000)
  assert.equal(nodes['sync-card'].hidden, undefined)
  assert.equal(nodes.configure.hidden, 'true')
  assert.equal(nodes.plan.textContent, 'plan-free')
  assert.match(JSON.stringify(nodes.metering.children), /meter-upload-full/)
  assert.match(JSON.stringify(nodes.metering.children), /meter-upgrade/)
  context.timer.fn()
  await setImmediate()
  assert.equal(calls.length, 2)
  assert.equal(nodes.plan.textContent, 'plan-free')
  assert.match(JSON.stringify(nodes.metering.children), /meter-busy/)
  assert.match(JSON.stringify(nodes.metering.children), /meter-last-result/)
  assert.doesNotMatch(JSON.stringify(nodes.metering.children), /meter-upload-full|meter-upgrade/)
  assert.equal(context.timer.ms, 723000)
  context.timer.fn()
  await setImmediate()
  assert.equal(context.timer.ms, 60000)
  context.timer.fn()
  await setImmediate()
  assert.equal(context.timer.ms, 60000)
  context.timer.fn()
  await setImmediate()
  assert.equal(context.timer.ms, 7200000)
  assert.match(JSON.stringify(nodes.metering.children), /meter-upload-full/)
  context.timer.fn()
  await setImmediate()
  assert.equal(context.timer.ms, 7200000)
  assert.equal(calls.length, 6)
  assert.match(JSON.stringify(nodes.metering.children), /meter-unavailable/)
  context.choice = 0
  nodes['sso-logout'].command()
  await setImmediate()
  assert.equal(context.timer, undefined)
  assert.equal(nodes.metering.children.length, 0)
  assert.equal(nodes['sync-card'].hidden, 'true')
  assert.deepEqual(writes, [])
})

it('retries connection errors and timeouts every minute until a response arrives', async () => {
  const { context, nodes, open, show } = setup()
  const responses = [
    () => { throw new Error('Connection failed') },
    () => { throw new Error('Request timed out') },
    () => ({ status: 0 }),
    () => meteringResponse(free),
    () => meteringResponse({ ...free, free_up_rate: '' }),
  ]
  context.Zotero.HTTP.request = async () => responses.shift()()

  await open()
  await show()
  assert.match(JSON.stringify(nodes.metering.children), /meter-unavailable-initial/)
  for (let attempt = 0; attempt < 3; attempt++) {
    assert.equal(context.timer.ms, 60000)
    context.timer.fn()
    await setImmediate()
  }
  assert.equal(nodes.plan.textContent, 'plan-free')
  assert.equal(context.timer.ms, 7200000)
  context.timer.fn()
  await setImmediate()
  assert.match(JSON.stringify(nodes.metering.children), /meter-last-result/)
  assert.equal(context.timer.ms, 7200000)
  assert.equal(responses.length, 0)
})

it('ignores a late response from the previous login and stops polling on 401', async () => {
  const { context, nodes, open, show, prompts, writes } = setup()
  const pending = Promise.withResolvers()
  context.Zotero.HTTP.request = () => pending.promise
  await open()
  await show()
  assert.match(JSON.stringify(nodes.metering.children), /meter-loading/)
  context.credentials = { username: 'team@example.com', password: 'new' }
  context.Zotero.HTTP.request = async () => meteringResponse({
    account_state: 'preminum_team_edition',
    expire_time: 0,
    used_storage: 500,
    storage_quota: 400,
  })
  await context.authorized()
  pending.resolve(meteringResponse(free))
  await setImmediate()
  assert.equal(nodes.plan.textContent, 'plan-team-premium')
  const content = JSON.stringify(nodes.metering.children)
  assert.match(content, /meter-personal/)
  assert.match(content, /meter-personal-full-also/)
  assert.match(content, /meter-team-renew/)
  assert.doesNotMatch(content, /meter-purchase/)
  context.Zotero.HTTP.request = async () => ({ status: 401 })
  const timer = context.timer
  context.timer = undefined
  timer.fn()
  await setImmediate()
  assert.equal(context.timer, undefined)
  assert.match(JSON.stringify(nodes.metering.children), /meter-unauthorized/)
  assert.equal(nodes.plan.hidden, 'true')
  assert.equal(nodes.configure.disabled, 'true')
  const reauthorize = nodes.metering.children[0].children.find(node => node.tag === 'button')
  assert.equal(reauthorize.textContent, 'meter-reauthorize')
  reauthorize.click()
  assert.equal(context.loginAttempts, 1)
  assert.equal(context.timer, undefined)
  const renewed = Promise.withResolvers()
  let renewedRequests = 0
  context.credentials = { username: 'renewed@example.com', password: 'renewed-password' }
  context.Zotero.HTTP.request = () => {
    renewedRequests++
    return renewed.promise
  }
  await context.authorized()
  assert.equal(renewedRequests, 1)
  assert.equal(nodes.username.textContent, 'renewed@example.com')
  assert.equal(nodes.configure.disabled, 'true')
  assert.match(JSON.stringify(nodes.metering.children), /meter-loading/)
  renewed.resolve({ status: 503, getResponseHeader: () => '10' })
  await setImmediate()
  assert.equal(context.timer.ms, 10000)
  assert.equal(nodes.configure.disabled, 'true')
  assert.match(JSON.stringify(nodes.metering.children), /meter-busy/)
  context.Zotero.HTTP.request = async () => meteringResponse(free)
  context.timer.fn()
  await setImmediate()
  assert.equal(context.timer.ms, 7200000)
  assert.equal(nodes.configure.disabled, undefined)
  assert.equal(nodes.plan.textContent, 'plan-free')
  assert.equal(prompts.length, 1)
  assert.deepEqual(writes, [])
})

it('skips enhanced and signed-out sessions and starts on authorization', async () => {
  const client = JSON.parse(read('./fixtures/enhanced/appsettings.json'))
  for (const enhanced of [true, false]) {
    const { context, nodes, open, show } = setup(enhanced ? client : null)
    let calls = 0
    if (!enhanced)
      context.credentials = undefined
    context.Zotero.HTTP.request = async () => {
      calls++
      return meteringResponse({ account_state: 'frozen', expire_time: 0 })
    }
    await open()
    await show()
    assert.equal(calls, 0)
    assert.equal(context.timer, undefined)
    if (!enhanced) {
      context.credentials = { username: 'new@example.com', password: 'new' }
      await context.authorized()
      await setImmediate()
      assert.equal(calls, 1)
      assert.equal(nodes.plan.textContent, 'plan-frozen')
      assert.match(JSON.stringify(nodes.metering.children), /meter-frozen/)
      nodes.metering.children[0].children.find(node => node.tag === 'button').click()
      assert.equal(context.launchedURL, 'https://www.jianguoyun.com/')
    }
  }
})

it('uses relative milliseconds, handles over-quota accounts and rejects incomplete XML', () => {
  const { parseMetering } = loadModule('modules/metering', { ChromeUtils: { importESModule: () => ({}) } }, {})
  const parse = fields => parseMetering(meteringResponse(fields).responseXML, 123)
  assert.equal(parse(free).reset, 604800123)
  assert.equal(parse(free).down.full, false)
  const paid = parse({ account_state: 'standard_pro_edition', expire_time: 2592000000, storage_quota: 107374182400, used_storage: 109000000000 })
  assert.equal(paid.storage.full, true)
  assert.equal(paid.expires, 2592000123)
  assert.equal(paid.team, false)
  const zeroQuota = parse({ account_state: 'standard_pro_edition', expire_time: 1, storage_quota: 0, used_storage: '9223372036854775807' })
  assert.equal(zeroQuota.storage.full, true)
  assert.equal(zeroQuota.storage.used, 9223372036854775807n)
  assert.throws(() => parse({ ...free, free_up_rate: '' }))
  assert.throws(() => parse({ ...free, used_down_rate: -1 }))
  assert.throws(() => parse({ account_state: 'unknown' }))
})

it('uses the production DAV service for both SSO operations in development builds', async () => {
  const { context, prefs, nodes, open, show } = setup()
  context.addon.data.env = 'development'
  context.choice = 0
  const urls = []
  context.Zotero.HTTP.request = async (_, url) => {
    urls.push(url)
    return meteringResponse(free)
  }
  await open()
  await show()
  await nodes.configure.command()
  assert.deepEqual(urls, ['https://dav.jianguoyun.com/nsdav/getMetering'])
  assert.equal(prefs['sync.storage.url'], 'dav.jianguoyun.com/dav')
})
