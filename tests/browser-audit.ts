import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createAppServer } from '../src/server.ts';

const CHROME_BIN = process.env.CHROME_BIN || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const SCREENSHOT_DIR = process.env.AUDIT_SHOT_DIR || path.join(os.tmpdir(), 'skinforge-audit-shots');

class CdpClient {
  private ws: WebSocket;
  private seq = 0;
  private pending = new Map<number, { resolve: (v: any) => void; reject: (e: any) => void }>();

  constructor(wsUrl: string) {
    this.ws = new WebSocket(wsUrl);
  }

  async connect(): Promise<void> {
    await new Promise<void>((resolve, reject) => {
      this.ws.addEventListener('open', () => resolve());
      this.ws.addEventListener('error', (e) => reject(e));
    });
    this.ws.addEventListener('message', (evt) => {
      const msg = JSON.parse(String(evt.data));
      if (msg.id && this.pending.has(msg.id)) {
        const p = this.pending.get(msg.id)!;
        this.pending.delete(msg.id);
        if (msg.error) p.reject(new Error(msg.error.message));
        else p.resolve(msg.result);
      }
    });
  }

  send(method: string, params: Record<string, unknown> = {}, sessionId?: string): Promise<any> {
    const id = ++this.seq;
    const payload: Record<string, unknown> = { id, method, params };
    if (sessionId) payload.sessionId = sessionId;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify(payload));
    });
  }

  close(): void {
    this.ws.close();
  }
}

