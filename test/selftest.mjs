// Logic self-test: runs the browser module against a fake Cordis context.
// This is not a visual check; the installed page is verified separately.
import fs from 'node:fs'
import vm from 'node:vm'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'

const source = fs.readFileSync(fileURLToPath(new URL('../client.js', import.meta.url)), 'utf8')
let definition
const timers = new Map()
let nextTimer = 1
function fakeSetTimeout(fn, ms) { const id = nextTimer++; timers.set(id, { fn, ms, interval: false }); return id }
function fakeClearTimeout(id) { timers.delete(id) }
function fakeSetInterval(fn, ms) { const id = nextTimer++; timers.set(id, { fn, ms, interval: true }); return id }
function fakeClearInterval(id) { timers.delete(id) }
function fakeAddListener() {}
function fakeRemoveListener() {}
const sandbox = {
  console,
  window: {
    __ModuleLoader__: { load(def) { definition = def; console.log('module id:', def.id) } },
    setTimeout: fakeSetTimeout, clearTimeout: fakeClearTimeout,
    setInterval: fakeSetInterval, clearInterval: fakeClearInterval,
    addEventListener: fakeAddListener, removeEventListener: fakeRemoveListener,
  },
  document: {
    hidden: true,
    addEventListener: fakeAddListener,
    removeEventListener: fakeRemoveListener,
  },
}
vm.createContext(sandbox)
new vm.Script(source, { filename: 'client.js' }).runInContext(sandbox)
assert.equal(definition.id, 'dsh-balance-token-meter')

const React = {
  Fragment: Symbol('Fragment'),
  createElement(type, props, ...children) { return { type, props: props ?? {}, children } },
}
const mod = definition.factory(name => { assert.equal(name, 'react'); return React })
assert.deepEqual([...mod.inject], ['slots', 'locale', 'sessions', 'remote', 'remote.account', 'remoteAccess'])

function createObs(initial) {
  let snapshot = initial
  const listeners = new Set()
  return {
    getSnapshot: () => snapshot,
    subscribe: fn => { listeners.add(fn); return () => listeners.delete(fn) },
    set(next) { snapshot = next; for (const fn of [...listeners]) fn() },
  }
}
const tokens = (input, output, cacheRead = 0, cacheWrite = 0) => ({
  uncachedInputTokens: input, outputTokens: output, cacheReadTokens: cacheRead, cacheWriteTokens: cacheWrite,
})
let list = {
  phase: 'ready', ids: ['s1'],
  byId: { s1: { id: 's1', retainedBy: { mainView: 1 }, projectionValues: {} } },
  projectionsBySession: { s1: { state: 'ready', error: null, values: { tokenUsage: tokens(100, 50, 20, 0) } } },
}
const sessionsList = createObs(list)
const localeObs = createObs({ active: 'zh' })
const dictionaries = {}
let balanceResponse = { ok: true, value: { status: 'ready', value: [{ currency: 'CNY', balance: '12.34' }], bonusWallets: [{ currency: 'CNY', balance: '0.50' }] } }
let balanceCalls = 0
let lastMeta
const accountListeners = new Map()
let registered
let accessCleanup

const ctx = {
  locale: {
    getSnapshot: () => localeObs.getSnapshot(),
    subscribe: fn => localeObs.subscribe(fn),
    register(ns, dicts) { dictionaries[ns] = dicts; return () => {} },
  },
  effect(fn) { const dispose = fn(); return () => { if (typeof dispose === 'function') dispose() } },
  sessions: { list: sessionsList },
  remote: { account: { getBalance: async meta => { balanceCalls++; lastMeta = meta; return balanceResponse } } },
  remoteAccess: { whenAccess(action, cb) { assert.equal(action, 'account/watch'); accessCleanup = cb(); return accessCleanup } },
  on(event, fn) {
    const list = accountListeners.get(event) ?? []
    list.push(fn); accountListeners.set(event, list)
    return () => { const i = list.indexOf(fn); if (i >= 0) list.splice(i, 1) }
  },
  get() { return undefined },
  slots: {
    inject(slot, cb) { assert.equal(slot, 'shell.bottom'); const dispose = cb(); return dispose },
    register(options, component) { registered = { options, component }; return () => {} },
  },
}

mod.apply(ctx)
assert.ok(registered, 'slot registered')
assert.equal(registered.options.name, 'shell.bottom')
assert.equal(registered.options.locale, 'balanceTokenMeter')
assert.ok(dictionaries.balanceTokenMeter.en && dictionaries.balanceTokenMeter.zh)
const injected = registered.options.inject()
assert.deepEqual(Object.keys(injected.hooks), ['balance', 'usage', 'locale'])

await new Promise(resolve => setImmediate(resolve))
assert.equal(balanceCalls, 1, 'initial balance fetch fires once')
assert.equal(JSON.stringify(lastMeta), JSON.stringify({ version: '0.0.0', locale: 'zh', timezoneOffsetSeconds: -new Date().getTimezoneOffset() * 60 }))
assert.equal(injected.hooks.balance.getSnapshot().status, 'ready')
assert.equal(injected.hooks.usage.getSnapshot().total, 170)
assert.equal(injected.hooks.usage.getSnapshot().ready, true)

