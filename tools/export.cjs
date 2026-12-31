// node tools/export.cjs — exports the static app, with no installer or network access.
'use strict'
const fs=require('node:fs')
const path=require('node:path')
const root=path.resolve(__dirname,'..')
const mime={svg:'svg+xml',jpg:'jpeg',jpeg:'jpeg',png:'png',webp:'webp',ico:'x-icon'}

function read(file){
  // Preserve version suffixes in data-src, but never use them as disk paths.
  const name=file.split(/[?#]/,1)[0]
  if(!/^(?:[\w.-]+\/)*[\w.-]+$/.test(name) || name.split('/').includes('..'))
    throw Error('资源路径不是项目内的相对路径 '+file)
  return fs.readFileSync(path.join(root,name),'utf8')
}

function inline(file,tag){
  const code=read(file).replace(/^\/\/# sourceMappingURL=.*$/gm,'')
  const safe=code.replace(/<\/(script|style)/gi,'<\\/$1')
  return '<'+tag+' data-src="'+file+'">\n'+safe+'\n</'+tag+'>'
}

function build(){
  const scripts=[]
  const page=read('index.html')
    .replace(/<link rel="(?:manifest|apple-touch-icon)" [^>]+>/g,'')
    .replace(/<link rel="stylesheet" href="([^"]+)">/g,(_,file)=>inline(file,'style'))
    .replace(/<script defer src="([^"]+)"><\/script>/g,(_,file)=>{
      scripts.push(inline(file,'script'))
      return ''
    })
  if(!scripts.length || !page.includes('</body>') || /<script\b[^>]*\ssrc=|<link\b[^>]*rel="stylesheet"/i.test(page))
    throw Error('请检查 index.html 中的脚本、样式和页面结构')

  const licenses=['assets','vendor'].flatMap(dir=>fs.readdirSync(path.join(root,dir))
    .filter(name=>name.endsWith('-LICENSE.txt')).sort().map(name=>{
      const file=dir+'/'+name
      return '<script type="text/plain" data-license="'+file+'">\n'+read(file)+'\n</script>'
    }))
  // Inline scripts cannot use defer. Keep their order after the DOM they depend on.
  const body=[...scripts,...licenses,'</body>'].join('\n')
  return page.replace('</body>',()=>body)
    .replace(/(assets\/[\w.-]+\.(webp|svg|png|jpe?g|ico))(?:\?[\w=&.-]+)?/g,(_,file,ext)=>{
      const data=fs.readFileSync(path.join(root,file)).toString('base64')
      return 'data:image/'+mime[ext]+';base64,'+data
    })
}

if(require.main===module){
  const html=build()
  const out=path.join(root,'dist','安伴-双端体验.html')
  fs.mkdirSync(path.dirname(out),{recursive:true})
  fs.writeFileSync(out,html,'utf8')
  console.log('已生成 '+out+'（'+Buffer.byteLength(html)+' 字节）')
}
module.exports={build}
