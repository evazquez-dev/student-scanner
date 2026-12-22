// EagleCast Screen Test — browser wiring (read-only).
//
// Companion to `screen-test.html`. It measures the LIVE browser viewport (CSS
// pixels), device pixel ratio, aspect ratio and orientation, re-measuring on
// resize and fullscreen changes, and offers a Full screen toggle. When the page
// is served by the EagleCast player it also shows the reported HDMI mode from
// the player's read-only `GET /api/display`. A missing endpoint or reading is
// handled without an error, so the browser measurements and the test pattern
// always work.
//
// This page performs NO writes: it never saves a draft, never publishes and
// never changes a display. The only request it makes is the read-only GET below.
import { viewportReport, describeDisplay } from './screen-test-model.mjs';

const $ = (id) => document.getElementById(id);

// Fetch the player's read-only display report. A missing endpoint (e.g. the
// page opened from a static host), a non-OK response or an invalid body all
// yield null, which the model renders as "not available".
async function fetchDisplayReport() {
  try {
    const response = await fetch('/api/display', { cache: 'no-store' });
    if (!response.ok) return null;
    const body = await response.json();
    return body && typeof body === 'object' ? body.display ?? null : null;
  } catch {
    return null;
  }
}

function renderReadout() {
  const report = viewportReport({
    width: window.innerWidth,
    height: window.innerHeight,
    devicePixelRatio: window.devicePixelRatio,
    fullscreen: document.fullscreenElement != null,
  });
  const set = (id, text) => { const el = $(id); if (el) el.textContent = text; };
  if (!report) {
    for (const id of ['stSize', 'stBacking', 'stAspect', 'stOrientation', 'stDpr', 'stFullscreenState']) set(id, '\u2014');
    return;
  }
  set('stSize', `${report.width} \u00d7 ${report.height} CSS px`);
  set('stBacking', `${report.backingWidth} \u00d7 ${report.backingHeight} device px`);
  set('stAspect', `${report.aspect} (${report.aspectDecimal})`);
  set('stOrientation', report.orientation);
  set('stDpr', String(report.devicePixelRatio));
  set('stFullscreenState', report.fullscreen ? 'yes' : 'no');
}

function renderDisplay(display) {
  const info = describeDisplay(display);
  const badge = $('stDisplayStatus');
  if (badge) { badge.textContent = info.label; badge.dataset.status = info.status; }
  const host = $('stDisplay');
  if (host) {
    host.replaceChildren(...info.lines.map((text) => {
      const p = document.createElement('p');
      p.className = 'st-line';
      p.textContent = text;
      return p;
    }));
  }
}

async function refreshDisplay() {
  renderDisplay(await fetchDisplayReport());
}

function syncFullscreenButton() {
  const button = $('stFullscreen');
  if (button) button.textContent = document.fullscreenElement ? 'Exit full screen' : 'Full screen';
}

async function toggleFullscreen() {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  } catch { /* a denied or unsupported request leaves the page unchanged */ }
}

function init() {
  renderReadout();
  syncFullscreenButton();
  window.addEventListener('resize', renderReadout);
  document.addEventListener('fullscreenchange', () => { renderReadout(); syncFullscreenButton(); });
  $('stFullscreen')?.addEventListener('click', toggleFullscreen);
  $('stRefresh')?.addEventListener('click', refreshDisplay);
  refreshDisplay();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
  else init();
}