function text(node) {
  if (node === null || node === undefined || node === false) return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(text).join('')
  return text(node.children)
}
function translate(locale, key, vars) {
  let value = dictionaries.balanceTokenMeter[locale][key]
  if (value === undefined) throw new Error('missing translation ' + locale + ' ' + key)
  if (vars) for (const [k, v] of Object.entries(vars)) value = value.replaceAll('{' + k + '}', String(v))
  return value
}
function render(locale = 'zh') {
  const snap = { balance: injected.hooks.balance.getSnapshot(), usage: injected.hooks.usage.getSnapshot(), locale: injected.hooks.locale.getSnapshot() }
  const props = {
    t: (key, vars) => translate(locale, key, vars),
    useBalance: sel => sel(snap.balance),
    useUsage: sel => sel(snap.usage),
    useLocale: sel => sel(snap.locale),
    refresh: injected.refresh,
  }
  return registered.component(props)
}
let tree = render()
let json = JSON.stringify(tree)
assert.ok(json.includes('"¥12.34"'), 'balance text rendered: ' + json.slice(0, 400))
assert.ok(json.includes('"170"'), 'token total rendered')
assert.ok(text(tree).includes('余额') && text(tree).includes('Token'))
assert.ok(text(tree).includes('本会话 Token'), 'token scope is visible')
assert.ok(text(tree).includes('更新于'), 'last update time is visible')
assert.ok(tree.children.length || tree.type === 'div')

// Locale switch changes the labels and number grouping.
localeObs.set({ active: 'en' }); injected.hooks.locale.set('en')
tree = render('en')
json = JSON.stringify(tree)
assert.ok(text(tree).includes('Balance'))
assert.ok(text(tree).includes('12.34'))

// A usage change schedules one debounced balance refresh.
const nonIntervalTimers = () => [...timers.values()].filter(timer => !timer.interval)
assert.equal(nonIntervalTimers().length, 0, 'no pending debounce before usage change')
assert.equal([...timers.values()].filter(timer => timer.interval).length, 1, 'one polling interval registered')
list = {
  ...list,
  projectionsBySession: { s1: { state: 'ready', error: null, values: { tokenUsage: tokens(1000, 250, 20, 0) } } },
}
sessionsList.set(list)
assert.equal(nonIntervalTimers().length, 1, 'usage change schedules a debounced refresh')
const scheduled = nonIntervalTimers()[0]
assert.equal(scheduled.interval, false)
assert.equal(scheduled.ms, 1200)
timers.clear()
scheduled.fn()
await new Promise(resolve => setImmediate(resolve))
await new Promise(resolve => setImmediate(resolve))
assert.equal(balanceCalls, 2, 'debounced refresh ran')
assert.equal(injected.hooks.usage.getSnapshot().total, 1270)
json = JSON.stringify(render('zh'))
assert.ok(json.includes('"1,270"'), 'token total uses grouping: ' + json.slice(0, 400))

// A transient failure keeps the last known number marked stale.
balanceResponse = { ok: true, value: { status: 'failed' } }
await injected.refresh()
await new Promise(resolve => setImmediate(resolve))
const stale = injected.hooks.balance.getSnapshot()
assert.equal(stale.status, 'ready')
assert.equal(stale.stale, true)
tree = render('zh')
json = JSON.stringify(tree)
assert.ok(json.includes('"¥12.34"'), 'last balance remains visible after failure')
assert.ok(json.includes('上次成功获取的余额'), 'stale hint present')
assert.ok(text(tree).includes('上次读数'), 'stale marker is visible beside the number')

// Recovery clears the stale state.
balanceResponse = { ok: true, value: { status: 'ready', value: [{ currency: 'CNY', balance: '9.99' }], bonusWallets: [] } }
await injected.refresh()
await new Promise(resolve => setImmediate(resolve))
assert.equal(injected.hooks.balance.getSnapshot().stale, false)
assert.ok(JSON.stringify(render('zh')).includes('"¥9.99"'))

// Sign-out clears the balance and its timestamp; token usage keeps working.
balanceResponse = { ok: true, value: null }
await injected.refresh()
await new Promise(resolve => setImmediate(resolve))
const signedOut = injected.hooks.balance.getSnapshot()
assert.equal(signedOut.status, 'signed-out')
assert.equal(signedOut.updatedAt, 0, 'sign-out is not an update time')
json = JSON.stringify(render('zh'))
assert.ok(json.includes('未登录'), 'signed-out state is visible')
assert.ok(!json.includes('点击刷新余额'), 'signed-out tooltip does not advertise a useless refresh')
assert.ok(!json.includes('更新于'), 'signed-out state has no update timestamp')

// A session with no usage is a real zero.
list = { ...list, byId: { s1: { id: 's1', retainedBy: {} } } }
sessionsList.set(list)
await new Promise(resolve => setImmediate(resolve))
let usageNow = injected.hooks.usage.getSnapshot()
assert.equal(usageNow.ready, true, 'no main session and ready list is still a known zero')
assert.equal(usageNow.total, 0)
json = JSON.stringify(render('zh'))
assert.ok(json.includes('"0"'))
console.log('selftest passed: initial fetch, formatting, debounce refresh, stale fallback, zero state')

// Stop the fake interval and clear scheduled work from apply.
if (typeof accessCleanup === 'function') accessCleanup()
timers.clear()
