// node tests/daily.cjs [--live | --export]  •  Chrome + Playwright, two roles and mobile layouts
const {chromium}=require('playwright')
const assert=require('node:assert/strict')
const {pathToFileURL}=require('node:url')
const path=require('node:path')
const url=process.argv.includes('--live')?'https://khalilzheng.cn/anban-care/':
  pathToFileURL(path.resolve(__dirname,'..',process.argv.includes('--export')?'dist/安伴-双端体验.html':'index.html')).href
async function run(){
  const browser=await chromium.launch({channel:'chrome',headless:true})
  try{
    const errors=[]
    const p=await browser.newPage({viewport:{width:1440,height:900},locale:'zh-CN',reducedMotion:'reduce'})
    p.on('pageerror',e=>errors.push(e.message))
    p.setDefaultTimeout(5500)
    const tap=(action,root='')=>p.locator(root+' [data-do="'+action+'"]:visible').first().click()
    const child=a=>tap(a,'.child'),parent=a=>tap(a,'.parent')
    const see=(selector,text)=>p.locator(selector).filter({hasText:text}).first().waitFor()
    const read=()=>p.evaluate(()=>JSON.parse(localStorage.getItem('anban.family.v1')))
    const stamp='2027-05-10T10:26:00'
    await p.clock.setFixedTime(new Date(stamp))
    await p.goto(url,{timeout:40000})
    await child('ask-safe')
    await see('.parent .safe','我很好')
    await child('cancel-ask')
    await see('.parent .safe','报平安')
    await child('ask-safe')
    await parent('safe')
    await see('.child .notice','妈妈报了平安')
    await see('.parent .safe','等女儿回应')
    await child('ack-safe')
    await see('.parent .safe','女儿已回应')
    await p.reload()
    await see('.parent .safe','女儿已回应')
    assert.equal((await read()).checkIn.phase,'seen')
    await parent('large')
    await p.reload()
    await p.locator('.parent.large').waitFor()
    assert.equal(await p.locator('.child.large').count(),0)
    assert.ok(!('large' in await read()))
    console.log('PASS ask, withdraw, reply, explicit acknowledgement, reload and local text size')
    await parent('large')
    await parent('tab:me')
    await parent('share:health')
    await tap('scene')
    await tap('pulse','#overlay')
    await see('.child .incident','手环安全提醒')
    assert.doesNotMatch(await p.locator('.child .incident').innerText(),/126|心率|按键/)
    await parent('resolve')
    await parent('trip')
    await tap('travel','#overlay')
    await see('.parent .walk-action','到家报平安')
    await child('ask-safe')
    await see('.parent .safe','我很好')
    await parent('safe')
    await see('.parent .safe','等女儿回应')
    assert.ok((await read()).trip,'reply does not imply returning home')
    await parent('travel')
    // HTTPS serializes writes with Web Locks. Wait for the committed UI state
    // before checking storage or issuing a request for the new report.
    await see('.parent .walk-action','出门散步')
    assert.equal((await read()).trip,null)
    await child('ack-safe')
    await see('.parent .safe','女儿已回应')
    console.log('PASS private wristband alert and independent walk / check-in state')
    await p.evaluate(()=>{
      const key='anban.family.v1'
      let s=JSON.parse(localStorage.getItem(key))
      for(const [text,date,by] of [['准时散步','2027-05-10','parent'],['周末吃饭','2027-05-11','child'],['周末碰面','2027-05-12','child']])
        s=AnbanModel.reduce(s,{type:'ADD',text,kind:'family',time:'10:26',date,by})
      localStorage.setItem(key,JSON.stringify(s))
    })
    await p.reload()
    await see('.parent .task:first-child.ringing','准时散步')
    await p.clock.setFixedTime(new Date('2027-05-11T08:05:00'))
    await p.reload()
    await see('.parent .safe','报平安')
    assert.doesNotMatch(await p.locator('.parent .safe').innerText(),/已报平安|已回应/)
    await parent('tab:plan')
    await p.locator('.parent .past summary').click()
    await see('.parent .past .task','已过期')
    await parent('tab:home')
    console.log('PASS ringing task priority, midnight reset and past reminders')
    for(const width of [320,375,390,430,768,850,1366]){
      await p.setViewportSize({width,height:width<380?650:844})
      for(const role of ['child','parent']){
        await tap('view:'+role)
        for(const size of role==='parent'?[false,true]:[false]){
          if(size)await parent('large')
          const bad=await p.evaluate(()=>[document.documentElement,...document.querySelectorAll('.screen,.shell,.daily,.checkin,.greeting,.bar,.quick,.tools,.daily button,.greeting-actions')].filter(e=>e.scrollWidth>e.clientWidth+1).map(el=>el.className))
          assert.deepEqual(bad,[],role+' '+width+' large='+size)
          if(size)await parent('large')
        }
      }
    }
    if(!process.argv.includes('--live')){
      const limited=await browser.newPage({viewport:{width:390,height:844}})
      limited.on('pageerror',e=>errors.push(e.message))
      await limited.addInitScript(()=>Object.defineProperty(window,'localStorage',{
        get(){throw new DOMException('Disabled','SecurityError')}
      }))
      await limited.goto(url+'?view=parent')
      await limited.locator('.parent [data-do=large]').click()
      await limited.locator('.parent.large').waitFor()
      await limited.locator('.parent [data-do=safe]').click()
      await limited.locator('.parent .safe').filter({hasText:'等女儿回应'}).waitFor()
      await limited.close()
      console.log('PASS temporary mode remains usable when browser storage is blocked')
    }
    assert.deepEqual(errors,[])
    console.log('PASS mobile and desktop action layouts, no script errors')
  }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1})
