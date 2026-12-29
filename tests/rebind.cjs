// node tests/rebind.cjs [--live] [--extra] [--wifi]
// Both modes contact PeerJS and STUN. Two isolated phone contexts keep only their
// own browser storage across tab closes. QR images and codes stay in memory.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const live = process.argv.includes('--live')
const extra = process.argv.includes('--extra')
const wifi = process.argv.includes('--wifi')
const base = live ? 'https://khalilzheng.cn/anban-care/' : pathToFileURL(path.resolve(__dirname,'../index.html')).href
const timeout = 75000
const tap = (page,action) => page.locator('button[data-do="'+action+'"]:visible').first().tap()
const pair = (page,action) => page.locator('#pairing [data-pair="'+action+'"]:visible').first().tap()
const step = (page,name) => page.locator('#pairing[open][data-step="'+name+'"]').waitFor({timeout:30000})
const text = (page,selector,hasText) => page.locator(selector).filter({hasText}).first().waitFor()
const transition = (page,type) => page.evaluate(event=>{
  window.dispatchEvent(new PageTransitionEvent(event,{persisted:true}))
},type)
const errors = []
let sockets = 0

async function open(context,view){
  const page = await context.newPage()
  if(extra)await page.addInitScript(()=>{
    window.RTCPeerConnection=class extends RTCPeerConnection{
      constructor(...args){super(...args);window.testConnection=this}
    }
  })
  page.setDefaultTimeout(15000)
  page.on('pageerror',e=>errors.push(e.name))
  page.on('websocket',()=>sockets++)
  await page.goto(base+'?view='+view,{timeout:45000})
  await page.waitForFunction(()=>!!window.AnbanPair)
  return page
}
async function status(page,role,connected){
  await page.waitForFunction(({role,connected})=>{
    const pair = window.AnbanPair
    return pair?.bound && pair.role===role && pair.connected===connected
  },{role,connected},{timeout})
}
async function ready(parent,child){
  await Promise.all([status(parent,'parent',true),status(child,'child',true)])
  for(const [page,role,other] of [[parent,'parent','child'],[child,'child','parent']]){
    await page.locator('.panel.'+role).waitFor()
    assert.equal(await page.locator('.panel.'+other).count(),0)
    assert.equal(await page.locator('#pairing[open]').count(),0)
    assert.ok(await page.evaluate(()=>!location.hash),'no pairing payload in page URL')
  }
}
async function unbound(page){
  await page.waitForFunction(()=>{
    const pair = window.AnbanPair
    return pair && !pair.role && !pair.connected && !pair.bound
  },null,{timeout:20000})
}
async function enroll(parent,child){
  await tap(child,'pair')
  await pair(child,wifi?'local':'quick')
  await step(child,'offer')
  const buffer = await child.locator('#pair-qr').screenshot()
  await tap(parent,'pair')
  await pair(parent,'join')
  await parent.locator('#pair-photo').setInputFiles({name:'invite.png',mimeType:'image/png',buffer})
  await step(parent,'consent')
  if(wifi)await parent.locator('#pair-remember').check()
  await pair(parent,'agree')
  if(wifi){
    await step(parent,'reply')
    const image=await parent.locator('#pair-qr').screenshot()
    await pair(child,'return')
    await child.locator('#pair-photo').setInputFiles({name:'return.png',mimeType:'image/png',buffer:image})
  }
  await Promise.all([step(parent,'verify'),step(child,'verify')])
  const [a,b] = await Promise.all([parent,child].map(page=>page.locator('#pair-number').textContent()))
  assert.ok(/^\d{4}$/.test(a) && a===b,'matching verification digits')
  for(const page of [parent,child]) assert.ok(!await page.evaluate(()=>AnbanPair.bound),'not bound before approval')
  if(wifi)await child.locator('#pair-remember').check()
  await pair(child,'approve')
  await ready(parent,child)
}

