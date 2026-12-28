// One ordered data channel, one parent clock and one authoritative model per session.
;(() => {
  'use strict'
  const family=window.AnbanFamily
  function create(role,io,callbacks){
    const parent=role==='parent'
    let closed=false,last=Date.now(),version=0,request=0,ready=false,chain=Promise.resolve()
    const waits=new Map()
    function check(){
      if(Date.now()-last>20000) return fail('对方长时间未回应，请保持两边页面打开。')
      send({type:'ping'})
    }
    const heartbeat=setInterval(check,4500)
    function close(){
      if(closed) return
      closed=true
      clearInterval(heartbeat)
      for(const entry of waits.values()) {clearTimeout(entry.timer);entry.done(false)}
      waits.clear()
    }
    function fail(message='收到无法识别的同步信息，已断开连接。'){
      if(!closed){close();callbacks.error(message)}
    }
    function send(msg){
      if(closed) return false
      if(!io.send(msg)){fail('数据未能送达，请重新配对。');return false}
      return true
    }
    function publish(s){
      if(!parent||closed) return
      const value=family.project(s)
      if(!value) return fail('本地演示记录格式不兼容，请检查后重试。')
      send({type:'state',version:++version,value})
    }
    function submit(action){
      if(parent||closed||!ready||waits.size>=12) return Promise.resolve(false)
      const id=++request
      return new Promise(done=>{
        const timer=setTimeout(()=>fail('操作未获确认，连接已中断。'),11000)
        waits.set(id,{done,timer})
        send({type:'request',id,action})
      })
    }
    function handle(msg){
      if(closed) return
      if(!msg||typeof msg!=='object'||Array.isArray(msg)) return fail()
      last=Date.now()
      if(msg.type==='ping') return send({type:'pong'})
      if(msg.type==='pong') return
      if(!parent && msg.type==='state'){
        if(msg.version!==version+1 || !family.valid(msg.value)) return fail()
        version=msg.version
        if(!ready){
          ready=true
          callbacks.start(msg.value)
          send({type:'synced'})
        }else callbacks.state(msg.value)
        return
      }
      if(parent && msg.type==='synced' && !ready && version){
        ready=true
        callbacks.start()
        return
      }
      if(!ready) return fail()
      if(parent && msg.type==='request' && msg.id===request+1){
        const id=++request
        chain=chain.then(async()=>{
          if(closed) return
          const ok=await callbacks.apply(msg.action,()=>!closed)
          if(!closed) send({type:'ack',id,ok:!!ok})
        }).catch(()=>fail())
        return
      }
      if(!parent && msg.type==='ack' && typeof msg.ok==='boolean' && waits.has(msg.id)){
        const {done,timer}=waits.get(msg.id)
        waits.delete(msg.id)
        clearTimeout(timer)
        done(msg.ok)
        return
      }
      fail()
    }
    return {handle,publish,submit,check,close}
  }
  window.AnbanLink={create}
})()
