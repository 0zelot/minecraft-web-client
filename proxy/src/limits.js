const MINUTE_MS = 60_000

/**
 * Per-IP limits: open connections at a time and new connections in the last minute (sliding window).
 * Attempts that are refused count too, so a client that keeps hammering stays refused.
 */
export class ConnectionLimiter {
  /**
   * @param {{ maxPerIp: number, ratePerMin: number, maxTotal?: number, now?: () => number }} options
   */
  constructor ({ maxPerIp, ratePerMin, maxTotal = 0, now = Date.now }) {
    this.maxPerIp = maxPerIp
    this.ratePerMin = ratePerMin
    this.maxTotal = maxTotal
    this.now = now
    /** @type {Map<string, { open: number, attempts: number[] }>} */
    this.byIp = new Map()
    this.totalOpen = 0
  }

  /** @param {string} ip */
  entry (ip) {
    let entry = this.byIp.get(ip)
    if (!entry) {
      entry = { open: 0, attempts: [] }
      this.byIp.set(ip, entry)
    }
    return entry
  }

  /**
   * Call once per new connection. On success the caller must call `release(ip)` exactly once when the connection closes.
   * @param {string} ip
   * @returns {{ ok: true } | { ok: false, reason: 'rate' | 'per-ip' | 'total' }}
   */
  tryAcquire (ip) {
    const now = this.now()
    const entry = this.entry(ip)
    entry.attempts = entry.attempts.filter(time => now - time < MINUTE_MS)
    entry.attempts.push(now)
    if (entry.attempts.length > this.ratePerMin) return { ok: false, reason: 'rate' }
    if (entry.open >= this.maxPerIp) return { ok: false, reason: 'per-ip' }
    if (this.maxTotal && this.totalOpen >= this.maxTotal) return { ok: false, reason: 'total' }
    entry.open++
    this.totalOpen++
    return { ok: true }
  }

  /** @param {string} ip */
  release (ip) {
    const entry = this.byIp.get(ip)
    if (!entry || entry.open === 0) return
    entry.open--
    this.totalOpen--
  }

  /** forget IPs with nothing open and no attempt in the last minute */
  sweep () {
    const now = this.now()
    for (const [ip, entry] of this.byIp) {
      entry.attempts = entry.attempts.filter(time => now - time < MINUTE_MS)
      if (entry.open === 0 && entry.attempts.length === 0) this.byIp.delete(ip)
    }
  }
}
