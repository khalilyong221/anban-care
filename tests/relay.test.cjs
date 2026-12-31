// node --test tests/relay.test.cjs — isolated SQLite, synthetic keys, no external requests.
const {test,before}=require('node:test')
const assert=require('node:assert/strict')
const {DatabaseSync}=require('node:sqlite')
const {readFileSync}=require('node:fs')
const {createECDH,randomBytes}=require('node:crypto')
const schema=readFileSync(require.resolve('../relay/schema.sql'),'utf8')
const endpoint='https://fcm.googleapis.com/fcm/send/'
const encoded=raw=>raw.toString('base64url')
const id=()=>randomBytes(32).toString('hex')
const kindList=['sos','alarm','reminder','late']
const app='https://khalilzheng.cn'
let createRelay
before(async()=>{({createRelay}=await import('../relay/worker.mjs'))})

function subscription(){
  return {endpoint:endpoint+id(),expirationTime:null,
    keys:{auth:encoded(randomBytes(16)),p256dh:encoded(createECDH('prime256v1').generateKeys())}}
}
function device(role,group=id(),kinds=kindList){
  return {role,key:id(),group,kinds,subscription:subscription()}
}
function createDB(){
  const db=new DatabaseSync(':memory:')
  db.exec('PRAGMA foreign_keys=ON')
  db.exec(schema)
  db.exec(schema)
  return {
    prepare(sql){
      const q=db.prepare(sql)
      return {bind(...values){
        return {
          all:()=>({results:q.all(...values)}),
          first:()=>q.get(...values)||null,
          run:()=>q.run(...values)
        }
      }}
    },
    batch(statements){
      db.exec('BEGIN')
      try{
        const results=statements.map(s=>s.all())
        db.exec('COMMIT')
        return results
      }catch(e){db.exec('ROLLBACK');throw e}
    },
    raw:db
  }
}
function setup(t,overrides={}){
  const db=createDB(),calls=[],delays=[]
  const server=createECDH('prime256v1')
  const env={DB:db,VAPID_PUBLIC_KEY:encoded(server.generateKeys()),
    VAPID_PRIVATE_KEY:encoded(Buffer.from(server.getPrivateKey('hex').padStart(64,'0'),'hex'))}
  const clock={now:Date.now()}
  const send=async(sub,payload)=>{
    calls.push([sub.endpoint,payload.kind,payload.tag])
    return 201
  }
  const relay=createRelay({send,clock:()=>clock.now,...overrides})
  const request=(path,body,origin=app,ctx)=>relay.fetch(new Request('https://relay.example'+path,{
    method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json',Origin:origin},
    body:body===undefined?undefined:JSON.stringify(body)
  }),env,ctx)
  const api=async(path,body,status=200,ctx)=>{
    const res=await request('/v1/'+path,body,app,ctx)
    assert.equal(res.status,status,path)
    const result=await res.json()
    assert.equal(result.ok,status===200)
    return result
  }
  const sync=(d,version,events,status,ctx)=>api('sync',{key:d.key,group:d.group,version,events},status,ctx)
  const register=(d,status)=>api('register',d,status)
  const tick=async(offset=5001)=>{
    clock.now+=offset
    assert.deepEqual(await api('tick',{}),{ok:true})
  }
  const rows=table=>db.raw.prepare('SELECT * FROM '+table).all()
  t.after(()=>db.raw.close())
  return {calls,delays,env,relay,clock,api,request,sync,register,tick,rows}
}

test('仅接受本项目源和合规推送端点，配置与错误响应不泄露密钥',async t=>{
  const r=setup(t), p=device('parent')
  assert.deepEqual(await r.api('config'),{ok:true,publicKey:r.env.VAPID_PUBLIC_KEY})
  assert.equal((await r.request('/v1/config',undefined,'https://khalilzheng.cn.invalid')).status,403)
  assert.equal((await r.request('/v1/config')).headers.get('access-control-allow-origin'),app)
  assert.equal((await r.request('/')).status,200)
  await r.api('register',{...p,extra:'大'.repeat(12000)},413)
  const emptyTick=new Request('https://relay.example/v1/tick',{method:'POST'})
  assert.deepEqual(await (await r.relay.fetch(emptyTick,r.env)).json(),{ok:true})
  for(const bad of ['https://localhost/a','https://fcm.googleapis.com.invalid/fcm/send/'+id(),
    'https://fcm.googleapis.com@localhost/fcm/send/'+id(),endpoint+id()+'#evil',
    'http://fcm.googleapis.com/fcm/send/'+id(),'https://untrusted.example.org/?redirect='+endpoint,
    'https://web.push.apple.com:8443/'+id(),'https://fcm.googleapis.com/admin/'+id(),
    endpoint+'noncanonical/../'+id()]){
    await r.register({...p,subscription:{...p.subscription,endpoint:bad}},400)
  }
  await r.register({...p,subscription:{...p.subscription,keys:{...p.subscription.keys,p256dh:'a'.repeat(87)}}},400)
  await r.register({...p,secret:'do not store'},400)
  await r.register({...p,kinds:['other']},400)
  await r.register(p)
  const data=JSON.stringify(r.rows('anban_devices'))
  assert.ok(!data.includes(p.group)&&!data.includes(p.key))
  await r.register({...device('parent',p.group)},409)
  await r.register({...p,key:id(),group:id()},409)
  for(const provider of ['https://web.push.apple.com/','https://updates.push.services.mozilla.com/wpush/v2/',
    'https://a.notify.windows.com/w/?token=']){
    const dev=device('child')
    dev.subscription.endpoint=provider+id()
    await r.register(dev)
  }
  assert.equal(r.calls.length,0)
})

