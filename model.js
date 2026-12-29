// Shared by the static demo and the optional, in-memory family room.
;(function (scope) {
  'use strict'
  const labels = { sos:'紧急求助', radar:'卫浴疑似跌倒', pulse:'手环心率提醒', watch:'手环求助' }
  const fields = { camera:'客厅画面', location:'外出位置', health:'手环健康数据' }
  const minutes = 60000
  const two = n => String(n).padStart(2, '0')
  function day(t) {
    const d = new Date(t)
    return [d.getFullYear(), two(d.getMonth()+1), two(d.getDate())].join('-')
  }
  function time(t) {
    const d = new Date(t)
    return two(d.getHours()) + ':' + two(d.getMinutes())
  }
  const when = r => +new Date(r.date + 'T' + r.time + ':00')
  function create(now=Date.now()) {
    const today = day(now)
    const reminders = [
      {id:1, title:'吃早饭', kind:'meal', time:'08:00'},
      {id:2, title:'去公园散步', kind:'walk', time:'16:30'},
      {id:3, title:'和女儿视频', kind:'family', time:'19:30'}
    ].map(r => ({...r, date:today, status:time(now)>r.time?'done':'accepted', by:'parent'}))
    // A fresh evening demo should still offer a plan to decide on.
    if(time(now)>'19:30'){
      const next=new Date(now)
      next.setDate(next.getDate()+1)
      reminders.push({id:6,title:'一起去早市',kind:'family',date:day(next),time:'08:30',status:'pending',by:'child'})
    }
    return {
      v:1, seq:6, today, reminders, alert:null, call:null, outside:false, trip:null,
      share:{location:true, camera:true, health:true},
      band:{online:true, updated:now, steps:3680, pulse:76, oxygen:98, battery:86},
      note:{id:4, text:'妈，周末回来陪您吃饭！', reply:'', at:now-3*minutes},
      log:[{id:5, at:now-3*minutes, text:'女儿送来一条留言', icon:'Mail'}],
      read:5, lastResult:null, safeAt:0, checkIn:null
    }
  }
  function reduce(s,a,now=Date.now()) {
    if (!a || typeof a.type !== 'string') return s
    if (a.type==='RESET') return create(now)
    const x = {...s}
    const today=day(now)
    const currentSteps = day(s.band.updated)===today ? s.band.steps : 0
    function log(text,icon='Bell',tag='') {
      x.log = [{id:++x.seq, at:now, text, icon, tag},...x.log].slice(0,60)
    }
    function closeAlert(result) {
      x.lastResult = {at:now, result}
      log(labels[x.alert.kind]+' · '+result,'ShieldCheck',x.alert.kind==='pulse'?'health':'')
      x.alert = null
    }
    function alarm(kind) {
      x.alert = {id:++x.seq, kind, phase:kind==='radar'?'check':'open', at:now, outside:x.outside}
      x.lastResult = null
      log(labels[kind] + (kind==='radar'?' · 等待本人回应':' · 等待家人接手'),'Siren',kind==='pulse'?'health':'')
    }
    function reportSafe(message) {
      // A new report supersedes even an unacknowledged report at the same time.
      x.safeAt=now
      x.checkIn={id:++x.seq,phase:'safe',at:now}
      log(message,'Heart')
    }
    const al=s.alert, call=s.call
    const matches = al && a.id===al.id
    const text=typeof a.text==='string'?a.text.trim():''
    switch(a.type) {
      case 'TICK': {
        let changed=false
        if (today!==s.today) {x.today=today; changed=true}
        // A foreground action may precede the first tick after midnight.
        if ((s.safeAt && day(s.safeAt)!==today) || (s.checkIn && day(s.checkIn.at)!==today)) {
          x.checkIn=null
          x.safeAt=0
          changed=true
        }
        if(s.trip && !s.trip.late && now>=s.trip.until) {
          x.trip={...s.trip,late:true}
          log('已到约定时间，还未收到回家消息，请联系妈妈','Clock3')
          changed=true
        }
        if (al?.phase==='check' && now>=al.at+15000) {
          x.alert={...al,phase:'open'}
          log('卫浴雷达 · 未收到回应，请家人查看','Siren')
          changed=true
        }
        if (call?.phase==='ring' && now>=call.at+60000) {
          log('模拟通话 · 无人接听','PhoneMissed')
          x.call=null
          changed=true
        }
        for (const [i,r] of s.reminders.entries()) {
          if(r.status!=='pending' && r.status!=='accepted') continue
          const expired=r.date<today
          const due=r.status==='accepted' && !r.ringing && r.date===today && when(r)<=now
          if(!expired && !due) continue
          if(x.reminders===s.reminders) x.reminders=s.reminders.slice()
          x.reminders[i]=expired?{...r,status:'expired',ringing:false}:{...r,ringing:true}
          if(due) log('提醒时间到了 · '+r.title,'AlarmClock')
          changed=true
        }
        if(s.band.online && now-s.band.updated>=minutes){
          const step = Math.floor(now/minutes)%5
          x.band={...s.band, updated:now, pulse:al?.kind==='pulse'?126:(s.outside?93:74)+step,
            oxygen:step%2?97:98, steps:currentSteps+(s.outside?64:1)}
          changed=true
        }
        if(!changed) return s
        break
      }
      case 'ADD': {
        const r = {id:++x.seq, title:text, date:a.date, time:a.time, kind:a.kind, by:a.by,
          status:a.by==='child'?'pending':'accepted'}
        if(!text || text.length>30 || !['child','parent'].includes(a.by) ||
          !['family','meal','walk','care','other'].includes(a.kind) ||
          typeof r.date!=='string' || typeof r.time!=='string' ||
          !/^\d{4}-\d\d-\d\d$/.test(r.date) || !/^\d\d:\d\d$/.test(r.time) ||
          !Number.isFinite(when(r)) || day(when(r))!==r.date || time(when(r))!==r.time ||
          r.date<today || s.reminders.length>=80) return s
        x.reminders=[r,...s.reminders]
        log((r.by==='child'?'女儿发来提醒 · ':'妈妈添加日程 · ')+r.title,'CalendarPlus')
        break
      }
      case 'PLAN': {
        const r = s.reminders.find(item=>item.id===a.id)
        const valid = {pending:['accept','decline','remove'],accepted:['done','later','remove'],done:['remove'],declined:['remove'],expired:['remove']}
        if (!r || !valid[r.status]?.includes(a.op) || (r.date<today && a.op!=='remove')) return s
        const next={...r,ringing:false}
        if(a.op==='later'){
          const t = Math.max(now,when(r))+10*minutes
          next.date=day(t); next.time=time(t)
        } else next.status={accept:'accepted',decline:'declined',done:'done'}[a.op]
        x.reminders=a.op==='remove'?s.reminders.filter(item=>item!==r):s.reminders.map(item=>item===r?next:item)
        log(({accept:'妈妈已接受',decline:'妈妈已婉拒',done:'妈妈已完成',later:'推迟 10 分钟',remove:'已取消日程'})[a.op]+' · '+r.title,'CalendarCheck')
        break
      }
      case 'NOTE':
        if(!text || text.length>60) return s
        x.note={id:++x.seq,at:now,text,reply:''}
        log('女儿留言 · '+text,'Mail')
        break
      case 'REPLY':
        if(!text || text.length>30 || a.id!==s.note.id || s.note.reply) return s
        x.note={...s.note,reply:text}
        log('妈妈回复 · '+text,'MessageCircleHeart')
        break
      case 'ASK_SAFE':
        if(al || (a.by!==undefined && a.by!=='child') || a.date!==today || s.today!==today ||
          a.id!==(s.checkIn?.id??0) || (s.checkIn && s.checkIn.phase!=='seen')) return s
        x.checkIn={id:++x.seq,phase:'asked',at:now}
        log('女儿想请妈妈报个平安','Heart')
        break
      case 'CANCEL_ASK':
      case 'ACK_SAFE': {
        const cancel=a.type==='CANCEL_ASK'
        if(al || (a.by!==undefined && a.by!=='child') || !s.checkIn || s.checkIn.id!==a.id ||
          day(s.checkIn.at)!==today || s.checkIn.phase!==(cancel?'asked':'safe')) return s
        x.checkIn=cancel?null:{id:a.id,phase:'seen',at:now}
        log(cancel?'女儿已撤回平安问候':'女儿已回应妈妈的平安消息','Heart')
        break
      }
      case 'SAFE':
        if(al || (a.by!==undefined && a.by!=='parent')) return s
        reportSafe('妈妈报平安了 · 我很好，放心吧')
        break
      case 'SHARE':
        if(!Object.hasOwn(fields,a.key) || typeof a.value!=='boolean' || s.share[a.key]===a.value) return s
        x.share={...s.share,[a.key]:a.value}
        log('妈妈已'+(a.value?'开启':'暂停')+fields[a.key]+'分享','Shield')
        break
      case 'TRAVEL':
        if(al || typeof a.out!=='boolean' || s.outside===a.out) return s
        x.outside=a.out
        x.trip=a.out && a.agree ? {until:now+30*minutes,late:false}:null
        if(!a.out && s.trip) reportSafe('散步约定结束 · 妈妈已报平安')
        if(x.trip) log('妈妈约定 '+time(x.trip.until)+' 回家','Clock3')
        if(s.band.online) x.band={...s.band,pulse:a.out?94:78,steps:currentSteps+(a.out?680:840),updated:now}
        log(a.out?'妈妈出门散步了':'妈妈已回家',a.out?'Footprints':'House','location')
        break
      case 'ETA':
        if(!s.outside || al || ![0,15,30,60].includes(a.minutes)) return s
        x.trip=a.minutes ? {until:now+a.minutes*minutes,late:false} : null
        log(x.trip?'妈妈约定 '+time(x.trip.until)+' 回家':'妈妈取消了散步约定','Clock3')
        break
      case 'LATE':
        if(!s.trip || s.trip.late || al) return s
        x.trip={until:now,late:true}
        log('已到约定时间，还未收到回家消息，请联系妈妈','Clock3')
        break
      case 'BAND':
        if(typeof a.online!=='boolean' || s.band.online===a.online) return s
        x.band={...s.band,online:a.online}
        if(a.online) Object.assign(x.band,{updated:now,steps:currentSteps,pulse:al?.kind==='pulse'?126:(s.outside?94:76)})
        log(a.online?'手环恢复连接':'手环离线 · 暂停更新','Watch','health')
        break
      case 'ALERT':
        if(!Object.hasOwn(labels,a.kind)) return s
        if(al) {
          if(a.kind!=='sos' || al.urgent || al.kind==='sos') return s
          x.alert={...al,phase:al.phase==='check'?'open':al.phase,urgent:true}
          log('妈妈发出紧急求助','Siren')
          break
        }
        if(['pulse','watch'].includes(a.kind) && !s.band.online) return s
        if(a.kind==='radar' && s.outside) return s
        if(a.kind==='pulse') x.band={...s.band,pulse:126,updated:now,steps:currentSteps}
        alarm(a.kind)
        break
      case 'ESCALATE':
        if(!matches || al.phase!=='check') return s
        x.alert={...al,phase:'open',urgent:true}
        log('妈妈表示需要帮助','Siren')
        break
      case 'TAKE':
        if(!matches || al.phase!=='open') return s
        x.alert={...al,phase:'taken',taken:now}
        log('女儿已接手 · 等待确认安全','HandHeart')
        break
      case 'RESOLVE':
        if(!matches || (a.by!=='parent' && !(a.by==='child' && al.phase==='taken'))) return s
        closeAlert(a.by==='parent'?'妈妈说“我没事”':'女儿已确认安全')
        break
      case 'CALL':
        if(call || !['parent','child'].includes(a.by)) return s
        x.call={id:++x.seq,by:a.by,at:now,phase:'ring'}
        log(a.by==='child'?'女儿呼叫妈妈':'妈妈呼叫女儿','Phone')
        break
      case 'ANSWER':
        if(!call || call.id!==a.id || call.phase!=='ring' || a.by===call.by || !['parent','child'].includes(a.by)) return s
        x.call={...call,phase:'talk',start:now}
        log('模拟通话已接通','PhoneCall')
        break
      case 'HANG':
        if(!call || call.id!==a.id || !['parent','child'].includes(a.by)) return s
        x.call=null
        log(call.phase==='talk'?'模拟通话已结束':a.by===call.by?'已取消呼叫':'暂不接听','PhoneOff')
        break
      case 'READ':
        if(s.read===s.log[0]?.id) return s
        x.read=s.log[0]?.id||0
        break
      default:return s
    }
    return x
  }
  const api={create,reduce,day,time,when,labels,fields}
  if(typeof module!=='undefined' && module.exports) module.exports=api
  else scope.AnbanModel=api
})(globalThis)
