// Stateless HTTP entry point for the Anban notification relay. D1 holds only
// capabilities' digests, push subscriptions, preferences and generic event times.
import {buildPushPayload} from '@block65/webcrypto-web-push'

const origin='https://khalilzheng.cn', app=origin+'/anban-care/'
const kinds=['sos','alarm','reminder','late']
const day=86400000
const roles=['parent','child','solo']
const hashKey=value=>typeof value==='string' && /^[a-f0-9]{64}$/.test(value)
const object=value=>value!==null && typeof value==='object' && !Array.isArray(value)
const only=(obj,fields)=>object(obj) && Object.keys(obj).every(k=>fields.includes(k))
const sql=(db,query,...params)=>db.prepare(query).bind(...params)
async function digest(value){
  const input=new TextEncoder().encode(value)
  const bytes=new Uint8Array(await crypto.subtle.digest('SHA-256',input))
  return Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('')
}
class Invalid extends Error{
  constructor(status=400,message='invalid'){super(message);this.status=status}
}
function requireValue(value,status,message){
  if(!value)throw new Invalid(status,message)
}
function respond(status,body){
  const headers={
    'access-control-allow-origin':origin,'access-control-allow-methods':'GET, POST, OPTIONS',
    'access-control-allow-headers':'Content-Type','cache-control':'no-store',
    'x-content-type-options':'nosniff','vary':'Origin'
  }
  return body?Response.json(body,{status,headers}):new Response(null,{status,headers})
}
async function readBody(request){
  // A chunked request need not declare a content length. Enforce the same
  // small byte limit on each stream before allocating or parsing its JSON.
  const limit=32768
  requireValue(Number(request.headers.get('content-length'))<=limit,413,'too_large')
  const reader=request.body?.getReader()
  if(!reader)return ''
  let body='',size=0
  const decoder=new TextDecoder()
  while(true){
    const {done,value}=await reader.read()
    if(done)return body+decoder.decode()
    size+=value.byteLength
    if(size>limit){
      await reader.cancel().catch(()=>{})
      throw new Invalid(413,'too_large')
    }
    body+=decoder.decode(value,{stream:true})
  }
}
function isPushService(endpoint){
  if(typeof endpoint!=='string' || endpoint.length>2400 || /[\s\\#]/.test(endpoint))return false
  let url
  try{url=new URL(endpoint)}catch{return false}
  if(url.protocol!=='https:' || url.username || url.password || url.port || url.href!==endpoint)return false
  const {hostname,pathname,search}=url
  if(/^(?:[a-z0-9-]+\.)*notify\.windows\.com$/.test(hostname))
    return /^\/w\/?$/.test(pathname) && /^\?token=[a-z0-9%+_=/-]{16,}$/i.test(search)
  if(search)return false
  if(hostname==='fcm.googleapis.com')return /^\/(?:fcm\/send|wp)\/[A-Za-z0-9_:-]{16,}$/.test(pathname)
  if(hostname==='updates.push.services.mozilla.com')return /^\/wpush\/v[12]\/[A-Za-z0-9_=-]{16,}$/.test(pathname)
  return /^(?:[a-z0-9-]+\.)*web\.push\.apple\.com$/.test(hostname) && /^\/[A-Za-z0-9_=-]{16,}$/.test(pathname)
}
function decode(value,size){
  requireValue(typeof value==='string' && /^[a-zA-Z0-9_-]+$/.test(value) && value.length===Math.ceil(size*4/3))
  const bytes=Uint8Array.from(atob(value.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0))
  requireValue(bytes.length===size)
  return bytes
}
async function subscriptionData(sub){
  requireValue(only(sub,['endpoint','keys','expirationTime']) && isPushService(sub.endpoint) &&
    only(sub.keys,['p256dh','auth']) && (sub.expirationTime==null || Number.isFinite(sub.expirationTime)))
  const point=decode(sub.keys.p256dh,65)
  requireValue(point[0]===4)
  decode(sub.keys.auth,16)
  try{await crypto.subtle.importKey('raw',point,{name:'ECDH',namedCurve:'P-256'},false,[])}
  catch{throw new Invalid()}
  return JSON.stringify({endpoint:sub.endpoint,keys:{auth:sub.keys.auth,p256dh:sub.keys.p256dh},expirationTime:null})
}
async function webPush(sub,data,env){
  if(!isPushService(sub.endpoint))return 400
  const urgent=data.kind==='sos'||data.kind==='alarm'||data.kind==='late'
  const request=await buildPushPayload({data,options:{
    ttl:data.kind==='test'?60:urgent?900:3600,urgency:urgent?'high':'normal',topic:data.tag
  }},sub,{subject:app,publicKey:env.VAPID_PUBLIC_KEY,privateKey:env.VAPID_PRIVATE_KEY})
  const controller=new AbortController()
  const timer=setTimeout(()=>controller.abort(),6500)
  try{
    // Workers with older compatibility dates support manual only. Never follow
    // Location or forward the authorization header to another URL.
    const response=await fetch(sub.endpoint,{...request,redirect:'manual',signal:controller.signal})
    await response.body?.cancel()
    return response.status
  } finally {clearTimeout(timer)}
}

async function permit(db,gate,now,ms,limit){
  const result=await sql(db,`INSERT INTO anban_gates(gate,started,hits) VALUES(?,?,1)
    ON CONFLICT(gate) DO UPDATE SET
      hits=CASE WHEN started<=? THEN 1 ELSE hits+1 END,
      started=CASE WHEN started<=? THEN excluded.started ELSE started END
    WHERE started<=? OR hits<? RETURNING hits`,gate,now,now-ms,now-ms,now-ms,limit).first()
  return !!result
}
async function register(db,b,now){
  requireValue(only(b,['key','group','role','kinds','subscription']) && hashKey(b.group) &&
    roles.includes(b.role) && Array.isArray(b.kinds) && b.kinds.length<=4 &&
    b.kinds.every(kind=>kinds.includes(kind)) && new Set(b.kinds).size===b.kinds.length)
  const data=await subscriptionData(b.subscription)
  const [id,family,endpoint]=await Promise.all([digest(b.key),digest(b.group),digest(b.subscription.endpoint)])
  requireValue(await permit(db,'register',now,60000,120),429,'slow_down')
  try{
    // A device changing household must not carry queued events to the new recipient.
    await db.batch([
      sql(db,'DELETE FROM anban_devices WHERE device=? AND (family<>? OR role<>?)',id,family,b.role),
      sql(db,`INSERT INTO anban_devices(device,family,role,endpoint_id,subscription,kinds,refreshed)
        VALUES(?,?,?,?,?,?,?) ON CONFLICT(device) DO UPDATE SET
        endpoint_id=excluded.endpoint_id,subscription=excluded.subscription,
        kinds=excluded.kinds,refreshed=excluded.refreshed`,
        id,family,b.role,endpoint,data,b.kinds.join(','),now)
    ])
  }catch(e){
    if(String(e).includes('UNIQUE constraint'))throw new Invalid(409,'conflict')
    throw e
  }
}
async function jobsFrom(events,source,now){
  requireValue(Array.isArray(events)&&events.length<=90)
  const ids=new Set(), jobs=[]
  for(const e of events){
    requireValue(only(e,['kind','at','id']) && kinds.includes(e.kind) &&
      Number.isSafeInteger(e.at) && e.at>0 && typeof e.id==='string' &&
      /^[a-zA-Z0-9_-]{1,80}$/.test(e.id) && !ids.has(e.id))
    ids.add(e.id)
    if(e.at<now-day || e.at>now+400*day || !source.kinds.split(',').includes(e.kind))continue
    const targets=source.role==='solo'?['solo']:e.kind==='reminder'?['parent','child']:['child']
    for(const target of targets){
      // A reminder rescheduled at a different time is a new notification.
      const raw=JSON.stringify([source.device,e.id,e.at,e.kind,target])
      // SOS is an action, never a scheduled appointment. Use the server's
      // receipt time for dispatch even if the sender's clock is fast. Keep
      // the original timestamp in the tag so retries remain idempotent.
      const at=e.kind==='sos'?Math.min(e.at,now):e.at
      jobs.push(digest(raw).then(hash=>({tag:hash.slice(0,32),target,kind:e.kind,at})))
    }
  }
  return Promise.all(jobs)
}
async function reconcile(db,b,device,now){
  requireValue(only(b,['key','group','version','events']) && hashKey(b.group) &&
    Number.isSafeInteger(b.version)&&b.version>0)
  const family=await digest(b.group)
  const source=await sql(db,'SELECT device,role,kinds,version FROM anban_devices WHERE device=? AND family=?',device,family).first()
  requireValue(source,401,'unregistered')
  requireValue(source.role!=='child',403,'forbidden')
  requireValue(b.version>=source.version,409,'stale')
  if(b.version===source.version)return false
  const jobs=await jobsFrom(b.events,source,now)
  requireValue(await permit(db,'sync:'+device,now,60000,90),429,'slow_down')
  const state=JSON.stringify(jobs)
  const where='device=? AND family=? AND role=? AND version<?'
  const args=[device,family,source.role,b.version]
  // Conditional statements in one D1 transaction protect newer schedules from
  // a delayed duplicate snapshot. Completed tags remain until their send window expires.
  const results=await db.batch([
    sql(db,`DELETE FROM anban_jobs WHERE source=? AND done=0 AND
      tag NOT IN (SELECT json_extract(value,'$.tag') FROM json_each(?))
      AND EXISTS(SELECT 1 FROM anban_devices WHERE ${where})`,device,state,...args),
    sql(db,`INSERT OR IGNORE INTO anban_jobs(tag,source,target,kind,event_at,due)
      SELECT json_extract(value,'$.tag'),?,json_extract(value,'$.target'),json_extract(value,'$.kind'),
      json_extract(value,'$.at'),json_extract(value,'$.at') FROM json_each(?)
      WHERE EXISTS(SELECT 1 FROM anban_devices WHERE ${where})`,device,state,...args),
    sql(db,`UPDATE anban_devices SET version=?,refreshed=? WHERE ${where}`,b.version,now,...args),
    sql(db,'SELECT version FROM anban_devices WHERE device=? AND family=? AND role=?',...args.slice(0,3))
  ])
  requireValue(results[3].results[0]?.version===b.version,409,'stale')
  return true
}

async function dispatch(device,kind,tag,env,send){
  let status
  try{status=await send(JSON.parse(device.subscription),{kind,tag},env)}
  catch{status=503}
  if(status===404 || status===410){
    // Do not remove a replacement endpoint registered while sending.
    await sql(env.DB,'DELETE FROM anban_devices WHERE device=? AND endpoint_id=?',device.device,device.endpoint_id).run()
  }
  return status
}
async function drain(env,send,now,source=null){
  const db=env.DB
  const claim=crypto.randomUUID()
  // Claim each delivery atomically. A Worker interrupted in transit leaves only a short lease.
  const {results}=await sql(db,`UPDATE anban_jobs SET claim=?,due=?,attempts=attempts+1
    WHERE tag IN (SELECT tag FROM anban_jobs WHERE done=0 AND due<=? AND event_at>=?
      ${source?'AND source=?':''} ORDER BY CASE WHEN kind IN ('sos','alarm') THEN 0 ELSE 1 END,due LIMIT 12)
    RETURNING tag,source,kind,target,event_at,attempts`,claim,now+60000,now,now-day,...(source?[source]:[])).all()
  for(let index=0;index<results.length;index+=4){
    await Promise.all(results.slice(index,index+4).map(async job=>{
      const recipient=await sql(db,`SELECT dst.device,dst.subscription,dst.endpoint_id
        FROM anban_jobs j JOIN anban_devices src ON src.device=j.source
        JOIN anban_devices dst ON src.family=dst.family AND dst.role=j.target
        WHERE j.tag=? AND j.claim=? AND instr(','||src.kinds||',',','||j.kind||',')>0
        AND instr(','||dst.kinds||',',','||j.kind||',')>0`,job.tag,claim).first()
      const status=recipient?await dispatch(recipient,job.kind,job.tag,env,send):204
      const retry=(status===408 || status===429 || status>=500) && job.attempts<4
      await sql(db,`UPDATE anban_jobs SET done=?,due=?,claim=NULL WHERE tag=? AND claim=?`,
        retry?0:1,now+30000*(2**job.attempts),job.tag,claim).run()
    }))
  }
}

export function createRelay({send=webPush,clock=Date.now,sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))}={}){
  async function tick(env){
    const now=clock(),db=env.DB
    if(!await permit(db,'tick',now,5000,1))return
    await db.batch([
      sql(db,'DELETE FROM anban_jobs WHERE event_at<?',now-day),
      sql(db,'DELETE FROM anban_devices WHERE refreshed<?',now-410*day),
      sql(db,'DELETE FROM anban_gates WHERE started<?',now-day)
    ])
    await drain(env,send,now)
  }
  async function post(path,b,env,ctx){
    const db=env.DB, now=clock()
    if(path==='/v1/tick'){
      requireValue(only(b,[]))
      return tick(env)
    }
    requireValue(object(b)&&hashKey(b.key))
    if(path==='/v1/register')return register(db,b,now)
    const device=await digest(b.key)
    if(path==='/v1/sync'){
      if(!await reconcile(db,b,device,now))return
      await drain(env,send,clock(),device)
      // A short radar grace period can finish inside the worker. Longer jobs
      // use the external clock or the native scheduled handler.
      if(ctx?.waitUntil){
        const next=await sql(db,`SELECT MIN(due) AS at FROM anban_jobs
          WHERE source=? AND done=0 AND attempts=0 AND due<=?`,device,clock()+20000).first()
        if(next?.at)ctx.waitUntil(sleep(Math.max(0,next.at-clock())+50).then(()=>drain(env,send,clock(),device)))
      }
      return
    }
    requireValue(only(b,['key']))
    if(path==='/v1/unregister'){
      await sql(db,'DELETE FROM anban_devices WHERE device=?',device).run()
      return
    }
    if(path==='/v1/test'){
      const row=await sql(db,'SELECT device,subscription,endpoint_id FROM anban_devices WHERE device=?',device).first()
      requireValue(row,401,'unregistered')
      requireValue(await permit(db,'test:'+device,now,15000,1),429,'slow_down')
      const status=await dispatch(row,'test','anban-test',env,send)
      requireValue(status!==410 && status!==404,410,'expired')
      requireValue(status>=200 && status<300,502,'push_failed')
      return
    }
    throw new Invalid(404,'not_found')
  }
  return {
    async fetch(request,env,ctx){
      try{
        const url=new URL(request.url),path=url.pathname
        const from=request.headers.get('origin')
        requireValue(!from || from===origin,403,'forbidden')
        requireValue(url.protocol==='https:' && !url.search)
        if(request.method==='OPTIONS')return respond(204)
        if(request.method==='GET' && path==='/')return respond(200,{ok:true,service:'安伴 · 演示通知服务',app})
        requireValue(env.DB && env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY,503,'unavailable')
        if(request.method==='GET' && path==='/v1/config')return respond(200,{ok:true,publicKey:env.VAPID_PUBLIC_KEY})
        requireValue(request.method==='POST',405,'method')
        let data={}
        const body=await readBody(request)
        if(path!=='/v1/tick' || body){
          requireValue(request.headers.get('content-type')?.split(';')[0].trim()==='application/json',415,'content_type')
          try{data=JSON.parse(body)}catch{throw new Invalid()}
        }
        await post(path,data,env,ctx)
        return respond(200,{ok:true})
      }catch(err){
        if(err instanceof Invalid)return respond(err.status,{ok:false,error:err.message})
        return respond(503,{ok:false,error:'unavailable'})
      }
    },
    async scheduled(_controller,env){await tick(env)}
  }
}
export default createRelay()
