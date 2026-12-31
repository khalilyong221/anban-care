// Browser-side contract tests. The permission prompt, worker and push service are all local fakes.
'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {webcrypto}=require('node:crypto')
const {readFileSync}=require('node:fs')
const path=require('node:path')
const vm=require('node:vm')
const M=require('../model.js')
const script=readFileSync(path.resolve(__dirname,'../notify.js'),'utf8')
const now=+new Date('2028-02-28T10:00:00')
const kinds=['sos','alarm','reminder','late']
const parent={id:'a'.repeat(32),role:'parent',secret:'b'.repeat(64)}
const offer={type:'ADD',by:'child',kind:'family',text:'提醒内容不应传到服务器',date:M.day(now),time:'11:30'}

function phone(binding=null){
  const storage=new Map(), requests=[], handlers={}
  let record=M.create(now)
  const state={binding,requests,permission:'default',consent:'granted',prompts:0,subscribes:0,removes:0,rotation:1,
    calls:method=>requests.filter(req=>req.method===method).map(req=>req.body),
    last:method=>state.calls(method).at(-1),
    act:(action,at=now)=>{record=M.reduce(record,action,at);return state.client.sync()},
    get s(){return record},
    storage}
  const manager={
    async getSubscription(){return state.sub},
    async subscribe({userVisibleOnly,applicationServerKey}){
      assert.equal(userVisibleOnly,true)
      assert.equal(applicationServerKey[0],4)
      const endpoint='https://push.example/'+(++state.subscribes)
      return state.sub={options:{applicationServerKey},async unsubscribe(){state.removes++;state.sub=null;return true},
        toJSON(){return {endpoint,keys:{auth:'testAuth',p256dh:'testPublic'}}}}
    }
  }
  const navigator={serviceWorker:{},onLine:true}
  const context=vm.createContext({
    navigator,crypto:webcrypto,TextEncoder,AbortSignal,atob,
    setTimeout:fn=>{state.retry=fn;return 1},clearTimeout:()=>{state.retry=null},
    addEventListener:(type,fn)=>{handlers[type]=fn},
    localStorage:{getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},
    AnbanModel:M,AnbanPair:{},AnbanBinding:{key:'anban.binding.v1',read:()=>state.binding},
    PushManager:class{},
    Notification:{
      get permission(){return state.permission},
      async requestPermission(){state.prompts++;return state.permission=state.consent}
    },
    async fetch(url,options){
      const method=url.split('/').pop()
      assert.equal(url,'https://relay.example/v1/'+method)
      assert.equal(options.credentials,'omit')
      assert.equal(options.redirect,'error')
      assert.equal(options.method,method==='config'?'GET':'POST')
      const body=options.body?JSON.parse(options.body):null
      requests.push({method,body})
      if(!navigator.onLine)throw Error('offline')
      const data={ok:true}
      if(method==='config')data.publicKey=Buffer.from([4,...Array(64).fill(state.rotation)]).toString('base64url')
      if(state.fail===method)return {status:503,ok:false,json:async()=>({ok:false})}
      return {ok:true,status:200,json:async()=>data}
    }
  })
  vm.runInContext('globalThis.window=globalThis\n'+script,context)
  state.restart=()=>state.client=context.AnbanNotify.create({
    url:'https://relay.example/',registration:async()=>({pushManager:manager}),getState:()=>record,
    changed:()=>state.changed?.()
  })
  state.connect=()=>{navigator.onLine=true;return handlers.online()}
  Object.assign(state,{navigator,context,handlers})
  state.restart()
  return state
}

test('关页时短暂读不到权限不会注销推送，重新打开后仍可处理真实撤权',async()=>{
  const p=phone(parent)
  await p.client.enable(kinds)
  p.handlers.pagehide?.()
  p.permission='denied'
  await p.client.sync()
  await p.client.refresh()
  assert.equal(p.calls('unregister').length,0)
  p.permission='granted'
  p.handlers.pageshow?.()
  await p.client.refresh()
  assert.ok(p.client.status().enabled)
  p.permission='denied'
  await p.client.refresh()
  assert.equal(p.calls('unregister').length,1)
})

