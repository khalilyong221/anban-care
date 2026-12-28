// node tests/pair-camera.cjs [--live]
// Real QR encoding + jsQR through <video> + WebRTC in two isolated browsers.
// Only the physical cameras are replaced. QR images and codes stay in memory.
const {chromium} = require('playwright')
const assert = require('node:assert/strict')
const path = require('node:path')
const fs = require('node:fs/promises')
const live = process.argv.includes('--live')
const base = 'https://khalilzheng.cn/anban-care/'
const root = path.resolve(__dirname,'..')
const mime = {
  '.js':'text/javascript; charset=utf-8', '.css':'text/css; charset=utf-8',
  '.html':'text/html; charset=utf-8', '.svg':'image/svg+xml', '.webp':'image/webp'
}
const step = (p,key) => p.locator('#pairing[open][data-step="'+key+'"]').waitFor()
const pair = (p,key) => p.locator('#pairing [data-pair="'+key+'"]:visible').first().tap()
const tap = (p,key) => p.locator('[data-do="'+key+'"]:visible').first().tap()
const start = p => p.locator('#top [data-do=pair]').tap()
const visible = (p,selector) => p.locator(selector).first().waitFor({state:'visible'})
const hidden = (p,selector) => p.locator(selector).first().waitFor({state:'hidden'})
const text = (p,selector,fragment) => p.locator(selector).filter({hasText:fragment}).first().waitFor()
const record = p => p.evaluate(()=>JSON.parse(localStorage.getItem('anban.family.v1')))

// A browser camera would supply frames repeatedly, including after video.play().
function fakeCamera() {
  window.testCamera = {frames:null,tracks:[],calls:[],deny:false}
  const mock = window.testCamera
  Object.defineProperty(navigator.mediaDevices,'getUserMedia',{value:async options=>{
    mock.calls.push(options)
    if (mock.deny) throw new DOMException('Not permitted','NotAllowedError')
    const canvas = document.createElement('canvas')
    canvas.width = 960
    canvas.height = 960
    const ctx = canvas.getContext('2d')
    const photo = new Image()
    photo.src = mock.frames
    await photo.decode()
    const stream = canvas.captureStream(12)
    const track = stream.getVideoTracks()[0]
    mock.tracks.push(track)
    function paint() {
      if (track.readyState==='ended') return
      ctx.fillStyle = 'white'
      ctx.fillRect(0,0,960,960)
      ctx.drawImage(photo,110,110,740,740)
      setTimeout(paint,100)
    }
    paint()
    return stream
  }})
}

async function phone(browser,role,width,errors) {
  const context = await browser.newContext({
    locale:'zh-CN',viewport:{width,height:844},hasTouch:true,isMobile:true,
    deviceScaleFactor:3,reducedMotion:'reduce'
  })
  const p = await context.newPage()
  p.setDefaultTimeout(live ? 22000 : 12000)
  p.on('pageerror',e=>errors.push([role,e.name,e.message.slice(0,100)]))
  p.on('response',r=>{ if (r.status()>=400) errors.push([role,r.status(),new URL(r.url()).pathname]) })
  p.on('websocket',()=>errors.push([role,'unexpected websocket in local pairing mode']))
  p.on('request',r=>{
    if (/^https?:/.test(r.url()) && !r.url().startsWith(base)) errors.push([role,'unexpected request'])
  })
  if (!live) {
    await context.route('**/*',async route=>{
      const url = new URL(route.request().url())
      if (!url.href.startsWith(base)) return route.abort()
      const file = path.resolve(root,url.pathname.slice(new URL(base).pathname.length) || 'index.html')
      const type = mime[path.extname(file)]
      if (!file.startsWith(root+path.sep) || !type) return route.fulfill({status:404})
      await route.fulfill({contentType:type,body:await fs.readFile(file)})
    })
  }
  await p.addInitScript(fakeCamera)
  const response = await p.goto(base+'?view='+role)
  assert.equal(response.status(),200)
  await visible(p,'.panel.'+role)
  return p
}

async function scan(from,to,expected) {
  // Feed a screenshot of the rendered QR, not canvas data or the invite string.
  const image = await from.locator('#pair-qr').screenshot({type:'png'})
  await to.evaluate(photo=>{testCamera.frames=photo},'data:image/png;base64,'+image.toString('base64'))
  await pair(to,'camera')
  await step(to,expected)
  const result = await to.evaluate(()=>({
    constraints:testCamera.calls.at(-1),
    tracks:testCamera.tracks.map(t=>t.readyState)
  }))
  assert.equal(result.constraints.audio,false)
  assert.equal(result.constraints.video.facingMode.ideal,'environment')
  assert.deepEqual(result.tracks,['ended'])
}

async function checkLayout(p) {
  const bad = await p.evaluate(()=>[document.documentElement,...document.querySelectorAll('.screen,.bar,dialog[open]')]
    .filter(el=>el.clientWidth && el.scrollWidth > el.clientWidth+1)
    .map(el=>el.id || el.className))
  assert.deepEqual(bad,[])
}