export async function runBrowserAudit(): Promise<void> {
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
  if (!fs.existsSync(CHROME_BIN)) {
    console.log('BLOCKED: Chrome binary not found at', CHROME_BIN);
    return;
  }

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-m3-'));
  const { server, db } = createAppServer({
    port: 0,
    host: '127.0.0.1',
    dbPath: path.join(tmp, 'store.sqlite'),
    dataDir: tmp,
    uploadsDir: path.join(tmp, 'u'),
    backupsDir: path.join(tmp, 'b'),
    feedsDir: path.join(tmp, 'f'),
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const port = (server.address() as { port: number }).port;
  const baseUrl = `http://127.0.0.1:${port}`;

  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-chrome-'));
  const chrome = spawn(
    CHROME_BIN,
    [
      '--headless=new',
      '--disable-gpu',
      '--no-first-run',
      '--no-default-browser-check',
      '--remote-debugging-port=0',
      `--user-data-dir=${userDataDir}`,
      'about:blank',
    ],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  );

  let cdp: CdpClient | undefined;
  try {
    const wsUrl = await new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Chrome DevTools startup timeout')), 12000);
      const onData = (chunk: Buffer) => {
        const m = chunk.toString('utf8').match(/DevTools listening on (ws:\/\/[^\s]+)/);
        if (m) {
          clearTimeout(timer);
          resolve(m[1]);
        }
      };
      chrome.stderr.on('data', onData);
      chrome.stdout.on('data', onData);
    });

    cdp = new CdpClient(wsUrl);
    await cdp.connect();
    const { targetId } = await cdp.send('Target.createTarget', { url: baseUrl });
    const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
    await cdp.send('Page.enable', {}, sessionId);
    await cdp.send('Runtime.enable', {}, sessionId);

    const evalJs = async (expr: string) => {
      const res = await cdp!.send(
        'Runtime.evaluate',
        { expression: expr, returnByValue: true, awaitPromise: true },
        sessionId,
      );
      if (res.exceptionDetails) {
        throw new Error(`Browser eval error: ${JSON.stringify(res.exceptionDetails)}`);
      }
      return res.result?.value;
    };

    const waitReady = async () => {
      for (let i = 0; i < 30; i += 1) {
        const state = await evalJs('document.readyState');
        if (state === 'complete') return;
        await new Promise((r) => setTimeout(r, 100));
      }
    };

    const viewports = [
      { name: '1440', w: 1440, h: 900, shot: 'audit-desktop-1440.png' },
      { name: '1280', w: 1280, h: 720 },
      { name: '768', w: 768, h: 1024 },
      { name: '390', w: 390, h: 844, shot: 'audit-mobile-390.png' },
      { name: '320', w: 320, h: 568 },
    ];

    for (const vp of viewports) {
      await cdp.send('Emulation.setDeviceMetricsOverride', {
        width: vp.w,
        height: vp.h,
        deviceScaleFactor: 1,
        mobile: vp.w < 768,
      }, sessionId);
      await waitReady();
      const metrics = await evalJs(`(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
        adminLinks: document.querySelectorAll('a[href*="/admin"]').length,
        trackOrderText: document.body.innerText.includes('Track Order'),
        tickerCount: document.querySelectorAll('.ticker-bar').length
      }))()`);
      assert.ok(metrics.scrollWidth <= metrics.innerWidth, `Horizontal overflow at ${vp.name}: ${metrics.scrollWidth} > ${metrics.innerWidth}`);
      assert.equal(metrics.adminLinks, 0, 'No public /admin links allowed');
      assert.equal(metrics.trackOrderText, false, 'No Track Order link on main screen');
      assert.equal(metrics.tickerCount, 1, 'Scrolling statement bar visible when enabled');

      if (vp.shot) {
        const shot = await cdp.send('Page.captureScreenshot', { format: 'png' }, sessionId);
        fs.writeFileSync(path.join(SCREENSHOT_DIR, vp.shot), Buffer.from(shot.data, 'base64'));
      }
    }

    // Verify 360-degree rotatable phone in moving orbital HUD rings on homepage + pointer drag + explode + corner peel
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false }, sessionId);
    await evalJs(`window.scrollTo(0, 0)`);
    await new Promise((r) => setTimeout(r, 150));

    const initHeroRot = await evalJs(`document.querySelector('#workbenchMatDevices .device-3d-shell').style.transform`);
    await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: 700, y: 450, button: 'left', clickCount: 1 }, sessionId);
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 735, y: 440, button: 'left' }, sessionId);
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 735, y: 440, button: 'left', clickCount: 1 }, sessionId);
    const draggedHeroRot = await evalJs(`document.querySelector('#workbenchMatDevices .device-3d-shell').style.transform`);
    assert.notEqual(initHeroRot, draggedHeroRot, 'Homepage 360° rotatable device responds directly to pointer drag');
    assert.equal(await evalJs(`document.querySelectorAll('#stageOrbitRings .orbit-ring').length`), 3, 'Moving orbital HUD rings surround centerpiece');

    // Return to balanced 3/4 Hero angle before screenshot so front/camera/rails all shine
    await evalJs(`document.querySelector('[data-bench-angle="3q"]').click()`);
    await new Promise((r) => setTimeout(r, 120));
    const benchHeroShot = await cdp.send('Page.captureScreenshot', { format: 'png' }, sessionId);
    fs.writeFileSync(path.join(SCREENSHOT_DIR, 'audit-desktop-1440.png'), Buffer.from(benchHeroShot.data, 'base64'));

    await evalJs(`document.getElementById('benchExplodeBtn').click()`);
    await evalJs(`document.getElementById('benchPeelBtn').click()`);
    const shellCls = await evalJs(`document.querySelector('#workbenchMatDevices .device-3d-shell').className`);
    assert.match(shellCls, /is-exploded/);
    assert.match(shellCls, /is-peeled/);

    // Verify multi-product collective Cutting Mat Workbench (3 categories + Left Vinyl Roll Rack)
    await evalJs(`document.getElementById('selectAllCatsBtn').click()`);
    const collectiveCount = await evalJs(`document.querySelectorAll('#workbenchMatDevices .bench-device').length`);
    assert.equal(collectiveCount, 3, 'Selecting all 3 categories displays Phone, Laptop, and PS5 collectively on cutting mat');

    await evalJs(`document.querySelector('[data-roll-slug="cyberpunk-purple"]').click()`);
    const matLabel = await evalJs(`document.getElementById('matActiveLabel').textContent`);
    assert.match(matLabel, /Cyberpunk Purple · 3 Device\(s\) On Mat/);

    const collectiveShot = await cdp.send('Page.captureScreenshot', { format: 'png' }, sessionId);
    fs.writeFileSync(path.join(SCREENSHOT_DIR, 'audit-collective-mat.png'), Buffer.from(collectiveShot.data, 'base64'));

    // Verify Auto-Resizing Open Space Printed Sheet Board + Sheet Category Zones + Live Device Mockup Preview
    await evalJs(`window.scrollTo(0, document.getElementById('sheet-board').offsetTop - 70)`);
    await new Promise((r) => setTimeout(r, 200));
    const expandedMetrics = await evalJs(`(() => {
      const vp = document.getElementById('openSheetViewport');
      const cv = document.getElementById('openSheetCanvas');
      return {
        mode: vp.getAttribute('data-board-mode'),
        visible: Number(vp.getAttribute('data-visible-count')),
        vpH: Math.round(vp.getBoundingClientRect().height),
        cvW: Math.round(cv.getBoundingClientRect().width),
      };
    })()`);
    assert.equal(expandedMetrics.mode, 'expanded');
    assert.ok(expandedMetrics.visible >= 15);
    const boardShot = await cdp.send('Page.captureScreenshot', { format: 'png' }, sessionId);
    fs.writeFileSync(path.join(SCREENSHOT_DIR, 'audit-sheet-board.png'), Buffer.from(boardShot.data, 'base64'));

    // Filter to 1 sheet category -> verify Open Board auto-resizes down to compact dimensions
    await evalJs(`document.querySelector('[data-board-cat="3d-embossed"]').click()`);
    await new Promise((r) => setTimeout(r, 250));
    const compactMetrics = await evalJs(`(() => {
      const vp = document.getElementById('openSheetViewport');
      const cv = document.getElementById('openSheetCanvas');
      return {
        mode: vp.getAttribute('data-board-mode'),
        visible: Number(vp.getAttribute('data-visible-count')),
        vpH: Math.round(vp.getBoundingClientRect().height),
        cvW: Math.round(cv.getBoundingClientRect().width),
      };
    })()`);
    assert.equal(compactMetrics.mode, 'compact');
    assert.equal(compactMetrics.visible, 3);
    assert.ok(compactMetrics.vpH < expandedMetrics.vpH, `Viewport height shrank (${compactMetrics.vpH} < ${expandedMetrics.vpH})`);
    assert.ok(compactMetrics.cvW < expandedMetrics.cvW, `Canvas width shrank (${compactMetrics.cvW} < ${expandedMetrics.cvW})`);

    // Click a printed sheet -> verify Live Device Mockup Dock updates & Applies to Workbench
    await evalJs(`document.querySelector('[data-sheet-slug="3d-magma-facets"]').click()`);
    assert.match(await evalJs(`document.getElementById('dockSheetTitle').textContent`), /3D Magma Poly-Armor/);
    await evalJs(`document.getElementById('dockApplyBenchBtn').click()`);
    assert.match(await evalJs(`document.getElementById('matActiveLabel').textContent`), /3D Magma Poly-Armor/);

    // Test turning ticker OFF removes bar completely
    db.prepare("UPDATE store_settings SET value = '0' WHERE key = 'ticker_enabled'").run();
    await cdp.send('Page.reload', {}, sessionId);
    await waitReady();
    assert.equal(await evalJs(`document.querySelectorAll('.ticker-bar').length`), 0, 'Ticker disappears when disabled');

    // Navigate to dedicated product page and verify 3-category dropdown + 3D mockup switching + rotation + zoom + corner peel
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false }, sessionId);
    await cdp.send('Page.navigate', { url: `${baseUrl}/skins/damascus-orange-grid` }, sessionId);
    await waitReady();

    const optgroupLabels = await evalJs(`Array.from(document.querySelectorAll('#variantSelect optgroup')).map(o => o.label)`);
    assert.deepEqual(optgroupLabels, ['Phones', 'Laptops', 'PS5']);

    for (const targetMockup of ['phone', 'laptop', 'playstation']) {
      const switched = await evalJs(`(() => {
        const sel = document.getElementById('variantSelect');
        const opt = Array.from(sel.options).find(o => o.getAttribute('data-mockup') === '${targetMockup}');
        sel.value = opt.value;
        sel.dispatchEvent(new Event('change', { bubbles: true }));
        return document.getElementById('device3dShell').className;
      })()`);
      assert.match(switched, new RegExp(`is-${targetMockup}`));
    }

    await evalJs(`document.getElementById('peelCornerBtn').click()`);
    assert.match(await evalJs(`document.getElementById('device3dShell').className`), /is-peeled/);

    // Verify 3D drag rotation & zoom controls
    const beforeT = await evalJs(`document.getElementById('device3dShell').style.transform`);
    await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: 320, y: 380, button: 'left', clickCount: 1 }, sessionId);
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 420, y: 360, button: 'left' }, sessionId);
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 420, y: 360, button: 'left', clickCount: 1 }, sessionId);
    const afterDragT = await evalJs(`document.getElementById('device3dShell').style.transform`);
    assert.notEqual(beforeT, afterDragT, 'First 3D pointer drag rotated model');

    await evalJs(`document.getElementById('zoomInBtn').click()`);
    const afterZoom = await evalJs(`document.getElementById('device3dShell').style.transform`);
    assert.match(afterZoom, /scale\(1\.15\)/);

    const shot3d = await cdp.send('Page.captureScreenshot', { format: 'png' }, sessionId);
    fs.writeFileSync(path.join(SCREENSHOT_DIR, 'audit-product-3d.png'), Buffer.from(shot3d.data, 'base64'));

    // Verify /admin login -> KPI bar -> all 6 tabs -> Admin 3D zoom & mockup switcher in real Chrome
    await cdp.send('Page.navigate', { url: `${baseUrl}/admin` }, sessionId);
    await waitReady();
    assert.match(await evalJs('window.location.pathname'), /\/admin\/login/);
    await evalJs(`(() => {
      document.querySelector('input[name="password"]').value = 'skinforge-owner-local';
      document.querySelector('form[action="/admin/login"]').submit();
    })()`);
    await new Promise((r) => setTimeout(r, 350));
    await waitReady();
    assert.match(await evalJs('window.location.pathname'), /\/admin$/);
    assert.ok((await evalJs(`document.querySelectorAll('.kpi-card').length`)) === 5, '5 KPI cards present');

    for (const tab of ['orders', 'claims', 'skins', 'media', 'copy', 'settings']) {
      await cdp.send('Page.navigate', { url: `${baseUrl}/admin?tab=${tab}` }, sessionId);
      await waitReady();
      assert.equal(await evalJs(`document.documentElement.scrollWidth <= window.innerWidth`), true, `No overflow on admin tab ${tab}`);
      if (tab === 'skins') {
        await evalJs(`document.querySelector('[data-admin-mockup="playstation"]').click()`);
        await evalJs(`document.getElementById('adminZoomIn').click()`);
        assert.match(await evalJs(`document.getElementById('adminDevice3dShell').className`), /is-playstation/);
        assert.match(await evalJs(`document.getElementById('adminDevice3dShell').style.transform`), /scale\(1\.15\)/);
        const adminShot = await cdp.send('Page.captureScreenshot', { format: 'png' }, sessionId);
        fs.writeFileSync(path.join(SCREENSHOT_DIR, 'audit-admin-dashboard.png'), Buffer.from(adminShot.data, 'base64'));
      }
    }

    console.log('M3 & Admin Headless Chrome audit PASSED across 5 viewports, 3 collective bench categories, auto-resizing open sheet board, and all 6 /admin tabs.');
  } finally {
    if (cdp) {
      try { cdp.close(); } catch {}
    }
    const exitWait = new Promise<void>((resolve) => chrome.once('exit', () => resolve()));
    chrome.kill('SIGKILL');
    await Promise.race([exitWait, new Promise((r) => setTimeout(r, 800))]);
    await new Promise<void>((r) => server.close(() => r()));
    db.close();
    try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 6, retryDelay: 50 }); } catch {}
    try { fs.rmSync(userDataDir, { recursive: true, force: true, maxRetries: 8, retryDelay: 80 }); } catch {}
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  runBrowserAudit().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
