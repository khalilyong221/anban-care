// Each invitation belongs to one open page. No personal state is encoded in a QR.
;(() => {
  'use strict'
  const qr=window.AnbanQR, B=window.AnbanBinding
  const dialog=document.querySelector('#pairing')
  const find=selector=>dialog.querySelector(selector)
  const button=(key,label,cls='action secondary')=>`<button type="button" class="${cls}" data-pair="${key}">${label}</button>`
  const primary=(key,label)=>button(key,label,'action primary')
  const hint=text=>`<p class="pair-hint">${text}</p>`
  const destination='https://khalilzheng.cn/anban-care/'
  const privacy='只与信任的家人配对。将同步父母端的演示记录，请勿填写真实隐私信息。'
  const network='快捷配对和自动重连使用 PeerJS 与 Cloudflare STUN，会交换随机标识和网络地址。演示记录通过两台手机直连同步。'
  const ownerKey=B.key+'.owner', tab=B.random()
  let binding=null,candidate=null,remember=false,parked=false,offline=navigator.onLine===false
  let retryTimer,attempt=0,standby=false
  let cfg,io,link,mode,step,role,active=false,run=0,media=0,timer,countdown,expires=0
  let value='',pending='',initialView,match
  const clearTimers=()=>{clearTimeout(timer);clearInterval(countdown)}
  function stopVideo(){
    media++
    qr.stop()
    const video=find('video')
    if(video) video.hidden=true
  }
  function show(state,title,body){
    step=state
    stopVideo()
    dialog.dataset.step=step
    dialog.innerHTML=`<div class="dialog-head"><h2 id="pair-title">${title}</h2>
    <button type="button" class="round" aria-label="关闭配对窗口" data-pair="close">${cfg.icon('X')}</button></div>
    ${body}<p class="pair-error" role="alert"></p>`
    if(!dialog.open) dialog.showModal()
    dialog.scrollTop=0
    find('[data-pair=close]').focus({preventScroll:true})
  }
  function error(msg){
    const el=find('.pair-error')
    if(el){el.textContent=msg;if(msg) el.scrollIntoView({block:'nearest'})}
  }
  function arm(ms,reason){
    clearTimers()
    expires=Date.now()+ms
    timer=setTimeout(()=>lost(reason),ms)
  }
  function dispose(){
    const previous=active?role:null
    run++
    clearTimeout(retryTimer)
    clearTimers()
    stopVideo()
    active=false
    link?.close()
    io?.close()
    io=link=null
    if(candidate)B.remove(candidate)
    candidate=null
    pending=value=match=''
    if(previous && !binding)cfg.end(previous)
  }
  function end(reason){
    if(io && active) io.send({type:'bye'})
    dispose()
    show('ended','配对已结束',`<p id="pair-reason"></p>${primary('again','重新配对')}${button('close','返回本机演示')}`)
    find('#pair-reason').textContent=reason
  }
  function dismiss(){
    if(!active && !binding) dispose()
    stopVideo()
    dialog.close()
    dialog.replaceChildren()
  }
  function choose(){
    dispose()
    const invite=button('quick',`<span>${cfg.icon('QrCode',27)}</span><span><b>我是子女，出示配对码</b><small>让父母用另一台手机扫码</small></span>${cfg.icon('ChevronRight',19)}`,'pair-option')
    const scan=button('join',`<span>${cfg.icon('ScanLine',27)}</span><span><b>我是父母，扫一扫</b><small>也可选相册截图或粘贴邀请</small></span>${cfg.icon('ChevronRight',19)}`,'pair-option')
    show('choose','扫码配对',`<p class="pair-intro">首次扫码确认，以后用原浏览器打开就能自动重连。也可只配对一次。</p>
      <div class="pair-options">${initialView==='parent'?scan+invite:invite+scan}</div>
      ${hint(network)}
      ${button('local','同一 Wi-Fi 互扫 · 无需外部配对服务','pair-plain')}
      ${hint(privacy)}`)
  }
  function open(view){
    initialView=view
    if(window.AnbanLan){
      const target=view==='parent'?'child':'parent'
      const url=new URL(location.href)
      url.searchParams.set('view',target)
      value=url.href
      show('room','分享局域网房间',`<p>用另一台手机的系统相机扫码，进入${target==='child'?'子女':'父母'}端。</p>${canvas()}
        ${hint(['localhost','127.0.0.1'].includes(url.hostname)?'此地址仅本机可用。请先打开服务打印的 Wi-Fi 地址。':'同一可信局域网内，持码者可以读写整个演示房间，直到服务停止。')}`)
      draw()
    }else if(binding){
      manage()
    }else if(active){
      const other=role==='parent'?'子女端':'父母端'
      show('live','两台手机已配对',`<div class="pair-ok">${cfg.icon('Link2',28)}正在与${other}同步</div>
        <p>${role==='parent'?'可在「我的」调整位置、客厅画面和健康数据分享。':'当前显示父母手机的演示记录。断开后将恢复本机原有记录。'}</p>
        ${hint('仅本次配对。刷新或关闭页面后，需要重新扫码。')}
        ${primary('close','继续使用')}${button('leave','断开配对','action quiet')}`)
    }else choose()
  }
  function rememberOption(enabled,local){
    if(!enabled || !B.available())return hint('仅本次配对，不保存绑定。关闭页面或断开后需要重新扫码。')
    return `<label class="remember"><input id="pair-remember" type="checkbox" ${local?'':'checked'}>
      <span><b>长期绑定这两台手机</b><small>${local?'勾选后，自动重连会使用 PeerJS 和 Cloudflare STUN。两端都勾选才会保存。':'下次在原浏览器打开自动重连。公共设备请取消勾选，仅配对本次。'}</small></span></label>`
  }
  function manage(){
    const other=role==='parent'?'子女端':'父母端'
    const status=active?'正在与'+other+'同步':standby?'安伴已在另一个页面打开':offline?'网络已断开，联网后自动重连':'等待'+other+'上线'
    show(active?'live':'offline','家庭绑定',`<div class="pair-ok ${active?'':'idle'}">${cfg.icon(active?'Link2':'WifiOff',26)}${status}</div>
      <p class="pair-intro">本机是${role==='parent'?'父母端':'子女端'}。两台手机都用原浏览器打开安伴，就会自动连接，无需再扫码。</p>
      ${hint('锁屏或切到后台时同步可能暂停，回到页面后自动恢复。请保留浏览器里的站点数据。')}
      ${hint(role==='parent'?'您可以在「我的」随时调整分享范围。':'只在连上时显示父母端最新分享的内容。')}
      ${active?primary('close','继续使用'):primary('retry',standby?'在此页连接':'立即重连')}
      ${button('leave','解除绑定','action quiet')}`)
  }
  function confirmForget(){
    show('forget','解除家庭绑定？',`<p class="pair-intro">解除后将停止自动连接。下次绑定需要重新扫码，两台手机原有的演示记录都会保留。</p>
      ${hint(active?'会同时通知对方解除绑定。':'对方未连接，请在另一台手机上也解除绑定。')}
      ${primary('close','保留绑定') }${button('forget','确认解除绑定','action quiet')}`)
  }
  function canvas(){
    return `<canvas id="pair-qr" aria-label="安伴配对二维码"></canvas>
      <div class="pair-under"><span id="pair-time"></span>${button('copy','复制配对内容','pair-plain')}</div>`
  }
  function draw(){
    try{qr.draw(find('canvas'),value)}catch(e){error(e.message);find('canvas').hidden=true}
    if(step==='room') return
    const label=find('#pair-time')
    const update=()=>{
      const sec=Math.max(0,Math.ceil((expires-Date.now())/1000))
      label.textContent=`${Math.floor(sec/60)}:${String(sec%60).padStart(2,'0')} 后失效`
    }
    update()
    clearInterval(countdown)
    countdown=setInterval(update,1000)
  }
  function present(code,reply=false,ttl=300000){
    const url=new URL(location.protocol==='https:'?location.origin+location.pathname:destination)
    url.searchParams.set('view','parent')
    url.hash='pair='+code
    value=reply?code:url.href
    arm(ttl,'二维码已过期，请重新出示配对码。')
    const local=mode==='local'
    show(reply?'reply':'offer',reply?'请让子女扫回传码':'请父母扫码',
      `<p class="pair-intro">${reply?'请保持此页打开。子女手机点「扫描回传码」，再对准下方二维码。':local?'两台手机连同一 Wi-Fi。父母扫码后，请再用本机扫回传码。':'用父母手机的系统相机扫码，或在安伴里点「配对」再选「我是父母」。'}</p>
      ${canvas()}
      ${local&&!reply?primary('return','扫描回传码'):''}
      ${hint('只给家人扫码，请勿公开。关闭窗口后此码失效。')}
      ${!reply?button(local?'local':'quick','重新生成','pair-plain'):''}`)
    draw()
  }
  function receive(reply=false){
    pending=''
    show(reply?'scan-reply':'scan',reply?'扫描父母端回传码':'扫描子女端配对码',
      `<p class="pair-intro">${reply?'请对准父母手机上的回传码。':'请让子女手机打开「配对」，出示二维码。'}</p>
      <video id="pair-camera" muted playsinline hidden></video>
      ${primary('camera',cfg.icon('ScanLine',23)+'打开相机扫码')}
      <input type="file" accept="image/*" id="pair-photo" hidden>
      ${button('photo',cfg.icon('Image',21)+'从相册选择二维码')}
      <details class="pair-paste"><summary>粘贴配对内容</summary>
      <textarea rows="3" autocomplete="off" maxlength="4096" spellcheck="false" placeholder="粘贴对方复制的完整邀请或回传码" aria-label="配对内容"></textarea>
      ${button('paste','识别配对内容')}</details>
      ${hint('相机仅用于扫码，图像在本机识别。')}
      ${button(reply?'reshow':'again',reply?'返回二维码':'返回选择身份','pair-plain')}`)
  }
  function parse(input,reply){
    if(typeof input!=='string'||input.length>4096) throw Error('请使用完整的安伴配对码。')
    let code=input.trim()
    if(code.startsWith('https://')){
      let url
      try{url=new URL(code)}catch{throw Error('配对链接无效。')}
      const dest=new URL(destination)
      if(url.username||url.password||!url.hash.startsWith('#pair=')||
        !(url.origin===dest.origin && url.pathname===dest.pathname ||
          url.origin===location.origin && url.pathname===location.pathname)) throw Error('请扫描安伴的配对码。')
      code=url.hash.slice(6)
    }
    if(reply){
      if(!/^ANB1G\.[\w.~-]{30,2048}$/.test(code))throw Error('这里需要父母手机上显示的回传码。')
    }else if(!window.AnbanQuick.format.test(code)&&!/^ANB1H\.[\w.~-]{30,2048}$/.test(code))throw Error('请使用子女端新生成的安伴邀请。')
    return code
  }
  function identify(input){
    const reply=step==='scan-reply'
    stopVideo()
    const trigger=find('[data-pair=camera]')
    if(trigger)trigger.textContent='重新扫码'
    try{
      const code=parse(input,reply)
      if(reply){
        if(code.split('.')[1]!==value.split('#pair=')[1]?.split('.')[1]) throw Error('这不是本次邀请的回传码，请重新扫描。')
        return accept(code)
      }
      pending=code
      const local=code.startsWith('ANB1H.')
      const shared=Object.entries(AnbanModel.fields).filter(([key])=>cfg.get().share[key]).map(([,label])=>label)
      show('consent','与子女手机配对？',
        `<div class="pair-ok">${cfg.icon('HeartHandshake',27)}这台手机将作为父母端</div>
        <p>同意后，子女可以看到日程和家庭动态。${shared.length?'还将分享'+shared.join('、')+'。':'暂不分享客厅画面、位置和健康数据。'}您可以在「我的」里调整分享。</p>
        ${hint(local?'请连同一 Wi-Fi。下一步，让子女扫描您手机上的回传码。':network)}
        ${rememberOption(true,local)}
        ${primary('agree',local?'同意，生成回传码':'同意配对')}${button('close','取消')}`)
    }catch(e){error(e.message)}
  }
  function wait(title,ms=22000){
    arm(ms,'未能连通，请检查网络。也可以换到同一 Wi-Fi，选择互扫。')
    show('waiting',title,`<div class="pair-wait">${cfg.icon('Link2',36)}<p>请保持两个页面打开</p></div>${button('again','返回选择身份')}`)
  }
  function start(nextRole,nextMode,code,keep=false){
    if(binding)return manage()
    dispose()
    remember=keep
    mode=nextMode
    role=nextRole
    const ticket=run
    const safe=fn=>(...args)=>{if(run===ticket) return fn(...args)}
    const callbacks={
      onOpen:safe(connected), onMessage:safe(message), onClose:safe(lost)
    }
    wait(role==='child'?'正在生成配对码':'正在连接子女手机')
    if(mode==='quick'){
      io=AnbanQuick.create(callbacks)
      io.start(code,safe(present))
      return
    }
    io=AnbanDirect.create(callbacks)
    const result=code?io.answer(code):io.offer()
    result.then(safe(text=>present(text,!!code))).catch(safe(e=>end(e.message)))
  }
  async function accept(code){
    const ticket=run
    wait('正在建立直连')
    try{await io.accept(code)}catch(e){if(ticket===run)end(e.message)}
  }
  function transmit(content){
    if(!io?.send(content)){end('无法发送配对确认，请重新配对。');return false}
    return true
  }
  function connected(){
    wait('正在核对连接')
    if(role==='parent'){
      match=String(1000+crypto.getRandomValues(new Uint32Array(1))[0]%9000)
      if(transmit({type:'verify',match,remember})) verify()
    }
  }
  function verify(){
    arm(90000,'未及时确认两端的数字，请重新配对。')
    show('verify','核对两台手机',`<p class="pair-intro">请确认两台手机上的数字相同</p>
      <strong id="pair-number">${match}</strong>
      ${role==='child'?rememberOption(remember,mode==='local'):hint(remember?'两端都同意后保存绑定，以后可在顶部管理连接。':'仅本次配对，断开后不保留绑定。')}
      ${role==='child'?primary('approve','数字一致，确认配对'):'<p class="pair-intro">等待子女在另一台手机上确认</p>'}
      ${button('close','数字不同，取消配对','action quiet')}`)
  }
  function message(msg){
    if(!msg||typeof msg!=='object')return lost('配对内容异常。')
    if(binding && msg.type==='forget' && link)return forget(true)
    if(msg.type==='bye' || msg.type==='sleep')return lost('对方已断开配对。两台手机已恢复各自的演示。')
    if(link) return link.handle(msg)
    if(role==='child' && step==='waiting' && msg.type==='verify' && typeof msg.match==='string' && /^\d{4}$/.test(msg.match)){
      match=msg.match
      remember=msg.remember===true
      return verify()
    }
    if(role==='parent' && step==='verify' && msg.type==='approved' && msg.match===match){
      if(remember && msg.binding){
        const record={role,id:msg.binding.id,secret:msg.binding.secret}
        if(B.save(record))candidate=record
      }
      if(transmit({type:'registered',saved:!!candidate}))sync()
      return
    }
    if(role==='child' && step==='waiting' && msg.type==='registered' && typeof msg.saved==='boolean'){
      if(msg.saved && !candidate)return end('绑定信息不一致。')
      if(!msg.saved && candidate){B.remove(candidate);candidate=null}
      return sync()
    }
    lost('配对信息不一致，请重新扫码。')
  }
  function approve(){
    if(step!=='verify' || role!=='child')return
    // Generate a new, independent credential only after the human check. The
    // invitation is never reused as a saved key, nor sent back to the broker.
    if(remember && find('#pair-remember')?.checked){
      const record=B.fresh(role)
      if(B.save(record))candidate=record
    }
    wait('正在确认绑定',12000)
    transmit({type:'approved',match,binding:candidate && {id:candidate.id,secret:candidate.secret}})
  }
  function sync(){
    const restoring=!!binding
    // Both devices accepted persistence. Do not roll back a confirmed binding
    // if the first snapshot or its acknowledgement is lost.
    if(candidate){
      binding=candidate
      candidate=null
      claim()
      dismiss()
      waiting()
    }
    if(binding)arm(12000,'同步超时')
    else wait('正在同步家庭记录',12000)
    link=AnbanLink.create(role,io,{
      apply:cfg.apply, state:cfg.state,error:lost,
      start:s=>{
        clearTimers()
        attempt=0
        active=true
        if(!binding) dismiss()
        else if(dialog.open && step!=='forget')manage()
        cfg.start(role,s,restoring)
      }
    })
    if(role==='parent')link.publish(cfg.get())
  }
  function scan(){
    const video=find('video')
    const b=find('[data-pair=camera]')
    if(!video.hidden){stopVideo();b.textContent='重新扫码';return}
    error('')
    video.hidden=false
    b.textContent='停止扫码'
    qr.start(video,{onCode:identify,onError:msg=>{stopVideo();b.textContent='重新扫码';error(msg)}})
  }
  dialog.addEventListener('change',async e=>{
    if(e.target.id!=='pair-photo')return
    const file=e.target.files?.[0]
    e.target.value=''
    if(!file)return
    stopVideo()
    const ticket=media
    try{
      const code=await qr.fromFile(file)
      if(ticket===media)identify(code)
    }catch(err){if(ticket===media)error(err.message)}
  })
  dialog.addEventListener('click',async e=>{
    const b=e.target.closest('[data-pair]')
    if(!b)return
    switch(b.dataset.pair){
      case 'again':return choose()
      case 'close':return dismiss()
      case 'leave':if(binding)return confirmForget()
        end('已恢复各自手机的本机演示。');return dismiss()
      case 'forget':return forget(false)
      case 'retry':dismiss();return wake(true)
      case 'quick':return start('child','quick')
      case 'local':return start('child','local')
      case 'join':return receive()
      case 'camera':return scan()
      case 'return':return receive(true)
      case 'reshow':{
        present(value.split('#pair=')[1],false,Math.max(0,expires-Date.now()))
        return
      }
      case 'photo':
        stopVideo()
        find('[data-pair=camera]').textContent='打开相机扫码'
        return find('input').click()
      case 'paste':return identify(find('textarea').value)
      case 'agree':return start('parent',AnbanQuick.format.test(pending)?'quick':'local',pending,!!find('#pair-remember')?.checked)
      case 'approve':return approve()
      case 'copy':
        try{await navigator.clipboard.writeText(value);b.textContent='已复制'}
        catch{
          let box=find('.pair-code')
          if(!box){box=document.createElement('textarea');box.readOnly=true;box.className='pair-code';b.parentNode.after(box)}
          box.value=value;box.focus();box.select()
          error('请手动复制已选中的内容。')
        }
    }
  })
  dialog.addEventListener('cancel',e=>{e.preventDefault();dismiss()})
  function invite(){
    if(!location.hash.startsWith('#pair='))return
    const code=location.hash.slice(6)
    try{history.replaceState(history.state,'',location.pathname+location.search)}catch{}
    if(binding || active || io || window.AnbanLan) return
    receive()
    identify(code)
  }
  // Only the foreground tab that last claimed this browser profile may dial.
  // A dead tab never holds a lock that would prevent a new page from recovering.
  function claim(){
    try{localStorage.setItem(ownerKey,tab)}catch{}
    standby=false
  }
  function owner(){
    try{return localStorage.getItem(ownerKey)===tab}catch{return false}
  }
  function waiting(){
    cfg.waiting(role)
    if(dialog.open && step!=='forget')manage()
  }
  function pause(){
    if(!binding)return
    if(active)io?.send({type:'sleep'})
    dispose()
    waiting()
  }
  function lost(reason){
    if(!binding)return end(reason)
    const wasLive=active
    dispose()
    if(wasLive)waiting()
    if(parked || offline || standby || document.hidden)return
    const delay=Math.min(15000,600*2**Math.min(attempt++,5))+Math.random()*400
    retryTimer=setTimeout(reconnect,delay)
  }
  function reconnect(){
    if(!binding || io || parked || offline || standby || document.hidden)return
    if(!owner() || !B.same(binding,B.read()))return reconcile(false)
    clearTimeout(retryTimer)
    const ticket=run
    const safe=fn=>(...args)=>{if(run===ticket && binding)return fn(...args)}
    io=AnbanQuick.create({onOpen:safe(sync),onMessage:safe(message),onClose:safe(lost)})
    // Renew an idle listener eventually even if a suspended socket never emitted close.
    arm(120000,'等待对方上线')
    io.resume(binding)
  }
  function clearBinding(){
    dispose()
    const previous=role
    binding=null
    standby=false
    dialog.close()
    cfg.end(previous)
  }
  function forget(remote){
    if(!binding)return
    if(!B.remove(binding) && B.same(binding,B.read())){
      if(remote)pause()
      show('blocked','未能清除绑定',`<p>请在浏览器设置里清除本站数据，然后重新打开。</p>`)
      return
    }
    if(!remote && active)io?.send({type:'forget'})
    clearBinding()
    if(remote)show('ended','已解除绑定',`<p>家人已解除绑定。这台手机已停止自动连接。</p>${primary('close','返回本机演示')}`)
  }
  function reconcile(takeOver){
    if(window.AnbanLan || parked || candidate)return
    const saved=B.read()
    if(binding && !B.same(binding,saved))clearBinding()
    if(!saved)return
    const first=!binding
    const previous=standby
    if(first){
      dispose()
      dialog.close()
      binding=saved
      role=binding.role
    }
    if(takeOver && !document.hidden)claim()
    else standby=!owner()
    if(standby && io)return pause()
    if(first || previous!==standby)waiting()
    if(!standby && !io)reconnect()
  }
  function wake(force=false){
    if(parked || document.hidden || window.AnbanLan)return
    const wasOffline=offline
    offline=navigator.onLine===false
    if(force && binding && !active)dispose()
    attempt=0
    reconcile(true)
    if(binding && wasOffline!==offline){
      if(offline)return pause()
      if(!active)waiting()
    }
    if(active && binding)link?.check()
  }
  function init(callbacks){
    cfg=callbacks
    reconcile(true)
    invite()
    window.addEventListener('hashchange',invite)
    window.addEventListener('storage',e=>{
      if(e.key===null || e.key===B.key || e.key===ownerKey)reconcile(false)
    })
    window.addEventListener('offline',()=>{offline=true;pause()})
    window.addEventListener('online',()=>wake(true))
    window.addEventListener('focus',()=>wake())
    document.addEventListener('visibilitychange',()=>{
      if(!document.hidden)wake(true)
    })
    window.addEventListener('pageshow',e=>{
      if(parked || e.persisted){
        parked=false
        wake(true)
      }
    })
    window.addEventListener('pagehide',()=>{
      parked=true
      dialog.close()
      if(binding)return pause()
      if(active) io?.send({type:'bye'})
      dispose()
    })
  }
  window.AnbanPair={
    init,open,dismiss,get role(){return active || binding?role:null},
    get bound(){return !!binding},get connected(){return active},
    get status(){return standby?'其他页面使用中':offline?'网络已断开':'自动重连中'},
    publish:s=>{if(role==='parent')link?.publish(s)},
    submit:a=>active && role==='child'?link.submit(a):Promise.resolve(false)
  }
})()
