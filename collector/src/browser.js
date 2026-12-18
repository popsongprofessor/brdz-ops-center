'use strict';
// The one browser. A Chrome profile that stays signed in to Cortex (sign in by hand about once a week).
// Only the queue uses it, so two jobs never share it at the same time.
let pw = null;
function playwright() { if (!pw) { try { pw = require('playwright-core'); } catch (e) { pw = require('playwright'); } } return pw; }

class Browser {
  constructor({ profileDir, headless = false, executablePath, channel = 'chrome', log = () => {}, contextFactory } = {}) {
    Object.assign(this, { profileDir, headless, executablePath, channel, log, contextFactory }); this.ctx = null;
  }
  async context() {
    if (this.ctx) return this.ctx;
    if (this.contextFactory) { this.ctx = await this.contextFactory(); return this.ctx; }
    const opts = { headless: this.headless, viewport: { width: 1400, height: 900 } };
    if (this.executablePath) opts.executablePath = this.executablePath; else opts.channel = this.channel;
    this.ctx = await playwright().chromium.launchPersistentContext(this.profileDir, opts);
    this.ctx.on('close', () => { this.ctx = null; });
    return this.ctx;
  }
  // A fresh tab with a script that runs before the page's own code (so no paste race, unlike Grok's console pastes).
  async openTab({ initScript } = {}) {
    const ctx = await this.context(), page = await ctx.newPage();
    if (initScript) await page.addInitScript({ content: initScript });
    return new Tab(page);
  }
  async close() { if (this.ctx) { const c = this.ctx; this.ctx = null; await c.close().catch(() => {}); } }
}

class Tab {
  constructor(page) { this.page = page; }
  async goto(url) { await this.page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 }).catch(e => { this.lastError = e.message; }); }
  url() { return this.page.url(); }
  async evaluate(expr) { return this.page.evaluate(expr); }
  async screenshot(path) { await this.page.screenshot({ path, fullPage: false }); }
  signInWall() {
    let u; try { u = new URL(this.url()); } catch (e) { return false; }
    if (!/^https?:$/.test(u.protocol)) return false;
    return u.host !== 'logistics.amazon.com' || /signin|\/ap\/|login/i.test(u.pathname);
  }
  async close() { await this.page.close().catch(() => {}); }
}

module.exports = { Browser, Tab };
