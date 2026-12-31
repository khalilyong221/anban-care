;(function () {
'use strict'
const M = window.AnbanModel, lan = window.AnbanLan, pair = window.AnbanPair
let localBeforePair, mobile, pendingPlan=false
const storageKey = 'anban.family.v1'
const typeKey = 'anban.large.v1'
const $ = s => document.querySelector(s)
const $$ = s => [...document.querySelectorAll(s)]
const modal = $('#overlay')
const small = matchMedia('(max-width: 849px)')
const getView = () => new URLSearchParams(location.search).get('view')
let view = ['child','parent'].includes(getView()) ? getView() : small.matches?'parent':'both'
let status=lan?'connecting':'local', canSave=true, toastTimer, detail, speech, large=false
// Readability belongs to this screen, not the shared family record.
try{large=localStorage.getItem(typeKey)==='1'}catch{}
const tabs={parent:'home',child:'home'}
const roles={parent:'父母端',child:'子女端'}
const waiting=()=>pair.bound && !pair.connected
function saved(){
  if(lan || pair.role==='child' || !canSave) return
  try{
    let v=JSON.parse(localStorage.getItem(storageKey))
    if(v?.v===1 && v.share && v.band && v.note && Array.isArray(v.log) && Array.isArray(v.reminders)) return v
  }catch{canSave=false}
}
let s = saved() || M.create()
function save(){
  if(canSave && !lan && pair.role!=='child') try{localStorage.setItem(storageKey,JSON.stringify(s))}catch{canSave=false}
}
function toast(message){
  if(modal.open){
    let notice=modal.querySelector('.dialog-note')
    if(!notice){
      notice=document.createElement('div')
      notice.className='dialog-note'
      notice.setAttribute('role','status')
      modal.querySelector('.dialog-head')?.after(notice)
    }
    notice.textContent=message
    setTimeout(()=>notice.remove(),3600)
  }
  const el=$('#toast')
  el.textContent=message
  el.classList.add('on')
  clearTimeout(toastTimer)
  toastTimer=setTimeout(()=>el.classList.remove('on'),3100)
}
function update(next){
  const old=s
  s=next
  const urgent=(!old.call && s.call) || (!old.alert && s.alert)
  if(urgent && modal.open) modal.close()
  if(!old.trip?.late && s.trip?.late) toast('已到约定的回家时间，请家人联系确认')
  if(urgent) {
    mobile?.close()
    if($('#pairing').open) pair.dismiss()
    tabs.parent=tabs.child='home'
    stopSpeech()
  }
  if(s.note.id!==old.note.id && view!=='child') toast('收到女儿的新留言')
  if(s.safeAt && s.safeAt!==old.safeAt && view!=='parent') toast('妈妈报平安了')
  if(view!=='child' && s.checkIn?.phase!==old.checkIn?.phase){
    if(s.checkIn?.phase==='asked')toast('女儿问您今天怎么样，可以点「我很好」回应')
    if(s.checkIn?.phase==='seen')toast('女儿已回应您的平安消息')
  }
  if(s.reminders[0]?.id!==old.reminders[0]?.id && s.reminders[0]?.status==='pending' && view!=='child') toast('收到一条日程邀请')
  if(old.call && !s.call) toast(s.log[0]?.text||'模拟通话已结束')
  if(old.alert && !s.alert && s.lastResult) toast(s.lastResult.result)
  render()
  if(pair.role==='parent')pair.publish(s)
  mobile?.sync()
  if(urgent) $$('.screen').forEach(el=>el.scrollTop=0)
  if(modal.open && detail && !['add','write'].includes(detail.name)) show(detail.name,detail.arg,detail.role,true)
}
function send(action,message,stillPaired){
  if(pair.role==='child'){
    if(action.type==='TICK'||stillPaired)return
    return pair.submit(action).then(ok=>{
      if(ok && message)toast(message)
      if(!ok && pair.role==='child')toast('操作未确认，请核对最新状态再试')
      return ok
    })
  }
  if(lan){
    return lan.send(action).then(ok=>{
      if(!ok) toast('连接中断，未确认送达，请检查连接再试')
      else if(message) toast(message)
      return ok
    })
  }
  function commit(){
    if(pair.role==='child'||(stillPaired&&!stillPaired()))return false
    const current=saved()||s
    if(stillPaired){
      action=AnbanFamily.childAction(current,action)
      if(!action)return false
    }
    const next=M.reduce(current,action)
    if(next!==current){
      if(action.type==='TICK' && next.log[0].id!==s.log[0].id && next.log[0].icon==='AlarmClock') toast(next.log[0].text)
      update(next)
      save()
      if(waiting() && ['SAFE','REPLY','CALL','ALERT','TRAVEL'].includes(action.type))toast('子女端未连接，当前记录将在连上后同步')
      else if(message) toast(message)
      return true
    } else if(action.type!=='TICK' && action.type!=='READ'){
      update(current)
      toast('状态已变化，请查看最新记录')
    }
    return action.type==='READ'
  }
  if(navigator.locks && location.protocol!=='file:') return navigator.locks.request(storageKey,commit)
  return commit()
}
const esc=v=>String(v).replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[m])
const icon=(name,size=21)=>`<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${window.AnbanIcons[name]||''}</svg>`
const btn=(act,label,css='',title='',extra='')=>`<button type="button" data-do="${act}" class="${css}" ${title?'aria-label="'+esc(title)+'" title="'+esc(title)+'"':''} ${extra}>${label}</button>`
const chevron=icon('ChevronRight',17)
const avatar=(role='parent')=>`<span aria-hidden="true" class="avatar av-${role}"></span>`
const round=(act,ic,title,css='')=>btn(act,icon(ic,21),'round '+css,title)
const humanDate=d=>`${+d.slice(5,7)}月${+d.slice(-2)}日`
const dateLabel=()=>humanDate(s.today)+'　星期'+'日一二三四五六'[new Date(s.today+'T12:00').getDay()]
const heading=(label,act,link)=>`<div class="heading"><h2>${label}</h2>${act?btn(act,link,'subtle'):''}</div>`
const isVisible=(event)=>!event.tag || s.share[event.tag]
const unread=()=>s.log.some(e=>e.id>s.read && isVisible(e))
function header(){
  const modes=pair.role?[pair.role]:small.matches?['parent','child']:['both','parent','child']
  let choices=modes.map(k=>btn('view:'+k,(k==='both'?icon('Columns2',17):'')+(roles[k]||'双端同屏')+indicator(k),'','',`aria-pressed="${view===k}"`)).join('')
  const label=pair.bound?(pair.connected?'已连接':'已绑定'):pair.role?'已配对':lan?'房间码':'配对'
  const pairing=btn('pair',icon(pair.role?'Link2':'QrCode',19)+'<span>'+label+'</span>','pair-trigger'+(waiting()?' idle':''),pair.role?label+'，管理连接':lan?'分享局域网房间':'扫码配对')
  $('#top').innerHTML=`<div class="bar ${pair.role?'paired':''}">
    <div class="brand"><img alt="" width="38" height="38" src="assets/mark.svg">安伴<span>家庭照护</span></div>
    <nav class="views" aria-label="选择体验视角">${choices}</nav>
    <div class="tools">${btn('mobile',icon('Bell',19)+'<span>安装与通知</span>','mobile-trigger','安装与通知')}${pairing}${pair.role==='child'?'':btn('scene',icon('Play',16)+'<span>场景演示</span>'+icon('ChevronDown',16),'scenario','场景演示')}
    ${pair.role?'':round('reset','RotateCcw','重置演示','reset')}${round('help','CircleHelp','使用说明','help')}</div>
    </div>`
  const state=lan?({connecting:'连接房间中',online:'局域网已连接',offline:'连接中断 · 操作暂停'})[status]:canSave?'本地同步':'本页演示'
  $('#foot').innerHTML=`<span>${icon('ShieldCheck',16)}仅供演示，数据和通话均为模拟，不会联系急救</span>${btn('help','使用说明','subtle')}`
  return `<span class="sync ${['offline','connecting'].includes(status)?'off':''}"><i></i>${state}</span>`
}
function indicator(role){
  if(role==='both'||role===view||view==='both') return ''
  return s.alert || s.call || (role==='child'?unread():needsAttention() || s.checkIn?.phase==='asked')?'<i class="unread"></i>':''
}
const navs={
  parent:[['home','House','首页'],['plan','CalendarDays','日程'],['health','HeartPulse','健康'],['me','UserRound','我的']],
  child:[['home','House','首页'],['devices','MonitorSmartphone','设备'],['plan','CalendarDays','日程'],['feed','Bell','动态']]
}
function panel(role){
  const p=role==='parent', tab=tabs[role]
  const suspended=waiting() && !p
  const nav=navs[role].map(([key,ic,label])=>btn('tab:'+key,icon(ic,p?25:22)+label+
    ((key==='feed'&&unread()||p&&key==='plan'&&needsAttention()||key==='home'&&tab!=='home'&&s.checkIn?.phase===(p?'asked':'safe'))?'<i class="unread"></i>':''),'','',`aria-pressed="${tab===key}"`)).join('')
  const body=suspended?`<div class="await-family" role="status">
      <div class="family-portraits">${avatar()}${icon('Link2',26)}${avatar('child')}</div>
      <h2>已绑定父母手机</h2>
      <b>${pair.status}</b>
      <p>请让父母也打开安伴。连接后，这里会显示最新的家庭动态。</p>
      ${btn('pair','管理连接','action secondary')}</div>`:s.call?calling(role):s.alert && tab==='home'?alertView(role):
    tab==='home'?(p?parentHome():childHome()):page(role,tab)
  return `<section data-role="${role}" aria-label="${roles[role]}" class="panel ${role} ${p&&large?'large':''}">
    <div class="caption"><h1>${icon(p?'UserRound':'HeartHandshake',20)}${roles[role]}</h1>
      <span>${p?'妈妈 · 林秀兰':'女儿 · 陈悦'}</span>
      ${!small.matches&&!pair.role?btn('view:'+(view==='both'?role:'both'),icon(view==='both'?'Maximize2':'Columns2',16),'expand',view==='both'?'单独查看'+roles[role]:'双端同屏'):''}</div>
    <div class="shell">
      ${waiting() && p?btn('pair',icon('WifiOff',19)+'子女端未连接 · '+pair.status+chevron,'binding-banner'):''}
      ${!suspended && s.alert && (tab!=='home' || s.call)?btn('return-alert',icon('Siren')+(s.call?'结束通话，查看求助':'求助处理中 · 查看进展'),'urgent-bar'):''}
      <div class="screen" tabindex="-1">${body}</div>
      ${!s.call && !suspended?`<nav aria-label="${roles[role]}导航" class="dock">${nav}</nav>`:''}
    </div></section>`
}
function render(){
  const previous={}
  for(const el of $$('.panel')) previous[el.dataset.role]=el.querySelector('.screen').scrollTop
  const openHistory=$$('.past[open]').map(el=>el.closest('.panel').dataset.role)
  const focused=document.activeElement
  const keepFocus=focused?.dataset.do
  const area=focused?.closest('[data-role]')?.dataset.role
  const sync=header()
  $('#stage').className=view==='both'?'both':'solo'
  $('#stage').innerHTML=`<div class="link-status">${sync}</div>${view==='both'?panel('parent')+panel('child'):panel(view)}`
  for(const el of $$('.panel')){
    if(openHistory.includes(el.dataset.role))el.querySelector('.past')?.setAttribute('open','')
    el.querySelector('.screen').scrollTop=previous[el.dataset.role]||0
  }
  if(keepFocus && !modal.open){
    const scope=area?$('.panel.'+area):$('#top')
    ;[...scope?.querySelectorAll('[data-do]')||[]].find(b=>b.dataset.do===keepFocus)?.focus({preventScroll:true})
  }
  tickDisplay()
}
const kinds={meal:['Utensils','用餐'],walk:['Footprints','活动'],care:['Pill','健康'],family:['Heart','家人'],other:['Clock3','其他']}
const stat={pending:'待接受',accepted:'待完成',done:'已完成',declined:'已婉拒',expired:'已过期'}
const finished=r=>['done','declined','expired'].includes(r.status)
const needsAttention=()=>s.reminders.some(r=>r.status==='pending'||r.ringing)
function upcoming(){
  const rank=r=>r.ringing?0:r.status==='pending'?1:!finished(r)?2:3
  return s.reminders.filter(r=>r.date===s.today||r.status==='pending'||r.ringing)
    .sort((a,b)=>rank(a)-rank(b)||(finished(a)?-1:1)*(M.when(a)-M.when(b)))
}
function row(r,role,full=false){
  const p=role==='parent'
  const inv=r.status==='pending'
  const state=r.ringing?'到时间了':stat[r.status]
  const day=r.date!==s.today?humanDate(r.date)+' ':''
  const tag=p&&inv?'女儿邀请':state
  const act=p&&!finished(r)?btn(`plan:${r.id}:${inv?'accept':'done'}`,(inv?'接受':icon('Check',18)+'完成'),'mini '+(inv?'solid':''),(inv?'接受':'完成')+' · '+r.title):
    `<span class="badge ${r.status}">${r.status==='done'?icon('Check',15):''}${tag}</span>`
  return `<div class="task ${r.ringing?'ringing':''} ${p?'':'lite'}">
    ${btn('task:'+r.id,`${p||full?`<span class="tile ${r.kind}">${icon(kinds[r.kind][0],p?23:19)}</span>`:'<i></i>'}
    <span class="task-text"><b>${day}${r.time}${p&&(inv||r.ringing)?` <small>${tag}</small>`:''}</b><strong>${esc(r.title)}</strong></span>`,'task-main')}
    ${act}</div>`
}
const empty=t=>`<div class="empty">${icon('CalendarCheck',26)}${t}</div>`
function parentCheckIn(){
  const {phase,at}=s.checkIn||{}
  const asked=phase==='asked',seen=phase==='seen'
  const reported=s.safeAt && M.day(s.safeAt)===s.today
  const title=asked?'我很好':reported?'已报平安':'给女儿报平安'
  const sub=asked?'女儿在问候您':reported?(seen?'女儿已回应 · '+M.time(at):
    waiting()?'等待同步':phase==='safe'?'等女儿回应 · '+M.time(s.safeAt):M.time(s.safeAt)):''
  const label=icon(seen?'HeartHandshake':'Heart',24)+`<span>${title}${sub?`<small>${sub}</small>`:''}</span>`
  const home=s.outside?(s.trip?'到家报平安':'我到家了'):'出门散步'
  return `<div class="daily">
    ${btn(reported&&!asked?'report':'safe',label,'safe'+(asked?' asked':''))}
    ${btn(s.outside?'travel':'trip',icon(s.outside?'House':'Footprints',23)+home,'walk-action')}
  </div>`
}
function childCheckIn(){
  const {phase,at}=s.checkIn||{}
  const asked=phase==='asked',safe=phase==='safe',seen=phase==='seen'
  const text=asked?'等妈妈回应':safe?'妈妈报了平安':seen?'已回应妈妈':'给妈妈捎个问候'
  const action=asked?'cancel-ask':safe?'ack-safe':'ask-safe'
  const label=asked?'撤回':safe?'回个收到':seen?'再问候':'问平安'
  return `<div class="notice checkin ${asked?'asked':safe?'safe':seen?'seen':'initial'}">
    ${icon(asked?'Clock3':seen?'HeartHandshake':'Heart',21)}
    <span>${text}${phase?`<time>${M.time(at)}</time>`:''}</span>
    ${btn(action,label,'respond')}
    </div>`
}
function parentHome(){
  const today=upcoming()
  const greeting = s.outside ? `<div class="greeting walk">
      <h2>${s.trip?.late?'到时间啦':'散步中'}</h2>
      <p>${s.trip?'约好 '+M.time(s.trip.until)+' 回家':'未约定回家时间'}</p>
      ${btn('eta',icon('Clock3',19)+(s.trip?'调整时间':'约定回家'),'listen')}
    </div>` : `<div class="greeting">
      <h2>秀兰，您好</h2><p>${dateLabel()}</p>
      <div class="greeting-actions">
      ${btn('read',icon('Volume2',20)+'听一听','listen','朗读今天的安排和留言')}
      ${btn('large',large?'标准字':'大字','listen type-toggle','特大字模式',`aria-pressed="${large}"`)}
      </div>
    </div>`
  return `${greeting}
    <div class="content parent-home">
      <div class="quick">
        ${btn('call',icon('PhoneCall',32)+'打给女儿','dial')}
        ${btn('sos',icon('Siren',34)+'紧急求助','sos')}
      </div>
      ${parentCheckIn()}
      ${heading(needsAttention()?'日程提醒':'今日提醒','tab:plan','全部日程'+chevron)}
      <div class="surface tasks">${today.slice(0,2).map(r=>row(r,'parent')).join('')||empty('今天没有安排')}</div>
      ${btn('letter',`${avatar('child')}<span class="letter-text"><b>女儿的留言</b><span>${esc(s.note.text)}</span></span><span class="wave">${icon('AudioLines',24)}</span>`,'letter')}
    </div>`
}
function loc(){
  if(!s.share.location) return '位置未分享'
  if(s.outside&&!s.band.online) return '位置待更新'
  return s.outside?'外出散步':'在家'
}
function childHome(){
  const tasks=upcoming()
  const band=s.band
  const last=s.lastResult && Date.now()-s.lastResult.at<15*minutes?s.lastResult.result:''
  const latest=s.log.find(e=>['MessageCircleHeart','Heart','ShieldCheck'].includes(e.icon) && isVisible(e))
  const reply=s.note.reply && latest?.icon==='MessageCircleHeart' && M.day(latest.at)===s.today
  const info=reply?'妈妈回复 · '+s.note.reply:latest?.icon==='Heart'?'':last
  return `<div class="content child-home">
    <div class="person">${avatar()}<div class="who"><div><h2>妈妈</h2><span class="loc">${icon('MapPin',14)}${loc()}</span></div>
      <small>${!s.share.health?'手环数据未分享':band.online?icon('Watch',15)+'手环在线 <em></em>'+icon('BatteryMedium',18)+' '+band.battery+'%':'手环已离线'}</small>
    </div>${round('write','MessageCircleMore','给妈妈留言','pale')}${round('call','Phone','打给妈妈','filled')}</div>
    ${s.trip && (!s.share.location||!s.band.online||s.trip.late)?
      btn(s.trip.late?'call':'tab:feed',icon(s.trip.late?'PhoneCall':'Clock3',18)+(s.trip.late?'还没收到回家消息，打给妈妈':'约定 '+M.time(s.trip.until)+' 回家')+chevron,'notice'+(s.trip.late?' late':'')):
      info?btn('tab:feed',icon('Heart',17)+esc(info)+chevron,'notice'):''}
    ${childCheckIn()}
    ${s.outside && s.share.location?mapCard():camera()}
    ${heading('健康概览','health','查看详情'+chevron)}
    ${metrics('child')}
    ${heading(tasks.some(r=>r.date!==s.today)?'家庭日程':'今日日程','add',icon('Plus',17)+'添加提醒')}
    <div class="surface tasks child-list">${tasks.slice(0,3).map(r=>row(r,'child')).join('')||empty('今天没有安排')}</div>
    </div>`
}
function camera(){
  if(!s.share.camera) return btn('camera',icon('VideoOff',30)+'<strong>客厅画面已暂停分享</strong><span>由妈妈在「我的」中管理</span>','locked')
  return btn('camera',`<span class="camera-label"><i></i>客厅摄像头</span><span class="feed-tag">${icon('Video',16)} 模拟画面</span><span class="zoom">${icon('Maximize',19)}</span>`,'camera','查看客厅摄像头模拟画面')
}
function mapCard(){
  if(!s.band.online) return btn('map',icon('MapPinOff',30)+'<strong>手环离线，位置待更新</strong>','locked')
  return btn('map',`<span class="pin">${avatar()}</span><span class="map-text">${icon('MapPin',17)}榕荫公园 · 东门</span><span class="feed-tag">模拟位置</span>${s.trip?`<span class="eta">${icon('Clock3',16)} 约好 ${M.time(s.trip.until)} 回家</span>`:''}`,'map','查看外出位置与路线')
}
const minutes=60000
function series(n){
  const b=s.band
  return [[72,76,71,74,73,82,75,77,69,72,79,b.pulse],[98,97,98,98,97,97,99,98,97,98,98,b.oxygen],[.05,.11,.14,.17,.27,.30,.35,.53,.61,.78,.86,1].map(i=>Math.round(b.steps*i))][n]
}
function graph(n,wide=false){
  const d=series(n), l=Math.min(...d), range=Math.max(1,Math.max(...d)-l)
  const pts=d.map((v,i)=>[i*9+1, +(23-(v-l)/range*19).toFixed(2)])
  const path=pts.map(([x,y],i)=>i?`C${x-4.5},${pts[i-1][1]} ${x-4.5},${y} ${x},${y}`:`M${x},${y}`).join(' ')
  const marks=n===2?pts.map(([x,y])=>`<rect x="${x}" y="${y}" rx="1.9" width="5" height="${30-y}" fill="currentColor" opacity=".86"/>`).join(''):
  `<path d="${path} V31 H1Z" fill="currentColor" opacity=".09"/><path d="${path}" fill="none" stroke="currentColor" stroke-width="${wide?2.8:2.1}" vector-effect="non-scaling-stroke"/>`
  return `<svg class="chart" aria-hidden="true" viewBox="0 0 105 31" preserveAspectRatio="none">${marks}</svg>`
}
function metrics(role,wide=false){
  if(role==='child'&&!s.share.health) return btn('health',icon('LockKeyhole')+'妈妈已暂停健康分享','locked slim')
  const b=s.band
  if(!b.online) return btn('health',icon('WifiOff')+'手环离线 · 上次同步 '+M.time(b.updated),'locked slim')
  const data=[['Heart','心率',b.pulse,'次/分'],['Droplet','血氧',b.oxygen,'%'],['Footprints','步数',b.steps.toLocaleString('en-US'),'步']]
  return `<div class="metrics ${wide?'wide':''}">${data.map(([ic,name,val,unit],i)=>{
    const ins=`<span class="metric-name">${icon(ic,18)}${name}</span><strong>${val}<small>${unit}</small></strong>${graph(i,wide)}`
    return wide?`<div class="metric m${i}">${ins}</div>`:btn('health',ins,'metric m'+i)
  }).join('')}</div>`
}

function page(role,tab){
  const p=role==='parent'
  const name=navs[role].find(n=>n[0]===tab)[2]
  let html=''
  if(tab==='plan'){
    const list=s.reminders.slice().sort((a,b)=>M.when(a)-M.when(b))
    const dates=[...new Set(list.map(r=>r.date))]
    const past=dates.filter(date=>date<s.today).reverse()
    const group=date=>heading(date===s.today?'今天 · '+humanDate(date):humanDate(date))+`<div class="surface tasks">${list.filter(r=>r.date===date).map(r=>row(r,role,true)).join('')}</div>`
    html=`<p class="hint">${p?'点开日程，可以稍后提醒或婉拒邀请。':'发给妈妈的日程，经她接受后才会按时提醒。'}</p>`+
      (dates.filter(date=>date>=s.today).map(group).join('')||empty('还没有新日程'))+
      (past.length?`<details class="past"><summary>过往日程 · ${list.filter(r=>r.date<s.today).length} 条</summary>${past.map(group).join('')}</details>`:'')+
      btn('mobile',icon('Bell',20)+'设置锁屏提醒','action secondary')
  }
  if(tab==='me'){
    html=`<div class="profile">${avatar()}<div><h2>林秀兰</h2><p>我的家人 · 女儿陈悦</p></div></div>
    ${heading('分享给女儿')}
    <div class="surface switches">${Object.entries(M.fields).map(([k,label])=>btn('share:'+k,icon(({camera:'Video',location:'MapPin',health:'Watch'})[k],24)+label+`<span class="switch"></span>`,'switch-row','',`role="switch" aria-checked="${s.share[k]}"`)).join('')}</div>
    <p class="hint">每项分享都可以单独关闭。双方连上后，仍可报平安、发起模拟求助。</p>
    ${btn('pair',icon(pair.role?'Link2':'ScanLine',24)+(pair.bound?'家庭绑定 · 管理连接':pair.role?'已配对 · 管理连接':lan?'分享房间码':'与子女扫码配对'),'action secondary')}
    ${heading('使用习惯')}
    ${btn('mobile',icon('Bell',23)+'安装与通知','action secondary')}
    <div class="surface">${btn('large',icon('Type',23)+'特大字模式<span class="switch"></span>','switch-row','',`role="switch" aria-checked="${large}"`)}</div>
    ${btn(s.outside?'travel':'trip',icon(s.outside?'House':'Footprints')+(s.outside?'我回家了':'我要出门散步'),'action secondary')}
    ${btn('call',icon('PhoneCall')+'打给女儿','action primary')}`
  }
  if(tab==='health') html=health(role)
  if(tab==='devices'){
    html=`<div class="surface device-list">${device(pair.role?'Link2':'QrCode',pair.role?'已与父母端配对':lan?'分享局域网房间':'扫码配对',pair.role?'正在同步 · 管理连接':'让另一台手机也能同步','pair')}
      ${device('Bell','安装与通知','添加到桌面，设置锁屏提醒','mobile')}</div>
      ${heading('家中设备','camera','查看客厅'+chevron)}${camera()}
      <div class="surface device-list">
      ${device('Video','客厅摄像头',s.share.camera?'已授权模拟画面':'妈妈已暂停分享','camera')}
      ${device('Radar','卫生间雷达','无摄像头 · 仅检测疑似跌倒','radar-info')}
      ${device('DoorOpen','入户门磁',s.share.location?('最近状态 · '+(s.outside?'外出':'在家')):'活动信息未分享','door-info')}</div>
      ${heading('随身设备')}
      <div class="surface device-list">
      ${device('Watch','安伴手环',s.share.health?(s.band.online?'已连接 · 剩余电量 '+s.band.battery+'%':'离线 · '+M.time(s.band.updated)+' 最后同步'):'健康数据未分享','health')}
      ${device('MapPin','外出位置',loc(),'map')}</div>`
  }
  if(tab==='feed'){
    html=`<div class="surface activity">${s.log.filter(isVisible).map(e=>`<div class="event"><span class="tile">${icon(e.icon,20)}</span><div><strong>${esc(e.text)}</strong><span>${M.day(e.at)===s.today?'今天':humanDate(M.day(e.at))} · ${M.time(e.at)}</span></div></div>`).join('')}</div>`
  }
  return `<div class="sub content">${heading(({devices:'守护设备',feed:'家庭动态',plan:'家庭日程',health:'我的健康'})[tab]||name,...(tab==='plan'?['add',icon('Plus',18)+'添加提醒']:tab==='feed'?['write',icon('MessageCircleMore',19)+'给妈妈留言']:[]))}${html}</div>`
}
function device(ic,name,desc,action){
  return btn(action,`<span class="tile">${icon(ic,22)}</span><span><strong>${name}</strong><small>${desc}</small></span>${chevron}`,'device')
}
function health(role){
  if(role==='child' && !s.share.health) return `<div class="locked">${icon('LockKeyhole',32)}妈妈已暂停健康分享</div>`
  return `<div class="band-name">${icon('Watch',26)}安伴手环<span>${s.band.online?'已连接 · '+s.band.battery+'%':'已离线'}</span></div>
    <p class="hint">上次同步 ${humanDate(M.day(s.band.updated))} ${M.time(s.band.updated)} · 模拟采样</p>
    ${s.band.online?metrics(role,true):'<div class="locked">手环离线，暂时没有新读数</div>'}
    <p class="hint">曲线为趋势示意，数值仅用于功能演示，不能用于医疗判断。</p>
    ${role==='parent'&&s.band.online?btn('watch',icon('Siren')+'手环求助','action danger'):''}`
}
function alertView(role){
  const p=role==='parent', a=s.alert
  const check=a.phase==='check', taken=a.phase==='taken'
  const privateBand=!p&&!s.share.health&&['watch','pulse'].includes(a.kind)
  const title=p?(check?'您还好吗？':taken?'女儿已接手':waiting()?'求助待同步':'已向女儿求助'):
    (privateBand?'手环安全提醒':a.kind==='sos'?'妈妈发来求助':M.labels[a.kind])
  const reason=privateBand?'手环 · 请联系妈妈':{sos:'父母端 · 一键求助',watch:'手环 · 按键求助',radar:'卫生间雷达 · 疑似跌倒',pulse:'手环 · 心率 126 次/分'}[a.kind]
  const place=a.outside?(p||s.share.location?(s.band.online?'榕荫公园东门 · 示意':'手环离线，位置待更新'):'位置未分享'):(p||s.share.location?'家中':'位置未分享')
  const msg=p?(waiting()?'尚未确认家人收到求助，请直接打电话。':check?'如未回应，将自动向女儿求助。':taken?'女儿正在处理，您也可以打给她。':'等待女儿接手，请留意来电。'):
    (check?'正在询问妈妈，未回应将升级为求助。':taken?'你已接手。请联系妈妈，确认情况后再结束。':'还没有人接手，请尽快联系妈妈。')
  const resolve=btn('resolve',icon('ShieldCheck')+(p?'我没事，结束求助':'已联系，确认安全'),'action '+(p?'secondary':'primary'))
  return `<div class="incident content ${taken?'taken':''}">
    <div class="halo">${icon(taken?'HandHeart':'Siren',42)}</div>
    <h2>${title}</h2><p>${msg}</p>
    <div class="surface evidence">
      <b>${icon('Clock3',19)}${M.time(a.at)}　${reason}</b>
      <b>${icon('MapPin',19)}${place}</b>
      ${a.urgent?'<b>妈妈再次表示需要帮助</b>':''}
      ${check?'<b>还有 <span id="seconds" class="countdown"></span> 秒自动求助</b>':`<div class="progress"><span>${waiting()&&!taken?'待同步':'已发出'}</span><span class="${taken?'':'dim'}">女儿接手</span><span class="dim">确认安全</span></div>`}
    </div>
    ${p?(check?btn('escalate','我需要帮助','action danger'):btn('call',icon('PhoneCall')+'打给女儿','action primary'))+resolve:
      (check?'':taken?resolve:btn('take',icon('HandHeart')+'我来处理','action danger'))+btn('call',icon('PhoneCall')+'打给妈妈','action secondary')}
    <small>模拟求助可通知已授权的设备，不会联系急救。</small></div>`
}
function calling(role){
  const c=s.call, p=role==='parent', outgoing=c.by===role, active=c.phase==='talk'
  const name=p?'女儿':'妈妈'
  return `<div class="calling">${avatar(p?'child':'parent')}
    <h2>${name}${active?'':outgoing?'':'来电'}</h2>
    <p>${waiting()?'等待子女端重新连接…':active?'通话中 · <span class="duration"></span>':outgoing?'正在呼叫，等待接听…':'邀请您语音通话'}</p>
    <div class="call-act">${btn('hang',icon('PhoneOff',28)+(active?'挂断':outgoing?'取消':'拒接'),'hang')}
    ${!active&&!outgoing?btn('answer',icon('Phone',28)+'接听','answer'):''}</div>
    <small>模拟通话 · 不使用麦克风，不会拨出电话</small></div>`
}
function tickDisplay(){
  if(s.alert) $$('.countdown').forEach(el=>el.textContent=Math.max(0,Math.ceil((s.alert.at+15000-Date.now())/1000)))
  if(s.call?.start){
    const sec=Math.max(0,Math.floor((Date.now()-s.call.start)/1000))
    $$('.duration').forEach(el=>el.textContent=[Math.floor(sec/60),sec%60].map(x=>String(x).padStart(2,'0')).join(':'))
  }
}
function sceneList(){
  const disabled=!!s.alert
  const list=[
    ['travel',s.outside?'House':'Footprints',s.outside?'散步回家':'出门散步',s.outside?'回到居家守护':'模拟约好 30 分钟后回家',disabled],
    ...(s.trip && !s.trip.late ? [['late','Clock3','超过回家时间','模拟约定到期，提醒家人联系',disabled]] : []),
    ['radar','Radar','卫浴疑似跌倒','15 秒内可取消，超时向家人求助',disabled||s.outside],
    ['pulse','HeartPulse','手环心率异常','模拟手环提示，联系妈妈核实',disabled||!s.band.online],
    ['watch','Watch','手环按键求助','由腕上设备发起求助',disabled||!s.band.online],
    ['band','WifiOff',s.band.online?'手环离线':'恢复手环连接',s.band.online?'停止上报体征和外出位置':'获取新的模拟读数',false],
    ['invite','CalendarPlus','一起吃晚饭','女儿发出邀请，妈妈决定是否接受',false]
  ]
  return `<div class="scenes">${list.map(([a,ic,t,d,off])=>btn(a,`<span class="tile">${icon(ic,23)}</span><span><b>${t}</b><small>${off?(disabled?'请先处理当前求助':a==='radar'?'回家后可演练':'手环恢复连接后可演练'):d}</small></span>${chevron}`,'scene-item','',off?'disabled':'')).join('')}</div>
    ${pair.role?'':btn('reset',icon('RotateCcw',18)+'重置演示','action secondary')}`
}
function form(role,note){
  const in30=new Date(Date.now()+30*minutes)
  return `<form id="${note?'message':'reminder'}" data-for="${role}">
   <label>${note?'想对妈妈说':'提醒内容'}<input required maxlength="${note?60:30}" name="text" autocomplete="off" placeholder="${note?'如，妈，下班我来接您。':'如，下午去社区合唱团'}"></label>
   ${note?'':`<label>日程类型<select name="kind">${Object.entries(kinds).map(([key,v])=>`<option value="${key}">${v[1]}</option>`).join('')}</select></label>
   <div class="date-pair"><label>日期<input type="date" name="date" required min="${M.day(Date.now())}" value="${M.day(in30)}"></label>
   <label>时间<input type="time" name="time" required value="${M.time(in30)}"></label></div>`}
   <p class="hint">${note?'留言会出现在妈妈的首页。':role==='child'?'妈妈接受后，才会收到到点提醒。':'女儿也能看到这条安排。'}演示请勿填写真实隐私信息。</p>
   <button class="action primary" type="submit">${note?'发送留言':role==='child'?'发送给妈妈':'添加日程'}</button>
  </form>`
}
function show(name,arg,role,refresh=false){
  detail={name,arg,role}
  const p=role==='parent'
  let title='',html=''
  switch(name){
    case 'scene':title='场景演示'; html=sceneList(); break
    case 'report':{
      if(!s.safeAt || s.checkIn?.phase==='asked'){modal.close();return}
      title='今天的平安消息'
      const line=s.checkIn?.phase==='seen'?'女儿在 '+M.time(s.checkIn.at)+' 回了「收到」。':
        waiting()?'还没有连上女儿的手机。连上后会自动同步。':s.checkIn?.phase==='safe'?'正在等女儿回应。':'可以再给女儿报个平安。'
      html=`<div class="summary"><b>${M.time(s.safeAt)} 已报平安</b><p>${line}</p></div>
        ${btn('safe','再报一次平安','action primary')}${btn('close','返回','action secondary')}`
      break
    }
    case 'trip':
      title='出门散步'
      html=`<p>可以告诉女儿您预计半小时后回家。到时如果还没报平安，安伴会提醒女儿联系您。</p>
        <p>外出位置分享${s.share.location?'已开启，可在「我的」关闭':'已关闭，女儿看不到地图'}。</p>
        ${btn('travel','约好半小时后回家','action primary')}
        ${btn('travel:alone','直接出门，不约时间','action secondary')}`
      break
    case 'eta':
      if(!s.outside){modal.close();return}
      title='散步约定'
      html=`<p>告诉女儿，您从现在起多久后回家。到时还没报平安，会提醒她联系您。</p>${[15,30,60].map(n=>btn('eta-set:'+n,n+' 分钟后','action secondary')).join('')}
      ${s.trip?btn('eta-set:0','取消这次约定','action quiet'):''}`
      break
    case 'reset':
      title='重新开始演示？'
      html=`<p>两端的日程、留言、求助记录和分享设置将恢复为初始样例。</p>${btn('confirm-reset','重置演示','action danger')}${btn('close','取消','action secondary')}`
      break
    case 'help':
      title='一起试试安伴'
      html=`<div class="guide"><b>01　妈妈呼叫女儿</b><p>在父母端点「打给女儿」，换到子女端接听。手机用顶部按钮切换两端。</p>
      <b>02　女儿发来日程</b><p>点「添加提醒」，妈妈可以接受、婉拒或完成。到点时请保持页面打开。</p>
      <b>03　模拟一次求助</b><p>用「场景演示」触发疑似跌倒，或直接点「紧急求助」。女儿先接手，联系妈妈后再确认安全。</p>
      <b>04　散步约定</b><p>父母端「我的」可选择出门散步，告诉女儿预计回家的时间。也可以在场景里模拟超时，试试延后约定和到家报平安。</p>
      <b>05　妈妈决定分享什么</b><p>父母端「我的」可以分别暂停画面、位置和健康数据。扫码配对时，子女手机只接收允许分享的演示内容。</p>
      <b>06　两台手机配对</b><p>点顶部「配对」，子女出示配对码，父母扫码同意。核对数字后由子女确认。双方都选择长期绑定，刷新、解锁回到页面或重开后就会自动尝试连接。请用原浏览器并保留站点数据。点「已连接」或「已绑定」可以解除绑定。</p>
      <b>07　锁屏接收提醒</b><p>点顶部铃铛查看安装方法。先在两台手机上安装安伴，从桌面打开并完成长期绑定，再分别开启本机通知，发送测试通知确认。系统可能延迟或拦截通知。</p>
      <b>07　问声平安</b><p>女儿点「问平安」，妈妈点「我很好」。女儿再点「回个收到」，妈妈就能看到回应时间。妈妈也可以主动报平安。报平安不会结束散步约定。</p>
      <p class="hint">${lan?'当前是局域网房间，关闭服务后数据清空。':pair.role?'配对时以父母手机的记录为准。':canSave?'同一浏览器内保存演示记录。可打开两个标签页分别操作。':'当前浏览器未允许保存，刷新即清空。'}设备、通话、地图和求助均为模拟，不能用于医疗或救援。朗读取决于浏览器的中文语音支持。</p></div>
      ${pair.role?btn('pair','管理配对','action primary'):btn('scene','选择场景','action primary')+btn('reset','重置演示','action secondary')}`
      break
    case 'resolve-check':
      if(s.alert?.id!==arg || s.alert.phase!=='taken'){modal.close();return}
      title='已确认妈妈安全？'
      html='<p>请先联系妈妈了解情况。确认后，两端会同时结束这次求助。</p>'+btn('confirm-safe:'+arg,'确认安全，结束求助','action primary')+btn('close','继续跟进','action secondary')
      break
    case 'task': {
      const r=s.reminders.find(r=>r.id===+arg)
      if(!r){modal.close();return}
      title='日程详情'
      const op=(action,text,css='primary')=>btn(`plan:${r.id}:${action}`,text,'action '+css)
      html=`<div class="summary"><b>${esc(r.title)}</b><p>${humanDate(r.date)}　${r.time}</p><p>${r.by==='child'?'女儿发来':'妈妈添加'} · ${r.ringing?'到时间了':stat[r.status]}</p></div>
      ${p&&r.status==='pending'?op('accept','接受提醒')+op('decline','这次不参加','secondary'):''}
      ${p&&r.status==='accepted'?op('done','我完成了')+op('later','推迟 10 分钟','secondary'):''}
      ${role===r.by?btn('remove:'+r.id,finished(r)?'删除记录':'取消日程','action quiet'):''}`
      break
    }
    case 'remove':
      title='从两端移除这条日程？'
      html=btn('plan:'+arg+':remove','确认移除','action danger')+btn('close','保留','action secondary')
      break
    case 'add': title='添加提醒'; html=form(role,false);break
    case 'write':title='给妈妈留言'; html=form('child',true);break
    case 'letter':
      title='女儿的留言'
      html=`<div class="summary">${avatar('child')}<p>${esc(s.note.text)}</p><small>${M.time(s.note.at)}</small></div>
        ${btn('read-note',icon('Volume2')+'朗读留言','action secondary')}
        ${s.note.reply?`<p>已回复 · ${esc(s.note.reply)}</p>`:btn('reply:0','好呀，等你回来','action primary')+btn('reply:1','知道啦，注意安全','action secondary')}`
      break
    case 'camera':
      title='客厅摄像头'
      html=s.share.camera?'<img class="preview" alt="客厅模拟画面" src="assets/room.webp"><p>妈妈已同意分享客厅。这里是静态示意图，不会连接或打开摄像头。</p>':'<p>妈妈已暂停画面分享，只有她可以在父母端「我的」重新开启。</p>'
      break
    case 'map':
      title='外出位置'
      html=!s.share.location?'<p>妈妈已暂停位置分享。</p>':!s.outside?'<p>妈妈在家，外出后可查看位置。</p>':!s.band.online?'<p>手环已离线，暂时无法获取位置。</p>':`<div class="map big-map"><span class="pin">${avatar()}</span><span class="map-text">榕荫公园 · 东门</span></div><p>家 → 榕荫路 → 公园东门</p><p>步行约 680 米 · ${M.time(s.band.updated)} 更新</p><p class="hint">仅为模拟路线，未请求设备定位权限。</p>`
      break
    case 'health': title='手环健康数据'; html=health(role);break
    case 'radar-info':title='卫生间雷达';html='<p>只模拟毫米波雷达的跌倒事件，不采集画面。妈妈可以主动取消误报，或选择向家人求助。</p>'+btn('scene','演练跌倒提醒','action primary');break
    case 'door-info':title='入户门磁';html='<p>门磁模拟开关门事件，结合妈妈主动切换的出行状态显示外出和回家。</p>'+btn('scene','选择出行场景','action primary');break
    default:return
  }
  const scroll=modal.scrollTop
  modal.className=(p?'senior ':'')+(name==='camera'?'viewer':'')
  modal.innerHTML=`<div class="dialog-head"><h2 id="modal-title">${title}</h2>${round('close','X','关闭')}</div>${html}`
  if(!modal.open) modal.showModal()
  modal.scrollTop=refresh?scroll:0
  if(!refresh) (modal.querySelector('input')||modal.querySelector('button')).focus({preventScroll:true})
}

function changeView(next){
  if(pair.role)return
  view=small.matches&&next==='both'?'parent':next
  const url=new URL(location.href)
  url.searchParams.set('view',view)
  try{history.replaceState(null,'',url)}catch{}
  render()
}
function topOf(role){
  const sc=$('.panel.'+role+' .screen')
  if(sc) sc.scrollTop=0
}
function stopSpeech(){
  if(speech){speech.onerror=null; speech=null;window.speechSynthesis?.cancel()}
}
function read(noteOnly){
  if(!window.speechSynthesis || !window.SpeechSynthesisUtterance) return toast('此浏览器暂不支持朗读')
  const today=upcoming().filter(r=>!finished(r)).map(r=>(r.date===s.today?'':humanDate(r.date))+r.time+'，'+r.title+(r.status==='pending'?'，等待您接受':'')).join('。')
  stopSpeech()
  const extra=s.checkIn?.phase==='asked'?'女儿在问候您，点我很好就能报平安。':
    s.checkIn?.phase==='seen'?'女儿已经回应您的平安消息。':''
  const utter=new SpeechSynthesisUtterance((noteOnly?'':'秀兰，您好！今天是'+dateLabel()+'。'+extra+(today?'日程提醒，'+today:'今天没有待办日程')+'。')+'女儿留言，'+s.note.text)
  utter.lang='zh-CN'
  utter.rate=.86
  utter.onerror=()=>toast('朗读不可用，请检查浏览器中文语音设置')
  utter.onend=()=>{speech=null}
  speech=utter
  speechSynthesis.speak(utter)
}
function navigate(role,tab){
  tabs[role]=tab
  render()
  topOf(role)
  if(tab==='feed' && unread()) send({type:'READ'})
}
document.addEventListener('click',e=>{
  const el=e.target.closest('button[data-do]')
  if(!el) return
  const [act,arg,op]=el.dataset.do.split(':')
  const role=el.closest('[data-role]')?.dataset.role || (modal.open && detail?.role) || (view==='child'?'child':'parent')
  const al=s.alert, c=s.call
  if(pair.role==='child' && act==='scene')return toast('配对期间，请在父母手机上选择场景')
  if(['scene','help','reset','camera','map','health','task','letter','write','add','remove','radar-info','door-info','resolve-check','trip','eta','report'].includes(act)){
    return show(act,arg,role)
  }
  if(act==='read-note') return read(true)
  if(modal.open) modal.close()
  const command=(type,data={},msg)=>send({type,...data},msg)
  switch(act){
    case 'mobile':stopSpeech();return mobile.open()
    case 'pair':stopSpeech();return pair.open(role==='child'?'child':view)
    case 'view':return changeView(arg)
    case 'tab':return navigate(role,arg)
    case 'return-alert':
      if(c) command('HANG',{id:c.id,by:role})
      return navigate(role,'home')
    case 'close':return
    case 'read':return read(false)
    case 'large':
      large=!large
      try{localStorage.setItem(typeKey,large?'1':'0')}catch{toast('浏览器无法保存字号，本页仍可使用')}
      render()
      return
    case 'confirm-reset':
      if(pair.role)return toast('请先断开配对再重置演示')
      tabs.parent=tabs.child='home'
      stopSpeech()
      topOf('parent');topOf('child')
      return command('RESET',{},'演示已重置')
    case 'safe':return command('SAFE',{},'已报平安，等女儿回应')
    case 'ask-safe':return command('ASK_SAFE',{id:s.checkIn?.id??0,date:s.today},'已问候妈妈')
    case 'cancel-ask':return command('CANCEL_ASK',{id:s.checkIn?.id},'已撤回问候')
    case 'ack-safe':return command('ACK_SAFE',{id:s.checkIn?.id},'已告诉妈妈，您收到了')
    case 'call':return command('CALL',{by:role})
    case 'answer':return command('ANSWER',{id:c?.id,by:role})
    case 'hang':return command('HANG',{id:c?.id,by:role})
    case 'share':return command('SHARE',{key:arg,value:!s.share[arg]},M.fields[arg]+(s.share[arg]?'已暂停':'已开启'))
    case 'travel':
      if(s.alert) return toast('请先处理求助')
      if(!s.outside || !el.closest('.panel')){
        tabs.parent=tabs.child='home'
        topOf('parent');topOf('child')
      }
      return command('TRAVEL',{out:!s.outside,agree:arg!=='alone'},s.outside?'已回家':'开始模拟散步')
    case 'eta-set':return command('ETA',{minutes:+arg},+arg?'已更新回家时间':'约定已取消')
    case 'late':return command('LATE')
    case 'band':return command('BAND',{online:!s.band.online})
    case 'pulse':case 'watch':case 'sos':case 'radar':
      return command('ALERT',{kind:act})
    case 'take':return command('TAKE',{id:al?.id})
    case 'escalate':return command('ESCALATE',{id:al?.id})
    case 'resolve':
      if(role==='child') return show('resolve-check',al?.id,role)
      return command('RESOLVE',{by:role,id:al?.id})
    case 'confirm-safe':return command('RESOLVE',{by:role,id:+arg})
    case 'reply':return command('REPLY',{id:s.note.id,text:['好呀，等你回来','知道啦，注意安全'][+arg]},'已回复女儿')
    case 'plan':return command('PLAN',{id:+arg,op},({done:'已完成',accept:'已接受提醒',later:'已推迟 10 分钟',remove:'已移除',decline:'已婉拒'})[op])
    case 'invite': {
      const d=new Date()
      if(d.getHours()>=18) d.setDate(d.getDate()+1)
      return command('ADD',{by:'child',date:M.day(d),time:'18:30',text:'和女儿一起吃晚饭',kind:'family'},'邀请已发送，请在父母端回应')
    }
  }
})
modal.addEventListener('submit',async e=>{
  e.preventDefault()
  const form=e.target, values=Object.fromEntries(new FormData(form))
  const note=form.id==='message'
  const field=form.elements.text
  const fail=(f,msg)=>{f.setCustomValidity(msg); f.reportValidity();f.oninput=()=>f.setCustomValidity('')}
  if(!values.text.trim()) return fail(field,'请填写内容')
  if(!note && s.reminders.length>=80) return fail(field,'演示最多保存 80 条日程，请先移除旧记录')
  if(!note && M.when(values)<Date.now()-59999) return fail(form.elements.time,'请选当前或以后的时间')
  const submit=form.querySelector('[type=submit]')
  submit.disabled=true
  const ok=await send({type:note?'NOTE':'ADD',by:form.dataset.for,...values},note?'已送到妈妈首页':form.dataset.for==='child'?'已发送，等待妈妈接受':'提醒已添加')
  submit.disabled=false
  if(ok!==false) modal.close()
})
modal.addEventListener('click',e=>{
  if(e.target===modal){
    const r=modal.getBoundingClientRect()
    if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom) modal.close()
  }
})
modal.addEventListener('close',()=>{if(!modal.open){detail=null; stopSpeech()}})
small.addEventListener('change',()=>{
  if(pair.role)return render()
  if(small.matches && view==='both') view='parent'
  if(!small.matches && !getView()) view='both'
  render()
})
mobile=window.AnbanMobile.create({icon,getState:()=>s,onOpen(kind){
  if(kind==='test')return mobile.open()
  mobile.close()
  if(modal.open)modal.close()
  if($('#pairing').open)pair.dismiss()
  const role=pair.role || (view==='child'?'child':'parent')
  pendingPlan=kind==='reminder' && role==='child' && waiting()
  if(s.alert || kind!=='reminder')navigate(role,'home')
  else navigate(role,'plan')
  if(waiting() && role==='child')toast('等待父母端同步，如遇紧急情况请直接电话确认')
}})
pair.init({
  icon,get:()=>s, state:update,
  apply:(action,current)=>send(action,null,current),
  waiting(role){
    if(!localBeforePair)localBeforePair=s
    if(role==='child'){
      if(modal.open)modal.close()
      stopSpeech()
      s=localBeforePair
    }
    view=role
    render()
    mobile.sync()
  },
  start(role,shared,restoring){
    if(modal.open)modal.close()
    stopSpeech()
    if(!localBeforePair)localBeforePair=s
    tabs.parent=tabs.child='home'
    view=role
    if(role==='child')s=shared
    else pair.publish(s)
    if(pendingPlan && !s.alert && role==='child')tabs.child='plan'
    pendingPlan=false
    mobile.sync()
    render()
    topOf(role)
    toast((restoring?'已自动重连':pair.bound?'已长期绑定':'仅本次配对')+'，正在与'+roles[role==='parent'?'child':'parent']+'同步')
  },
  end(role){
    if(modal.open)modal.close()
    stopSpeech()
    if(role==='child')s=saved()||localBeforePair||M.create()
    localBeforePair=null
    pendingPlan=false
    mobile.sync()
    tabs.parent=tabs.child='home'
    changeView(role)
    topOf(role)
    toast('已断开，回到本机演示')
  }
})
if(lan){
  lan.connect({onState:update,onStatus:value=>{status=value;render()}})
} else {
  save()
  window.addEventListener('storage',e=>{
    if(e.key===typeKey){large=e.newValue==='1';render()}
    if(pair.role!=='child'&&e.key===storageKey){const data=saved(); if(data)update(data)}
  })
  send({type:'TICK'})
  setInterval(()=>send({type:'TICK'}),1000)
  document.addEventListener('visibilitychange',()=>{if(!document.hidden) send({type:'TICK'})})
}
render()
mobile.start()
setInterval(tickDisplay,500)
})()
