// One-scan rendezvous. Only used after selecting quick pairing.
// Signaling gets the random peer ID. The separate QR token travels over the data channel.
;(() => {
  'use strict'
  const random = () => Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('')
  const format = /^ANB2\.[a-f0-9]{32}\.[a-f0-9]{32}$/
  function create({onOpen,onMessage,onClose}){
    let peer, channel, closed=false, authorized=false, token, partial='', receiver=false
    function close(){
      if(closed) return
      closed=true
      channel?.close()
      peer?.destroy()
      token=partial=''
    }
    function fail(message){
      if(closed) return
      close()
      onClose(message)
    }
    function attach(conn){
      if(closed || channel || conn.label!=='anban-v1' || conn.serialization!=='raw'){
        conn.close()
        return
      }
      channel=conn
      conn.on('close',()=>fail('对方已离开，或连接已断开。'))
      conn.on('error',()=>fail('直连中断，请重新配对。'))
      conn.on('open',()=>{
        if(receiver && !closed) conn.send('join:'+token)
      })
      conn.on('data',raw=>{
        if(closed) return
        if(!authorized){
          if(raw!==(receiver?'ready':'join:'+token)) return fail('配对码不匹配，请重新生成。')
          if(!receiver) conn.send('ready')
          authorized=true
          token=''
          // Retire the invitation immediately. Established data channels remain open.
          peer.disconnect()
          onOpen()
          return
        }
        if(typeof raw!=='string' || raw.length<2 || raw.length>3001 || !['+','='].includes(raw[0]) ||
          partial.length+raw.length>131072) return fail('连接数据格式异常。')
        partial+=raw.slice(1)
        if(raw[0]==='+') return
        let msg
        try{msg=JSON.parse(partial)}catch{return fail('连接数据无效。')}
        partial=''
        onMessage(msg)
      })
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
    function start(code,ready){
      if(!window.Peer || !window.RTCPeerConnection) return fail('浏览器不支持实时配对，请换用新版 Chrome、Edge 或 Safari。')
      if(code && !format.test(code)) return fail('邀请无效，请让子女重新生成。')
      receiver=!!code
      const target=receiver?code.split('.')[1]:random()
      token=receiver?code.split('.')[2]:random()
      try{
        peer=new Peer('anb'+(receiver?random():target), {
          secure:true,debug:0,config:{iceServers:[{urls:'stun:stun.cloudflare.com:3478'}]}
        })
        peer.on('open',()=>{
          if(closed) return
          if(receiver) attach(peer.connect('anb'+target,{label:'anban-v1',serialization:'raw',reliable:true}))
          else ready('ANB2.'+target+'.'+token)
        })
        peer.on('connection',c=>receiver?c.close():attach(c))
        peer.on('call',c=>c.close())
        peer.on('error',e=>{
          if(!authorized) fail(e.type==='peer-unavailable'?'邀请已失效，请让子女重新出示配对码。':'快捷配对服务不可用，可改用同一 Wi-Fi 互扫。')
        })
        peer.on('disconnected',()=>{if(!authorized)fail('快捷配对服务已断开，请重试或改用同一 Wi-Fi 互扫。')})
      }catch{fail('无法启动快捷配对，请改用同一 Wi-Fi 互扫。')}
    }
    return {start,send,close}
  }
  window.AnbanQuick={create,format}
})()
