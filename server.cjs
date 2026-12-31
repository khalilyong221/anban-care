// Optional shared demo room. Keep links, family data and the event stream in memory.
const http = require('node:http')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { randomBytes } = require('node:crypto')

const staticPaths = /^\/(?:(?:app|icons|model|lan|qr|family|direct|quick|binding|link|pair|mobile|notify|sw)\.js|manifest\.webmanifest|vendor\/(?:qrcode|jsQR|peerjs\.min)\.js|style\.css|index\.html|assets\/[\w-][\w.-]*\.(?:svg|webp|png|jpg|jpeg|ico))$/
const types = {
  '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.html': 'text/html; charset=utf-8', '.svg': 'image/svg+xml', '.webp': 'image/webp',
  '.jpeg': 'image/jpeg', '.jpg': 'image/jpeg', '.png': 'image/png', '.ico': 'image/x-icon'
}
const isPrivate = ip => /^(?:127\.|10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(ip)

function serveFile(url, res) {
  const file = url === '/' ? '/index.html' : url
  if (!staticPaths.test(file)) return res.writeHead(404).end()
  fs.readFile(path.join(__dirname, file), (err, content) => {
    if (err) return res.writeHead(404).end()
    res.writeHead(200, { 'Content-Type': types[path.extname(file)] }).end(content)
  })
}

function createRoom(Model, { tickMs = 1000 } = {}) {
  const token = randomBytes(18).toString('base64url')
  let version = 0
  let state = Model.create()
  function apply(action) {
    const next = Model.reduce(state, action)
    if (next !== state) {
      state = next
      version++
    }
  }
  function snapshot(res) {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' })
    res.end(JSON.stringify({ version, state }))
  }
  const server = http.createServer((req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
    res.setHeader('Content-Security-Policy', "default-src 'self'; connect-src 'self' wss://0.peerjs.com https://0.peerjs.com; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'")
    const { localAddress, localPort, remoteAddress } = req.socket
    const { host, origin, authorization } = req.headers
    const suffix = localPort === 80 ? '' : ':' + localPort
    const local = localAddress === '127.0.0.1' && host === 'localhost' + suffix
    if (!isPrivate(remoteAddress) || !(local || host === localAddress + suffix) ||
        (origin && origin !== 'http://' + host)) return res.writeHead(403).end()
    if (!req.url.startsWith('/')) return res.writeHead(400).end()
    const url = new URL('http://' + host + req.url)
    if (url.pathname !== '/api/room') {
      if (req.method !== 'GET' && req.method !== 'HEAD') return res.writeHead(405).end()
      return serveFile(url.pathname, res)
    }
    if (authorization !== 'Bearer ' + token) return res.writeHead(403).end()
    if (req.method === 'GET') {
      if (url.searchParams.get('since') === String(version)) return res.writeHead(204).end()
      return snapshot(res)
    }
    if (req.method !== 'POST') return res.writeHead(405).end()
    if (req.headers['content-type']?.split(';')[0] !== 'application/json') return res.writeHead(415).end()
    let size = 0
    const chunks = []
    req.on('data', chunk => {
      size += chunk.length
      if (size <= 8192) chunks.push(chunk)
    })
    req.on('end', () => {
      if (size > 8192) return res.writeHead(413).end()
      try {
        const action = JSON.parse(Buffer.concat(chunks).toString('utf8'))
        if (typeof action?.type !== 'string' || !action.type || action.type === 'TICK') {
          return res.writeHead(400).end()
        }
        apply(action)
      } catch {
        return res.writeHead(400).end()
      }
      snapshot(res)
    })
  })
  let ticker
  server.on('listening', () => { ticker = setInterval(() => apply({ type: 'TICK' }), tickMs) })
  server.on('close', () => clearInterval(ticker))
  return { server, token }
}

module.exports = { createRoom }
if (require.main === module) {
  const lan = process.argv.includes('--lan')
  const port = Number(process.env.PORT || 8731)
  const { server, token } = createRoom(require('./model.js'))
  server.on('error', error => {
    console.error('演示服务启动失败。', error.message)
    process.exitCode = 1
  })
  server.listen(port, lan ? '0.0.0.0' : '127.0.0.1', () => {
    const hosts = new Set(['127.0.0.1'])
    if (lan) {
      for (const addr of Object.values(os.networkInterfaces()).flat()) {
        if (addr.family === 'IPv4' && !addr.internal && isPrivate(addr.address)) hosts.add(addr.address)
      }
    }
    console.log(lan ? '安伴 · 仅在可信局域网演示，消息通过明文 HTTP 传输。' : '安伴 · 仅本机演示。')
    console.log('请勿公开下列链接或填写真实信息。按 Ctrl+C 结束房间。')
    for (const host of hosts) {
      const base = 'http://' + host + ':' + server.address().port
      console.log('\n父母端  ' + base + '/?view=parent#room=' + token)
      console.log('子女端  ' + base + '/?view=child#room=' + token)
    }
    if (lan && hosts.size === 1) console.log('未检测到局域网 IPv4 地址，请连接 Wi-Fi 后重启。')
  })
}
