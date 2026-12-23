'use strict';
// One queue, one job at a time. This is what stops jobs colliding on the browser (Grok's lock-file timeouts).
// A job already waiting with the same key is not added twice. Each job has its own time limit.
class Queue {
  constructor({ log = () => {}, defaultTimeoutMs = 8 * 60000 } = {}) { this.items = []; this.running = null; this.log = log; this.defaultTimeoutMs = defaultTimeoutMs; this.idle = Promise.resolve(); }
  add(key, fn, { timeoutMs } = {}) {
    if ((this.running && this.running.key === key) || this.items.some(j => j.key === key)) { this.log(`queue: ${key} already queued, skipped`); return false; }
    this.items.push({ key, fn, timeoutMs: timeoutMs || this.defaultTimeoutMs });
    this._pump();
    return true;
  }
  has(key) { return !!(this.running && this.running.key === key) || this.items.some(j => j.key === key); }
  size() { return this.items.length + (this.running ? 1 : 0); }
  _pump() {
    if (this.running || !this.items.length) return;
    const job = this.items.shift(); this.running = job;
    let timer;
    const limit = new Promise((_, rej) => { timer = setTimeout(() => rej(new Error(`timed out after ${Math.round(job.timeoutMs / 1000)} s`)), job.timeoutMs); });
    const t0 = Date.now();
    this.idle = Promise.race([Promise.resolve().then(job.fn), limit])
      .then(r => { this.log(`queue: ${job.key} done in ${Math.round((Date.now() - t0) / 1000)} s`); return r; })
      .catch(e => { this.log(`queue: ${job.key} failed: ${e.message}`); })
      .finally(() => { clearTimeout(timer); this.running = null; this._pump(); });
  }
  async drain() { while (this.running || this.items.length) await this.idle; }
}
module.exports = { Queue };
