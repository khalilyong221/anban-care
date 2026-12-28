'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {readFileSync}=require('node:fs')
const vm=require('node:vm')
const M=require('../model.js')
const {project,valid,childAction}=require('../family.js')
const now=+new Date('2028-02-28T10:30:00')
const initial=()=>M.create(now)
const apply=(s,a,t=now)=>M.reduce(s,a,t)
const turnOff=(s,key)=>apply(s,{type:'SHARE',key,value:false})
const invite={type:'ADD',by:'child',text:' 一起去买菜 ',time:'11:00',date:'2028-02-29',kind:'family'}
const sos={type:'ALERT',kind:'sos'}
function checked(s) {
  const copy=project(s)
  assert.ok(copy,'source state must have a valid child projection')
  assert.equal(valid(JSON.parse(JSON.stringify(copy))),true)
  return copy
}
test('浏览器脚本和 Node 模块提供相同接口',()=>{
  const context=vm.createContext({})
  for(const script of ['model','family']){
    vm.runInContext(readFileSync(require.resolve('../'+script+'.js'),'utf8'),context)
  }
  assert.equal(vm.runInContext('AnbanFamily.valid(AnbanFamily.project(AnbanModel.create()))',context),true)
  assert.equal(vm.runInContext('AnbanFamily.childAction(AnbanModel.create(),{type:"CALL"}).by',context),'child')
})
test('投影保留可分享的内容，并与父母端状态分离',()=>{
  const s=apply(initial(),{type:'TRAVEL',out:true,agree:true})
  const output=checked(s)
  assert.deepEqual(output,s)
  output.share.camera=false
  output.note.text='改写'
  output.band.steps=0
  output.log[0].text='改写'
  output.reminders[0].title='改写'
  output.trip.late=true
  assert.deepEqual(s,apply(initial(),{type:'TRAVEL',out:true,agree:true}))
})
test('关闭位置仍可共享约定。之前的外出记录、求助位置和健康读数均从数据中删除',()=>{
  let s=apply(initial(),{type:'TRAVEL',out:true,agree:true})
  s=apply(s,{type:'ALERT',kind:'pulse'})
  const before=checked(s)
  assert.equal(before.alert.outside,true)
  assert.equal(before.band.pulse,126)
  assert.equal(before.alert.kind,'pulse')
  s=turnOff(s,'health')
  const hidden=checked(s)
  assert.deepEqual(hidden.band,{updated:now,online:true})
  assert.equal(hidden.alert.kind,'watch')
  assert.equal(hidden.alert.outside,true)
  assert.ok(!hidden.log.some(e=>e.tag==='health'))
  assert.equal(valid({...hidden,band:before.band}),false)
  assert.equal(valid({...hidden,alert:before.alert}),false)
  s=turnOff(turnOff(s,'location'),'camera')
  const privateView=checked(s)
  assert.deepEqual(privateView.band,{})
  assert.equal(privateView.share.camera,false)
  assert.equal(privateView.outside,false)
  assert.equal(privateView.alert.outside,false)
  assert.deepEqual(privateView.trip,s.trip)
  assert.doesNotMatch(JSON.stringify(privateView),/出门散步|心率|电量|battery|oxygen|steps|pulse/)
  assert.equal(valid({...privateView,outside:true}),false)
  assert.equal(valid({...privateView,alert:{...privateView.alert,outside:true}}),false)
  assert.equal(valid({...privateView,log:s.log}),false)
  assert.equal(valid({...privateView,band:hidden.band}),false)
  const restored=checked(apply(s,{type:'SHARE',key:'health',value:true}))
  assert.equal(restored.band.pulse,126)
  assert.equal(restored.outside,false)
  assert.equal(restored.alert.kind,'pulse')
  assert.equal(restored.alert.outside,false)
})
test('最多 60 条活动全被过滤时允许空日志',()=>{
  let s=turnOff(initial(),'location')
  for(let i=0;i<65;i++) s=apply(s,{type:'TRAVEL',out:!s.outside,agree:false})
  assert.equal(s.log.length,60)
  assert.deepEqual(checked(s).log,[])
})
test('子女仅能发出邀请和撤回自己创建的日程，不能代替父母接受或完成',()=>{
  const original=initial()
  const a=childAction(original,invite)
  assert.deepEqual(a,{...invite,text:invite.text.trim()})
  const s=apply(original,a)
  const id=s.reminders[0].id
  assert.equal(s.reminders[0].status,'pending')
  assert.deepEqual(childAction(s,{type:'PLAN',op:'remove',id}),{type:'PLAN',op:'remove',id})
  for(const op of ['done','accept','decline','later']) assert.equal(childAction(s,{type:'PLAN',op,id}),null)
  assert.equal(childAction(s,{type:'PLAN',op:'remove',id:1}),null)
  for(const patch of [{kind:'x'},{date:'2028-02-30'},{time:'24:00'},{date:'2028-02-12'},
    {time:'<img>'},{by:'parent'},{text:' '},{text:'字'.repeat(31)},{status:'done'}]){
    assert.equal(childAction(s,{...invite,...patch}),null)
  }
  const ok=apply(s,{type:'PLAN',op:'accept',id})
  const due=apply(ok,{type:'TICK'},+new Date('2028-02-29T11:00:00'))
  assert.equal(checked(due).reminders[0].ringing,true)
})
test('拒绝越权、未知动作、原型键及非 JSON 操作对象，保留合法留言和已读操作',()=>{
  const s=initial()
  for(const type of ['RESET','TICK','SHARE','BAND','TRAVEL','ETA','LATE','SAFE','REPLY',
    'ESCALATE','ALERT','OTHER','constructor','__proto__']) assert.equal(childAction(s,{type}),null)
  for(const a of [null, [], 'RESET', {type:'NOTE',text:'a'.repeat(61)}, {type:'NOTE',text:[]},
    {type:'CALL',by:'parent'}, {type:'READ',constructor:{}}, {type:'CALL',extra:{key:'location'}},
    JSON.parse('{"type":"READ","__proto__":{"by":"child"}}'),Object.create({type:'CALL'})])
    assert.equal(childAction(s,a),null)
  const note=childAction(s,{type:'NOTE',by:'child',text:'  晚饭见！  '})
  assert.deepEqual(note,{type:'NOTE',text:'晚饭见！'})
  const sent=apply(s,note)
  const replied=apply(sent,{type:'REPLY',text:'好呀',id:sent.note.id})
  const read=apply(replied,childAction(replied,{type:'READ'}))
  assert.equal(checked(read).read,replied.log[0].id)
})
test('求助需要同一事件先接手再确认，不能冒充父母或使用旧编号',()=>{
  let s=apply(initial(),{type:'ALERT',kind:'radar'})
  const id=s.alert.id
  assert.equal(childAction(s,{type:'TAKE',id}),null)
  s=apply(s,{type:'TICK'},now+15000)
  assert.equal(checked(s).alert.phase,'open')
  assert.equal(childAction(s,{type:'RESOLVE',id}),null)
  assert.equal(childAction(s,{type:'RESOLVE',id,by:'parent'}),null)
  const taken=apply(s,childAction(s,{type:'TAKE',id}),now+16000)
  assert.equal(checked(taken).alert.phase,'taken')
  assert.equal(childAction(taken,{type:'TAKE',id}),null)
  const done=apply(taken,childAction(taken,{type:'RESOLVE',id}),now+17000)
  assert.equal(checked(done).lastResult.result,'女儿已确认安全')
  const next=apply(done,sos,now+18000)
  assert.equal(childAction(next,{type:'TAKE',id}),null)
  assert.equal(childAction(next,{type:'RESOLVE',id}),null)
})
test('双方可以挂断，仅被叫能接听，重复请求和过期请求被拒绝',()=>{
  const s=initial()
  const calling=apply(s,childAction(s,{type:'CALL'}))
  const oldId=calling.call.id
  assert.equal(checked(calling).call.by,'child')
  assert.equal(childAction(calling,{type:'CALL'}),null)
  assert.equal(childAction(calling,{type:'ANSWER',id:oldId}),null)
  const hung=apply(calling,childAction(calling,{type:'HANG',id:oldId}))
  assert.equal(checked(hung).call,null)
  const incoming=apply(hung,{type:'CALL',by:'parent'})
  const id=incoming.call.id
  assert.equal(childAction(incoming,{type:'HANG',id:oldId}),null)
  const talk=apply(incoming,childAction(incoming,{type:'ANSWER',id}))
  assert.equal(checked(talk).call.phase,'talk')
  assert.equal(childAction(talk,{type:'ANSWER',id}),null)
  assert.equal(checked(apply(talk,{type:'HANG',by:'parent',id})).call,null)
})
test('收到快照时拒绝未声明的字段、危险属性值、非法枚举、重复编号和非有限数字',()=>{
  const bad='"><img src=x onerror=alert(1)>'
  for(const mutate of [
    s=>s.v=2,s=>s.today='2028-06-31',s=>s.seq=NaN,s=>s.safeAt=Infinity,
    s=>s.share.location='false',s=>s.read=-1,s=>s.reminders[0].id=bad,
    s=>s.reminders[0].time=bad,s=>s.reminders[0].date=bad,s=>s.reminders[0].status=bad,
    s=>s.reminders[0].kind='constructor',s=>s.reminders[0].by='administrator',
    s=>s.reminders[0].id=s.note.id,s=>s.reminders[0].ringing=1,
    s=>s.reminders[0].title='a'.repeat(31),s=>s.reminders.length=81,
    s=>s.log[0].icon='__proto__',s=>s.log[0].tag='unknown',s=>s.log.length=61,
    s=>s.log[0].constructor={},s=>s.log[0]=JSON.parse('{"__proto__":{}}'),
    s=>s.band.pulse=bad,s=>s.band.oxygen=bad,s=>s.band.steps=bad,s=>s.band.battery=bad,
    s=>s.note.reply=bad.repeat(3),s=>s.alert={phase:'unknown'},s=>s.call={phase:'unknown'},
    s=>s.trip={until:now,late:1},s=>s.lastResult={at:now,result:bad},s=>s.extra='unexpected'
  ]) {
    const s=initial()
    mutate(s)
    assert.equal(valid(s),false,String(mutate))
  }
  for(const s of [null,{},'hello',[],new Date(),Object.create(initial())]){
    assert.equal(valid(s),false)
    assert.equal(project(s),null)
  }
})