test('父母手机时钟快两分钟时，求助立即发送一次，日程仍按计划等待',async t=>{
  const r=setup(t),p=device('parent'),c=device('child',p.group)
  await r.register(p);await r.register(c)
  const events=['sos','reminder'].map(kind=>({kind,id:kind,at:r.clock.now+120000}))
  await r.sync(p,1,events)
  await r.sync(p,2,events)
  assert.deepEqual(r.calls.map(([endpoint,kind])=>[endpoint,kind]),[[c.subscription.endpoint,'sos']])
  r.clock.now+=120100
  await r.tick()
  assert.deepEqual(r.calls.map(([,kind])=>kind).sort(),['reminder','reminder','sos'])
})

test('亲属权限隔离，立即推送不重复，子女与家长分类开关独立',async t=>{
  const r=setup(t),p=device('parent'),c=device('child',p.group,['reminder','sos']),outsider=device('child')
  await r.register(c);await r.register(p);await r.register(outsider)
  const list=kindList.map(kind=>({kind,id:kind,at:r.clock.now}))
  await r.sync(c,1,list,403)
  await r.sync({...p,group:id()},1,list,401)
  await r.sync(p,1,[{...list[0],body:'private'}],400)
  await r.sync(p,1,list)
  await r.sync(p,1,list)
  await r.sync(p,2,list)
  await r.sync(p,1,[],409)
  const pKinds=r.calls.filter(([addr])=>addr===p.subscription.endpoint).map(([,k])=>k).sort()
  const cKinds=r.calls.filter(([addr])=>addr===c.subscription.endpoint).map(([,k])=>k).sort()
  assert.deepEqual(pKinds,['reminder'])
  assert.deepEqual(cKinds,['reminder','sos'])
  assert.equal(r.calls.length,3)
  assert.equal(new Set(r.calls.map(([,,tag])=>tag)).size,3)
  await r.register({...p,kinds:[]})
  await r.sync(p,3,[{kind:'sos',at:r.clock.now,id:'new'}])
  assert.equal(r.calls.length,3)
})

test('关闭页面后时钟触发，只推送未取消且已到期的任务，改期可复用 id',async t=>{
  const r=setup(t), d=device('solo')
  await r.register(d)
  const first={id:'walk',kind:'late',at:r.clock.now+10000}
  const second={id:'plan',kind:'reminder',at:r.clock.now+10000}
  await r.sync(d,1,[first,second])
  const moved={...second,at:r.clock.now+20000}
  await r.sync(d,2,[moved])
  await r.tick(10000)
  assert.equal(r.calls.length,0)
  await r.tick(10000)
  assert.equal(r.calls.length,1)
  assert.equal(r.calls[0][1],'reminder')
  await r.sync(d,3,[])
  await r.sync(d,4,[moved])
  await r.tick()
  assert.equal(r.calls.length,1)
  await r.sync(d,5,[{...second,at:r.clock.now+7000}])
  r.clock.now+=7500
  await r.relay.scheduled({},r.env)
  assert.equal(r.calls.length,2)
  await r.sync(d,6,[{...first,at:r.clock.now-86400001}])
  assert.equal(r.calls.length,2)
})

