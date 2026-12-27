'use strict'
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { create, reduce, day, time, when } = require('../model.js')

// Local wall time, like the calendar fields in the demo. No real timers or network.
const start = +new Date('2028-02-28T09:00:00')
const minute = 60_000
const tick = { type: 'TICK' }
const radar = { type: 'ALERT', kind: 'radar' }
const sos = { type: 'ALERT', kind: 'sos' }
const invite = {
  type: 'ADD', by: 'child', kind: 'family',
  text: '  一起去看花  ', date: day(start), time: '09:01'
}

function unchanged(state, ...actions) {
  for (const action of actions) {
    assert.equal(reduce(state, action, start), state, JSON.stringify(action))
  }
}

test('卫浴误报由本人取消，不再触发超时通知', () => {
  const s = reduce(create(start), radar, start)
  const { id } = s.alert
  assert.equal(s.alert.phase, 'check')
  unchanged(s, { type: 'TAKE', id }, { type: 'RESOLVE', id, by: 'child' }, { type: 'SAFE' })
  const safe = reduce(s, { type: 'RESOLVE', id, by: 'parent' }, start + 14_000)
  assert.equal(safe.alert, null)
  assert.match(safe.lastResult.result, /我没事/)
  assert.equal(reduce(safe, tick, start + 15_000), safe)
})

test('无人回应满 15 秒后转交家人，接手和确认安全是两步', () => {
  const s = reduce(create(start), radar, start)
  const { id } = s.alert
  assert.equal(reduce(s, tick, start + 14_999), s)
  const open = reduce(s, tick, start + 15_000)
  assert.equal(open.alert.phase, 'open')
  assert.equal(open.alert.id, id)
  assert.equal(reduce(open, tick, start + 15_001), open)
  unchanged(open, { type: 'RESOLVE', id, by: 'child' }, { type: 'TAKE', id: id + 1 })
  const taken = reduce(open, { type: 'TAKE', id }, start + 16_000)
  assert.equal(taken.alert.phase, 'taken')
  assert.equal(taken.alert.taken, start + 16_000)
  assert.equal(taken.lastResult, null)
  unchanged(taken, { type: 'TAKE', id }, { type: 'RESOLVE', id, by: 'other' })
  const done = reduce(taken, { type: 'RESOLVE', id, by: 'child' }, start + 17_000)
  assert.equal(done.alert, null)
  assert.match(done.lastResult.result, /女儿已确认安全/)
  const next = reduce(done, sos, start + 18_000)
  assert.notEqual(next.alert.id, id)
  assert.equal(next.lastResult, null)
  unchanged(next, { type: 'RESOLVE', id, by: 'parent' }, { type: 'TAKE', id })
})

test('本人主动求助立即升级，重复操作不覆盖原事件或修改位置', () => {
  const s = reduce(create(start), radar, start)
  const { id } = s.alert
  for (const action of [{ type: 'ESCALATE', id }, sos]) {
    const open = reduce(s, action, start + 2_000)
    assert.equal(open.alert.phase, 'open')
    assert.equal(open.alert.urgent, true)
    assert.equal(open.alert.id, id)
    unchanged(open, radar, sos, { type: 'ALERT', kind: 'pulse' },
      { type: 'ESCALATE', id }, { type: 'TRAVEL', out: true })
  }
})

test('连续按 SOS 只创建一条记录，已接手时不会退回等待状态', () => {
  const open = reduce(create(start), sos, start)
  assert.equal(open.alert.phase, 'open')
  assert.equal(open.alert.kind, 'sos')
  unchanged(open, sos)
  const taken = reduce(open, { type: 'TAKE', id: open.alert.id }, start + 1)
  assert.equal(taken.alert.phase, 'taken')
  unchanged(taken, sos)
})

test('手环外出求助保留事发地点，通话结束不会自动结案', () => {
  const out = reduce(create(start), { type: 'TRAVEL', out: true }, start)
  unchanged(out, radar)
  const watch = reduce(out, { type: 'ALERT', kind: 'watch' }, start)
  assert.equal(watch.alert.outside, true)
  assert.equal(watch.alert.phase, 'open')
  const taken = reduce(watch, { type: 'TAKE', id: watch.alert.id }, start)
  const ring = reduce(taken, { type: 'CALL', by: 'child' }, start)
  const talk = reduce(ring, { type: 'ANSWER', id: ring.call.id, by: 'parent' }, start)
  const hung = reduce(talk, { type: 'HANG', id: ring.call.id, by: 'child' }, start)
  assert.equal(hung.call, null)
  assert.deepEqual(hung.alert, taken.alert)
})

