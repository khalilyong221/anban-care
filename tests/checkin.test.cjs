'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {create,reduce,day}=require('../model.js')
const {project,valid,childAction}=require('../family.js')
const start=+new Date('2028-02-28T10:00:00')
const midnight=+new Date('2028-02-29T00:00:00')
const tick={type:'TICK'}
const safe={type:'SAFE'}
const ask=s=>({type:'ASK_SAFE',id:s.checkIn?.id??0,date:s.today})
const cancel=s=>({type:'CANCEL_ASK',id:s.checkIn.id})
const ack=s=>({type:'ACK_SAFE',id:s.checkIn.id})
function child(s,action,at=start){
  const accepted=childAction(s,action)
  assert.deepEqual(accepted,action)
  const next=reduce(s,accepted,at)
  assert.notEqual(next,s)
  assert.ok(valid(project(next)))
  return next
}
function reject(s,...actions){
  for(const action of actions){
    assert.equal(childAction(s,action),null)
    assert.equal(reduce(s,action,start),s)
  }
}

test('子女询问，妈妈报平安，子女单独确认收到，可再次询问',()=>{
  const home=create(start)
  assert.equal(home.checkIn,null)
  const asked=child(home,ask(home))
  assert.deepEqual(asked.checkIn,{id:home.seq+1,phase:'asked',at:start})
  assert.equal(asked.safeAt,0)
  reject(asked,ask(home),ask(asked),ack(asked))
  const sent=reduce(asked,safe,start+1)
  assert.deepEqual(sent.checkIn,{id:asked.seq+1,phase:'safe',at:start+1})
  assert.equal(sent.safeAt,start+1)
  reject(sent,ask(sent),cancel(asked),ack(asked))
  const read=child(sent,{type:'READ'},start+2)
  assert.equal(read.checkIn.phase,'safe')
  const seen=child(read,ack(sent),start+3)
  assert.deepEqual(seen.checkIn,{id:sent.checkIn.id,phase:'seen',at:start+3})
  assert.equal(seen.safeAt,sent.safeAt)
  reject(seen,ack(sent),cancel(sent),ask(home))
  const next=child(seen,ask(seen),start+4)
  assert.notEqual(next.checkIn.id,asked.checkIn.id)
  reject(next,cancel(asked))
  const dropped=child(next,cancel(next),start+5)
  assert.equal(dropped.checkIn,null)
  assert.equal(dropped.safeAt,sent.safeAt)
  reject(dropped,cancel(next))
})

test('同一毫秒内的重复报平安、按约到家都生成新编号，旧回执不能覆盖',()=>{
  const first=reduce(create(start),safe,start)
  const second=reduce(first,safe,start)
  assert.notEqual(second.checkIn.id,first.checkIn.id)
  reject(second,ack(first))
  const outside=reduce(second,{type:'TRAVEL',out:true,agree:true},start)
  const home=reduce(outside,{type:'TRAVEL',out:false},start+5)
  assert.equal(home.safeAt,start+5)
  assert.equal(home.checkIn.phase,'safe')
  reject(home,ack(second))
  assert.equal(child(home,ack(home),start+6).checkIn.phase,'seen')
})

test('仅允许指定字段、角色、日期和编号，关掉分享仍可回应，平安操作不能处理求助',()=>{
  const home=create(start)
  const safeAtHome=reduce(home,safe,start)
  const asked=child(home,ask(home))
  for(const [s,a] of [[home,ask(home)],[safeAtHome,ack(safeAtHome)],[asked,cancel(asked)]]){
    for(const patch of [{id:null},{id:String(a.id)},{id:-1},{id:999},{by:'parent'},{at:start},{extra:true}]){
      assert.equal(childAction(s,{...a,...patch}),null)
    }
    const sos=reduce(s,{type:'ALERT',kind:'sos'},start)
    reject(sos,a)
    assert.equal(sos.alert.phase,'open')
  }
  assert.equal(childAction(home,safe),null)
  reject(home,{type:'ASK_SAFE',id:0},{...ask(home),date:day(midnight)})
  const hidden=['location','camera','health'].reduce((s,key)=>reduce(s,{type:'SHARE',key,value:false},start),home)
  const sent=reduce(child(hidden,ask(hidden)),safe,start)
  const out=project(sent)
  assert.deepEqual(out.band,{})
  assert.deepEqual(out.checkIn,sent.checkIn)
  out.checkIn.phase='seen'
  assert.equal(sent.checkIn.phase,'safe')
})

test('过午夜清空昨日状态、保留日志，拒绝过期请求和迟到回执',()=>{
  const home=create(start)
  const asked=child(home,ask(home))
  const sent=reduce(asked,safe,start)
  for(const [s,a] of [[home,ask(home)],[asked,cancel(asked)],[sent,ack(sent)]]){
    assert.equal(reduce(s,a,midnight),s)
    const next=reduce(s,tick,midnight)
    assert.equal(next.today,day(midnight))
    assert.equal(next.checkIn,null)
    assert.equal(next.safeAt,0)
    assert.deepEqual(next.log,s.log)
    assert.equal(childAction(next,a),null)
    assert.equal(reduce(next,a,midnight),next)
    assert.equal(child(next,ask(next),midnight).checkIn.phase,'asked')
  }
  const fresh=reduce(sent,safe,midnight)
  assert.equal(reduce(fresh,tick,midnight).safeAt,midnight)
})

test('旧存档可用，快照拒绝非法状态、重复编号和未声明字段',()=>{
  const legacy=create(start)
  delete legacy.checkIn
  assert.ok(valid(legacy))
  assert.ok(project(legacy))
  const sent=reduce(legacy,safe,start)
  assert.ok(valid(sent))
  assert.equal(project({...sent,checkIn:false}),null)
  for(const patch of [{id:sent.note.id},{id:sent.seq+1},{id:0},{phase:'read'},{at:NaN},{at:start+1},{extra:1}]){
    const changed={...sent,checkIn:{...sent.checkIn,...patch}}
    assert.equal(valid(changed),false)
    assert.equal(project(changed),null)
  }
})

test('跨日将未回应邀请和未完成日程归为已过期，保留已办和未来日程，可移除记录',()=>{
  const invite={type:'ADD',by:'child',text:'一起做晚餐',date:day(start),time:'18:30',kind:'family'}
  const pending=reduce(create(start),invite,start)
  const pendingId=pending.reminders[0].id
  const future=reduce(pending,{...invite,by:'parent',date:day(midnight),time:'00:00'},start)
  const ringing=reduce(future,tick,midnight-1)
  assert.ok(ringing.reminders.find(r=>r.id===2).ringing)
  const next=reduce(ringing,tick,midnight)
  assert.ok(valid(project(next)))
  assert.equal(next.reminders[0].ringing,true)
  assert.equal(next.reminders.find(r=>r.id===1).status,'done')
  for(const id of [pendingId,2,3]){
    const task=next.reminders.find(r=>r.id===id)
    assert.equal(task.status,'expired')
    assert.equal(task.ringing,false)
    for(const op of ['accept','decline','done','later']){
      const a={type:'PLAN',op,id}
      assert.equal(reduce(ringing,a,midnight),ringing)
      assert.equal(reduce(next,a,midnight),next)
    }
    const remove={type:'PLAN',op:'remove',id}
    assert.ok(!reduce(next,remove,midnight).reminders.some(r=>r.id===id))
    assert.equal(!!childAction(next,remove),id===pendingId)
  }
  assert.equal(reduce(next,tick,midnight),next)
})
