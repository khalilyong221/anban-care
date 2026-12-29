// node --test tests/export.test.cjs — no browser or network required.
'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const {execFileSync}=require('node:child_process')
const {Script}=require('node:vm')

const root=path.resolve(__dirname,'..')
const read=file=>fs.readFileSync(path.join(root,file),'utf8')
const entry=read('index.html')
const output='dist/安伴-双端体验.html'

test('独立导出工具不依赖工作目录，生成完整的中文单文件',()=>{
  execFileSync(process.execPath,['../tools/export.cjs'],{cwd:__dirname})
  const html=read(output)
  assert.match(html,/安伴/)
  assert.match(html,/<meta charset="utf-8">/)
  assert.doesNotMatch(html,/<script\b[^>]*\ssrc=|<link\b[^>]*rel="stylesheet"|sourceMappingURL=/i)
  assert.ok(html.indexOf('id="pairing"')<html.indexOf('<script data-src='))

  const scripts=[...html.matchAll(/<script data-src="([^"]+)">([\s\S]*?)<\/script>/g)]
  const expected=[...entry.matchAll(/<script defer src="([^"]+)"/g)].map(m=>m[1])
  assert.ok(expected.some(file=>file.startsWith('app.js')))
  assert.deepEqual(scripts.map(m=>m[1]),expected,'脚本依赖顺序和版本标识')
  for(const [,filename,script] of scripts)new Script(script,{filename})
  const styles=[...entry.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map(m=>m[1])
  assert.ok(styles.length)
  assert.deepEqual([...html.matchAll(/<style data-src="([^"]+)">/g)].map(m=>m[1]),styles)
})

test('图片和四份第三方许可随页面离线保存，重复构建一致',()=>{
  const {build}=require('../tools/export.cjs')
  const html=build()
  assert.ok(html===build(),'导出不应含随机标识或时间戳')
  assert.doesNotMatch(html,/assets\/[\w.-]+\.(?:svg|webp|png|jpe?g|ico)/i)
  for(const file of ['mark.svg','park.svg','morning.webp','walk.webp','family.webp','room.webp']){
    const data=fs.readFileSync(path.join(root,'assets',file)).toString('base64')
    const type=file.endsWith('.svg')?'svg+xml':'webp'
    assert.ok(html.includes('data:image/'+type+';base64,'+data),file)
  }
  for(const name of ['assets/lucide','vendor/jsQR','vendor/peerjs','vendor/qrcode']){
    const file=name+'-LICENSE.txt'
    assert.ok(html.includes('<script type="text/plain" data-license="'+file+'">\n'+read(file)+'\n</script>'),file)
  }
})
