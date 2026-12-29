// node --test tests/lan.test.cjs
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const { setTimeout: delay } = require('node:timers/promises')
const { createRoom } = require('../server.cjs')

const client = fs.readFileSync(require.resolve('../lan.js'), 'utf8')
const model = {
  create: () => ({ trail: '' }),
  reduce(state, action) {
    if (action.type === 'ADD') return { trail: state.trail + action.value }
    if (action.type === 'THROW') throw Error('invalid')
    return state
  }
}

async function start(t, options = {}, reducer = model) {
  const { server, token } = createRoom(reducer, options)
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => { server.close(); server.closeAllConnections() })
  const base = 'http://127.0.0.1:' + server.address().port
  function request(path, { body, headers } = {}) {
    return fetch(base + path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json', ...headers },
      body
    })
  }
  return { token, base, request }
}

test('公开静态文件只允许应用及图片，房间接口限制口令、来源与请求格式', async t => {
  const { token, request } = await start(t)
  assert.match(token, /^[A-Za-z0-9_-]{24}$/)
  assert.equal((await request('/lan.js')).status, 200)
  for(const path of ['/vendor/peerjs.min.js','/vendor/jsQR.js','/vendor/qrcode.js','/link.js','/family.js','/qr.js','/pair.js','/direct.js','/quick.js','/binding.js','/icons.js?v=pair1']) {
    assert.equal((await request(path)).status,200,path)
  }
  for (const path of ['/server.cjs', '/docs/lan.md', '/assets/..%2Fserver.cjs', '/assets/code.js']) {
    assert.equal((await request(path)).status, 404)
  }
  for (const headers of [{ authorization: '' }, { authorization: 'Bearer wrong' }, { origin: 'https://example.org' }]) {
    assert.equal((await request('/api/room', { headers })).status, 403)
  }
  for (const body of ['{', 'null', '{}', '{"type":"THROW"}']) {
    assert.equal((await request('/api/room', { body })).status, 400)
  }
  assert.equal((await request('/api/room', { body: ' '.repeat(9000) })).status, 413)
  const first = await request('/api/room')
  assert.equal(first.headers.get('cache-control'), 'no-store')
  assert.deepEqual(await first.json(), { version: 0, state: { trail: '' } })
  assert.equal((await request('/api/room?since=0')).status, 204)
})

test('服务端统一处理 TICK，同一对象不增加版本', async t => {
  const { request } = await start(t, { tickMs: 25 })
  await delay(70)
  assert.equal((await request('/api/room?since=0')).status, 204)
  const clock = {
    create: () => ({ reminded: false }),
    reduce: (s, a) => !s.reminded && a.type === 'TICK' ? { reminded: true } : s
  }
  const clockRoom = await start(t, { tickMs: 25 }, clock)
  await delay(80)
  const res = await clockRoom.request('/api/room')
  assert.deepEqual(await res.json(), { version: 1, state: { reminded: true } })
})

function browser(base, hash, transport = fetch) {
  const ctx = {
    window: {}, location: { hash, protocol: 'http:' }, setTimeout, clearTimeout,
    AbortSignal, fetch: (path, opts) => transport(new URL(path, base), opts)
  }
  vm.runInNewContext(client, ctx)
  return ctx.window.AnbanLan
}

async function until(fn) {
  for (let i = 0; i < 100 && !fn(); i++) await delay(30)
  assert.ok(fn())
}

test('两个浏览器独立接入、按序发送、读取对端变更，错误口令下不发送', async t => {
  const { token, base } = await start(t)
  assert.equal(browser(base, ''), undefined)
  assert.equal(browser(base, '#help'), undefined)
  const roles = [token, token, '0'.repeat(24)].map(code => {
    const link = browser(base, '#room=' + code)
    const statuses = [], trail = []
    const stop = link.connect({
      onState: state => trail.push(state.trail),
      onStatus: status => statuses.push(status)
    })
    t.after(stop)
    return { link, statuses, trail }
  })
  const [parent, child, wrong] = roles
  await until(() => parent.trail.length && child.trail.length && wrong.statuses.includes('offline'))
  assert.deepEqual(parent.statuses, ['connecting', 'online'])
  assert.equal(await wrong.link.send({ type: 'ADD', value: 'x' }), false)
  const sent = await Promise.all(['1','2','3'].map(value => parent.link.send({ type: 'ADD', value })))
  assert.deepEqual(sent, [true, true, true])
  await until(() => child.trail.at(-1) === '123')
  assert.equal(await child.link.send({ type: 'ADD', value: '4' }), true)
  await until(() => parent.trail.at(-1) === '1234')
  assert.deepEqual(wrong.trail, [])
})

test('临时断线期间拒绝新操作，恢复后只同步已保存的状态', async t => {
  const { token, base, request } = await start(t)
  let disconnected = false
  let writes = 0
  const link = browser(base, '#room=' + token, (url, opts) => {
    if (opts.method === 'POST') writes++
    if (disconnected) throw Error('模拟断网')
    return fetch(url, opts)
  })
  let status
  let latest
  t.after(link.connect({
    onStatus: value => { status = value },
    onState: state => { latest = state.trail }
  }))
  await until(() => status === 'online')
  disconnected = true
  assert.equal(await link.send({ type: 'ADD', value: '1' }), false)
  assert.equal(status, 'offline')
  assert.equal(await link.send({ type: 'ADD', value: '2' }), false)
  await request('/api/room', { body: JSON.stringify({ type: 'ADD', value: '3' }) })
  disconnected = false
  await until(() => status === 'online' && latest === '3')
  assert.equal(writes, 1)
})
