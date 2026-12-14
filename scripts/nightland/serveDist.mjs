#!/usr/bin/env node
// Serves the built client (dist/) for the browser tests and a quick local look, like nginx does in production.
// /ws and /rp are forwarded to the WebSocket proxy (proxy/, PROXY_URL, default http://127.0.0.1:8080) with X-Real-IP set.
//
//   node scripts/nightland/serveDist.mjs [port]      (default 3000)
import fs from 'node:fs'
import http from 'node:http'
import net from 'node:net'
import path from 'node:path'

const root = path.resolve('dist')
const port = Number(process.argv[2] ?? process.env.PORT ?? 3000)
const proxyUrl = new URL(process.env.PROXY_URL ?? 'http://127.0.0.1:8080')

const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.wasm': 'application/wasm',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
}

const forwardHeaders = req => ({ ...req.headers, host: proxyUrl.host, 'x-real-ip': req.socket.remoteAddress ?? '127.0.0.1' })

const server = http.createServer((req, res) => {
  const { pathname } = new URL(req.url ?? '/', 'http://local')
  if (pathname === '/rp') {
    const upstream = http.request({ host: proxyUrl.hostname, port: proxyUrl.port, path: req.url, method: req.method, headers: forwardHeaders(req) }, (upstreamRes) => {
      res.writeHead(upstreamRes.statusCode ?? 502, upstreamRes.headers)
      upstreamRes.pipe(res)
    })
    upstream.on('error', () => res.writeHead(502).end('proxy unavailable'))
    req.pipe(upstream)
    return
  }
  let file = path.join(root, decodeURIComponent(pathname))
  if (!file.startsWith(root)) return res.writeHead(403).end()
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html')
  if (!fs.existsSync(file)) return res.writeHead(404).end('not found')
  res.writeHead(200, { 'content-type': types[path.extname(file)] ?? 'application/octet-stream' })
  fs.createReadStream(file).pipe(res)
})

// WebSocket upgrade: pass the raw connection through to the proxy with X-Real-IP, the way nginx's proxy_pass does
server.on('upgrade', (req, socket, head) => {
  const { pathname } = new URL(req.url ?? '/', 'http://local')
  if (pathname !== '/ws') return socket.end('HTTP/1.1 404 Not Found\r\n\r\n')
  const upstream = net.connect(Number(proxyUrl.port), proxyUrl.hostname, () => {
    const headers = Object.entries(forwardHeaders(req)).map(([key, value]) => `${key}: ${value}`).join('\r\n')
    upstream.write(`${req.method} ${req.url} HTTP/1.1\r\n${headers}\r\n\r\n`)
    if (head.length) upstream.write(head)
    socket.pipe(upstream).pipe(socket)
  })
  upstream.on('error', () => socket.destroy())
  socket.on('error', () => upstream.destroy())
})

server.listen(port, '127.0.0.1', () => console.log(`dist/ on http://127.0.0.1:${port} (/ws, /rp -> ${proxyUrl.origin})`))
