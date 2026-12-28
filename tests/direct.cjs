// node tests/direct.cjs. A local Chrome and Playwright are required.
const {chromium} = require('playwright')
const assert = require('node:assert/strict')
const path = require('node:path')

async function run() {
  const browser = await chromium.launch({channel:'chrome',headless:true})
  const errors=[]
  const requests=[]
  try {
    const newPeer = async () => {
      const page = await browser.newPage({viewport:{width:390,height:844}})
      page.on('pageerror',error=>errors.push(error.message))
      await page.route('https://anban.test/',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><title>Test</title>'}))
      await page.goto('https://anban.test/')
      page.on('request',req=>requests.push(new URL(req.url()).hostname))
      await page.addScriptTag({path:path.resolve(__dirname,'../direct.js')})
      await page.evaluate(()=>{
        window.events = []
        window.received = []
        window.peer = AnbanDirect.create({
          onOpen(){ events.push('open'); peer.send({type:'hello'}) },
          onMessage(msg){ received.push(msg) },
          onClose(message){ events.push('closed'); window.reason = message }
        })
      })
      return page
    }
    const [host,guest] = await Promise.all([newPeer(),newPeer()])
    const offer = await host.evaluate(()=>peer.offer())
    assert.ok(offer.startsWith('ANB1H.'))
    assert.equal(await host.evaluate(()=>peer.send({type:'too soon'})),false)
    await assert.rejects(guest.evaluate(()=>peer.answer('https://invalid.test/')), /配对码/)
    const fields = offer.split('.')
    for (const other of ['203.0.113.100','2001:db8::1','fd::1','not-local.invalid','100.64.0.1']) {
      const invalid = fields.slice()
      invalid[9] = invalid[9].replace(/^[^~]+/,Buffer.from(other).toString('base64url'))
      await assert.rejects(guest.evaluate(input=>peer.answer(input),invalid.join('.')), /局域网/)
    }
    const answer = await guest.evaluate(input=>peer.answer(input),offer)
    assert.ok(answer.startsWith('ANB1G.'))
    const mismatch = answer.split('.')
    mismatch[1] = mismatch[1].replace(/^./,c=>c==='a'?'b':'a')
    await assert.rejects(host.evaluate(input=>peer.accept(input),mismatch.join('.')), /邀请不符/)
    await host.evaluate(input=>peer.accept(input),answer)
    await assert.rejects(host.evaluate(input=>peer.accept(input),answer), /新邀请/)
    console.log('PASS reject public addresses, incorrect session and duplicate replies')
    for (const p of [host,guest]) {
      await p.waitForFunction(()=>received[0]?.type==='hello',undefined,{timeout:15000})
      assert.deepEqual(await p.evaluate(()=>events),['open'])
    }
    const large = '安伴妈妈和女儿'.repeat(2400)
    for (const [from,to] of [[host,guest],[guest,host]]) {
      assert.equal(await from.evaluate(()=>peer.send('bad envelope')),false)
      assert.equal(await from.evaluate(()=>peer.send({text:'X'.repeat(300000)})),false)
      assert.equal(await from.evaluate(text=>peer.send({type:'state',text})&&peer.send({type:'ack'}),large),true)
      await to.waitForFunction(()=>received.length===3)
      assert.deepEqual(await to.evaluate(()=>received.slice(1)),[{type:'state',text:large},{type:'ack'}])
    }
    console.log('PASS two isolated browser contexts, bidirectional ordered transfer, UTF-8 reassembly and size limits')
    await host.evaluate(()=>peer.close())
    assert.equal(await host.evaluate(()=>peer.send({type:'again'})),false)
    await guest.waitForFunction(()=>events.includes('closed'),undefined,{timeout:10000})
    assert.deepEqual(await host.evaluate(()=>events),['open'])
    assert.deepEqual(await guest.evaluate(()=>events),['open','closed'])
    const cancelled = await host.evaluate(async()=>{
      const pair = AnbanDirect.create()
      const task = pair.offer()
      pair.close()
      return Promise.race([task.then(()=>false,()=>true),new Promise(resolve=>setTimeout(()=>resolve(false),2000))])
    })
    assert.ok(cancelled)
    assert.deepEqual(errors,[])
    assert.deepEqual(requests,[])
    console.log('PASS remote close, pending cancellation and no external browser requests')
  } finally { await browser.close() }
}
run().catch(error=>{console.error(error);process.exitCode=1})