test('未授权不联网或弹窗，显式点击后才申请权限，拒绝后不产生订阅',async()=>{
  const p=phone()
  await p.client.refresh()
  await p.client.sync()
  assert.deepEqual([p.prompts,p.subscribes,p.requests.length],[0,0,0])
  p.consent='denied'
  const attempt=p.client.enable(kinds)
  assert.equal(p.prompts,1)
  await assert.rejects(attempt,/权限/)
  assert.equal(p.client.status().enabled,false)
  assert.equal(p.requests.length,0)
  await assert.rejects(p.client.test(),/开启/)
  assert.equal(p.storage.size,0)
})

test('两端配对派生同一推送组，设备凭据相互独立；子女不能作为父母上传快照',async()=>{
  const p=phone(parent), c=phone({...parent,role:'child'})
  await Promise.all([p.client.enable(kinds),c.client.enable(kinds)])
  const a=p.last('register'),b=c.last('register')
  assert.ok(/^[a-f0-9]{64}$/.test(a.key) && /^[a-f0-9]{64}$/.test(a.group))
  assert.ok(a.group===b.group && a.key!==b.key)
  assert.deepEqual([a.role,b.role],['parent','child'])
  assert.equal(p.client.status().enabled,true)
  await c.act({type:'ALERT',kind:'sos'})
  await c.client.sync()
  assert.equal(c.calls('sync').length,0)
  assert.deepEqual(p.last('sync').events,[])
  await c.client.test()
  assert.deepEqual(c.last('test'),{key:b.key})
  for(const r of [p.requests,c.requests]){
    const payload=JSON.stringify(r)
    assert.ok(!payload.includes(parent.id) && !payload.includes(parent.secret))
  }
})

test('只传已接受的日程，推迟、到点、完成均按当前快照；正文与活动日志留在本机',async()=>{
  const p=phone()
  await p.client.enable(kinds)
  assert.equal(p.client.status().role,'solo')
  await p.act(offer)
  assert.equal(p.calls('sync').length,1)
  const plan=op=>p.act({type:'PLAN',op,id:p.s.reminders[0].id})
  await plan('accept')
  const [first]=p.last('sync').events
  assert.deepEqual(Object.keys(first).sort(),['at','id','kind'])
  assert.equal(first.at,M.when(offer))
  assert.equal(first.kind,'reminder')
  await plan('later')
  const [later]=p.last('sync').events
  assert.equal(later.id,first.id)
  assert.equal(later.at,first.at+600000)
  await p.act({type:'TICK'},later.at)
  assert.equal(p.calls('sync').length,3,'the clock tick does not dispatch the same reminder again')
  await plan('done')
  assert.deepEqual(p.last('sync').events,[])
  assert.ok(!JSON.stringify(p.requests).includes(offer.text))
  const versions=p.calls('sync').map(s=>s.version)
  assert.ok(versions.every((v,i)=>!i || v>versions[i-1]))
})

test('雷达延迟 15 秒、提前升级、手动求助、健康异常、手环离线与到家均独立撤销',async()=>{
  const p=phone(parent)
  await p.client.enable(kinds)
  const check=(kind,at)=>{
    const events=p.last('sync').events
    assert.deepEqual(events.map(e=>[e.kind,e.at]),kind?[[kind,at]]:[])
  }
  const close=async()=>{await p.act({type:'RESOLVE',by:'parent',id:p.s.alert.id});check()}
  await p.act({type:'ALERT',kind:'radar'})
  check('alarm',now+15000)
  await p.act({type:'ESCALATE',id:p.s.alert.id})
  check('sos',now)
  await close()
  await p.act({type:'ALERT',kind:'pulse'})
  check('alarm',now)
  await close()
  await p.act({type:'BAND',online:false})
  check('alarm',now)
  await p.act({type:'BAND',online:true})
  check()
  await p.act({type:'TRAVEL',out:true,agree:true})
  check('late',now+1800000)
  await p.act({type:'TRAVEL',out:false})
  check()
  await p.act({type:'ALERT',kind:'sos'})
  check('sos',now)
  await close()
  assert.ok(!/pulse|radar|oxygen|位置|心率/.test(JSON.stringify(p.requests)))
})

