'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm')
const read=file=>fs.readFileSync(path.join(__dirname,'..',file))
const base='https://example.test/anban-care/'
const absolute=name=>new URL(name,base).href

test('安装入口和图标都在当前仓库中，直接启动不强制覆盖身份',()=>{
  const manifest=JSON.parse(read('manifest.webmanifest'))
  assert.equal(manifest.display,'standalone')
  // Unlike start_url/scope, an installed app's ID resolves against the origin.
  assert.equal(new URL(manifest.id,new URL(base).origin).href,base)
  for(const name of ['start_url','scope'])assert.equal(absolute(manifest[name]),base)
  const images=manifest.icons.concat({src:'assets/apple-touch-icon.png',sizes:'180x180'})
  for(const size of ['192x192','512x512'])assert.ok(images.some(icon=>icon.sizes===size && icon.purpose==='any'))
  assert.ok(images.some(icon=>icon.purpose==='maskable'))
  for(const icon of images){
    const png=read(icon.src)
    assert.equal(png.toString('ascii',1,4),'PNG')
    assert.equal(icon.sizes,png.readUInt32BE(16)+'x'+png.readUInt32BE(20))
    if(icon.purpose==='maskable' || icon.sizes==='180x180')assert.equal(png[25],2)
  }
})

// Execute the actual worker handlers with an isolated cache and simulated browser events.
function worker(){
  const handlers={},cache=new Map(),requests=[],notices=[],opened=[],removed=[],windows=[]
  const key=r=>typeof r==='string'?r:r.url
  const index=read('index.html').toString()
  const state={offline:false,index,windows,requests,cache,notices,opened,removed}
  async function fetch(r){
    const url=key(r)
    requests.push(url)
    if(state.offline)throw Error('offline')
    return new Response(url===base?state.index:url,{headers:{'content-type':url===base?'text/html':'text/javascript'}})
  }
  const bucket={
    async put(r,res){cache.set(key(r),res.clone())},
    async match(r){return cache.get(key(r))?.clone()},
    async addAll(rs){
      const assets=await Promise.all(rs.map(fetch))
      await Promise.all(rs.map((r,i)=>bucket.put(r,assets[i])))
    }
  }
  const caches={
    async open(name){state.name=name;return bucket},
    async keys(){return [state.name,'portfolio','anban-shell:/other/:1','anban-shell:/anban-care/:0']},
    async delete(name){removed.push(name)}
  }
  const self={
    registration:{scope:base,async showNotification(title,options){notices.push({title,options})}},
    clients:{async matchAll(){return windows},async openWindow(url){opened.push(String(url))},async claim(){}},
    addEventListener(name,handler){handlers[name]=handler},async skipWaiting(){}
  }
  vm.runInNewContext(read('sw.js').toString(),{self,caches,fetch,URL,Request,Response})
  state.event=async(type,fields={})=>{
    const waits=[]
    let response
    handlers[type]({...fields,waitUntil(p){waits.push(p)},respondWith(p){response=p}})
    await Promise.all(waits)
    return response
  }
  state.get=(name,mode='navigate',extra={})=>state.event('fetch',{request:{
    method:'GET',mode,url:absolute(name),headers:new Headers(),...extra
  }})
  return state
}

test('离线启动保留版本化资源，API、房间、其他仓库和请求参数不进入缓存',async()=>{
  const w=worker()
  w.index+='<script src="../other.js"></script><script src="https://evil.test/tracker.js"></script><link href="api/room">'
  await w.event('install')
  await w.event('activate')
  assert.deepEqual(w.removed,['anban-shell:/anban-care/:0'])
  assert.ok(w.requests.every(url=>url.startsWith(base) && !url.includes('api/')))
  for(const [,name] of w.index.matchAll(/(?:src|href)="((?:vendor\/)?[\w.-]+\.(?:css|js)(?:\?v=[\w.-]+)?)"/g))
    assert.ok(w.cache.has(absolute(name)),name)
  assert.ok(w.cache.has(absolute('assets/room.webp')))
  w.offline=true
  for(const name of ['./','index.html?view=child','?notice=reminder']){
    assert.equal(await (await w.get(name)).text(),w.index)
    if(name!=='./')assert.equal(w.cache.has(absolute(name)),false)
  }
  assert.equal((await w.get('assets/room.webp','no-cors')).status,200)
  for(const name of ['../','../anban-care-other/','../other.js','api/room','?room=private','?token=secret','https://evil.test/anban-care/'])
    assert.equal(await w.get(name),undefined,name)
  assert.equal(await w.get('assets/mark.svg','cors',{method:'POST'}),undefined)
  assert.equal(await w.get('assets/mark.svg','cors',{headers:new Headers({authorization:'Bearer test'})}),undefined)
})

test('页面新版本会更新离线启动资源',async()=>{
  const w=worker()
  await w.event('install')
  w.index=w.index.replace(/app\.js[^"]*/,'app.js?v=next')
  await w.get('?view=parent')
  assert.ok(w.cache.has(absolute('app.js?v=next')))
  w.offline=true
  assert.equal(await (await w.get('?view=child')).text(),w.index)
})

test('五种 Web Push 只显示固定文案，锁屏不泄露发送内容',async()=>{
  const w=worker()
  const kinds=['sos','alarm','reminder','late','test']
  for(const kind of kinds){
    await w.event('push',{data:{json:()=>({kind,tag:'case-123',title:'secret',body:'secret',url:'https://evil.test'})}})
    const msg=w.notices.at(-1)
    assert.match(msg.title,/安伴.*演示/)
    assert.equal(msg.options.data.kind,kind)
    assert.doesNotMatch(JSON.stringify(msg),/secret|evil\.test/)
  }
  assert.equal(new Set(w.notices.map(msg=>msg.options.body)).size,kinds.length)
  await w.event('push',{data:{json(){throw Error('malformed')}}})
  assert.equal(w.notices.length,kinds.length+1)
})

test('通知点击只聚焦对应项目或打开固定入口，不接受推送指定网址',async()=>{
  const w=worker()
  let closeCount=0,focused=0,received
  const click=kind=>w.event('notificationclick',{notification:{
    data:{kind,url:'https://evil.test'},close(){closeCount++}
  }})
  for(const url of [absolute('../'),absolute('./#room=private'),absolute('api/room'),'https://evil.test/anban-care/'])
    w.windows.push({url,async focus(){focused+=100}})
  await click('sos')
  assert.deepEqual(w.opened,[base+'?notice=sos'])
  w.windows.push({url:base+'?view=parent',async focus(){focused++},postMessage(m){received=m}})
  await click('reminder')
  assert.equal(focused,1)
  assert.deepEqual({...received},{type:'anban-open',kind:'reminder'})
  assert.equal(w.opened.length,1)
  w.windows.length=0
  await click('__proto__')
  assert.ok(w.opened.at(-1).startsWith(base))
  assert.doesNotMatch(w.opened.at(-1),/evil\.test|__proto__/)
  assert.equal(closeCount,3)
})
