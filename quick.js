// QR invitations are single-use. Bound peers meet again at separate role IDs.
;(() => {
  'use strict'
  const {random,authenticate}=window.AnbanBinding
  const format = /^ANB3\.[a-f0-9]{32}\.[a-f0-9]{32}$/
  function create({onOpen,onMessage,onClose}){
    let peer, channel, closed=false, authorized=false, partial='', record, resuming=false
    let target, dialing=false, dialTimer, deadline
    const label='anban-v2'
    function close(){
      if(closed) return
      closed=true
      clearTimeout(dialTimer)
      clearTimeout(deadline)
      channel?.close()
      peer?.destroy()
      record=null
      partial=''
    }
    function fail(message){
      if(closed) return
      close()
      onClose(message)
    }
    function attach(conn,outgoing=false){
      if(!conn)return fail('无法连接到另一台手机。')
      if(closed || authorized || conn.label!==label || conn.serialization!=='raw' ||
        (resuming && conn.peer!==target)){
        conn.close()
        return
      }
      // In a simultaneous dial, keep the parent's outgoing connection on both ends.
      if(channel){
        if(!resuming || record.role!=='child' || !dialing || outgoing || channel.open)return conn.close()
        const previous=channel
        clearTimeout(deadline)
        channel=null
        previous.close()
      }
      clearTimeout(dialTimer)
      deadline=setTimeout(()=>fail('连接超时，请检查两台手机的网络。'),16000)
      channel=conn
      dialing=outgoing
      let receive,queued=Promise.resolve(),pending=0
      const current=()=>!closed && channel===conn
      conn.on('close',()=>{if(current())fail('对方已离开，或连接已断开。')})
      conn.on('error',()=>{if(current())fail('直连中断，请检查网络。')})
      conn.on('open',()=>{
        if(!current())return
        receive=authenticate(record,conn.peerConnection,str=>{
          if(!current())return false
          try{conn.send(str);return true}catch{return false}
        },()=>{
          if(!current())return
          authorized=true
          clearTimeout(deadline)
          record=null
          peer.disconnect()
          onOpen()
        },()=>{if(current())fail('设备核对失败，未同步家庭记录。')})
      })
      conn.on('data',raw=>{
        if(!current())return
        if(++pending>96 || typeof raw!=='string' || raw.length>3001)return fail('连接数据格式异常。')
        queued=queued.then(()=>{
          pending--
          if(!current())return
          return authorized?decode(raw):receive(raw)
        }).catch(()=>{if(current())fail('连接异常，请重试。')})
      })
    }
    function decode(raw){
      if(raw.length<2 || !['+','='].includes(raw[0]) ||
        partial.length+raw.length>131072) return fail('连接数据格式异常。')
      partial+=raw.slice(1)
      if(raw[0]==='+') return
      let msg
      try{msg=JSON.parse(partial)}catch{return fail('连接数据无效。')}
      partial=''
      onMessage(msg)
    }
    function send(msg){
      if(!authorized || closed || !channel?.open) return false
      try{
        const data=JSON.stringify(msg)
        if(data.length>131000 || channel.dataChannel.bufferedAmount>524288) return false
        for(let i=0;i<data.length;){
          let end=Math.min(data.length,i+3000)
          if(end<data.length && /[\uD800-\uDBFF]/.test(data[end-1])) end--
          channel.send((end===data.length?'=':'+')+data.slice(i,end))
          i=end
        }
        return true
      }catch{return false}
    }
    function dial(){
      if(closed || channel || !peer.open)return
      try{attach(peer.connect(target,{label,serialization:'raw',reliable:true}),true)}
      catch{fail('暂时无法连接。')}
    }
    function listen(id,ready){
      if(!window.Peer || !window.RTCPeerConnection || !crypto.subtle) return fail('请用新版浏览器打开安伴的 HTTPS 页面，或用同一 Wi-Fi 互扫。')
      try{
        peer=new Peer(id, {
          secure:true,debug:0,config:{iceServers:[{urls:'stun:stun.cloudflare.com:3478'}]}
        })
        peer.on('open',()=>{
          if(closed) return
          // Whichever phone wakes up second initiates; a waiting phone needn't
          // keep creating new WebRTC offers or repeatedly poll the broker.
          if(resuming)dialTimer=setTimeout(dial,record.role==='parent'?0:1800)
          else if(target)dial()
          else ready('ANB3.'+record.id+'.'+record.secret)
        })
        peer.on('connection',c=>!resuming && target?c.close():attach(c))
        peer.on('call',c=>c.close())
        peer.on('error',e=>{
          if(closed || authorized)return
          if(resuming && e.type==='peer-unavailable'){
            if(dialing && channel && !channel.open){
              clearTimeout(deadline)
              const previous=channel
              channel=null
              previous.close()
            }
            return
          }
          fail(e.type==='peer-unavailable'?'邀请已失效，请让子女重新出示配对码。':'快捷配对服务不可用，可改用同一 Wi-Fi 互扫。')
        })
        peer.on('disconnected',()=>{if(!authorized)fail('快捷配对服务已断开，请重试或改用同一 Wi-Fi 互扫。')})
      }catch{fail('无法启动快捷配对，请改用同一 Wi-Fi 互扫。')}
    }
    function start(code,ready){
      if(code && !format.test(code)) return fail('邀请无效，请让子女重新生成。')
      const [,id,secret]=code?code.split('.'):['',random(),random()]
      record={role:code?'parent':'child',id,secret}
      target=code?'anb'+id:null
      listen('anb'+(code?random():id),ready)
    }
    function resume(binding){
      resuming=true
      record=binding
      const id=role=>'anbr'+role[0]+binding.id
      target=id(binding.role==='parent'?'child':'parent')
      listen(id(binding.role))
    }
    return {start,resume,send,close}
  }
  window.AnbanQuick={create,format}
})()