test('双向呼叫只可由对方接听，接通后不受响铃超时影响', () => {
  for (const [caller, receiver] of [['parent', 'child'], ['child', 'parent']]) {
    const s = reduce(create(start), { type: 'CALL', by: caller }, start)
    const { id } = s.call
    assert.equal(s.call.phase, 'ring')
    unchanged(s, { type: 'CALL', by: receiver }, { type: 'ANSWER', by: caller, id },
      { type: 'HANG', id }, { type: 'HANG', by: 'other', id },
      { type: 'ANSWER', by: receiver, id: id - 1 }, { type: 'HANG', by: receiver, id: id - 1 })
    const answer = { type: 'ANSWER', by: receiver, id }
    const talk = reduce(s, answer, start + 5_000)
    assert.equal(talk.call.phase, 'talk')
    assert.equal(talk.call.start, start + 5_000)
    unchanged(talk, answer, { type: 'HANG', by: 'other', id })
    const ongoing = reduce(talk, tick, start + 2 * minute)
    assert.deepEqual(ongoing.call, talk.call)
    const ended = reduce(ongoing, { type: 'HANG', by: receiver, id }, start + 2 * minute)
    assert.equal(ended.call, null)
    assert.equal(ended.log[0].text, '模拟通话已结束')
  }
})

test('取消、拒接、满一分钟无人接听分别记录，旧来电不能操作新通话', () => {
  const call = { type: 'CALL', by: 'parent' }
  const ring = reduce(create(start), call, start)
  const { id } = ring.call
  for (const [by, text] of [['parent', '已取消呼叫'], ['child', '暂不接听']]) {
    const end = reduce(ring, { type: 'HANG', by, id }, start + 1000)
    assert.equal(end.call, null)
    assert.equal(end.log[0].text, text)
  }
  assert.equal(reduce(ring, tick, start + minute - 1), ring)
  const missed = reduce(ring, tick, start + minute)
  assert.equal(missed.call, null)
  assert.match(missed.log[0].text, /无人接听/)
  const next = reduce(missed, call, start + minute + 1)
  unchanged(next, { type: 'ANSWER', by: 'child', id }, { type: 'HANG', by: 'parent', id })
})

test('子女发起邀请须先接受，婉拒或未回应都不会响铃', () => {
  const pending = reduce(create(start), invite, start)
  const r = pending.reminders[0]
  assert.equal(r.title, '一起去看花')
  assert.equal(r.status, 'pending')
  const plan = op => ({ type: 'PLAN', id: r.id, op })
  unchanged(pending, plan('done'), plan('later'))
  const due = when(r)
  assert.equal(due, start + minute)
  const waiting = reduce(pending, tick, due)
  assert.ok(!waiting.reminders[0].ringing)
  const declined = reduce(waiting, plan('decline'), due)
  assert.equal(declined.reminders[0].status, 'declined')
  unchanged(declined, plan('accept'), plan('done'))
  assert.ok(!reduce(declined, tick, due + minute).reminders[0].ringing)
  const accepted = reduce(waiting, plan('accept'), due)
  const ringing = reduce(accepted, tick, due + 1)
  assert.equal(ringing.reminders[0].ringing, true)
  assert.equal(reduce(ringing, tick, due + 2), ringing)
  const done = reduce(ringing, plan('done'), due + 3)
  assert.equal(done.reminders[0].status, 'done')
  assert.equal(done.reminders[0].ringing, false)
  unchanged(done, plan('done'), plan('later'))
  const removed = reduce(done, plan('remove'), due + 4)
  assert.ok(!removed.reminders.some(item => item.id === r.id))
  unchanged(removed, plan('accept'), plan('remove'))
})

test('父母自建日程按本地时钟响铃，延后十分钟可跨入闰日', () => {
  const s = reduce(create(start), { ...invite, by: 'parent', time: '23:55' }, start)
  const r = s.reminders[0]
  const due = when(r)
  assert.equal(r.status, 'accepted')
  assert.ok(!reduce(s, tick, due - 1).reminders[0].ringing)
  const ringing = reduce(s, tick, due)
  assert.equal(ringing.reminders[0].ringing, true)
  const later = reduce(ringing, { type: 'PLAN', id: r.id, op: 'later' }, due + minute)
  const next = later.reminders[0]
  assert.equal(next.date, '2028-02-29')
  assert.equal(next.time, '00:06')
  assert.equal(next.ringing, false)
  const before = reduce(later, tick, when(next) - 1)
  assert.equal(before.today, next.date)
  assert.equal(before.reminders[0].ringing, false)
  assert.equal(reduce(before, tick, when(next)).reminders[0].ringing, true)
})

test('忽略非法日程，达到容量时保留已存在的日程', () => {
  let s = create(start)
  const invalid = [
    { text: '  ' }, { text: '晚'.repeat(31) }, { text: 10 }, { by: 'visitor' }, { kind: 'invalid' },
    { time: '24:00' }, { time: '09:60' }, { time: '9:00' }, { date: '2028-02-30' },
    { date: '2028-02-27' }, { date: null }, { date: '2029-02-29' }
  ]
  unchanged(s, ...invalid.map(input => ({ ...invite, ...input })))
  const slots = 80 - s.reminders.length
  for (let i = 0; i < slots; i++) s = reduce(s, { ...invite, text: '日程' + i }, start)
  assert.equal(new Set(s.reminders.map(r => r.id)).size, 80)
  unchanged(s, invite)
})

