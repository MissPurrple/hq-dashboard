// Smoke test for the packaged app: launch it, connect to its window, check it really works.
// Usage: node test/smoke.js "<path to the built exe>"
// Runs in GitHub Actions on Windows after every build.
const { chromium } = require('playwright-core');
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const exe = process.argv[2];
const userData = process.platform === 'win32'
  ? path.join(process.env.APPDATA, 'HQ')
  : path.join(os.homedir(), '.config', 'HQ');
const errorLog = path.join(userData, 'error.log');
const fail = msg => { console.error('SMOKE TEST FAILED: ' + msg); process.exitCode = 1; };

(async () => {
  if (!exe || !fs.existsSync(exe)) return fail('exe not found: ' + exe);
  fs.rmSync(errorLog, { force: true });
  const args = ['--remote-debugging-port=9555'];
  if (process.platform === 'linux') args.unshift('--no-sandbox');
  const app = spawn(exe, args, { stdio: ['ignore', 'pipe', 'pipe'] });
  let output = '';
  app.stdout.on('data', d => { output += d; });
  app.stderr.on('data', d => { output += d; });
  let browser;
  try {
    for (let i = 0; i < 60 && !browser; i++) {
      try { browser = await chromium.connectOverCDP('http://127.0.0.1:9555'); } catch (e) { await new Promise(r => setTimeout(r, 500)); }
    }
    if (!browser) return fail('could not connect to the app window');
    let page;
    for (let i = 0; i < 40 && !page; i++) {
      page = browser.contexts().flatMap(c => c.pages()).find(p => p.url().endsWith('/renderer/index.html'));
      if (!page) await new Promise(r => setTimeout(r, 250));
    }
    if (!page) return fail('HQ page did not load. Pages: ' + browser.contexts().flatMap(c => c.pages()).map(p => p.url()).join(', '));
    await page.waitForSelector('#setup:not([hidden])', { timeout: 20000 });
    const ok = await page.evaluate(() => typeof window.HQ === 'object' && typeof window.GAME === 'object' && typeof window.hq === 'object' && typeof require === 'undefined');
    if (!ok) return fail('scripts did not load, or Node.js leaked into the window');
    await new Promise(r => setTimeout(r, 2000)); // give background start-up work time to fail, if it's going to
    if (fs.existsSync(errorLog)) return fail('error.log written:\n' + fs.readFileSync(errorLog, 'utf8'));
    if (/A JavaScript error occurred|Uncaught/i.test(output)) return fail('error output:\n' + output);
    console.log('Smoke test passed: app opened, setup screen shown, scripts loaded, no errors.');
  } catch (e) {
    fail(e.message + '\nApp output:\n' + output);
  } finally {
    if (browser) await browser.close().catch(() => {});
    app.kill();
  }
})();