test('重复时钟并发只投递一次，家庭来源注销后取消任务，测试通知限频',async t=>{
  const r=setup(t), p=device('parent'), c=device('child',p.group)
  await r.register(p);await r.register(c)
  await r.api('test',{key:c.key})
  await r.api('test',{key:c.key},429)
  await r.sync(p,1,[{kind:'alarm',id:'a',at:r.clock.now+15000}])
  r.clock.now+=18000
  await Promise.all([r.api('tick',{}),r.api('tick',{}),r.relay.scheduled({},r.env)])
  assert.deepEqual(r.calls.map(([,k])=>k),['test','alarm'])
  await r.sync(p,2,[{kind:'late',id:'b',at:r.clock.now+5000}])
  await r.api('unregister',{key:p.key})
  await r.api('unregister',{key:p.key})
  await r.tick(12000)
  assert.equal(r.calls.length,2)
  assert.equal(r.rows('anban_jobs').length,0)
})

test('15 秒复核可提前撤销；旧版本不能取消已同步的新任务',async t=>{
  let resume
  const r=setup(t,{sleep:ms=>new Promise(resolve=>{resume=()=>{r.clock.now+=ms;resolve()}})})
  const d=device('solo'), ctx={waitUntil:promise=>r.delays.push(promise)}
  await r.register(d)
  await r.sync(d,1,[{kind:'alarm',id:'radar',at:r.clock.now+15000}],200,ctx)
  assert.equal(r.calls.length,0)
  await r.sync(d,2,[])
  resume();await Promise.all(r.delays)
  assert.equal(r.calls.length,0)
  await r.sync(d,3,[{kind:'alarm',id:'again',at:r.clock.now+15000}],200,ctx)
  await r.sync(d,2,[],409)
  resume();await Promise.all(r.delays)
  assert.equal(r.calls.length,1)
})

test('临时失败只重试未送达一方，失效订阅自动退订',async t=>{
  const d=device('parent'),c=device('child',d.group)
  const count=[0,0]
  const r=setup(t,{send:async sub=>{
    if(sub.endpoint===d.subscription.endpoint){count[0]++;return 202}
    count[1]++
    return count[1]===1?503:410
  }})
  await r.register(d);await r.register(c)
  await r.sync(d,1,[{kind:'reminder',id:'water',at:r.clock.now}])
  await r.tick(65000)
  assert.deepEqual(count,[1,2])
  assert.equal(r.rows('anban_devices').length,1)
  await r.api('test',{key:c.key},401)
  await r.tick(300000)
  assert.deepEqual(count,[1,2])
})

test('同一设备更新订阅保持日程与版本，切换家庭清空旧任务并重置版本',async t=>{
  const r=setup(t),p=device('parent'),c=device('child',p.group)
  await r.register(p);await r.register(c)
  const tasks=[{kind:'reminder',id:'water',at:r.clock.now+10000},
               {kind:'alarm',id:'radar',at:r.clock.now+50000}]
  await r.sync(p,5,tasks)
  const newParent={...p,subscription:subscription()}
  await r.register(newParent)
  await r.register({...c,kinds:['sos']})
  await r.sync(newParent,4,[],409)
  await r.tick(12500)
  assert.deepEqual(r.calls.map(([addr,kind])=>[addr,kind]),[[newParent.subscription.endpoint,'reminder']])
  const moved={...newParent,group:id()}
  await r.register(moved)
  assert.equal(r.rows('anban_jobs').length,0)
  await r.sync(p,6,tasks,401)
  const sibling=device('child',moved.group)
  await r.register(sibling)
  await r.sync(moved,1,[{kind:'sos',id:'help',at:r.clock.now}])
  await r.tick(60000)
  assert.equal(r.calls.length,2)
  assert.deepEqual(r.calls[1].slice(0,2),[sibling.subscription.endpoint,'sos'])
})

test('真实库产生标准加密请求，不跟随重定向；模拟 HTTP 端点无外发',async t=>{
  const r=setup(t,{send:undefined}),d=device('solo')
  const captured=[]
  t.mock.method(globalThis,'fetch',async(url,request)=>{
    captured.push({url,request})
    return new Response(null,{status:201})
  })
  await r.register(d)
  await r.api('test',{key:d.key})
  assert.equal(captured.length,1)
  const {url,request}=captured[0]
  assert.equal(url,d.subscription.endpoint)
  assert.equal(request.redirect,'manual')
  assert.equal(request.headers['content-encoding'],'aes128gcm')
  assert.ok(request.headers.authorization.startsWith('vapid t='))
  assert.equal(request.body.byteLength,4096)
  assert.equal(Buffer.from(request.body).includes('anban-test'),false)
  t.mock.method(globalThis,'fetch',async(url,request)=>{
    captured.push({url,request})
    return new Response(null,{status:307,headers:{location:'https://untrusted.example.org'}})
  })
  r.clock.now+=16000
  await r.api('test',{key:d.key},502)
  assert.equal(captured.length,2)
  assert.equal(captured[1].url,d.subscription.endpoint)
})