test('位置、镜头与健康分享互相独立，暂停后保留界面过滤所需的分类', () => {
  const original = create(start)
  const hidden = { type: 'SHARE', key: 'location', value: false }
  const s = reduce(original, hidden, start)
  assert.deepEqual(s.share, { location: false, camera: true, health: true })
  assert.equal(original.share.location, true)
  unchanged(s, hidden, { ...hidden, value: 'true' }, { ...hidden, key: 'unknown' })
  const out = reduce(s, { type: 'TRAVEL', out: true }, start)
  assert.equal(out.log[0].tag, 'location')
  const privateHome = reduce(out, { ...hidden, key: 'camera' }, start)
  const privateBand = reduce(privateHome, { ...hidden, key: 'health' }, start)
  assert.deepEqual(privateBand.share, { location: false, camera: false, health: false })
  const pulse = reduce(privateBand, { type: 'ALERT', kind: 'pulse' }, start)
  assert.equal(pulse.log[0].tag, 'health')
  assert.equal(pulse.band.pulse, 126)
  const closed = reduce(pulse, { type: 'RESOLVE', by: 'parent', id: pulse.alert.id }, start)
  assert.equal(closed.log[0].tag, 'health')
  const visible = reduce(closed, { ...hidden, value: true }, start)
  assert.deepEqual(visible.share, { location: true, camera: false, health: false })
})

test('手环离线后冻结最后读数，屏蔽手环事件且保留手机求助', () => {
  const s = reduce(create(start), { type: 'BAND', online: false }, start)
  const move = reduce(s, { type: 'TRAVEL', out: true }, start + minute)
  const wait = reduce(move, tick, start + 2 * minute)
  assert.deepEqual(wait.band, s.band)
  assert.equal(wait.band.updated, start)
  unchanged(wait, { type: 'ALERT', kind: 'pulse' }, { type: 'ALERT', kind: 'watch' })
  assert.equal(reduce(wait, sos, start + 2 * minute).alert.kind, 'sos')
  const online = reduce(wait, { type: 'BAND', online: true }, start + 3 * minute)
  assert.equal(online.band.updated, start + 3 * minute)
  assert.equal(online.band.online, true)
  assert.equal(reduce(online, tick, start + 4 * minute - 1), online)
  assert.ok(reduce(online, tick, start + 4 * minute).band.steps > online.band.steps)
})

test('午夜先切换日期再收到读数，次日首个样本从零累计步数', () => {
  const before = +new Date('2028-12-31T23:59:30')
  const midnight = before + 30_000
  const s = create(before)
  const rollover = reduce(s, tick, midnight)
  assert.equal(rollover.today, '2029-01-01')
  assert.equal(reduce(rollover, tick, before + minute).band.steps, 1)
  const travel = reduce(rollover, { type: 'TRAVEL', out: true }, midnight)
  assert.equal(travel.band.steps, 680)
  const pulse = reduce(rollover, { type: 'ALERT', kind: 'pulse' }, midnight)
  assert.equal(pulse.band.steps, 0)
  const offline = reduce(s, { type: 'BAND', online: false }, before)
  const wait = reduce(offline, tick, midnight)
  assert.equal(wait.band.updated, before)
  const connected = reduce(wait, { type: 'BAND', online: true }, midnight)
  assert.equal(connected.band.steps, 0)
  assert.equal(connected.band.updated, midnight)
})

test('新留言不接收旧回复，已读位置固定，历史记录只保留最近 60 条', () => {
  const s = create(start)
  const reply = { type: 'REPLY', id: s.note.id, text: ' 好，等你回来！ ' }
  const replied = reduce(s, reply, start)
  assert.equal(replied.note.reply, reply.text.trim())
  unchanged(replied, reply, { type: 'NOTE', text: ' ' })
  const next = reduce(replied, { type: 'NOTE', text: '周六上午到' }, start)
  assert.equal(next.note.reply, '')
  unchanged(next, reply, { ...reply, id: next.note.id, text: '好'.repeat(31) })
  const read = reduce(next, { type: 'READ' }, start)
  assert.equal(read.read, read.log[0].id)
  unchanged(read, { type: 'READ' })
  let current = read
  for (let i = 1; i <= 61; i++) current = reduce(current, { type: 'SAFE' }, start + i)
  assert.equal(current.read, read.read)
  assert.equal(current.log.length, 60)
  assert.equal(current.log.at(-1).at, start + 2)
  assert.equal(current.safeAt, start + 61)
})

test('无效事件不改变状态，重置恢复当天默认值', () => {
  const s = reduce(create(start), sos, start)
  unchanged(s, null, {}, { type: 'UNKNOWN' }, { type: 'ALERT', kind: 'unknown' })
  const tomorrow = start + 24 * 60 * minute
  assert.equal(time(tomorrow), '09:00')
  assert.deepEqual(reduce(s, { type: 'RESET' }, tomorrow), create(tomorrow))
})
