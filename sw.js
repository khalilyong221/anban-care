'use strict'

// Cache only this project's public shell. The portfolio shares this origin.
const root=new URL(self.registration.scope)
const prefix='anban-shell:'+root.pathname+':'
const cacheName=prefix+'1'
const assets=new Set([
  'manifest.webmanifest','assets/mark.svg','assets/family.webp','assets/morning.webp',
  'assets/room.webp','assets/walk.webp','assets/park.svg','assets/apple-touch-icon.png',
  'assets/icon-192.png','assets/icon-512.png','assets/icon-maskable-512.png'
])
const absolute=path=>new URL(path,root).href
function relative(url){
  if(url.origin!==root.origin || !url.pathname.startsWith(root.pathname))return null
  return url.pathname.slice(root.pathname.length)
}
function isAsset(url){
  const path=relative(url)
  return !!path && !url.hash && !url.username && !url.password &&
    (!url.search || /^\?v=[\w.-]+$/.test(url.search)) &&
    (assets.has(path) || /^(?:(?:vendor\/)?[\w.-]+\.js|style\.css)$/.test(path))
}
function isPage(url){
  if(!['','index.html'].includes(relative(url)) || url.hash.startsWith('#room='))return false
  for(const key of url.searchParams.keys())if(key!=='view' && key!=='notice')return false
  return true
}
async function documentResponse(){
  const res=await fetch(root.href,{cache:'no-cache',credentials:'omit',redirect:'error'})
  if(!res.ok || !res.headers.get('content-type')?.includes('text/html'))throw Error('安伴首页不可用')
  return res
}
async function saveShell(response){
  const html=await response.clone().text()
  if(!html.includes('id="stage"'))throw Error('首页内容不完整')
  const cache=await caches.open(cacheName)
  const previous=await cache.match(root.href)
  if(previous && await previous.text()===html)return
  const files=new Set([...assets].map(absolute))
  // Read script and stylesheet versions from the actual HTML instead of
  // maintaining another list of release numbers in this worker.
  for(const [,path] of html.matchAll(/<(?:script|link)\b[^>]*?\s(?:src|href)=["']([^"']+)["']/gi)){
    const url=new URL(path,root)
    if(isAsset(url))files.add(url.href)
  }
  await cache.addAll([...files].map(url=>new Request(url,{cache:'reload',credentials:'omit',redirect:'error'})))
  // Leave the old document usable if the connection failed during the update.
  await cache.put(root.href,response)
}
self.addEventListener('install',event=>{
  event.waitUntil(documentResponse().then(saveShell).then(()=>self.skipWaiting()))
})
self.addEventListener('activate',event=>{
  event.waitUntil((async()=>{
    for(const name of await caches.keys()){
      if(name.startsWith(prefix) && name!==cacheName && /^\d+$/.test(name.slice(prefix.length)))
        await caches.delete(name)
    }
    await self.clients.claim()
  })())
})
self.addEventListener('fetch',event=>{
  const req=event.request
  if(req.method!=='GET' || req.headers.has('authorization') || req.headers.has('range'))return
  const url=new URL(req.url)
  if(req.mode==='navigate' && isPage(url)){
    const online=documentResponse()
    event.waitUntil(online.then(res=>saveShell(res.clone())).catch(()=>{}))
    event.respondWith(online.catch(async error=>{
      const cache=await caches.open(cacheName)
      const offline=await cache.match(root.href)
      if(!offline)throw error
      return offline
    }))
  }else if(isAsset(url)){
    event.respondWith(caches.open(cacheName).then(cache=>cache.match(req)).then(res=>res||fetch(req)))
  }
})

// Never put a name, measurement, reminder text, address or caller-provided
// title/URL on the lock screen. A notification only directs the user to Anban.
const messages={
  sos:'收到紧急求助，请打开安伴查看。',
  alarm:'收到异常报警，请打开安伴查看。',
  reminder:'日程提醒时间到了，请打开安伴查看。',
  late:'已到约定的回家时间，请联系家人确认。',
  test:'通知已送达，这是一条测试消息。'
}
const safeKind=value=>typeof value==='string' && Object.hasOwn(messages,value)?value:null
self.addEventListener('push',event=>{
  let payload
  try{payload=event.data?.json()}catch{}
  const kind=safeKind(payload?.kind)
  const options={
    body:messages[kind]||'您有一条新通知，请打开安伴查看。',
    lang:'zh-CN',icon:absolute('assets/icon-192.png'),data:{kind}
  }
  if(kind && typeof payload.tag==='string' && /^[\w.:-]{1,96}$/.test(payload.tag))
    options.tag='anban-'+kind+'-'+payload.tag
  if(kind==='sos' || kind==='alarm')options.requireInteraction=true
  event.waitUntil(self.registration.showNotification('安伴 · 演示',options))
})
self.addEventListener('notificationclick',event=>{
  event.notification.close()
  const kind=safeKind(event.notification.data?.kind)
  event.waitUntil((async()=>{
    const windows=await self.clients.matchAll({type:'window',includeUncontrolled:true})
    for(const client of windows){
      if(!isPage(new URL(client.url)))continue
      try{
        await client.focus()
        client.postMessage({type:'anban-open',kind})
        return
      }catch{} // A just-closed tab must not prevent a cold launch.
    }
    const target=new URL(root.href)
    if(kind)target.searchParams.set('notice',kind)
    return self.clients.openWindow(target.href)
  })())
})
