// Uses only sample records. --quick opts into PeerJS and STUN. --live tests the deployment.
const {chromium}=require('playwright')
const {pathToFileURL}=require('node:url')
const assert=require('node:assert/strict')
const path=require('node:path')
const live=process.argv.includes('--live'),quick=process.argv.includes('--quick'),shots=process.argv.includes('--shots')
const base=live?'https://khalilzheng.cn/anban-care/':pathToFileURL(path.resolve(__dirname,'../index.html')).href
const errors=[]
let calls=0
const scenario=(p,a)=>p.locator('[data-pair="'+a+'"]:visible').first().click()
const tap=(p,a)=>p.locator('button[data-do="'+a+'"]:visible').first().click()
const step=(p,s)=>p.locator('#pairing[open][data-step="'+s+'"]').waitFor({timeout:25000})
const shot=(p,f)=>shots?p.screenshot({path:path.resolve(__dirname,'../test-results/qr-'+f+'.png')}):null
const waitConnected=p=>p.waitForFunction(()=>window.AnbanPair?.connected,null,{timeout:22000})
const key='anban.family.v1'
async function check(p){
 const bad=await p.evaluate(()=>[document.documentElement,...document.querySelectorAll('#top,.bar,.views,.tools,.shell,.screen,dialog[open],.pair-options,.pair-option')].filter(e=>e.scrollWidth>e.clientWidth+1).map(e=>e.className))
 assert.deepEqual(bad,[])
}
async function preflight(p){
 await tap(p,'pair')
 await step(p,'choose')
 await shot(p,'choose')
 for(const width of [320,360,390,406,768,850,1051,1440,390]){
   await p.setViewportSize({width,height:width<850?844:900})
   await check(p)
 }
 await scenario(p,'join')
 await p.locator('.pair-paste summary').click()
 await p.locator('#pairing textarea').fill('https://invalid.example/#pair=abc')
 await scenario(p,'paste')
 await p.locator('#pairing .pair-error').filter({hasText:'安伴'}).waitFor()
 await scenario(p,'camera')
 await p.locator('#pairing .pair-error').filter({hasText:/相机|摄像头/}).waitFor()
 await scenario(p,'close')
 console.log('PASS layout, invalid QR and unavailable camera')
}
async function pair(p,c){
 await tap(c,'pair')
 await scenario(c,quick?'quick':'local')
 await step(c,'offer')
 await check(c)
 const source=await c.locator('#pair-qr').screenshot()
 const invitation=await c.locator('#pair-qr').evaluate(el=>{const ctx=el.getContext('2d');return jsQR(ctx.getImageData(0,0,el.width,el.height).data,el.width,el.height).data})
 assert.ok(invitation.startsWith('https://khalilzheng.cn/anban-care/?view=parent#pair='),'camera-compatible invitation link')
 if(process.argv.includes('--open-link')){
   await p.goto('about:blank')
   await p.goto(base+'?view=parent'+new URL(invitation).hash)
   await p.waitForFunction(()=>location.hash==='')
 }else{
   await tap(p,'pair')
   await scenario(p,'join')
   await p.locator('#pair-photo').setInputFiles({name:'family.png',mimeType:'image/png',buffer:source})
 }
 await step(p,'consent')
 if(quick && process.argv.includes('--once'))await p.locator('#pair-remember').uncheck()
 await shot(p,'consent')
 assert.equal(await c.locator('.paired').count(),0)
 await scenario(p,'agree')
 if(!quick){
   await step(p,'reply')
   const reply=await p.locator('#pair-qr').screenshot()
   await scenario(c,'return')
   await c.locator('#pair-photo').setInputFiles({name:'reply.png',mimeType:'image/png',buffer:reply})
 }
 await Promise.all([step(c,'verify'),step(p,'verify')])
 assert.equal(await c.locator('#pair-number').textContent(),await p.locator('#pair-number').textContent())
 await scenario(c,'approve')
 await Promise.all([waitConnected(c),waitConnected(p)])
 for(const d of [p,c])assert.equal(await d.evaluate(()=>AnbanPair.bound),quick && !process.argv.includes('--once'))
 assert.equal(await p.locator('.panel.child').count(),0)
 assert.equal(await c.locator('.panel.parent').count(),0)
 await check(c);await check(p)
 await shot(c,'connected')
 console.log('PASS QR, consent, comparison and connected roles')
}
async function flow(p,c){
 await tap(p,'sos')
 await tap(c,'take')
 await p.locator('.incident.taken').waitFor()
 await tap(c,'call')
 await tap(p,'answer')
 await c.locator('.duration').waitFor()
 await tap(c,'hang')
 await p.locator('.incident.taken').waitFor()
 await tap(c,'resolve')
 await c.locator('#overlay button[data-do^="confirm-safe"]').click()
 await p.locator('.greeting').waitFor()
 await tap(c,'add')
 await c.locator('input[name=text]').fill('和妈妈去茶馆')
 await c.locator('#reminder button[type=submit]').click()
 const row=page=>page.locator('.task').filter({hasText:'和妈妈去茶馆'})
 await row(p).locator('.mini').click()
 await tap(c,'tab:plan')
 await row(c).filter({hasText:'待完成'}).waitFor()
 await tap(p,'tab:plan')
 await row(p).locator('.mini').click()
 await row(c).filter({hasText:'已完成'}).waitFor()
 await tap(p,'tab:me')
 await tap(c,'tab:home')
 await tap(c,'camera')
 await tap(p,'share:camera')
 await c.locator('#overlay').filter({hasText:'暂停画面'}).waitFor()
 await tap(c,'close')
 await tap(p,'share:location')
 await tap(p,'share:health')
 await c.locator('.locked.slim').waitFor()
 await c.locator('.loc').filter({hasText:'未分享'}).waitFor()
 assert.ok(!(await c.evaluate(k=>localStorage.getItem(k),key)).includes('和妈妈去茶馆'))
 assert.ok((await p.evaluate(k=>localStorage.getItem(k),key)).includes('和妈妈去茶馆'))
 console.log('PASS SOS, call, resolution, reminders, three sharing switches, separate local records')
 await tap(c,'pair')
 await scenario(c,'leave')
 if(quick && !process.argv.includes('--once'))await scenario(c,'forget')
 await step(p,'ended')
 await scenario(p,'close')
 for(const d of [p,c])assert.equal(await d.locator('.paired').count(),0)
 await c.locator('.camera').waitFor()
 console.log('PASS disconnect and independent recovery')
}
;(async()=>{
 const b=await chromium.launch({channel:'chrome',headless:true})
 let p,c
 try{
  ;[p,c]=await Promise.all(['parent','child'].map(async role=>{
    const d=await b.newPage({viewport:{width:390,height:844},locale:'zh-CN',isMobile:true,hasTouch:true})
    d.setDefaultTimeout(7000)
    d.on('pageerror',e=>errors.push(e.message.slice(0,120)))
    d.on('websocket',()=>calls++)
    await d.addInitScript(()=>{if(navigator.mediaDevices)navigator.mediaDevices.getUserMedia=async()=>{throw new DOMException('Blocked','NotAllowedError')}})
    await d.goto(base+'?view='+role)
    return d
  }))
  await preflight(p)
  assert.equal(calls,0)
  await pair(p,c)
  await flow(p,c)
  if(!quick) assert.equal(calls,0)
  assert.deepEqual(errors,[])
  console.log('PASS',live?'production':'local files',quick?'quick':'offline','zero JS errors')
 }catch(e){
   for(const d of [p,c].filter(Boolean))console.log((await d.locator('#pairing').innerText()).replace(/\d{4,}/g,'…').slice(0,200))
   console.log(errors)
   throw e
 }finally{await b.close()}
})().catch(e=>{console.error(e.stack.replace(/#pair=[^\s"']+/g,'#pair=[private]'));process.exitCode=1})
