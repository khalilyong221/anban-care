const path=require('node:path')
const {buildSync}=require('esbuild')
buildSync({
  entryPoints:[path.resolve(__dirname,'../relay/worker.mjs')],
  bundle:true,platform:'browser',format:'esm',target:'es2022',
  outfile:path.resolve(__dirname,'../dist/relay/index.js'),
  legalComments:'inline'
})
