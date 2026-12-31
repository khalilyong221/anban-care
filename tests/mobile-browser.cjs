// node tests/mobile-browser.cjs  ·  Playwright + desktop Chrome, no public services.
// CDP injects push into a real browser worker; no vendor push gateway or phone is tested.
'use strict'
const assert=require('node:assert/strict')
const http=require('node:http')
const fs=require('node:fs')
const path=require('node:path')
const {chromium}=require('playwright')

const root=path.resolve(__dirname,'..')
const route='/anban-care/'
const mime={
  '.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8',
  '.webmanifest':'application/manifest+json','.css':'text/css; charset=utf-8',
  '.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp'
}
function serve(req,res){
  const {pathname}=new URL(req.url,'http://localhost')
  // This tab can inspect notifications from the same origin but is outside
  // the scope controlled by the app, so no app page is required to be open.
  if(pathname==='/probe.html')return res.writeHead(200,{'Content-Type':'text/html'}).end('<main>Probe</main>')
  const file=pathname.slice(route.length)||'index.html'
  const type=mime[path.extname(file)]
  if(!pathname.startsWith(route) || !/^(?:(?:assets|vendor)\/)?[\w.-]+$/.test(file) || !type)
    return res.writeHead(404).end()
  fs.readFile(path.join(root,file),(error,data)=>{
    if(error)return res.writeHead(404).end()
    res.writeHead(200,{'Content-Type':type,'Cache-Control':'no-store'}).end(data)
  })
}

