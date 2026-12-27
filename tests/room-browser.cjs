// node tests/room-browser.cjs   (requires Playwright and Chrome)
const assert = require('node:assert/strict')
const { chromium } = require('playwright')
const { createRoom } = require('../server.cjs')
const Model = require('../model.js')

const { server, token } = createRoom(Model)
const errors = []
const pages = []
const button = (page, key) => page.locator('button[data-do="' + key + '"]:visible').first()
const tap = (page, key) => button(page, key).tap()
const show = (page, selector) => page.locator(selector).first().waitFor({state:'visible'})
const hide = (page, selector) => page.locator(selector).first().waitFor({state:'hidden'})
const seeText = (page, selector, text) => page.locator(selector).filter({hasText:text}).first().waitFor()
const both = async (fn, ...args) => Promise.all(pages.map(page => fn(page, ...args)))
const redact = str => str.replaceAll(token, '[room]')

async function phone(browser, role, width) {
  // A separate cookie jar and localStorage for each participant.
  const context = await browser.newContext({
    viewport: { width, height: 844 }, hasTouch:true, isMobile:true, locale:'zh-CN'
  })
  const page = await context.newPage()
  pages.push(page)
  page.setDefaultTimeout(6000)
  page.on('pageerror', err => errors.push(role + ' ' + err.message))
  page.on('console', msg => {
    if (msg.type() === 'error') errors.push(role + ' ' + msg.text())
  })
  page.on('response', r => {
    if (r.status() >= 400) errors.push(role + ' ' + r.status() + ' ' + new URL(r.url()).pathname)
  })
  const initial = page.waitForResponse(r => new URL(r.url()).pathname === '/api/room' && r.status() === 200)
  const url = 'http://127.0.0.1:' + server.address().port + '/?view=' + role + '#room=' + token
  await Promise.all([page.goto(url), initial])
  await page.locator('.sync').filter({hasText:'局域网已连接'}).waitFor({ state:'attached' })
  assert.equal(new URL(page.url()).searchParams.get('view'), role)
  return page
}

async function layout(page) {
  const overflow = await page.evaluate(() => [document.documentElement, ...document.querySelectorAll('.screen')]
    .map(el => el.scrollWidth - el.clientWidth))
  assert.ok(overflow.every(diff => diff <= 1), '页面横向溢出 ' + overflow)
}

async function run() {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  let browser
  try {
    browser = await chromium.launch({channel:'chrome', headless:true})
    const [parent, child] = await Promise.all([phone(browser, 'parent', 390), phone(browser, 'child', 375)])
    await button(parent, 'sos').waitFor()
    await show(child, '.camera')
    await both(layout)

    await tap(parent, 'sos')
    await both(show, '.incident')
    await tap(child, 'take')
    await seeText(parent, '.incident h2', '女儿已接手')
    await tap(child, 'resolve')
    await child.locator('#overlay button[data-do^="confirm-safe:"]').tap()
    await both(hide, '.incident')
    await seeText(child, '.notice', '已确认安全')
    console.log('✓ 求助、接手、确认安全，两端同步解除')

    await tap(parent, 'call')
    await both(show, '.calling')
    await tap(child, 'answer')
    await both(seeText, '.calling', /通话中|已接通|00:\d\d/)
    await tap(parent, 'hang')
    await both(hide, '.calling')
    console.log('✓ 拨号、接听、挂断')

    await tap(parent, 'scene')
    await tap(parent, 'travel')
    await show(child, '.map')
    await both(layout)
    await tap(child, 'map')
    await seeText(child, '#overlay .map-text', '榕荫公园')
    await tap(parent, 'tab:me')
    await tap(parent, 'share:location')
    await seeText(child, '#overlay', '妈妈已暂停位置分享')
    await tap(child, 'close')
    await hide(child, '.map')
    await seeText(child, '.loc', '位置未分享')
    await child.reload()
    await seeText(child, '.loc', '位置未分享')
    await hide(child, '.map')
    await show(child, '.camera')
    await show(child, '.metrics')
    await tap(child, 'tab:feed')
    assert.doesNotMatch(await child.locator('.activity').innerText(), /出门散步|榕荫公园/)
    await tap(child, 'tab:home')
    await tap(parent, 'tab:health')
    await tap(parent, 'watch')
    await seeText(child, '.incident', '手环求助')
    await seeText(child, '.incident', '位置未分享')
    assert.doesNotMatch(await child.locator('.incident').innerText(), /榕荫公园/)
    await tap(parent, 'resolve')
    await both(hide, '.incident')
    await tap(parent, 'tab:me')
    await tap(parent, 'share:location')
    await show(child, '.map')
    console.log('✓ 外出地图、暂停位置分享、刷新、私密手环求助、恢复分享')

    await tap(child, 'health')
    await show(child, '#overlay .metrics')
    await tap(parent, 'share:health')
    await seeText(child, '#overlay', '妈妈已暂停健康分享')
    await tap(child, 'close')
    await hide(child, '.metrics')
    await show(child, '.map')
    await tap(parent, 'share:health')
    await show(child, '.metrics')
    await tap(parent, 'travel')
    await show(child, '.camera')
    await tap(child, 'camera')
    await show(child, '#overlay img.preview')
    await tap(parent, 'share:camera')
    await seeText(child, '#overlay', '妈妈已暂停画面分享')
    await hide(child, '#overlay img.preview')
    await tap(child, 'close')
    await hide(child, '.camera')
    await show(child, '.metrics')
    await seeText(child, '.loc', '在家')
    await tap(parent, 'share:camera')
    await show(child, '.camera')
    console.log('✓ 手环健康与客厅画面独立控制，已打开的详情同步遮挡')

    await tap(child, 'scene')
    await tap(child, 'invite')
    await both(tap, 'tab:plan')
    const meal = page => page.locator('.task').filter({hasText:'和女儿一起吃晚饭'})
    await meal(child).getByText('待接受').waitFor()
    await meal(parent).getByText('接受', {exact:true}).tap()
    await meal(child).getByText('待完成').waitFor()
    await meal(parent).getByText('完成', {exact:true}).tap()
    await meal(child).getByText('已完成').waitFor()
    await both(layout)
    console.log('✓ 邀请、接受、完成')

    for (const page of pages) {
      assert.equal(await page.evaluate(() => localStorage.getItem('anban.family.v1')), null)
    }
    assert.deepEqual(errors, [])
    console.log('✓ 独立手机浏览器环境，无页面或资源错误')
  } catch (error) {
    for (const page of pages) {
      const text = await page.locator('body').innerText({timeout:1000}).catch(() => '')
      console.error(redact(text.slice(0, 650)))
    }
    if (errors.length) console.error(redact(errors.join('\n')))
    throw error
  } finally {
    await browser?.close()
    server.close()
    server.closeAllConnections()
  }
}

run().catch(error => {
  console.error(redact(error.stack))
  process.exitCode = 1
})
