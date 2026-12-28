/* EAGLEPAGE_PHASE2A — super-admin read-only bell-system dashboard. */
(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const API_BASE = (document.querySelector('meta[name="api-base"]')?.content || '').replace(/\/+$/, '') + '/';
  const CLIENT_ID = document.querySelector('meta[name="google-client-id"]')?.content || '';
  // Local rehearsal mode: an explicit local API target and a seeded synthetic
  // super-admin session. It never loads Google sign-in or reads a stored session.
  const LOCAL = document.body?.dataset?.localRehearsal === '1';
  const LOCAL_SID = new URLSearchParams(location.search).get('sid') || '';
  const sid = () => (LOCAL ? LOCAL_SID : (window.EAGLENEST_AUTH?.getSid?.() || ''));
  const url = (path) => new URL(String(path).replace(/^\/+/, ''), API_BASE);
  const h = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const nice = (value) => {
    if (!value) return '—';
    const d = new Date(value);
    return Number.isFinite(d.getTime())
      ? d.toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/New_York' })
      : String(value);
  };
  const ago = (seconds) => (Number.isFinite(seconds) ? `${Math.round(seconds)}s ago` : '—');
  const msg = (text, kind = '') => { const e = $('epMessage'); e.className = `ecMessage ${kind}`.trim(); e.textContent = text; };
  const tag = (label, cls) => `<span class="ecTag ${cls || ''}">${h(label)}</span>`;
  // A green ("good") badge asserts the snapshot is current/live. While a refresh
  // error is active the snapshot is last known, so those positive badges are
  // suppressed; the warn/bad badges (stale, suspended, offline, unavailable)
  // still describe the snapshot honestly and stay visible.
  const positiveTag = (label, cls, lastKnown) => (lastKnown && cls === 'good' ? '' : tag(label, cls));
  const stat = (label, value, meta = '') =>
    `<div class="epStat"><span class="epStatLabel">${h(label)}</span><span class="epStatValue">${value}</span>${meta ? `<span class="epStatMeta">${meta}</span>` : ''}</div>`;

  async function api(path) {
    const headers = new Headers();
    if (sid()) headers.set('x-admin-session', sid());
    const res = await fetch(url(path), { method: 'GET', headers, credentials: 'include', cache: 'no-store' });
    const next = res.headers.get('x-admin-session');
    if (next) window.EAGLENEST_AUTH?.setSid?.(next);
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.ok) throw new Error(data?.error || `HTTP ${res.status}`);
    return data;
  }

  const CONNECTOR_STATES = {
    healthy: 'good', stale: 'warn', degraded: 'warn', offline: 'bad',
    unbound: 'warn', not_polled: 'warn', suspended: 'bad', disabled: 'warn',
  };

  // The last successful response is kept so the freshness labels can age and
  // expire locally between automatic refreshes (no manual refresh required). A
  // failed refresh keeps the error visible and labels the snapshot as last known;
  // it never presents the prior snapshot as current nor restores a success message.
  // While the error is active the positive ("good") current/live badges are
  // suppressed and are restored only after a successful reload.
  let lastData = null;
  let lastFetchMs = 0;
  let loadError = null;
  const elapsedSeconds = () => (lastData ? Math.max(0, (Date.now() - lastFetchMs) / 1000) : 0);
  // Timing is overridable for the connected regression only; production uses the
  // documented defaults.
  const TIMING = (typeof window !== 'undefined' && window.__EAGLEPAGE_TIMING__) || {};
  const REFRESH_MS = Number(TIMING.refreshMs) > 0 ? Number(TIMING.refreshMs) : 30000;
  const TICK_MS = Number(TIMING.tickMs) > 0 ? Number(TIMING.tickMs) : 5000;
  const CATEGORY_NAMES = ['status', 'device', 'tones', 'schedules'];

  // Recompute a category's freshness locally from the server-provided window so a
  // label expires on its own while the page stays open.
  function liveCategory(data, name, elapsed) {
    const c = (data.categories || {})[name];
    if (!c) return { state: 'not_polled', age_seconds: null, stale: true, last_success_at: null };
    const age = c.age_seconds == null ? null : c.age_seconds + elapsed;
    const fresh = data.freshness_seconds ? data.freshness_seconds[name] : null;
    let state = c.state;
    if (state === 'healthy' || state === 'stale') {
      state = (age != null && fresh != null && age <= fresh) ? 'healthy' : 'stale';
    }
    return { state, age_seconds: age, stale: state !== 'healthy', last_success_at: c.last_success_at };
  }

  // Recompute the headline on every render tick from the locally-aged category
  // states, so an observation or report that expires on the open page updates the
  // headline on that same tick. An explicit suspension is preserved (it is never
  // masked by staleness).
  function liveHeadline(data, elapsed, reportStale) {
    const report = data.report || { present: false };
    if (!report.present) return 'not_polled';
    const connector = data.connector || {};
    if (connector.suspension_reason) return 'suspended';
    if (connector.mode === 'disabled') return 'disabled';
    const states = new Set(CATEGORY_NAMES.map((name) => liveCategory(data, name, elapsed).state));
    for (const candidate of ['offline', 'degraded', 'unbound', 'not_polled', 'stale']) {
      if (states.has(candidate)) return candidate;
    }
    if (states.has('healthy')) return reportStale ? 'stale' : 'healthy';
    return 'not_polled';
  }

  const LAST_KNOWN_TAG = tag('Last known — not current', 'warn');

  function renderConnector(data, elapsed, lastKnown = false) {
    const body = $('epConnector');
    const report = data.report || { present: false };
    const connector = data.connector || {};
    const device = data.device || null;
    const lastRead = data.last_successful_read || {};
    const staleAfter = data.stale_after_seconds || 180;
    const reportAge = report.age_seconds == null ? null : report.age_seconds + elapsed;
    const reportStale = !report.present || reportAge == null || reportAge > staleAfter;
    // The headline is recomputed every tick (never the stale reported aggregate),
    // so an expiry on the open page updates it on that same tick.
    const headlineState = liveHeadline(data, elapsed, reportStale);

    const statusTag = report.present
      ? positiveTag(reportStale ? 'Report stale' : 'Reporting', reportStale ? 'warn' : 'good', lastKnown)
      : '';
    const header = `<h2>Connector and device health ${statusTag}${lastKnown ? ' ' + LAST_KNOWN_TAG : ''}</h2>`;

    const reportStat = report.present
      ? stat('Last report (received)', nice(report.received_at), `${ago(reportAge)} · stale after ${staleAfter}s`)
      : stat('Last report (received)', 'None yet', 'No report has been accepted for this connector.');

    const readAge = lastRead.age_seconds == null ? null : lastRead.age_seconds + elapsed;
    const readStat = stat(
      'Last successful Algo read',
      lastRead.at ? nice(lastRead.at) : '—',
      lastRead.at ? `${ago(readAge)}${lastRead.stale ? ' · stale' : ''}` : 'No successful device read recorded.'
    );

    // Process/aggregate is only true as of the last report; when the reporting
    // connection has expired it is labelled as last reported.
    const procMeta = report.present && reportStale
      ? `Last reported ${ago(reportAge)}${connector.activity ? ` · activity ${h(connector.activity)}` : ''}`
      : (connector.activity ? `Activity: ${h(connector.activity)}` : '');
    const stateTag = report.present ? positiveTag(headlineState, CONNECTOR_STATES[headlineState], lastKnown) : tag('No report', 'warn');

    const grid = `<div class="epGrid">
      ${reportStat}
      ${readStat}
      ${stat('Reporting cadence', `${data.cadence_seconds}s`, `Connector ${h(data.connector_id)}`)}
      ${stat('Connector process', h(connector.process || 'unknown'), procMeta)}
      ${stat('Headline state', stateTag, `Mode: ${h(connector.mode || '—')} · Source: ${h(connector.source || '—')}`)}
      ${stat('Connector version', h(connector.version || '—'), '')}
    </div>`;

    let deviceLine = '<p class="epNote">No device information has been reported yet.</p>';
    if (device) {
      const parts = [device.product, device.model, device.firmware ? `firmware ${device.firmware}` : '', device.hardware ? `hardware ${device.hardware}` : ''].filter(Boolean);
      deviceLine = `<p class="epNote">Device: ${h(parts.join(' · '))}</p>`;
    }
    let suspendLine = '';
    if (connector.suspension_reason) {
      const until = connector.suspended_until ? ` Until ${nice(connector.suspended_until)}.` : '';
      suspendLine = `<p class="epNote">${tag('Polling suspended', 'bad')} Reason: ${h(connector.suspension_reason)}. A successful controlled re-probe is required.${h(until)}</p>`;
    }
    body.innerHTML = `${header}${grid}${deviceLine}${suspendLine}`;
  }


  // The verified Algo "Next Scheduled Event" string is pipe-delimited:
  // Name|Action|Device date and time|Sound. Render the four fields; fall back to
  // the raw text (escaped) when the shape does not match.
  function formatNextEvent(value) {
    const text = String(value ?? '');
    const parts = text.split('|').map((part) => part.trim());
    if (parts.length === 4 && parts.every((part) => part.length)) {
      const labels = ['Name', 'Action', 'Device date and time', 'Sound'];
      const rows = parts.map((part, index) => `<div><dt>${h(labels[index])}</dt><dd>${h(part)}</dd></div>`).join('');
      return `<dl class="epEventFields">${rows}</dl>`;
    }
    return `<div class="epEvent">${h(text)}</div>`;
  }

  function renderEvent(data, elapsed, lastKnown = false) {
    const el = $('epEvent');
    const prefix = lastKnown ? LAST_KNOWN_TAG + ' ' : '';
    const event = data.next_scheduled_event || {};
    const status = liveCategory(data, 'status', elapsed);
    if (!event.available || status.state === 'stale') {
      if (status.state === 'stale' && event.available) {
        el.innerHTML = `${prefix}${tag('Stale', 'warn')}${formatNextEvent(event.value)}<p class="epNote">Read from the Algo at ${nice(event.observed_at)} — the source observation has expired (${ago(status.age_seconds)}).</p>`;
        return;
      }
      const reason = status.state === 'not_polled' ? 'there is no recent status observation' : `the status category is ${status.state}`;
      el.innerHTML = `${prefix}${tag('Unavailable', 'warn')}<div class="epEvent">—</div><p class="epNote">Unavailable because ${h(reason)}.</p>`;
      return;
    }
    el.innerHTML = `${prefix}${positiveTag('Current', 'good', lastKnown)}${formatNextEvent(event.value)}<p class="epNote">Read from the Algo at ${nice(event.observed_at)}.</p>`;
  }

  // The current device-local (America/New_York) date, computed from the last
  // server time plus the locally-elapsed time. It never uses the browser's own
  // timezone, so a browser in a different zone still rolls over at device
  // midnight — and prior-day rows are hidden on the render tick even if the
  // rollover re-read failed.
  function deviceToday(data, elapsed) {
    const base = Date.parse(data && data.server_time);
    const at = Number.isFinite(base) ? base + elapsed * 1000 : Date.now();
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
    }).formatToParts(new Date(at));
    const pick = (type) => (parts.find((part) => part.type === type) || {}).value || '';
    return `${pick('year')}-${pick('month')}-${pick('day')}`;
  }

  // "Today's bells" — the device-local resolved rows. A cached day that is not the
  // current device-local day is `pending` (yesterday's rows are never shown under
  // today), an explicitly empty day is `empty`, and a stale observation is labelled.
  function renderBells(data, elapsed, lastKnown = false) {
    const el = $('epBells');
    const prefix = lastKnown ? LAST_KNOWN_TAG + ' ' : '';
    const bells = data.bells || {};
    const today = deviceToday(data, elapsed);
    // A prior-day snapshot is hidden on this render tick even while a failed
    // refresh keeps the last known snapshot on screen (rollover never waits for a
    // successful re-read).
    if (bells.date && bells.date !== today) {
      el.innerHTML = `${prefix}${tag('Pending', 'warn')}<p class="epNote">Waiting for today's schedule (${h(today)}). Yesterday's bells are not shown under today's bells.</p>`;
      return;
    }
    const state = bells.state || 'not_polled';
    const staleTag = bells.stale === true && (state === 'available' || state === 'empty')
      ? tag('Stale', 'warn') : '';
    if (state === 'available') {
      const items = Array.isArray(bells.items) ? bells.items : [];
      const skipped = Number.isFinite(bells.skipped) ? bells.skipped : 0;
      const meta = `${h(bells.count)} scheduled${skipped ? ` · ${h(skipped)} skipped` : ''}`;
      const rows = items.map((item) => `<li><span class="epBellTime">${h(item.time)}</span> <span class="epBellName">${h(item.name)}</span></li>`).join('');
      el.innerHTML = `${prefix}${positiveTag('Today', 'good', lastKnown)}${staleTag}${stat('Bells today', h(bells.count), meta)}<ul class="epList epBellsList">${rows}</ul><p class="epNote">Read from the Algo at ${nice(bells.observed_at)}.</p>`;
      return;
    }
    if (state === 'empty') {
      el.innerHTML = `${prefix}${staleTag}${tag('Empty day', '')}<p class="epNote">The device reported no bells for ${h(bells.today)}. This is a verified empty day, not a read failure.</p>`;
      return;
    }
    if (state === 'pending') {
      el.innerHTML = `${prefix}${tag('Pending', 'warn')}<p class="epNote">Waiting for today's schedule (${h(today)}). Yesterday's bells are not shown under today's bells.</p>`;
      return;
    }
    if (state === 'not_polled') {
      el.innerHTML = `${prefix}${tag('Not polled', 'warn')}<p class="epNote">The connector has not read today's schedule yet.</p>`;
      return;
    }
    el.innerHTML = `${prefix}${tag('Unavailable', 'warn')}<p class="epNote">Today's schedule could not be read from the device.</p>`;
  }

  function renderSounds(data, elapsed, lastKnown = false) {
    const el = $('epSounds');
    const prefix = lastKnown ? LAST_KNOWN_TAG + ' ' : '';
    const sounds = data.sounds || {};
    const tones = liveCategory(data, 'tones', elapsed);
    const hasObservation = tones.state === 'healthy' || tones.state === 'stale';
    if (!hasObservation) {
      if (tones.state === 'not_polled' || tones.state === 'disabled') {
        el.innerHTML = `${prefix}${tag('Not polled', 'warn')}<p class="epNote">The connector has not read the sound list yet.</p>`;
      } else {
        el.innerHTML = `${prefix}${tag('Unavailable', 'warn')}<p class="epNote">The sound inventory could not be read from the device.</p>`;
      }
      return;
    }
    if (sounds.state === 'empty') {
      el.innerHTML = `${prefix}${tag('Empty inventory', '')}<p class="epNote">The device reported zero sounds. This is a valid empty inventory, not a read failure.</p>`;
      return;
    }
    const stateTag = tones.state === 'stale' ? tag('Stale', 'warn') : '';
    const truncated = sounds.truncated === true;
    const truncNote = truncated
      ? `<p class="epNote">Showing the first ${h(sounds.displayed)} of ${h(sounds.count)} sounds — the full list is longer than one report; the device total is ${h(sounds.count)}.</p>`
      : '';
    const items = Array.isArray(sounds.items) ? sounds.items : [];
    el.innerHTML = `${prefix}${stateTag}${stat('Sounds installed', h(sounds.count), truncated ? `showing first ${h(sounds.displayed)}` : `all ${h(sounds.displayed)} shown`)}${truncNote}<ul class="epList">${items.map((tone) => `<li>${h(tone.name)}</li>`).join('')}</ul>`;
  }

  function renderMessage(data, elapsed) {
    if (!data.report?.present) {
      msg(`Server time ${nice(data.server_time)}. No report has been received yet.`);
      return;
    }
    const age = data.report.age_seconds == null ? null : data.report.age_seconds + elapsed;
    const staleAfter = data.stale_after_seconds || 180;
    if (age != null && age > staleAfter) {
      msg(`The reporting connection is stale (last report ${ago(age)}).`, 'error');
    } else {
      msg(`Server time ${nice(data.server_time)}. Live — refreshes automatically.`, 'success');
    }
  }

  function renderAll() {
    // A failed refresh keeps the error visible and marks the snapshot as last
    // known; the render timer never restores a success message nor presents the
    // prior snapshot as current.
    if (loadError) { renderFailure(); return; }
    if (!lastData) return;
    const elapsed = elapsedSeconds();
    renderConnector(lastData, elapsed);
    renderEvent(lastData, elapsed);
    renderBells(lastData, elapsed);
    renderSounds(lastData, elapsed);
    renderMessage(lastData, elapsed);
  }

  function renderFailure() {
    msg(`Unable to load bell-system status: ${loadError}. Showing last known data, not the current state.`, 'error');
    if (!lastData) {
      $('epConnector').innerHTML = '<h2>Connector and device health</h2><p class="epNote">Unavailable.</p>';
      $('epEvent').innerHTML = '<p class="epNote">—</p>';
      $('epBells').innerHTML = '<p class="epNote">—</p>';
      $('epSounds').innerHTML = '<p class="epNote">—</p>';
      return;
    }
    const elapsed = elapsedSeconds();
    renderConnector(lastData, elapsed, true);
    renderEvent(lastData, elapsed, true);
    renderBells(lastData, elapsed, true);
    renderSounds(lastData, elapsed, true);
  }

  async function load({ initial = false } = {}) {
    if (initial) msg('Loading bell-system status…');
    try {
      const data = await api('/admin/eaglepage/status');
      lastData = data;
      lastFetchMs = Date.now();
      loadError = null;
    } catch (error) {
      loadError = (error && error.message) ? error.message : String(error);
    }
    renderAll();
  }

  // Keep the page live: re-read from the Worker periodically and age/expire the
  // freshness labels locally in between, so no manual refresh is needed.
  let liveStarted = false;
  function startLiveUpdates() {
    if (liveStarted) return;
    liveStarted = true;
    setInterval(renderAll, TICK_MS);
    setInterval(() => { if (!document.hidden) load(); }, REFRESH_MS);
  }

  async function authenticate() {
    if (LOCAL) {
      $('epLogin').hidden = true; $('epApp').hidden = false;
      try { await load({ initial: true }); startLiveUpdates(); } catch (error) { msg('Local rehearsal: ' + error.message, 'error'); }
      return;
    }
    try {
      const access = await api('/admin/access');
      if (access.role !== 'super_admin' || access.can?.super_admin !== true
          || access.view_as?.active || access.view_as?.read_only) {
        throw new Error('System administrator access is required.');
      }
      $('epLogin').hidden = true; $('epApp').hidden = false;
      await load({ initial: true });
      startLiveUpdates();
    } catch (error) {
      $('epLoginStatus').textContent = error.message || String(error);
      if (error.message === 'System administrator access is required.') return;
      let retries = 0;
      while (!window.google?.accounts?.id && retries++ < 60) await new Promise((r) => setTimeout(r, 100));
      if (!window.google?.accounts?.id) { $('epLoginStatus').textContent = 'Google sign-in could not load.'; return; }
      window.google.accounts.id.initialize({ client_id: CLIENT_ID, callback: async (result) => {
        try {
          const response = await fetch(url('/admin/session/login_google'), { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ id_token: result.credential }).toString(), credentials: 'include' });
          const payload = await response.json();
          if (!response.ok || !payload.ok) throw new Error(payload.error || 'Sign-in failed');
          window.EAGLENEST_AUTH?.setSid?.(payload.sid || response.headers.get('x-admin-session'));
          await authenticate();
        } catch (error) { $('epLoginStatus').textContent = error.message || String(error); }
      } });
      window.google.accounts.id.renderButton($('g_id_signin'), { theme: 'outline', size: 'large' });
      $('epLoginStatus').textContent = 'Sign in with your school account.';
    }
  }

  $('epRefresh')?.addEventListener('click', () => load());
  authenticate();
})();
