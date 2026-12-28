// node --test tests/qr.test.cjs (Playwright + Chrome). No network or physical camera.
const {test, before, after} = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const {chromium} = require('playwright')

let browser, page
before(async () => {
  browser = await chromium.launch({channel:'chrome',headless:true})
  page = await browser.newPage({offline:true})
  await page.setContent('<canvas></canvas><dialog><video></video></dialog>')
  for (const name of ['vendor/qrcode.js','vendor/jsQR.js','qr.js']) {
    await page.addScriptTag({path:path.resolve(__dirname,'..',name)})
  }
  await page.evaluate(() => {
    window.canvas = document.querySelector('canvas')
    window.video = document.querySelector('video')
    window.dialog = document.querySelector('dialog')
    dialog.showModal()
    Object.defineProperty(navigator, 'mediaDevices', {value:{}})
    window.invite = 'https://khalilzheng.cn/anban-care/?view=parent#pair='+'Az_4.2-9~'.repeat(36)
  })
})
after(async () => { await browser?.close() })

test('高清码和带背景的手机截图都能本地识别，支持长口令', async () => {
  const ok = await page.evaluate(async () => {
    const decode = async image => {
      const data = await new Promise(resolve => image.toBlob(resolve))
      return AnbanQR.fromFile(new File([data], '截图.png', {type:'image/png'}))
    }
    for (const text of [invite, '安伴 · 家庭照护', 'AN1.'+'m6D_'.repeat(200)]) {
      AnbanQR.draw(canvas, text)
      if (await decode(canvas) !== text) return false
    }
    AnbanQR.draw(canvas, invite)
    const shot=document.createElement('canvas')
    shot.width=1170
    shot.height=2532
    const ctx=shot.getContext('2d')
    ctx.fillStyle='#f4f5f1'
    ctx.fillRect(0,0,shot.width,shot.height)
    ctx.drawImage(canvas,195,640,780,780)
    return (await decode(shot)) === invite
  })
  assert.equal(ok,true)
})

test('图片无效或没有二维码会返回可读提示，生成失败时清空旧码', async () => {
  const [broken, blank, width] = await page.evaluate(async () => {
    const reason = async input => AnbanQR.fromFile(input).catch(e=>e.message)
    const invalid = await reason(new File(['!'],'broken.png'))
    AnbanQR.draw(canvas,invite)
    try { AnbanQR.draw(canvas,'x'.repeat(5000)) } catch {}
    const cleared=canvas.width
    canvas.width=canvas.height=100
    return [invalid,await reason(await new Promise(r=>canvas.toBlob(r))),cleared]
  })
  assert.match(broken,/无法读取/)
  assert.match(blank,/未识别/)
  assert.equal(width,0)
})

test('模拟后置相机从视频读码，回调前停止所有轨道', async () => {
  const result = await page.evaluate(async () => {
    let requested, stream
    AnbanQR.draw(canvas, invite)
    navigator.mediaDevices.getUserMedia = async opts => {
      requested = opts
      return stream = canvas.captureStream(12)
    }
    const text = await new Promise((onCode,onError) => {
      AnbanQR.start(video,{onCode,onError})
      setTimeout(()=>onError('模拟相机未收到帧'),5000)
    })
    return [text === invite, requested.audio, requested.video.facingMode.ideal,
      video.srcObject === null,stream.getTracks()[0].readyState]
  })
  assert.deepEqual(result, [true,false,'environment',true,'ended'])
})

test('拒绝相机权限时提示替代方法，取消后迟到的相机授权不会重新打开画面', async () => {
  const [error,events,stopped] = await page.evaluate(async () => {
    const events=[]
    const callbacks={onCode:x=>events.push(x),onError:x=>events.push(x)}
    navigator.mediaDevices.getUserMedia=async()=>{throw new DOMException('permission','NotAllowedError')}
    await AnbanQR.start(video,callbacks)
    const error=events.pop()
    let permit
    navigator.mediaDevices.getUserMedia=()=>new Promise(r=>{permit=r})
    const opening=AnbanQR.start(video,callbacks)
    AnbanQR.stop()
    const stream=canvas.captureStream(12)
    permit(stream)
    await opening
    return [error,events,!stream.active&&video.srcObject===null]
  })
  assert.match(error,/相机权限.*截图/)
  assert.deepEqual(events,[])
  assert.ok(stopped)
})

test('关闭弹窗、切后台和离开页面均释放相机', async () => {
  const results=await page.evaluate(async () => {
    let stream
    canvas.width=canvas.height=256
    navigator.mediaDevices.getUserMedia=async()=>{
      const media=stream=canvas.captureStream(10)
      setTimeout(()=>{
        canvas.getContext('2d').fillRect(0,0,256,256)
        media.getVideoTracks()[0].requestFrame()
      },100)
      return media
    }
    const closed=[]
    for (const event of ['close','visibilitychange','pagehide']) {
      await Promise.race([
        AnbanQR.start(video,{onCode(){},onError(){}}),
        new Promise((_,reject)=>setTimeout(()=>reject(new Error('相机视频超时')),3000))
      ])
      if (!stream.active) throw new Error('相机未启动')
      if(event==='visibilitychange'){
        Object.defineProperty(document,'hidden',{configurable:true,value:true})
        document.dispatchEvent(new Event(event))
        delete document.hidden
      }else (event==='close'?dialog:window).dispatchEvent(new Event(event))
      closed.push(!stream.active&&video.srcObject===null)
    }
    return closed
  })
  assert.deepEqual(results,[true,true,true])
})