async function run(){
  const browser = await chromium.launch({channel:'chrome',headless:true})
  const phone = width=>browser.newContext({
    locale:'zh-CN',viewport:{width,height:844},isMobile:true,hasTouch:true,reducedMotion:'reduce'
  })
  let parent,child
  try {
    const [p,c] = await Promise.all([phone(375),phone(390)])
    ;[parent,child] = await Promise.all([open(p,'parent'),open(c,'child')])
    for(const page of [parent,child]){
      assert.ok(await page.evaluate(()=>'bound' in AnbanPair && 'connected' in AnbanPair),'binding and live status available separately')
      await unbound(page)
    }
    assert.equal(sockets,0)
    await enroll(parent,child)
    if(wifi)assert.equal(sockets,0,'initial Wi-Fi pairing stays local')
    console.log('PASS',wifi?'opt-in Wi-Fi pairing':'one QR','and approval bind two independent browser profiles')
    if(extra){
      await parent.evaluate(()=>window.testConnection.close())
      await status(child,'child',false)
      await ready(parent,child)
      console.log('PASS abrupt loss of the original RTC transport without pagehide or a goodbye message')
      const other = await open(c,'parent')
      await status(child,'child',false)
      await ready(parent,other)
      await other.close()
      await child.bringToFront()
      await child.evaluate(()=>window.dispatchEvent(new Event('focus')))
      await ready(parent,child)
      console.log('PASS second tab takes over the correct role and first tab can reclaim the connection')
    }

    await parent.reload({timeout:45000})
    await ready(parent,child)
    await tap(child,'ask-safe')
    await text(parent,'.daily .safe','我很好')
    await tap(parent,'safe')
    await text(child,'.notice','报了平安')
    await child.reload({timeout:45000})
    await ready(parent,child)
    await text(child,'.notice','报了平安')
    await text(parent,'.daily .safe','等女儿回应')
    await tap(child,'ack-safe')
    await text(parent,'.daily .safe','女儿已回应')
    console.log('PASS parent refresh, two-way check-in, child refresh and explicit acknowledgement')

    // Simulate suspension and BFCache return without clearing the current document.
    await transition(child,'pagehide')
    await Promise.all([status(child,'child',false),status(parent,'parent',false)])
    await tap(parent,'tab:me')
    await tap(parent,'share:camera')
    await parent.waitForFunction(()=>JSON.parse(localStorage.getItem('anban.family.v1'))?.share.camera===false)
    await tap(parent,'tab:home')
    await transition(child,'pageshow')
    await ready(parent,child)
    await text(child,'[data-do=camera]','暂停分享')
    assert.equal(await child.locator('.camera').count(),0)
    console.log('PASS pagehide/pageshow, offline binding and recovery of changed sharing permissions')

    // Recreate both pages, intentionally opening the other role's URL.
    await Promise.all([parent.close(),child.close()])
    parent = await open(p,'child')
    await status(parent,'parent',false)
    child = await open(c,'parent')
    await ready(parent,child)
    await text(child,'[data-do=camera]','暂停分享')
    await tap(child,'write')
    await child.locator('#message [name=text]').fill('周末一起去公园吧')
    await child.locator('#message [type=submit]').tap()
    await text(parent,'.letter','周末一起去公园吧')
    await tap(parent,'letter')
    await tap(parent,'reply:1')
    await text(child,'.notice','注意安全')
    assert.ok(await child.evaluate(()=>{
      const local = JSON.parse(localStorage.getItem('anban.family.v1'))
      return local?.safeAt===0 && local.share.camera && !local.note.text.includes('周末一起去公园吧')
    }),'the child local demo remains independent')
    console.log('PASS both tabs reopened with opposite URLs, real two-way messages and local archive isolation')
    if(extra){
      await c.setOffline(true)
      await Promise.all([status(child,'child',false),status(parent,'parent',false)])
      await child.locator('.await-family').waitFor()
      assert.equal(await child.locator('.camera,.metrics,.map,.dock').count(),0)
      await tap(parent,'report')
      await tap(parent,'safe')
      await text(parent,'.daily .safe','等待同步')
      await tap(parent,'sos')
      await text(parent,'.incident','求助待同步')
      await c.setOffline(false)
      await ready(parent,child)
      await tap(child,'take')
      await parent.locator('.incident.taken').waitFor()
      await tap(parent,'resolve')
      await child.locator('.person').waitFor()
      await text(parent,'.daily .safe','等女儿回应')
      await tap(child,'ack-safe')
      await text(parent,'.daily .safe','女儿已回应')
      console.log('PASS network interruption, cleared child view, automatic return and outstanding simulated SOS')
    }

    await tap(child,'pair')
    await pair(child,'leave')
    await readyToForget(parent,child)
    await pair(child,'forget')
    await Promise.all([unbound(parent),unbound(child)])
    await Promise.all([parent.close(),child.close()])
    const before = sockets
    ;[parent,child] = await Promise.all([open(p,'parent'),open(c,'child')])
    await Promise.all([unbound(parent),unbound(child)])
    await child.locator('.camera').waitFor()
    await parent.locator('.parent-home').waitFor()
    assert.equal(sockets,before,'no new signaling on reopening after unbinding')
    assert.deepEqual(errors,[])
    console.log('PASS explicit bilateral unlink survives reopening with no signaling ('+(live?'live':'local')+')')
  } catch(e){
    for(const page of [parent,child]){
      if(!page || page.isClosed()) continue
      console.error(await page.evaluate(()=>({
        role:window.AnbanPair?.role, bound:!!window.AnbanPair?.bound, connected:!!window.AnbanPair?.connected,
        dialog:document.querySelector('#pairing[open]')?.dataset.step
      })).catch(()=>null))
    }
    throw e
  } finally {await browser.close()}
}
async function readyToForget(parent,child){
  await child.locator('#pairing [data-pair=forget]').waitFor()
  for(const page of [parent,child]) assert.ok(await page.evaluate(()=>AnbanPair.bound),'confirmation required before removal')
}
run().catch(e=>{
  // Never include browser diagnostics containing a QR value or local storage.
  console.error(e.name,e.stack?.split('\n').filter(line=>line.includes('rebind.cjs:')).join('\n'))
  process.exitCode=1
})
