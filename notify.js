// A push subscription is local to this app installation. The device key and
// pairing secret never appear in navigation URLs or notification payloads.
;(() => {
  'use strict'
  const B=window.AnbanBinding, M=window.AnbanModel
  const storage='anban.push.v1'
  const categories=['sos','alarm','reminder','late']
  const hex=b=>Array.from(new Uint8Array(b),v=>v.toString(16).padStart(2,'0')).join('')
  const encode=s=>new TextEncoder().encode(s)
  const digest=async s=>hex(await crypto.subtle.digest('SHA-256',encode(s)))
  const freshKey=()=>hex(crypto.getRandomValues(new Uint8Array(32)))
  const getRole=b=>b?.role||'solo'
  const same=(record,b)=>record.role===getRole(b) && record.owner===(b?.id||'')
  const isolated=()=>!!window.AnbanLan || !!(window.AnbanPair?.role && !window.AnbanPair.bound)
  async function group(binding,device){
    if(!binding)return digest('anban/push/solo/v1/'+device)
    const key=await crypto.subtle.importKey('raw',encode(binding.secret),{name:'HMAC',hash:'SHA-256'},false,['sign'])
    return hex(await crypto.subtle.sign('HMAC',key,encode('anban/push/family/v1/'+binding.id)))
  }
  function vapidBytes(str){
    const binary=atob(str.replace(/-/g,'+').replace(/_/g,'/'))
    if(binary.length!==65 || binary.charCodeAt(0)!==4)throw Error('Bad application server key')
    return Uint8Array.from(binary,c=>c.charCodeAt(0))
  }

  // An authoritative replacement snapshot removes pending alerts on resolve,
  // future reminders on cancel, and late-return alarms after arrival.
  function collect(s,kinds){
    const events=[]
    function add(ref,kind,at){
      if(kinds.includes(kind) && Number.isSafeInteger(at) && at>0)events.push({ref,kind,at})
    }
    const a=s.alert
    if(a && a.phase!=='taken'){
      const urgent=a.urgent || a.kind==='sos' || a.kind==='watch'
      const at=a.at+(!urgent && a.kind==='radar'?15000:0)
      add('alert-'+a.id,urgent?'sos':'alarm',at)
    }
    if(s.trip)add('walk','late',s.trip.until)
    if(s.band?.online===false){
      const event=s.log?.find(e=>e.icon==='Watch')
      add('band-'+(event?.id||0),'alarm',event?.at||s.band.updated)
    }
    for(const r of s.reminders){
      // IDs 1–3 are automatic demonstration records, not a user decision.
      if(r.status==='accepted' && r.id>3)add('plan-'+r.id,'reminder',M.when(r))
    }
    return events
  }
  function create({url,registration,changed=()=>{},getState}){
    let busy=false, error='', chain=Promise.resolve(), retry, retries=0, lastStatus='', parked=false
    // During page teardown Chrome may already report "denied" or stop
    // exposing storage while the peer connection is being parked. This
    // lifecycle transition must never revoke the user's push subscription.
    window.addEventListener('pagehide',()=>{parked=true})
    window.addEventListener('pageshow',()=>{parked=false})
    const base=(url||'').replace(/\/+$/,'')
    function read(){
      try{
        const r=JSON.parse(localStorage.getItem(storage))
        if(r && /^[a-f0-9]{64}$/.test(r.key) && Array.isArray(r.kinds))return r
      }catch{}
      return null
    }
    function write(r){
      try{
        if(!r)localStorage.removeItem(storage)
        else localStorage.setItem(storage,JSON.stringify(r))
      }catch{throw fault('无法保存通知设置，请允许本站使用本机存储。')}
    }
    const permission=()=>window.Notification?.permission
    function status(){
      const r=read(), b=B.read()
      const eligible=r && !r.removing && same(r,b) && !isolated() && permission()==='granted'
      return {role:getRole(b),enabled:!!(eligible && r.registered),busy,error,
        kinds:eligible?r.kinds.slice():[],lastSync:eligible?r.lastSync||0:0,
        pending:!!r && (r.removing===true || !r.registered || r.sent!==r.version)}
    }
    function update(){
      const current=JSON.stringify(status())
      if(current===lastStatus)return
      lastStatus=current
      changed()
    }
    const fault=message=>Object.assign(new Error(message),{userMessage:message})
    async function api(path,body){
      if(!base)throw fault('尚未配置后台通知服务。')
      if(navigator.onLine===false)throw fault('网络已断开，请联网后重试。')
      const res=await fetch(base+'/v1/'+path,{
        method:body?'POST':'GET',credentials:'omit',redirect:'error',cache:'no-store',
        ...(body?{headers:{'Content-Type':'application/json'},body:JSON.stringify(body),keepalive:true}:{}),
        signal:window.AbortSignal?.timeout?.(12000)
      })
      const result=await res.json()
      if(!res.ok || !result.ok){
        if(path==='unregister' && res.status===401)return
        throw fault(res.status===429?'请求较多，请稍后再试。':path==='test'?
          '测试通知未发出，请检查网络或重新开启通知。':'通知服务暂时不可用，请稍后重试。')
      }
      return result
    }
    function retryLater(){
      if(!read() || retry || navigator.onLine===false)return
      retry=setTimeout(()=>{retry=null;refresh()},Math.min(300000,5000*(2**Math.min(retries++,6))))
    }
    // Serialize user actions, reconnects and state updates across open tabs.
    function queue(fn,interactive=false){
      const run=async()=>{
        if(interactive){busy=true;error='';update()}
        try{
          const result=await fn()
          if(result!==false){error='';retries=0;clearTimeout(retry);retry=null}
          return result
        }catch(e){
          error=e.userMessage||'通知服务连接失败，请检查网络后重试。'
          if(!interactive || read()?.removing)retryLater()
          if(interactive)throw Error(error)
        }finally{busy=false;update()}
      }
      const next=chain.then(()=>navigator.locks?.request?navigator.locks.request(storage,run):run())
      chain=next.catch(()=>{})
      return next
    }
    async function retire(r,explicit=false){
      if(!explicit && (parked || (window.document?.hidden && permission()!=='granted')))return false
      // First stop producing events. Keep a tombstone until BOTH the push
      // provider and our scheduler have removed this device, even across reloads.
      write({key:r.key,kinds:[],removing:true})
      const results=await Promise.allSettled([
        (async()=>{
          const manager=(await registration()).pushManager
          const sub=await manager.getSubscription()
          if(sub && !await sub.unsubscribe() && await manager.getSubscription())throw Error('Unsubscribe failed')
        })(),api('unregister',{key:r.key})
      ])
      if(results.some(v=>v.status==='rejected'))throw fault('已停止同步，联网后将重试注销通知。')
      write(null)
    }
    function expired(r,b){
      return r.removing || !same(r,b) || permission()!=='granted'
    }
    async function upload(r,b){
      if(r.role==='child' || isolated())return
      if(expired(r,B.read()))return retire(r)
      const current=collect(getState(),r.kinds)
      const snapshot=JSON.stringify(current)
      if(r.snapshot!==snapshot){
        r.snapshot=snapshot
        r.version=Math.max(Date.now(),(r.version||0)+1)
        write(r)
        update()
      }
      if(r.version===r.sent)return false
      // Opaque IDs are stable for retries and snoozes. Only category and due
      // time leave the device, never titles, health values or location data.
      const events=await Promise.all(current.map(async({ref,kind,at})=>({
        id:await digest('anban/push/event/v1/'+r.key+'/'+kind+'/'+ref),kind,at
      })))
      const room=await group(b,r.key)
      if(isolated())return
      if(expired(r,B.read()) || r.group!==room)return retire(r)
      await api('sync',{key:r.key,group:room,version:r.version,events})
      r.sent=r.version
      r.lastSync=Date.now()
      write(r)
    }
    async function reconcile(kinds){
      if(parked || isolated())return false
      let r=read()
      const binding=B.read()
      if(r && (expired(r,binding) || r.group!==await group(binding,r.key))){
        if(await retire(r)===false)return false
        r=null
      }
      if(!kinds && !r)return
      if(permission()!=='granted')throw fault('请先在手机设置中允许安伴发送通知。')
      const config=await api('config')
      const manager=(await registration()).pushManager
      const key=vapidBytes(config.publicKey)
      let sub=await manager.getSubscription()
      const previousKey=sub?.options?.applicationServerKey
      if(sub && ((previousKey && hex(previousKey)!==hex(key)) || (r?.publicKey && r.publicKey!==config.publicKey))){
        await sub.unsubscribe()
        sub=null
      }
      if(!r){
        const device=freshKey()
        r={key:device,owner:binding?.id||'',group:await group(binding,device),role:getRole(binding),kinds}
      }
      if(kinds || !sub || r.publicKey!==config.publicKey){
        r.kinds=kinds||r.kinds
        r.registered=false
        write(r)
      }
      if(!sub)sub=await manager.subscribe({userVisibleOnly:true,applicationServerKey:key})
      const subscription=sub.toJSON()
      const signature=await digest(JSON.stringify(subscription))
      if(expired(r,B.read()))return retire(r)
      if(!r.registered || r.signature!==signature || Date.now()-r.registeredAt>86400000 || error){
        await api('register',{key:r.key,group:r.group,role:r.role,subscription,kinds:r.kinds})
        r.publicKey=config.publicKey
        r.signature=signature
        r.registered=true
        r.registeredAt=Date.now()
        r.snapshot=null
        if(r.role==='child')r.lastSync=Date.now()
        write(r)
      }
      if(expired(r,B.read()))return retire(r)
      await upload(r,binding)
    }
    async function enable(kinds){
      if(isolated())throw Error('请使用长期绑定或本机演示。')
      if(!window.Notification || !window.PushManager || !navigator.serviceWorker || !crypto.subtle)
        throw Error('当前浏览器不支持后台通知，请从手机桌面打开安伴。')
      const selected=categories.filter(k=>Array.isArray(kinds) && kinds.includes(k))
      if(!selected.length)throw Error('请至少选择一种通知。')
      // Permission must be requested directly in the user's tap, before I/O.
      if(permission()==='default'){
        try{await Notification.requestPermission()}catch{throw Error('无法请求通知权限，请检查浏览器设置。')}
      }
      if(permission()!=='granted')throw Error('未获得通知权限，请在手机设置中允许安伴发送通知。')
      return queue(async()=>{
        try{await reconcile(selected)}catch(e){retryLater();throw e}
      },true)
    }
    const refresh=()=>queue(()=>reconcile())
    const disable=()=>queue(async()=>{
      const r=read()
      if(r)await retire(r,true)
    },true)
    const test=()=>queue(async()=>{
      const r=read()
      if(!r || !status().enabled)throw fault('请先开启后台通知。')
      await api('test',{key:r.key})
    },true)
    function sync(){
      if(parked || isolated() || !read())return Promise.resolve()
      return queue(async()=>{
        const r=read(), b=B.read()
        if(parked || !r || isolated())return false
        if(expired(r,b))return retire(r)
        if(!r.registered)return false
        return upload(r,b)
      })
    }
    window.addEventListener('online',refresh)
    window.addEventListener('storage',e=>{
      if(e.key===B.key || e.key===null)refresh()
      if(e.key===storage || e.key===null)update()
    })
    return {refresh,enable,disable,test,sync,status}
  }
  window.AnbanNotify={create}
})()
