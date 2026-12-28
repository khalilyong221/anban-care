// One pair, one ordered channel. Signalling travels in two QR codes.
// No STUN/TURN service, remote signalling host or media permission required.
;(() => {
  'use strict'
  const label = 'anban-direct-v1'
  const frameBytes = 12 * 1024
  const maxBytes = 256 * 1024
  const invalid = '配对码不完整，请重新扫描或粘贴完整内容。'
  const noNetwork = '没有可用的局域网地址。请连接同一 Wi-Fi，允许浏览器访问本地网络后重试。'
  const fail = (ok, reason = invalid) => {
    if (!ok) throw new Error(reason)
  }
  const encode = data => btoa(data).replaceAll('+','-').replaceAll('/','_').replaceAll('=','')
  function decode(data) {
    fail(/^[\w-]+$/.test(data))
    try {
      const value = atob(data.replaceAll('-','+').replaceAll('_','/'))
      fail(encode(value) === data)
      return value
    } catch {
      throw new Error(invalid)
    }
  }
  const integer = (s, max) => /^[1-9]\d{0,9}$/.test(s) && Number(s) <= max

  function local(address) {
    // Browsers may conceal a LAN address behind a single mDNS name.
    if (/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.local$/i.test(address)) return true
    if (/^(?:f[cd][0-9a-f]{2}|fe[89ab][0-9a-f]):[0-9a-f:]{1,35}$/i.test(address)) {
      try { return !!new URL('http://[' + address + ']/').hostname } catch { return false }
    }
    const parts = address.split('.')
    if (parts.length !== 4 || parts.some(p => !/^(?:0|[1-9]\d{0,2})$/.test(p) || Number(p)>255)) return false
    const [a,b] = parts.map(Number)
    return a===10 || (a===192 && b===168) || (a===172 && b>=16 && b<=31) || (a===169 && b===254)
  }

  // Keep only host UDP candidates and SCTP parameters. Never take SDP, URLs
  // or ICE server definitions from the other device.
  function pack(description, session) {
    const lines = description.sdp.split(/\r?\n/)
    const field = name => lines.find(l => l.startsWith('a='+name+':'))?.slice(name.length+3)
    const list = new Set()
    for (const line of lines.filter(l => l.startsWith('a=candidate:'))) {
      const [,component,protocol,priority,address,port,typ,kind] = line.split(/\s+/)
      if (component !== '1' || protocol?.toLowerCase() !== 'udp' || typ !== 'typ' || kind !== 'host') continue
      if (!local(address) || Number(port) < 1024) continue
      list.add([encode(address),port,priority].join('~'))
      if (list.size === 8) break
    }
    fail(list.size, noNetwork)
    const hash = field('fingerprint')?.match(/^sha-256 ((?:[\da-f]{2}:){31}[\da-f]{2})$/i)
    fail(hash, '当前浏览器无法生成配对码，请更换浏览器后重试。')
    const fp = encode(String.fromCharCode(...hash[1].split(':').map(v=>parseInt(v,16))))
    const answer = description.type === 'answer'
    const code = [answer ? 'ANB1G':'ANB1H',session,encode(field('ice-ufrag')),encode(field('ice-pwd')),
      fp,field('setup'),field('mid'),field('sctp-port'),field('max-message-size') || '65536',...list].join('.')
    unpack(code, answer, session)
    return code
  }

  function unpack(code, answer, expected) {
    fail(typeof code==='string' && code.length<=2048 && /^[A-Za-z0-9_.~-]+$/.test(code))
    const [prefix,session,user,pass,fp,setup,mid,sctp,maximum,...list] = code.split('.')
    fail(prefix === (answer?'ANB1G':'ANB1H'), answer?'请扫描对方生成的回传码。':'请扫描对方生成的邀请二维码。')
    fail(/^[\w-]{16}$/.test(session) && list.length>0 && list.length<=8)
    if (answer) fail(session === expected, '回传码与本次邀请不符，请使用当前二维码重新配对。')
    const ufrag = decode(user), password = decode(pass), fingerprint = decode(fp)
    fail(/^[a-zA-Z0-9+/]{4,256}$/.test(ufrag) && /^[a-zA-Z0-9+/]{22,256}$/.test(password) && fingerprint.length===32)
    fail(answer?['active','passive'].includes(setup):setup==='actpass')
    fail(/^[\w-]{1,16}$/.test(mid) && integer(sctp,65535))
    fail(maximum==='0' || (integer(maximum,4294967295) && Number(maximum)>=16384))
    const hosts = list.map((entry,i)=>{
      const parts = entry.split('~')
      const [ip,port,priority] = parts
      fail(parts.length===3 && integer(port,65535) && Number(port)>1023 && integer(priority,2147483647))
      const address = decode(ip)
      fail(local(address), '此码不含有效的局域网地址，请重新配对。')
      return 'a=candidate:'+(i+1)+' 1 udp '+priority+' '+address+' '+port+' typ host'
    })
    const sha = [...fingerprint].map(c=>c.charCodeAt(0).toString(16).padStart(2,'0')).join(':').toUpperCase()
    const sdp = ['v=0','o=- 1 2 IN IP4 127.0.0.1','s=-','t=0 0','a=group:BUNDLE '+mid,
      'm=application 9 UDP/DTLS/SCTP webrtc-datachannel','c=IN IP4 0.0.0.0',
      'a=ice-ufrag:'+ufrag,'a=ice-pwd:'+password,'a=fingerprint:sha-256 '+sha,'a=setup:'+setup,
      'a=mid:'+mid,'a=sctp-port:'+sctp,'a=max-message-size:'+maximum,...hosts,'a=end-of-candidates',''].join('\r\n')
    return {session, description:{type:answer?'answer':'offer',sdp}}
  }

  function create({onOpen,onMessage,onClose}={}) {
    let pc, channel, session, finishGather, disconnectTimer, signalClosed
    let closed = false, online = false, expectingReply = false
    // Browser RTC requests can remain pending if their peer is closed mid-call.
    const cancellation = new Promise(resolve=>{ signalClosed=resolve })
    async function wait(task) {
      const result = await Promise.race([task,cancellation])
      active()
      return result
    }
    function close() {
      if (closed) return
      closed = true
      signalClosed()
      clearTimeout(disconnectTimer)
      finishGather?.()
      channel?.close()
      pc?.close()
    }
    function end(reason) {
      if (closed) return
      close()
      onClose?.(reason)
    }
    const active = () => fail(!closed,'本次配对已取消，请重新发起。')
    const canStart = () => {
      active()
      fail(!pc,'本次邀请已使用，请重新发起配对。')
      fail(window.RTCPeerConnection,'当前浏览器不支持手机直连，请使用新版 Safari、Chrome 或 Edge。')
    }
    function openChannel(dc) {
      if (closed) return dc.close()
      if (channel || dc.label!==label || !dc.ordered || dc.maxRetransmits!=null || dc.maxPacketLifeTime!=null) {
        return end('连接协议不符，请重新配对。')
      }
      channel = dc
      dc.binaryType = 'arraybuffer'
      dc.onopen = () => {
        if (closed || online) return
        online = true
        onOpen?.()
      }
      dc.onerror = dc.onclose = () => end('配对已断开，请重新连接。')
      let size = 0
      const parts = []
      dc.onmessage = event => {
        if (closed) return
        let message
        try {
          fail(event.data instanceof ArrayBuffer && event.data.byteLength>1 && event.data.byteLength<=frameBytes+1)
          const frame = new Uint8Array(event.data)
          fail(frame[0]===1 || (frame[0]===0 && frame.length===frameBytes+1))
          size += frame.length-1
          fail(size<=maxBytes)
          parts.push(frame.subarray(1))
          if (!frame[0]) return
          const data = new Uint8Array(size)
          let offset = 0
          for (const part of parts) { data.set(part,offset); offset+=part.length }
          size = parts.length = 0
          message = JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(data),(key,v)=>{
            fail(!['__proto__','constructor','prototype'].includes(key))
            return v
          })
          fail(message && typeof message==='object' && !Array.isArray(message))
        } catch {
          return end('收到无效数据，已断开连接。')
        }
        onMessage?.(message)
      }
      if (dc.readyState==='open') dc.onopen()
    }
    function send(message) {
      if (closed || !online || channel.readyState!=='open' || !message || typeof message!=='object' || Array.isArray(message)) return false
      let data
      try { data = new TextEncoder().encode(JSON.stringify(message)) } catch { return false }
      if (!data.length || data.length>maxBytes || channel.bufferedAmount+data.length>4*maxBytes) return false
      try {
        for (let i=0; i<data.length; i+=frameBytes) {
          const piece = data.subarray(i,i+frameBytes)
          const frame = new Uint8Array(piece.length+1)
          frame[0] = Number(i+piece.length===data.length)
          frame.set(piece,1)
          channel.send(frame)
        }
        return true
      } catch {
        end('消息没有送达，请检查网络后重新配对。')
        return false
      }
    }
    async function gather(description) {
      active()
      await wait(pc.setLocalDescription(description))
      if (pc.iceGatheringState!=='complete') await new Promise(resolve=>{
        finishGather = () => {
          clearTimeout(timer)
          pc.onicegatheringstatechange = null
          finishGather = null
          resolve()
        }
        const timer = setTimeout(finishGather,4000)
        pc.onicegatheringstatechange = () => {
          if (pc.iceGatheringState==='complete') finishGather?.()
        }
      })
      active()
      return pack(pc.localDescription,session)
    }
    // Opening or closing is observable only through the channel. Parsing a
    // reply is not enough to mark the peers as connected.
    function connect() {
      pc = new RTCPeerConnection({iceServers:[],iceCandidatePoolSize:0})
      pc.onconnectionstatechange = () => {
        if (closed) return
        clearTimeout(disconnectTimer)
        if (['failed','closed'].includes(pc.connectionState)) end('连接失败，请检查两台设备是否在允许互访的同一 Wi-Fi。')
        if (pc.connectionState==='disconnected') disconnectTimer=setTimeout(()=>end('网络已中断，请重新配对。'),8000)
      }
    }
    function failed(error) {
      close()
      if (error?.constructor===Error) throw error
      throw new Error('未能建立直连，请检查 Wi-Fi 和浏览器本地网络权限。')
    }
    async function offer() {
      canStart()
      session = encode(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(12))))
      try {
        connect()
        openChannel(pc.createDataChannel(label,{ordered:true}))
        const result = await gather(await wait(pc.createOffer()))
        expectingReply = true
        return result
      } catch (error) { failed(error) }
    }
    async function answer(input) {
      canStart()
      const remote = unpack(input,false)
      session = remote.session
      try {
        connect()
        pc.ondatachannel = event => openChannel(event.channel)
        await wait(pc.setRemoteDescription(remote.description))
        return await gather(await wait(pc.createAnswer()))
      } catch (error) { failed(error) }
    }
    async function accept(input) {
      active()
      fail(expectingReply,'请先生成新邀请，再扫描回传码。')
      const remote = unpack(input,true,session)
      expectingReply = false
      try {
        await wait(pc.setRemoteDescription(remote.description))
      } catch (error) { failed(error) }
    }
    return { offer, answer, accept, send, close }
  }
  window.AnbanDirect = {create}
})()
