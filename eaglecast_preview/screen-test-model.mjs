// EagleCast Screen Test — DOM-free model (read-only diagnostic helpers).
//
// Dependency-free and DOM-free, so it can be unit-tested under Node and imported
// by the browser page (`screen-test.mjs`). Two responsibilities:
//   * `viewportReport` turns live browser measurements into a bounded readout
//     (CSS-pixel size, reduced + decimal aspect, orientation, device pixel ratio
//     and the physical backing-store size).
//   * `describeDisplay` turns the player's read-only `GET /api/display` report
//     into labelled lines, ALWAYS marking an estimated kiosk frame as an
//     estimate. A missing report is reported as "not available" rather than an
//     error, so the page keeps working when the endpoint is absent.
//
// This page is READ-ONLY: it never writes a draft, never publishes and never
// changes a display. The helpers here perform no I/O.

// The player marks a derived kiosk frame as an estimate (`effective_estimated`);
// every such frame is labelled so a measured value is never confused with one.
export const ESTIMATE_LABEL = 'estimate';

function gcd(a, b) {
  let x = Math.abs(a);
  let y = Math.abs(b);
  while (y) { const t = x % y; x = y; y = t; }
  return x || 1;
}

// Landscape when width >= height, matching the display-geometry contract.
export function orientationFor(width, height) {
  return Number(width) >= Number(height) ? 'landscape' : 'portrait';
}

// A reduced width:height ratio, e.g. 1920x1080 -> "16:9". Null when unusable.
export function aspectFor(width, height) {
  const w = Math.round(Number(width));
  const h = Math.round(Number(height));
  if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return null;
  const g = gcd(w, h);
  return `${w / g}:${h / g}`;
}

// A bounded report of the live browser viewport. Returns null when the width or
// height is not a usable positive number.
export function viewportReport({ width, height, devicePixelRatio = 1, fullscreen = false } = {}) {
  const w = Math.round(Number(width));
  const h = Math.round(Number(height));
  if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return null;
  const rawDpr = Number(devicePixelRatio);
  const dpr = Number.isFinite(rawDpr) && rawDpr > 0 ? rawDpr : 1;
  return {
    width: w,
    height: h,
    orientation: orientationFor(w, h),
    aspect: aspectFor(w, h),
    aspectDecimal: Math.round((w / h) * 1000) / 1000,
    devicePixelRatio: dpr,
    backingWidth: Math.round(w * dpr),
    backingHeight: Math.round(h * dpr),
    fullscreen: fullscreen === true,
  };
}

// A short human age for an observation timestamp. A missing/invalid time is
// "unknown": null/'' must NOT coerce to the epoch and look ancient (matching the
// display-geometry `isStale` rule).
export function describeAge(ms, now = Date.now()) {
  if (ms === null || ms === undefined || ms === '') return 'unknown';
  const at = Number(ms);
  if (!Number.isFinite(at)) return 'unknown';
  const delta = Number(now) - at;
  if (delta < 0) return 'just now';
  const s = Math.round(delta / 1000);
  if (s < 60) return `${s} s ago`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h} h ago`;
  return new Date(at).toLocaleString();
}

function sizeLine(width, height, refreshHz) {
  const hz = Number.isFinite(Number(refreshHz)) ? ` @ ${Math.round(Number(refreshHz))} Hz` : '';
  return `${width} \u00d7 ${height}${hz}`;
}

// Describe the player's read-only display report as labelled lines. `display`
// may be null/absent (endpoint unavailable, or a host with no display) — the
// caller shows the neutral message and the rest of the page keeps working.
// Every estimated frame carries the ESTIMATE_LABEL.
export function describeDisplay(display, now = Date.now()) {
  if (!display || typeof display !== 'object' || Array.isArray(display)) {
    return {
      available: false,
      status: 'none',
      label: 'no report',
      lines: ['No display report is available from this host. The browser measurements and the test pattern above still work.'],
    };
  }

  const status = String(display.status || 'unavailable');
  const lines = [];
  const source = display.source && display.source !== 'none' ? ` \u2014 source: ${display.source}` : '';

  if (status === 'ok' && display.active) {
    const a = display.active;
    const bits = [`${a.width} \u00d7 ${a.height}`];
    if (Number.isFinite(Number(a.refresh_hz))) bits.push(`@ ${Math.round(Number(a.refresh_hz))} Hz`);
    const transform = a.transform && a.transform !== 'normal' ? `, rotation ${a.transform}` : '';
    const scale = Number(a.scale) && Number(a.scale) !== 1 ? `, scale ${a.scale}\u00d7` : '';
    lines.push(`Active output${display.output ? ` (${display.output})` : ''}: ${bits.join(' ')} \u2014 ${display.orientation || orientationFor(a.width, a.height)} \u2014 ${display.aspect || aspectFor(a.width, a.height) || ''}${transform}${scale}`);
  } else if (status === 'advertised_only') {
    lines.push("The kiosk has not reported an active mode; only the TV's advertised modes are known.");
  } else if (status === 'ambiguous') {
    const list = (Array.isArray(display.outputs) ? display.outputs : [])
      .filter((o) => o && o.enabled === true)
      .map((o) => `${o.output || 'output'} ${o.width}\u00d7${o.height}`)
      .join(', ');
    lines.push(`More than one output is active: ${list || 'see device'}.`);
  } else {
    lines.push('The display is unavailable (disconnected, or the kiosk probe did not run).');
  }

  if (status === 'ok' && display.effective) {
    const est = display.effective_estimated !== false ? ` (${ESTIMATE_LABEL})` : '';
    lines.push(`Kiosk frame: ${display.effective.width} \u00d7 ${display.effective.height}${est}${source}`);
  }

  if (status === 'ok' || status === 'advertised_only') {
    lines.push(display.preferred
      ? `TV preferred mode (source-identified): ${sizeLine(display.preferred.width, display.preferred.height, display.preferred.refresh_hz)}`
      : 'TV preferred mode: not identified by the source');
  }

  if (Array.isArray(display.advertised) && display.advertised.length) {
    const sample = display.advertised.slice(0, 8).map((m) => `${m.width}\u00d7${m.height}`).join(', ');
    lines.push(`Advertised modes: ${sample}${display.advertised.length > 8 ? ' \u2026' : ''}`);
  }

  if (display.panel && Number.isFinite(Number(display.panel.width_mm)) && Number.isFinite(Number(display.panel.height_mm))) {
    lines.push(`Panel size (optional): ~${display.panel.width_mm} \u00d7 ${display.panel.height_mm} mm`);
  }

  const observed = display.observed_at_ms;
  if (observed !== null && observed !== undefined && observed !== '' && Number.isFinite(Number(observed))) {
    lines.push(`Observed: ${describeAge(observed, now)}`);
  }

  const label = status === 'ok' ? 'active mode reported'
    : status === 'advertised_only' ? 'advertised only'
      : status === 'ambiguous' ? 'ambiguous' : 'unavailable';

  return { available: true, status, label, lines };
}
