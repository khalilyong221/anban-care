// Installation and notification permissions belong to this phone, never to its peer.
;(() => {
  'use strict'
  const site='https://khalilzheng.cn/anban-care/'
  const relay='https://anban-care-push.khalilzheng.chatgpt.site'
  const categories={sos:'紧急求助',alarm:'异常报警',reminder:'日程提醒',late:'晚归提醒'}
  let prompt, installed=matchMedia('(display-mode: standalone)').matches || navigator.standalone
  const iphone=/iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform==='MacIntel' && navigator.maxTouchPoints>1)
  const secure=isSecureContext && /^https?:$/.test(location.protocol) && !window.AnbanLan
  const supported=()=>secure && !!(navigator.serviceWorker && window.PushManager && window.Notification && crypto.subtle)
  window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();prompt=e;installationChanged()})
  window.addEventListener('appinstalled',()=>{installed=true;prompt=null;installationChanged()})
  let installationChanged=()=>{}
  function create({icon,getState,onOpen}){
    const panel=document.getElementById('mobile')
    const find=selector=>panel.querySelector(selector)
    const button=(id,label,style='primary')=>`<button class="action ${style}" data-mobile="${id}">${label}</button>`
    let service,client,notice='',dirty=false
    async function registration(){
      if(!service){
        let timer
        const ready=navigator.serviceWorker.register('./sw.js',{scope:'./',updateViaCache:'none'})
          .then(()=>navigator.serviceWorker.ready)
          .then(reg=>{
            if(reg.scope!==new URL('./',location.href).href)throw Error('安伴未安装完成')
            return reg
          })
        service=Promise.race([ready,new Promise((_,reject)=>{
          timer=setTimeout(()=>reject(Error('安装超时')),15000)
        })]).finally(()=>clearTimeout(timer)).catch(e=>{service=null;throw e})
      }
      return service
    }
    function instructions(){
      if(!secure)return `请用手机浏览器打开<a href="${site}" target="_blank" rel="noopener noreferrer">安伴在线版</a>，再添加到桌面。离线文件和局域网房间不启用推送。`
      if(installed)return '已从桌面打开或安装完成。更换手机时请重新设置通知。'
      if(iphone)return '在 Safari 中点「分享」→「添加到主屏幕」。请用 iOS 16.4 或更高版本，从桌面打开安伴后再绑定和授权。'
      if(prompt)return '点下方按钮完成安装。两台手机都从桌面打开安伴，再扫码绑定。'
      return '在浏览器菜单中选择「安装应用」或「添加到主屏幕」。两台手机都从桌面打开安伴，再扫码绑定。'
    }
    function updateInstall(){
      if(!panel.open)return
      find('.install-title').textContent=installed?'安伴已安装':'把安伴放到桌面'
      find('.install-copy').innerHTML=instructions()
      find('[data-mobile=install]').hidden=!secure || installed || !prompt
    }
    installationChanged=()=>{updateInstall();paint()}
    function paint(){
      if(!panel.open)return
      const {role,enabled,kinds,busy,error,pending,lastSync}=client.status()
      const temporary=window.AnbanPair?.role && !window.AnbanPair.bound
      const blocked=!supported() || temporary || (iphone && !installed)
      const denied=window.Notification?.permission==='denied'
      const active=enabled || pending && kinds.length>0
      if(!dirty){
        for(const box of panel.querySelectorAll('input'))box.checked=!kinds.length || kinds.includes(box.value)
      }
      const state=find('.push-state')
      state.textContent=busy?'处理中…':error?'需检查':denied?'权限关闭':pending?'待同步':enabled?'已开启':'未开启'
      state.classList.toggle('active',enabled && !error && !pending)
      find('.push-role').textContent=role==='solo'?'本机演示只通知自己。两台手机长期绑定后，请分别重新开启通知。':
        (role==='parent'?'父母端发送求助和异常提醒，接收日程。':'子女端接收父母的求助、异常和日程。')+'请在两台手机上开启相同的类别。'
      find('.push-options').hidden=!!blocked && !active
      find('fieldset').disabled=busy || !!blocked
      const apply=find('[data-mobile=enable]')
      apply.textContent=enabled?'保存通知设置':'开启本机通知'
      apply.hidden=!!blocked || denied || enabled && !dirty && !error
      apply.disabled=busy
      const test=find('[data-mobile=test]')
      test.hidden=!enabled || !!blocked
      test.disabled=busy
      const off=find('[data-mobile=disable]')
      off.hidden=!active
      off.disabled=busy
      const reason=!secure?'':temporary?'临时配对不发送通知，请先完成长期绑定。':
        iphone && !installed?'从桌面打开后即可授权。':!supported()?'当前浏览器不支持后台推送，请使用支持通知的系统浏览器。':
        denied?'通知权限被关闭，请在系统或浏览器的网站设置中允许安伴发送通知。':''
      const line=find('.push-info')
      line.classList.toggle('problem',!!(error || denied))
      line.textContent=reason || error || notice || (enabled && lastSync?'上次同步 '+new Date(lastSync).toLocaleString('zh-CN',{hour12:false})+'。请发送测试通知，确认本机能收到。':'')
    }
    function open(){
      notice='';dirty=false
      panel.innerHTML=`<div class="dialog-head"><h2 id="mobile-title">安装与通知</h2>
        <button type="button" class="round" data-mobile="close" aria-label="关闭设置">${icon('X')}</button></div>
        <section class="install-guide"><strong>${icon('MonitorSmartphone',23)}<span class="install-title"></span></strong>
        <p class="install-copy"></p>${button('install','安装安伴')}</section>
        <div class="push-head"><h3>锁屏通知</h3><span class="push-state"></span></div>
        <p class="push-role"></p>
        <div class="push-options"><fieldset aria-label="选择提醒类别">${Object.entries(categories).map(([k,label])=>
          `<label><input type="checkbox" value="${k}">${label}</label>`).join('')}</fieldset>
        <p class="push-privacy">开启后，服务会保存推送订阅、随机标识、类别和时间。锁屏不显示姓名、健康读数、位置或日程内容。</p></div>
        <p class="push-info" role="status"></p>
        ${button('enable','开启本机通知')}${button('test',icon('Bell')+'发送测试通知')}
        <button data-mobile="disable">关闭本机通知</button>
        <p class="push-note">仅供演示。父母端联网时可提交求助、模拟异常和已确认的新日程。定时提醒约每 5 分钟检查一次，可能延迟。紧急时请直接拨打电话。</p>`
      panel.showModal()
      panel.scrollTop=0
      updateInstall()
      paint()
      if(secure)client.refresh()
    }
    panel.addEventListener('change',()=>{notice='';dirty=true;paint()})
    panel.addEventListener('click',async e=>{
      const action=e.target.closest('[data-mobile]')?.dataset.mobile
      if(!action)return
      if(action==='close')return panel.close()
      notice=''
      try{
        if(action==='install' && prompt){
          const request=prompt
          prompt=null
          await request.prompt()
          await request.userChoice
          updateInstall()
        }
        if(action==='enable'){
          await client.enable([...panel.querySelectorAll('input:checked')].map(el=>el.value))
          dirty=false
        }
        if(action==='test'){
          await client.test()
          notice='测试请求已提交，请查看系统通知。没有收到时请检查通知权限、网络和勿扰设置。'
        }
        if(action==='disable'){
          await client.disable()
          dirty=false
          notice='已关闭本机通知。'
        }
      }catch(e){notice=action==='install'?'请从浏览器菜单安装安伴。':e.message}
      paint()
    })
    client=window.AnbanNotify.create({url:relay,registration,getState,changed:paint})
    const valid=kind=>Object.hasOwn(categories,kind) || kind==='test'
    function start(){
      if(!secure)return
      if(navigator.serviceWorker){
        registration().catch(()=>{})
        navigator.serviceWorker.addEventListener('message',e=>{
          if(e.source?.scriptURL===new URL('./sw.js',location.href).href &&
            e.data?.type==='anban-open' && valid(e.data.kind))onOpen(e.data.kind)
        })
      }
      const url=new URL(location.href),kind=url.searchParams.get('notice')
      if(valid(kind)){
        url.searchParams.delete('notice')
        history.replaceState(history.state,'',url)
        onOpen(kind)
      }
      client.refresh()
      window.addEventListener('pageshow',e=>{if(e.persisted)client.refresh()})
      document.addEventListener('visibilitychange',()=>{if(!document.hidden)client.refresh()})
    }
    return {open,start,close:()=>panel.close(),sync:()=>{if(secure)client.sync()}}
  }
  window.AnbanMobile={create}
})()
