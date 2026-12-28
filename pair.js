// Each invitation belongs to one open page. No personal state is encoded in a QR.
;(() => {
  'use strict'
  const qr=window.AnbanQR
  const dialog=document.querySelector('#pairing')
  const find=selector=>dialog.querySelector(selector)
  const button=(key,label,cls='action secondary')=>`<button type="button" class="${cls}" data-pair="${key}">${label}</button>`
  const primary=(key,label)=>button(key,label,'action primary')
  const hint=text=>`<p class="pair-hint">${text}</p>`
  const destination='https://khalilzheng.cn/anban-care/'
  const privacy='只与信任的家人配对。将同步父母端的演示记录，请勿填写真实隐私信息。'
  const network='快捷配对使用 PeerJS 和 Cloudflare STUN 协助建立连接，会交换临时标识和网络地址。家庭记录通过两台设备之间的直连通道同步。'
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
    timer=setTimeout(()=>end(reason),ms)
  }
  function dispose(){
    const previous=active?role:null
    run++
    clearTimers()
    stopVideo()
    active=false
    link?.close()
    io?.close()
    io=link=null
    pending=value=match=''
    if(previous)cfg.end(previous)
  }
  function end(reason){
    if(io && active) io.send({type:'bye'})
    dispose()
    show('ended','配对已结束',`<p id="pair-reason"></p>${primary('again','重新配对')}${button('close','返回本机演示')}`)
    find('#pair-reason').textContent=reason
  }
  function dismiss(){
    if(!active) dispose()
    stopVideo()
    dialog.close()
    dialog.replaceChildren()
  }
  function choose(){
    dispose()
    const invite=button('quick',`<span>${cfg.icon('QrCode',27)}</span><span><b>我是子女，出示配对码</b><small>让父母用另一台手机扫码</small></span>${cfg.icon('ChevronRight',19)}`,'pair-option')
    const scan=button('join',`<span>${cfg.icon('ScanLine',27)}</span><span><b>我是父母，扫一扫</b><small>也可选相册截图或粘贴邀请</small></span>${cfg.icon('ChevronRight',19)}`,'pair-option')
    show('choose','扫码配对',`<p class="pair-intro">两台手机分别选择身份，配对后请保持页面打开。</p>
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
    }else if(active){
      const other=role==='parent'?'子女端':'父母端'
      show('live','两台手机已配对',`<div class="pair-ok">${cfg.icon('Link2',28)}正在与${other}同步</div>
        <p>${role==='parent'?'可在「我的」调整位置、客厅画面和健康数据分享。':'当前显示父母手机的演示记录。断开后将恢复本机原有记录。'}</p>
        ${hint('两台设备都需保持页面打开。刷新、锁屏或网络中断后可能需要重新扫码。')}
        ${primary('close','继续使用')}${button('leave','断开配对','action quiet')}`)
    }else choose()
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
        ${primary('agree',local?'同意，生成回传码':'同意配对')}${button('close','取消')}`)
    }catch(e){error(e.message)}
  }
  function wait(title,ms=22000){
    arm(ms,'未能连通，请检查网络。也可以换到同一 Wi-Fi，选择互扫。')
    show('waiting',title,`<div class="pair-wait">${cfg.icon('Link2',36)}<p>请保持两个页面打开</p></div>${button('again','返回选择身份')}`)
  }
  function start(nextRole,nextMode,code){
    dispose()
    mode=nextMode
    role=nextRole
    const ticket=run
    const safe=fn=>(...args)=>{if(run===ticket) return fn(...args)}
    const callbacks={
      onOpen:safe(connected), onMessage:safe(message), onClose:safe(end)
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
      if(transmit({type:'verify',match})) verify()
    }
  }
  function verify(){
    arm(90000,'未及时确认两端的数字，请重新配对。')
    show('verify','核对两台手机',`<p class="pair-intro">请确认两台手机上的数字相同</p>
      <strong id="pair-number">${match}</strong>
      ${role==='child'?primary('approve','数字一致，确认配对'):'<p class="pair-intro">等待子女在另一台手机上确认</p>'}
      ${button('close','数字不同，取消配对','action quiet')}`)
  }
  function message(msg){
    if(!msg||typeof msg!=='object')return end('配对内容异常。')
    if(msg.type==='bye')return end('对方已断开配对。两台手机已恢复各自的演示。')
    if(link) return link.handle(msg)
    if(role==='child' && step==='waiting' && msg.type==='verify' && typeof msg.match==='string' && /^\d{4}$/.test(msg.match)){
      match=msg.match
      return verify()
    }
    if(role==='parent' && step==='verify' && msg.type==='approved' && msg.match===match) return sync()
    end('配对信息不一致，请重新扫码。')
  }
  function sync(){
    wait('正在同步家庭记录',12000)
    link=AnbanLink.create(role,io,{
      apply:cfg.apply, state:cfg.state,error:end,
      start:s=>{
        clearTimers()
        active=true
        dialog.close()
        dialog.replaceChildren()
        step='live'
        cfg.start(role,s)
      }
    })
    if(role==='parent')link.publish(cfg.get())
    else transmit({type:'approved',match})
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
      case 'leave':end('已恢复各自手机的本机演示。');return dismiss()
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
      case 'agree':return start('parent',pending.startsWith('ANB2.')?'quick':'local',pending)
      case 'approve':return sync()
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
    if(active || io || window.AnbanLan) return
    receive()
    identify(code)
  }
  function init(callbacks){
    cfg=callbacks
    invite()
    window.addEventListener('hashchange',invite)
    window.addEventListener('pagehide',()=>{
      if(active) io?.send({type:'bye'})
      dispose()
      dialog.close()
    })
  }
  window.AnbanPair={
    init,open,dismiss,get role(){return active?role:null},
    publish:s=>{if(role==='parent')link?.publish(s)},
    submit:a=>active && role==='child'?link.submit(a):Promise.resolve(false)
  }
})()
