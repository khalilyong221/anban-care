// node --test tests/binding.test.cjs. Only synthetic records, no signaling or browser.
'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {webcrypto}=require('node:crypto')
const {readFileSync}=require('node:fs')
const path=require('node:path')
const vm=require('node:vm')
const source=readFileSync(path.resolve(__dirname,'../binding.js'),'utf8')
const key='anban.binding.v1'

function device(data=new Map(),blocked=false){
  const localStorage={
    getItem(k){
      if(blocked==='all') throw Error('Storage disabled')
      return data.get(k)??null
    },
    setItem(k,v){
      if(blocked) throw Error('Cannot write')
      data.set(k,String(v))
    },
    removeItem(k){
      if(blocked==='all') throw Error('Storage disabled')
      data.delete(k)
    }
  }
  const context=vm.createContext({crypto:webcrypto,TextEncoder,localStorage})
  vm.runInContext('globalThis.window=globalThis\n'+source,context)
  return context.AnbanBinding
}

test('两台设备各自保存角色和配对凭据，重开后读取且不会被新邀请覆盖',()=>{
  const data=new Map(),parent=device(data),child=device()
  const record=parent.fresh('parent'),other=parent.fresh('parent')
  assert.deepEqual(Object.keys(record).sort(),['id','role','secret'])
  assert.equal(record.role,'parent')
  assert.ok(/^[0-9a-f]{32}$/.test(record.id) && /^[0-9a-f]{64}$/.test(record.secret))
  assert.ok(record.id!==other.id && record.secret!==other.secret)
  assert.equal(parent.available(),true)
  assert.equal(parent.save({...record,extra:'should not persist'}),true)
  assert.deepEqual(Object.keys(JSON.parse(data.get(key))).sort(),['id','role','secret'])
  assert.equal(child.save({...record,role:'child'}),true)
  assert.equal(parent.save(other),false)
  const reopened=device(data)
  assert.equal(reopened.remove(other),false)
  assert.equal(reopened.remove({...record,secret:other.secret}),false)
  assert.equal(reopened.remove({...record,role:'child'}),false)
  const kept=reopened.read()
  assert.ok(kept?.role==='parent' && kept.id===record.id && kept.secret===record.secret)
  assert.equal(reopened.remove(record),true)
  assert.ok(parent.read()===null && !data.has(key))
  assert.equal(child.read()?.role,'child')
})

test('损坏的站点数据、禁用存储和写入失败都不会产生可用的绑定',()=>{
  const data=new Map(),api=device(data),record=api.fresh('parent')
  for(const raw of ['{','null','[]','{}',...[
    {role:'both'},{id:record.id.slice(1)},{secret:record.secret.slice(1)},
    {id:'z'.repeat(32)},{secret:'z'.repeat(64)}
  ].map(fields=>JSON.stringify({...record,...fields}))]){
    data.set(key,raw)
    assert.ok(api.read()===null)
  }
  for(const blocked of ['all','quota']){
    const page=device(new Map(),blocked)
    assert.equal(page.available(),false)
    assert.equal(page.save(record),false)
    assert.ok(page.read()===null)
  }
})

// Feed frames in the same order as an ordered WebRTC data channel. Keep the
// transcript in memory to exercise replay handling without logging credentials.
const description=byte=>({sdp:'v=0\r\na=fingerprint:sha-256 '+Array(32).fill(byte).join(':')+'\r\n'})
function endpoint(api,record,local,remote){
  const state={ready:0,failed:0,out:[]}
  const send=frame=>{
    assert.ok(typeof frame==='string' && !frame.includes(record.secret))
    state.out.push(frame)
    return true
  }
  state.receive=api.authenticate(record,{
    localDescription:description(local),remoteDescription:description(remote)
  },send,()=>state.ready++,()=>state.failed++)
  return state
}
async function exchange(change={},remote='A1'){
  const parent=device(),child=device()
  const record=parent.fresh('parent')
  const a=endpoint(parent,record,'A1','B2')
  const b=endpoint(child,{...record,role:'child',...change},'B2',remote)
  for(let i=0;i<8;i++){
    const next=[]
    if(a.out[i]!==undefined) next.push(b.receive(a.out[i]))
    if(b.out[i]!==undefined) next.push(a.receive(b.out[i]))
    if(!next.length) break
    await Promise.all(next)
    if(a.failed||b.failed) break
  }
  return {a,b,parent,record}
}

test('双方凭据、身份及通道一致时，双向验证各成功一次',async()=>{
  const {a,b}=await exchange()
  assert.deepEqual([a.ready,b.ready,a.failed,b.failed],[1,1,0,0])
})

test('错误凭据、同一角色或通道指纹不匹配时禁止同步',async()=>{
  const other=device().fresh('child')
  for(const q of [[{secret:other.secret}],[{id:other.id}],[{role:'parent'}],[{},'C3']]){
    const {a,b}=await exchange(...q)
    assert.equal(a.ready+b.ready,0)
    assert.ok(a.failed+b.failed>0)
  }
})

test('缺少通道指纹或收到非验证消息时，停止本次验证',async()=>{
  const api=device(),record=api.fresh('parent')
  const child=endpoint(device(),{...record,role:'child'},'B2','A1')
  const noFingerprint=endpoint(api,record,'A1','')
  await noFingerprint.receive(child.out[0])
  assert.deepEqual([noFingerprint.ready,noFingerprint.failed],[0,1])
  const invalid=endpoint(api,record,'A1','B2')
  await invalid.receive('={"type":"state"}')
  await invalid.receive(child.out[0])
  assert.deepEqual([invalid.ready,invalid.failed,invalid.out.length],[0,1,1])
})

test('即使凭据和通道指纹相同，上一次连接的回包也不能建立新会话',async()=>{
  const {a,b,parent,record}=await exchange()
  assert.equal(a.ready+b.ready,2)
  const again=endpoint(parent,record,'A1','B2')
  for(const frame of b.out){
    await again.receive(frame)
    if(again.failed) break
  }
  assert.equal(again.ready,0)
  assert.equal(again.failed,1)
})
