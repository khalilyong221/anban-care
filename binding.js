// One device profile per browser. Never put a saved credential in a link or broker message.
;(() => {
  'use strict'
  const key='anban.binding.v1'
  const hex=bytes=>Array.from(bytes,n=>n.toString(16).padStart(2,'0')).join('')
  const random=(size=16)=>hex(crypto.getRandomValues(new Uint8Array(size)))
  const bytes=str=>Uint8Array.from(str.match(/../g),n=>parseInt(n,16))
  const fresh=role=>({role,id:random(),secret:random(32)})
  const valid=b=>!!b && ['parent','child'].includes(b.role) &&
    typeof b.id==='string' && /^[0-9a-f]{32}$/.test(b.id) &&
    typeof b.secret==='string' && /^[0-9a-f]{64}$/.test(b.secret)
  const same=(a,b)=>!!a && !!b && a.id===b.id && a.role===b.role && a.secret===b.secret
  function read(){
    try{
      const b=JSON.parse(localStorage.getItem(key))
      if(valid(b))return {role:b.role,id:b.id,secret:b.secret}
    }catch{}
    return null
  }
  function available(){
    const probe=key+'.probe'
    try{
      if(!crypto.subtle)return false
      localStorage.setItem(probe,'1')
      const ok=localStorage.getItem(probe)==='1'
      localStorage.removeItem(probe)
      return ok
    }catch{return false}
  }
  function save(b){
    if(!valid(b) || read())return false
    try{
      const {role,id,secret}=b
      localStorage.setItem(key,JSON.stringify({role,id,secret}))
      return same(b,read())
    }catch{return false}
  }
  function remove(b){
    if(!same(b,read()))return false
    try{localStorage.removeItem(key);return !read()}catch{return false}
  }

  // Authenticate the two roles and this specific DTLS connection, including fresh
  // challenges from both ends. A broker ID alone never authorizes a snapshot.
  function fingerprint(desc){
    const fp=desc?.sdp?.match(/^a=fingerprint:sha-256 ((?:[\da-f]{2}:){31}[\da-f]{2})\r?$/im)
    if(!fp)throw Error('Missing DTLS fingerprint')
    return fp[1].toUpperCase()
  }
  function authenticate(record,pc,send,ready,fail){
    const {role,id,secret}=record
    const other=role==='parent'?'child':'parent'
    const local=random()
    let remote,keyPromise,finished=false
    function reject(){
      if(!finished){finished=true;fail()}
    }
    function payload(signer){
      const ends={[role]:[local,fingerprint(pc.localDescription)],[other]:[remote,fingerprint(pc.remoteDescription)]}
      return new TextEncoder().encode(JSON.stringify(['anban-v1',id,signer,ends.parent,ends.child]))
    }
    if(!send('hello:'+local))reject()
    return async raw=>{
      if(finished)return
      try{
        if(typeof raw!=='string')return reject()
        if(!remote && /^hello:[a-f0-9]{32}$/.test(raw)){
          remote=raw.slice(6)
          if(remote===local)return reject()
          keyPromise=crypto.subtle.importKey('raw',bytes(secret),{name:'HMAC',hash:'SHA-256'},false,['sign','verify'])
          const proof=await crypto.subtle.sign('HMAC',await keyPromise,payload(role))
          if(!send('proof:'+hex(new Uint8Array(proof))))reject()
          return
        }
        if(!remote || !/^proof:[a-f0-9]{64}$/.test(raw))return reject()
        if(!await crypto.subtle.verify('HMAC',await keyPromise,bytes(raw.slice(6)),payload(other)))return reject()
        finished=true
        ready()
      }catch{reject()}
    }
  }
  window.AnbanBinding={key,random,fresh,valid,same,read,available,save,remove,authenticate}
})()