async function checkInstallation(ctx,scope){
  const page=await ctx.newPage()
  await page.addInitScript(()=>{
    window.permissionRequests=0
    Notification.requestPermission=async()=>{window.permissionRequests++;return 'default'}
  })
  await page.goto(scope+'?view=parent')
  const cdp=await ctx.newCDPSession(page)
  const manifest=await cdp.send('Page.getAppManifest')
  assert.deepEqual(manifest.errors,[])
  assert.equal(manifest.url,scope+'manifest.webmanifest')
  assert.equal(JSON.parse(manifest.data).display,'standalone')
  assert.equal((await cdp.send('Page.getAppId')).appId,scope)
  assert.ok(await page.locator('link[rel=apple-touch-icon]').count())
  // Exercise the real registration in the page. Do not register from the test.
  await page.waitForFunction(()=>!!navigator.serviceWorker.controller)
  const cached=await page.evaluate(async()=>{
    const registration=await navigator.serviceWorker.ready
    const cache=await caches.open((await caches.keys()).find(k=>k.startsWith('anban-shell:')))
    return {scope:registration.scope,files:(await cache.keys()).map(req=>req.url)}
  })
  assert.equal(cached.scope,scope)
  assert.ok(cached.files.some(url=>url.startsWith(scope+'app.js')))
  assert.ok(cached.files.includes(scope+'manifest.webmanifest'))
  assert.ok(cached.files.every(url=>url.startsWith(scope) && !/view=|notice=|\/api\//.test(url)))
  await page.locator('button[data-do=mobile]:visible').first().tap()
  await page.locator('#mobile[open]').waitFor()
  assert.equal(await page.evaluate(()=>window.permissionRequests),0)
  await page.close()
  console.log('PASS app identity, manifest, worker scope, static cache and no permission request on entry')
}

async function pushWhenClosed(ctx,probe,cdp,id,scope){
  assert.ok(id,'Chrome must have registered the application worker')
  assert.equal(ctx.pages().length,1)
  assert.ok(!probe.url().startsWith(scope))
  const origin=new URL(scope).origin
  await ctx.grantPermissions(['notifications'],{origin})
  // The only worker in this temporary browser is Anban. Simulate the browser
  // evicting an idle worker and require the next message to wake it back up.
  await cdp.send('ServiceWorker.stopAllWorkers')
  const cases={sos:'紧急求助',alarm:'异常报警',reminder:'日程',late:'回家',test:'测试'}
  for(const [kind,expected] of Object.entries(cases)){
    await cdp.send('ServiceWorker.deliverPushMessage',{
      registrationId:id,origin,data:JSON.stringify({
        kind,tag:'sample',title:'private-text',body:'private-text',url:'https://example.invalid/private-text'
      })
    })
    // Read and close each category before the next one. Platforms cap how
    // many notifications from a single origin can remain simultaneously.
    const item=await probe.evaluate(async({scope,kind})=>{
      const reg=await navigator.serviceWorker.getRegistration(scope)
      const until=performance.now()+10000
      do{
        const notice=(await reg.getNotifications()).find(n=>n.data?.kind===kind)
        if(notice){
          const out={title:notice.title,body:notice.body,data:notice.data}
          notice.close()
          return out
        }
        await new Promise(resolve=>setTimeout(resolve,50))
      }while(performance.now()<until)
      throw Error('Missing notification for '+kind)
    },{scope,kind})
    assert.match(item.title,/安伴.*演示/)
    assert.ok(item.body.includes(expected),kind)
    assert.deepEqual(item.data,{kind})
    assert.doesNotMatch(JSON.stringify(item),/private-text/)
  }
  assert.equal(ctx.pages().length,1)
  console.log('PASS worker wake-up and five simulated push types with all app pages closed')
}

async function offlineLaunch(ctx,scope){
  await ctx.setOffline(true)
  for(const role of ['parent','child']){
    const page=await ctx.newPage()
    const res=await page.goto(scope+(role==='parent'?'?':'?view=child&')+'notice=reminder')
    assert.ok(res.fromServiceWorker(),'cold launch requires the offline shell')
    await page.locator('.panel.'+role+' [data-do="tab:plan"][aria-pressed=true]').waitFor()
    assert.ok(!new URL(page.url()).searchParams.has('notice'),'refresh must not replay a notification')
    await page.locator('.panel.'+role+' [data-do="tab:home"]').tap()
    await page.locator('.panel.'+role+' .'+role+'-home').waitFor()
    assert.ok(await page.evaluate(async()=>{
      const img=new Image()
      img.src='assets/room.webp'
      await img.decode()
      return !!img.naturalWidth
    }))
    await page.close()
  }
  console.log('PASS both offline roles, reminder deep link, working tabs and cached image with server stopped')
}

async function run(){
  const server=http.createServer(serve)
  const errors=[]
  let browser
  try{
    await new Promise((resolve,reject)=>{
      server.once('error',reject)
      server.listen(0,'127.0.0.1',resolve)
    })
    const origin='http://127.0.0.1:'+server.address().port
    const scope=origin+route
    browser=await chromium.launch({channel:'chrome',headless:true})
    const ctx=await browser.newContext({
      locale:'zh-CN',viewport:{width:375,height:812},isMobile:true,hasTouch:true,reducedMotion:'reduce'
    })
    ctx.setDefaultTimeout(10000)
    ctx.on('page',page=>page.on('pageerror',e=>errors.push(e.message)))
    await ctx.route('**/*',request=>{
      const url=new URL(request.request().url())
      if(url.origin===origin || !/^https?:$/.test(url.protocol))return request.continue()
      errors.push('Unexpected external request to '+url.origin)
      return request.abort()
    })
    const probe=await ctx.newPage()
    await probe.goto(origin+'/probe.html')
    const cdp=await ctx.newCDPSession(probe)
    let id
    cdp.on('ServiceWorker.workerRegistrationUpdated',({registrations})=>{
      for(const entry of registrations)if(entry.scopeURL===scope && !entry.isDeleted)id=entry.registrationId
    })
    await cdp.send('ServiceWorker.enable')
    await checkInstallation(ctx,scope)
    await pushWhenClosed(ctx,probe,cdp,id,scope)
    server.closeAllConnections()
    await new Promise(resolve=>server.close(resolve))
    await offlineLaunch(ctx,scope)
    assert.deepEqual(errors,[])
  }finally{
    if(browser)await browser.close()
    if(server.listening){server.closeAllConnections();server.close()}
  }
}
run().catch(error=>{console.error(error);process.exitCode=1})