test('类别调整和 VAPID 轮换无需再次请求权限，注销后不再上传',async()=>{
  const p=phone()
  await p.client.enable(['sos'])
  await p.act({type:'ALERT',kind:'pulse'})
  assert.deepEqual(p.last('sync').events,[])
  await p.client.enable(['alarm'])
  assert.equal(p.last('sync').events[0].kind,'alarm')
  assert.equal(p.subscribes,1)
  p.rotation++
  await p.client.refresh()
  assert.deepEqual([p.prompts,p.subscribes,p.removes],[1,2,1])
  await p.client.disable()
  assert.equal(p.client.status().enabled,false)
  assert.equal(p.removes,2)
  const count=p.requests.length
  await p.client.sync()
  await p.client.refresh()
  assert.equal(p.requests.length,count)
})

test('离线改期只重试最新状态，重载页面后继续撤销，禁用期间不恢复订阅',async()=>{
  const p=phone(parent)
  await p.client.enable(kinds)
  p.navigator.onLine=false
  await p.act({...offer,by:'parent'})
  assert.equal(p.client.status().pending,true)
  await p.act({type:'PLAN',id:p.s.reminders[0].id,op:'remove'})
  p.restart()
  await p.connect()
  assert.deepEqual(p.last('sync').events,[])
  assert.equal(p.client.status().pending,false)
  p.navigator.onLine=false
  await assert.rejects(p.client.disable(),/重试注销/)
  assert.equal(p.client.status().enabled,false)
  p.restart()
  assert.equal(p.client.status().pending,true)
  await p.connect()
  assert.equal(p.storage.size,0)
  assert.equal(p.client.status().pending,false)
  assert.equal(p.subscribes,1)
})

test('临时配对和局域网不传输状态，换家庭或撤销权限立即注销原有凭据',async()=>{
  for(const revoke of [false,true]){
    const p=phone(parent)
    await p.client.enable(kinds)
    const count=p.requests.length
    p.context.AnbanPair={role:'child',bound:false}
    await p.act({type:'ALERT',kind:'sos'})
    await p.client.refresh()
    p.context.AnbanPair={}
    p.context.AnbanLan={}
    await p.client.sync()
    assert.equal(p.requests.length,count)
    p.context.AnbanLan=null
    if(revoke)p.permission='denied'
    else p.binding={...parent,id:'c'.repeat(32)}
    await p.client.sync()
    assert.equal(p.client.status().enabled,false)
    assert.equal(p.removes,1)
    assert.deepEqual(p.last('unregister'),{key:p.last('register').key})
  }
})

test('通知服务暂时出错时可重试，重复渲染和并发刷新不会重复发布同一报警',async()=>{
  const p=phone(parent)
  await p.client.enable(kinds)
  p.fail='sync'
  await p.act({type:'ALERT',kind:'watch'})
  assert.ok(p.client.status().error && p.client.status().pending)
  assert.ok(p.retry)
  const original=p.last('sync')
  p.fail=null
  p.changed=()=>p.client.sync()
  await Promise.all([p.client.refresh(),p.client.refresh(),p.client.sync()])
  assert.equal(p.client.status().error,'')
  assert.equal(p.client.status().pending,false)
  assert.equal(p.retry,null)
  const retried=p.last('sync')
  assert.deepEqual(retried.events,original.events)
  assert.equal(retried.events[0].kind,'sos')
  assert.ok(retried.version>=original.version)
  assert.equal(p.calls('sync').length,3)
})

test('注册超时可在重试前关闭，长期配对秘密变化后不会沿用旧家庭',async()=>{
  const p=phone(parent)
  p.fail='register'
  await assert.rejects(p.client.enable(kinds),/通知服务/)
  assert.equal(p.client.status().pending,true)
  await p.client.disable()
  assert.equal(p.retry,null)
  assert.equal(p.storage.size,0)
  p.fail=null
  await p.client.enable(kinds)
  const old=p.last('register')
  p.binding={...parent,secret:'d'.repeat(64)}
  await p.client.refresh()
  assert.equal(p.client.status().enabled,false)
  assert.equal(p.last('unregister').key,old.key)
  await p.client.enable(kinds)
  assert.notEqual(p.last('register').group,old.group)
  assert.notEqual(p.last('register').key,old.key)
})
