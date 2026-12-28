// Camera frames and selected screenshots are decoded in this browser.
;(() => {
  'use strict'
  let current

  function draw(canvas, text) {
    canvas.width = canvas.height = 0 // Don't leave an expired invitation visible on error.
    if (!window.qrcode || !text || typeof text !== 'string' || text.length > 4096) {
      throw new Error('无法生成二维码，请改用复制口令。')
    }
    const qr = qrcode(0, 'M')
    const original = qrcode.stringToBytes
    try {
      qrcode.stringToBytes = qrcode.stringToBytesFuncs['UTF-8']
      qr.addData(text, 'Byte')
      qr.make()
    } catch {
      throw new Error('配对内容太长，请改用复制口令。')
    } finally {
      qrcode.stringToBytes = original
    }
    const n = qr.getModuleCount()
    const unit = Math.max(6, Math.ceil(640 / (n + 8)))
    canvas.width = canvas.height = unit * (n + 8)
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.fillStyle = '#102e26'
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        if (qr.isDark(y, x)) ctx.fillRect((x + 4) * unit, (y + 4) * unit, unit, unit)
      }
    }
  }

  function decode(canvas, source, width, height, maxEdge) {
    const scale = Math.min(1, maxEdge / Math.max(width, height))
    const w = Math.max(1, Math.round(width * scale))
    const h = Math.max(1, Math.round(height * scale))
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w
      canvas.height = h
    }
    const ctx = canvas.getContext('2d', {willReadFrequently:true})
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, w, h)
    ctx.drawImage(source, 0, 0, w, h)
    return jsQR(ctx.getImageData(0, 0, w, h).data, w, h, {inversionAttempts:'dontInvert'})?.data
  }

  async function fromFile(file) {
    if (!file?.size) throw new Error('请选择一张配对码截图。')
    if (file.size > 20 * 1024 * 1024) throw new Error('图片过大，请裁剪二维码附近区域后重试。')
    if (!window.jsQR) throw new Error('扫码组件未加载，请刷新或粘贴配对口令。')
    let bitmap, result
    try {
      if (window.createImageBitmap) {
        bitmap = await createImageBitmap(file)
      } else {
        const reader = new FileReader()
        bitmap = new Image()
        bitmap.src = await new Promise((resolve, reject) => {
          reader.onload = () => resolve(reader.result)
          reader.onerror = reject
          reader.readAsDataURL(file)
        })
        await bitmap.decode()
      }
      const canvas = document.createElement('canvas')
      result = decode(canvas, bitmap, bitmap.width, bitmap.height, 1800)
    } catch {
      throw new Error('无法读取这张图片，请选择清晰的二维码截图。')
    } finally {
      bitmap?.close?.()
    }
    if (!result) throw new Error('未识别到二维码，请保留完整的码和四周白边。')
    return result
  }

  function stop() {
    if (!current) return
    const {video, stream, timer, timeout, dialog} = current
    current = null
    clearTimeout(timer)
    clearTimeout(timeout)
    dialog?.removeEventListener('close', stop)
    stream?.getTracks().forEach(track => track.stop())
    video.srcObject = null
  }

  async function start(video, {onCode, onError}) {
    stop()
    if (!navigator.mediaDevices?.getUserMedia || !window.jsQR) {
      onError('这里无法开启相机，请用浏览器打开 HTTPS 页面，或选择截图、粘贴口令。')
      return
    }
    const run = current = {video, dialog:video.closest('dialog'), onError}
    function fail(message) {
      if (current !== run) return
      stop()
      onError(message)
    }
    run.dialog?.addEventListener('close', stop)
    run.timeout = setTimeout(() => fail('扫码超时，请重新打开相机或选择二维码截图。'), 60000)
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio:false, video:{facingMode:{ideal:'environment'}, width:{ideal:1280}, height:{ideal:960}}
      })
      // The user may have left this panel while the permission prompt was visible.
      if (current !== run) {
        stream.getTracks().forEach(track => track.stop())
        return
      }
      run.stream = stream
      stream.getVideoTracks()[0]?.addEventListener('ended', () => fail('相机已关闭，请重新扫码。'), {once:true})
      video.muted = true
      video.playsInline = true
      video.srcObject = stream
      await video.play()
    } catch (error) {
      fail(error.name === 'NotAllowedError'
        ? '相机权限未开启，请允许访问相机，或选择截图、粘贴口令。'
        : '相机暂时不可用，请选择二维码截图或粘贴口令。')
      return
    }
    const canvas = document.createElement('canvas')
    function frame() {
      if (current !== run) return
      if (video.readyState >= 2 && video.videoWidth && video.videoHeight) {
        let text
        try {
          text = decode(canvas, video, video.videoWidth, video.videoHeight, 1080)
        } catch {
          fail('无法读取相机画面，请改用截图或粘贴口令。')
          return
        }
        if (text) {
          stop()
          onCode(text)
          return
        }
      }
      run.timer = setTimeout(frame, 200)
    }
    frame()
  }

  window.addEventListener('pagehide', stop)
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden || !current) return
    const {onError} = current
    stop()
    onError('切到后台已关闭相机，请重新扫码。')
  })
  window.AnbanQR = {draw, start, stop, fromFile}
})()
