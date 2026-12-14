// The browser client never resolves DNS: it always connects through our WebSocket proxy (a `stream`),
// and the proxy dials the one configured server. Upstream asked dns.google.com for SRV records here.
module.exports.resolveSrv = function (hostname, callback) {
  const err = new Error(`querySrv ENOTSUP ${hostname}: DNS is not available in the browser client`)
  err.code = 'ENOTSUP'
  setTimeout(() => callback(err), 0)
}
