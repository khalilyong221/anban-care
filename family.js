// Boundary between the parent's authoritative model and the paired child's view.
;(function (scope) {
  'use strict'
  const kinds = ['meal','walk','family','care','other']
  const icons = ['Mail','Bell','ShieldCheck','Siren','Clock3','PhoneMissed','AlarmClock','CalendarPlus',
    'CalendarCheck','MessageCircleHeart','Heart','Shield','Footprints','House','Watch','HandHeart',
    'Phone','PhoneCall','PhoneOff']
  const own = (o,key) => Object.prototype.hasOwnProperty.call(o,key)
  const plain = o => o!==null && typeof o==='object' &&
    (Object.getPrototypeOf(o)===Object.prototype || Object.getPrototypeOf(o)===null)
  // Only JSON data properties explicitly named in the protocol are allowed.
  function shape(o, required, optional=[]) {
    return plain(o) && required.every(k=>own(o,k)) &&
      Reflect.ownKeys(o).every(k=>(required.includes(k)||optional.includes(k)) &&
        own(Object.getOwnPropertyDescriptor(o,k),'value'))
  }
  const bool = v => typeof v==='boolean'
  const int = (v,max=Number.MAX_SAFE_INTEGER) => Number.isSafeInteger(v) && v>=0 && v<=max
  const id = v => int(v) && v>0
  const timestamp = v => Number.isSafeInteger(v) && Math.abs(v)<=8640000000000000
  const role = v => v==='child'||v==='parent'
  // Free text is displayed through esc() in app.js. Attribute/class tokens use enums or integer IDs.
  const text = (v,max) => typeof v==='string' && v.length<=max && v.trim().length>0
  function date(v) {
    if(typeof v!=='string' || !/^\d{4}-\d\d-\d\d$/.test(v)) return false
    const d=new Date(v+'T00:00:00Z')
    return Number.isFinite(+d) && d.toISOString().slice(0,10)===v
  }
  const time = v => typeof v==='string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(v)
  function list(a,max,check) {
    if(!Array.isArray(a) || a.length>max || Reflect.ownKeys(a).length!==a.length+1) return false
    for(let i=0;i<a.length;i++) if(!own(a,i) || !check(a[i])) return false
    return true
  }
  function reminder(r) {
    return shape(r,['id','title','kind','time','date','by','status'],['ringing']) &&
      role(r.by) && text(r.title,30) && kinds.includes(r.kind) && date(r.date) && time(r.time) &&
      ['accepted','pending','declined','done','expired'].includes(r.status) &&
      (!own(r,'ringing') || (bool(r.ringing) && (!r.ringing || r.status==='accepted')))
  }
  function event(e) {
    return shape(e,['id','text','icon','at'],['tag']) && text(e.text,120) && icons.includes(e.icon) &&
      timestamp(e.at) && (!own(e,'tag') || ['','location','health','camera'].includes(e.tag))
  }
  function call(c) {
    return c===null || (shape(c,['id','by','at','phase'],['start']) && timestamp(c.at) && role(c.by) &&
      (c.phase==='talk' ? timestamp(c.start) : c.phase==='ring' && !own(c,'start')))
  }
  function checkIn(c,safeAt) {
    if(c===null) return true
    return shape(c,['id','at','phase']) && timestamp(c.at) &&
      (c.phase==='asked' || (c.phase==='safe' && c.at===safeAt) || (c.phase==='seen' && safeAt!==0))
  }
  function alert(a) {
    return a===null || (shape(a,['id','kind','phase','at','outside'],['urgent','taken']) &&
      ['sos','watch','radar','pulse'].includes(a.kind) && timestamp(a.at) && bool(a.outside) &&
      (!own(a,'urgent') || bool(a.urgent)) && (a.phase==='taken' ? timestamp(a.taken) :
        !own(a,'taken') && (a.phase==='open' || (a.phase==='check' && a.kind==='radar'))))
  }
  function band(b,share) {
    if(!share.health && !share.location) return shape(b,[])
    const keys=['online','updated']
    if(share.health) keys.push('pulse','oxygen','battery','steps')
    return shape(b,keys) && bool(b.online) && timestamp(b.updated) &&
      (!share.health || (int(b.pulse,300) && int(b.oxygen,100) && int(b.battery,100) && int(b.steps)))
  }
  function valid(s) {
    if(!shape(s,['v','seq','today','reminders','alert','call','outside','trip','share','band',
      'note','log','read','lastResult','safeAt'],['checkIn']) || s.v!==1 || !id(s.seq) || !int(s.read,s.seq) ||
      !date(s.today) || !timestamp(s.safeAt) || !bool(s.outside)) return false
    if(own(s,'checkIn') && !checkIn(s.checkIn,s.safeAt)) return false
    const {share,note,trip,lastResult}=s
    if(!shape(share,['health','location','camera']) || !Object.values(share).every(bool) ||
      !band(s.band,share) || !call(s.call) || !alert(s.alert) ||
      (!share.location && (s.outside || s.alert?.outside)) ||
      (!share.health && s.alert?.kind==='pulse')) return false
    if(!shape(note,['id','at','text','reply']) || !timestamp(note.at) || !text(note.text,60) ||
      !(note.reply==='' || text(note.reply,30))) return false
    if(trip!==null && !(shape(trip,['until','late']) && timestamp(trip.until) && bool(trip.late))) return false
    if(lastResult!==null && !(shape(lastResult,['at','result']) && timestamp(lastResult.at) &&
      ['妈妈说“我没事”','女儿已确认安全'].includes(lastResult.result))) return false
    if(!list(s.reminders,80,reminder) || !list(s.log,60,e=>event(e) && (!e.tag || share[e.tag]))) return false
    const ids=[note,...s.reminders,...s.log,s.call,s.alert,s.checkIn].filter(Boolean).map(x=>x.id)
    return ids.every(n=>id(n) && n<=s.seq) && new Set(ids).size===ids.length
  }

  // Redact before transmission. A replacement snapshot also invalidates prior values on the child.
  function project(s) {
    if(!plain(s) || !plain(s.share) || !plain(s.band) || !list(s.log,60,event) ||
      !list(s.reminders,80,reminder)) return null
    const {health,location}=s.share
    const b=s.band
    const out={
      ...s, share:{...s.share}, outside:location && s.outside,
      band:health ? {...b} : location ? {online:b.online,updated:b.updated} : {},
      alert:s.alert && {...s.alert,outside:location && s.alert.outside,
        kind:!health && s.alert.kind==='pulse'?'watch':s.alert.kind},
      trip:s.trip && {...s.trip}, call:s.call && {...s.call}, note:{...s.note},
      lastResult:s.lastResult && {...s.lastResult},
      log:s.log.filter(e=>!e.tag || s.share[e.tag]).map(e=>({...e})),
      reminders:s.reminders.map(r=>({...r}))
    }
    if(s.checkIn) out.checkIn={...s.checkIn}
    return valid(out)?out:null
  }

  // The parent rechecks each request against its own current state. No remote clock, reset or sharing edits.
  function childAction(s,a) {
    if(!plain(s) || !plain(a) || !own(a,'type') || (own(a,'by') && a.by!=='child')) return null
    const {type}=a
    const has=(...keys)=>shape(a,['type',...keys],['by'])
    const target=entry=>has('id') && id(a.id) && entry?.id===a.id
    switch(type) {
      case 'ADD':
        if(has('text','kind','date','time') && text(a.text,30) && kinds.includes(a.kind) &&
          date(a.date) && time(a.time) && a.date>=s.today && s.reminders.length<80)
          return {type,by:'child',text:a.text.trim(),kind:a.kind,date:a.date,time:a.time}
        break
      case 'PLAN':
        if(has('op','id') && a.op==='remove' && id(a.id) &&
          s.reminders.some(r=>r.id===a.id && r.by==='child')) return {type,id:a.id,op:'remove'}
        break
      case 'NOTE':
        if(has('text') && text(a.text,60)) return {type,text:a.text.trim()}
        break
      case 'ASK_SAFE':
        if(!s.alert && has('id','date') && int(a.id,s.seq) && date(a.date) && a.date===s.today &&
          a.id===(s.checkIn?.id??0) && (!s.checkIn || s.checkIn.phase==='seen'))
          return {type,id:a.id,date:a.date}
        break
      case 'CANCEL_ASK':
      case 'ACK_SAFE':
        if(!s.alert && target(s.checkIn) && s.checkIn.phase===(type==='CANCEL_ASK'?'asked':'safe'))
          return {type,id:a.id}
        break
      case 'READ':
        if(has()) return {type}
        break
      case 'TAKE':
        if(target(s.alert) && s.alert.phase==='open') return {type,id:a.id}
        break
      case 'RESOLVE':
        if(target(s.alert) && s.alert.phase==='taken') return {type,id:a.id,by:'child'}
        break
      case 'CALL':
        if(has() && !s.call) return {type,by:'child'}
        break
      case 'ANSWER':
        if(target(s.call) && s.call.by==='parent' && s.call.phase==='ring') return {type,id:a.id,by:'child'}
        break
      case 'HANG':
        if(target(s.call)) return {type,id:a.id,by:'child'}
        break
    }
    return null
  }
  const api={project,valid,childAction}
  if(typeof module!=='undefined' && module.exports) module.exports=api
  else scope.AnbanFamily=api
})(globalThis)