async function run(){
  const browser = await chromium.launch({channel:'chrome',headless:true,args:['--disable-http2']})
  const errors = []
  const pages = []
  try {
    const [child,parent] = await Promise.all([phone(browser,'child',390,errors),phone(browser,'parent',375,errors)])
    pages.push(child,parent)
    // Make the two local archives distinguishable before connecting.
    await tap(parent,'safe')
    await text(parent,'.safe','已报平安')
    const before = await record(child)
    assert.equal(before.safeAt,0)
    await start(child)
    await step(child,'choose')
    await pair(child,'local')
    await step(child,'offer')
    await start(parent)
    await pair(parent,'join')
    await step(parent,'scan')
    await Promise.all(pages.map(checkLayout))
    assert.equal(await parent.evaluate(()=>testCamera.calls.length),0)
    await parent.evaluate(()=>{testCamera.deny=true})
    await pair(parent,'camera')
    await text(parent,'.pair-error','相机权限')
    await parent.evaluate(()=>{testCamera.deny=false})
    await scan(child,parent,'consent')
    await pair(parent,'agree')
    await step(parent,'reply')
    await pair(child,'return')
    await step(child,'scan-reply')
    await scan(parent,child,'verify')
    await step(parent,'verify')
    const digits = await Promise.all(pages.map(p=>p.locator('#pair-number').innerText()))
    assert.ok(/^\d{4}$/.test(digits[0]) && digits[0]===digits[1])
    await Promise.all(pages.map(checkLayout))
    assert.equal(await child.locator('.bar.paired').count(),0)
    await pair(child,'approve')
    await Promise.all(pages.map(p=>visible(p,'.bar.paired')))
    await text(child,'.notice','报了平安')
    console.log('PASS denial and retry, two screenshot-to-camera scans, released camera tracks, matching code and WebRTC pairing')

    await tap(child,'write')
    await child.locator('form [name=text]').fill('妈妈，周末一起去喝茶吧')
    await child.locator('form button[type=submit]').tap()
    await text(parent,'.letter','周末一起去喝茶')
    await tap(parent,'letter')
    await tap(parent,'reply:1')
    await text(child,'.notice','注意安全')
    await tap(parent,'sos')
    await tap(child,'take')
    await visible(parent,'.incident.taken')
    await tap(child,'call')
    await tap(parent,'answer')
    await Promise.all(pages.map(p=>visible(p,'.duration')))
    await tap(child,'hang')
    await visible(child,'.incident.taken')
    await tap(child,'resolve')
    await child.locator('#overlay [data-do^="confirm-safe:"]').tap()
    await visible(parent,'.parent-home')
    await text(child,'.notice','已确认安全')
    console.log('PASS two-way family messages, SOS, takeover, call and safety confirmation')

    await tap(child,'camera')
    await visible(child,'#overlay img.preview')
    await tap(parent,'tab:me')
    await tap(parent,'share:camera')
    await hidden(child,'#overlay img.preview')
    await text(child,'#overlay','已暂停画面分享')
    await tap(child,'close')
    await tap(child,'health')
    await visible(child,'#overlay .metrics')
    await tap(parent,'share:health')
    await hidden(child,'#overlay .metrics')
    await text(child,'#overlay','已暂停健康分享')
    await tap(child,'close')
    await tap(parent,'scene')
    await tap(parent,'travel')
    await visible(child,'.map')
    await tap(child,'map')
    await visible(child,'#overlay .map')
    await tap(parent,'tab:me')
    await tap(parent,'share:location')
    await hidden(child,'#overlay .map')
    await text(child,'#overlay','已暂停位置分享')
    await tap(child,'close')
    await text(child,'.loc','位置未分享')
    await Promise.all(pages.map(checkLayout))
    assert.equal(await child.locator('.camera,.metrics,.map').count(),0)
    console.log('PASS revoking camera, health and location clears currently open views')

    await start(child)
    await step(child,'live')
    await pair(child,'leave')
    await step(parent,'ended')
    await Promise.all(pages.map(p=>hidden(p,'.bar.paired')))
    await visible(child,'.camera')
    await visible(child,'.metrics')
    const [parentRecord,childRecord] = await Promise.all([record(parent),record(child)])
    assert.deepEqual(parentRecord.share,{camera:false,location:false,health:false})
    assert.deepEqual(childRecord.share,before.share)
    assert.deepEqual(childRecord.note,before.note)
    assert.equal(childRecord.safeAt,before.safeAt)
    assert.ok(parentRecord.safeAt>0)
    assert.deepEqual(errors,[])
    console.log('PASS disconnect, archive isolation and local data restoration ('+(live?'live':'local')+')')
  } catch(e) {
    for(const p of pages){
      console.error(await p.evaluate(()=>({
        step:document.querySelector('#pairing[open]')?.dataset.step,
        problem:document.querySelector('.pair-error')?.textContent,
        reason:document.querySelector('#pair-reason')?.textContent,
        paired:!!document.querySelector('.bar.paired')
      })).catch(()=>null))
    }
    if (errors.length) console.error(errors)
    throw e
  } finally {await browser.close()}
}
run().catch(e=>{console.error(e.stack);process.exitCode=1})
