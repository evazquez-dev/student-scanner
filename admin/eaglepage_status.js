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
    // The preview ages on the same tick, so its evidence expires with no click.
    setInterval(previewTick, TICK_MS);
    // Recheck on tab resume: time spent hidden counts toward the deadline.
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) return;
      previewRecheck();
    });
  }

  async function authenticate() {
    if (LOCAL) {
      $('epLogin').hidden = true; $('epApp').hidden = false;
      try { await load({ initial: true }); startLiveUpdates(); startPreview(); } catch (error) { msg('Local rehearsal: ' + error.message, 'error'); }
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
      startPreview();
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

  // --- Phase 3A: read-only schedule comparison & publish preview ------------
  // Every preview choice is held in memory; nothing is persisted and nothing is
  // written to the device, to EagleNEST or to the Algo. A proposed boundary is
  // labelled a Match or a Time shift only when an owner-approved correspondence
  // pairs it with a uniquely identified Algo event; otherwise it is an unverified
  // candidate and the observed event stays visible separately. Match/Time shift
  // and any proposed removal require fresh evidence — a stale observation is shown
  // as last observed. The seven-second lead is subtracted once (proposed trigger
  // only); the delta is the observed trigger minus the proposed trigger. Ordering
  // is by full second, never the shared minute sorter.
  const PREVIEW_LEAD_SECONDS = 7;
  const PREVIEW_CHANGE_LABELS = {
    match: 'Match', time_shift: 'Time shift', ambiguous_match: 'Ambiguous',
    unverified_candidate: 'Unverified candidate', unmatched_observed: 'Unmatched Algo event',
    operator_managed: 'Operator-managed', last_observed: 'Last observed',
    not_observed: 'Not observed', missing_time: 'Missing time',
    removal_candidate: 'Removal candidate (verify)', proposed_removal: 'Proposed removal (this date)',
  };
  const PREVIEW_CHANGE_CLASS = {
    match: 'good', time_shift: 'warn', ambiguous_match: 'warn',
    unverified_candidate: 'warn', unmatched_observed: '', operator_managed: '',
    last_observed: 'warn', not_observed: 'warn', missing_time: 'bad',
    removal_candidate: 'warn', proposed_removal: 'bad',
  };
  const PREVIEW_DEFAULT_CHOICE = 'eaglenest';
  let previewData = null;
  let previewDate = '';
  let previewError = null;
  let previewLoading = false;
  let previewRequestSeq = 0;
  let previewStarted = false;
  // The source choice, the Custom draft and the removal selections are scoped to
  // the selected date. A date opens with its own draft (the default choice the
  // first time it is seen); a new date never inherits the prior date's state. Each
  // draft also keeps the freshness deadline its own removal selection rests on, so
  // a selection can be revalidated after another date has been open.
  const previewDrafts = new Map();   // date -> { choice, customRows, removals, removalDeadline }
  const draftFor = (date) => {
    let draft = previewDrafts.get(date);
    if (!draft) {
      draft = { choice: PREVIEW_DEFAULT_CHOICE, customRows: [], removals: [], removalDeadline: null };
      // The editable draft is keyed by (HS date, source). A never-seen source starts
      // unseeded; EagleNEST and PowerSchool seed their rows from the Worker's
      // read-only comparison on first open, and Custom starts blank. Rows are held
      // in memory for this page session only and clear on reload; nothing is saved.
      draft.sources = {
        eaglenest: { rows: [], seeded: false },
        powerschool: { rows: [], seeded: false },
      };
      previewDrafts.set(date, draft);
    }
    return draft;
  };
  const currentChoice = () => draftFor(previewDate).choice;
  const currentCustomRows = () => draftFor(previewDate).customRows;
  const currentRemovals = () => draftFor(previewDate).removals;

  // --- Evidence freshness deadline (aged locally on a MONOTONIC clock) -------
  // The Worker states the deadline for the observed evidence (`observed.expires_at`,
  // in Worker time) and the server time it was computed at. The lifetime at the
  // response is that difference. The browser ages it with its own MONOTONIC elapsed
  // time (`performance.now()`), measured from when the request was issued, so a
  // wall-clock jump cannot move the window, tab-hiding timer throttling cannot
  // stretch it, and a response that lands after its own deadline (a late response)
  // is expired on arrival.
  const monotonicNow = () => (typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now() : Date.now());
  let previewDeadline = null;         // monotonic deadline of the evidence on screen (null = not stated)
  let previewExpiredRendered = false; // the expired presentation is already on screen
  // Phase 3C: the dated evidence's own deadline, aged locally the same way, so an
  // OPEN dated before/after expires with no click (the response carries expires_at).
  let previewDatedDeadline = null;
  let previewDatedExpiredRendered = false;

  const previewLifetimeMs = (data) => {
    const deadline = Date.parse(data?.observed?.expires_at ?? '');
    const server = Date.parse(data?.server_time ?? '');
    if (!Number.isFinite(deadline) || !Number.isFinite(server)) return null;
    return Math.max(0, deadline - server);      // remaining lifetime at response time
  };

  // The state of the evidence behind a response. A removal control may only be
  // offered on 'fresh': stale evidence, incomplete evidence, or a response that
  // states no freshness deadline at all withholds it (missing evidence is never
  // permissive).
  function evidenceState(data, deadline) {
    if (!data) return 'none';
    if (data.evidence_fresh !== true) return 'stale';
    if (data.evidence_complete !== true) return 'incomplete';
    if (!Number.isFinite(deadline)) return 'undated';
    return monotonicNow() >= deadline ? 'expired' : 'fresh';
  }
  const previewState = () => evidenceState(previewData, previewDeadline);
  const previewSelectable = () => previewState() === 'fresh';
  const previewEvidenceExpired = () => ['expired', 'stale'].includes(previewState());

  // The dated evidence's remaining lifetime at response time (mirrors the observed
  // block), so the OPEN dated before/after can expire locally with no interaction.
  const datedLifetimeMs = (data) => {
    const deadline = Date.parse(data?.dated_evidence?.expires_at ?? '');
    const server = Date.parse(data?.server_time ?? '');
    if (!Number.isFinite(deadline) || !Number.isFinite(server)) return null;
    return Math.max(0, deadline - server);
  };
  const previewDatedExpired = () => Number.isFinite(previewDatedDeadline) && monotonicNow() >= previewDatedDeadline;

  // The removal keys a date may currently select: fresh, COMPLETE evidence with a
  // stated deadline that has not passed here (the Worker also withholds stale,
  // incomplete and ambiguous rows).
  const selectableRemovals = (data = previewData, deadline = previewDeadline) => (
    evidenceState(data, deadline) === 'fresh' && Array.isArray(data.removal_candidates)
      ? data.removal_candidates : []);

  // A selection is kept only while the fresh evidence still offers that exact
  // identity/key. When the evidence expires, goes stale or changes (the row key is
  // derived from the Algo event ID and its time), the selection is cleared for
  // that date; every other date's draft is left alone.
  function pruneRemovalSelection(data, date, deadline = previewDeadline) {
    const draft = draftFor(date);
    if (!draft.removals.length) return;
    const eligible = new Set(selectableRemovals(data, deadline));
    draft.removals = draft.removals.filter((key) => eligible.has(key));
  }

  // Expiry clears the selected date's selection outright (a late response can never
  // re-add it: keys only enter a draft from an operator checkbox event).
  function clearRemovalSelection(date = previewDate) {
    const draft = draftFor(date);
    if (!draft.removals.length) return;
    draft.removals = [];
  }

  // A date's selection is valid only while its OWN deadline stands. This runs before
  // a `remove` parameter is sent and on tab resume, so a selection whose supporting
  // evidence expired while another date was open (or while the tab was hidden) is
  // cleared instead of being sent.
  function pruneExpiredSelection(draft) {
    if (!draft || !draft.removals.length) return;
    if (!Number.isFinite(draft.removalDeadline) || monotonicNow() >= draft.removalDeadline) draft.removals = [];
  }
  function revalidateSelections() {
    for (const draft of previewDrafts.values()) pruneExpiredSelection(draft);
  }

  // Age the OPEN preview with no user interaction: once the deadline passes, the
  // removal selection is hidden, this date's selection is cleared and a proposed
  // removal is no longer presented. Idempotent, so the render tick can call it.
  function previewTick() {
    if (!previewData) return;
    // The dated before/after ages on the same tick: once its deadline passes, the
    // panel is re-rendered as expired (no click needed).
    if (previewDatedExpired() && !previewDatedExpiredRendered) {
      previewDatedExpiredRendered = true;
      renderDatedEvidence();
    }
    if (!previewEvidenceExpired()) { previewExpiredRendered = false; return; }
    clearRemovalSelection();
    if (previewExpiredRendered) return;
    previewExpiredRendered = true;
    renderPreview();
  }

  // Recheck on tab resume: revalidate EVERY date's selection against its own
  // deadline (hidden time counts on the monotonic clock), then re-age the open
  // preview and ask the Worker again when its evidence can no longer be trusted.
  function previewRecheck() {
    revalidateSelections();
    if (!previewData) return;
    previewTick();
    if (!previewSelectable()) loadPreview();
  }

  const pad2 = (n) => String(n).padStart(2, '0');
  const previewClock = (seconds) => {
    const ofDay = ((Math.trunc(seconds) % 86400) + 86400) % 86400;
    return `${pad2(Math.floor(ofDay / 3600))}:${pad2(Math.floor((ofDay % 3600) / 60))}:${pad2(ofDay % 60)}`;
  };
  const previewSeconds = (value) => {
    const m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(String(value ?? '').trim());
    if (!m) return null;
    const hours = Number(m[1]); const minutes = Number(m[2]); const secs = m[3] === undefined ? 0 : Number(m[3]);
    if (hours > 23 || minutes > 59 || secs > 59) return null;
    return hours * 3600 + minutes * 60 + secs;
  };
  const previewApplyLead = (seconds) => {
    if (seconds === null) return { time: null, dayOffset: 0 };
    const prior = seconds - PREVIEW_LEAD_SECONDS;
    return { time: previewClock(prior), dayOffset: prior < 0 ? -1 : 0 };
  };
  // Normalized identity token, used only to evaluate the owner-approved
  // correspondence; it never creates a pairing on its own.
  const previewIdentity = (value) => String(value ?? '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '');
  // The Algo event identifier (`evid`): a bounded, non-empty scalar token compared
  // EXACTLY (no case folding, no punctuation stripping), mirroring the Worker's
  // previewEventId(). A label or period name is never an identity.
  const PREVIEW_EVID_MAX = 40;
  const previewEventId = (value) => {
    if (typeof value === 'number') {
      if (!Number.isFinite(value)) return null;
      const token = String(value).trim();
      return token || null;
    }
    if (typeof value !== 'string') return null;
    const token = value.trim();
    return token && token.length <= PREVIEW_EVID_MAX ? token : null;
  };
  function previewDefaultDate() {
    if (lastData) return deviceToday(lastData, elapsedSeconds());
    const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
    const pick = (type) => (parts.find((part) => part.type === type) || {}).value || '';
    return `${pick('year')}-${pick('month')}-${pick('day')}`;
  }

  // Reflect the selected date's own choice on the source buttons.
  function syncChoiceButtons() {
    const choice = currentChoice();
    document.querySelectorAll('.epChoice').forEach((button) => {
      button.setAttribute('aria-pressed', String((button.dataset.choice || PREVIEW_DEFAULT_CHOICE) === choice));
    });
  }

  // Switch to a date. Each date keeps its own draft (a never-seen date opens with
  // the default choice) and the prior date's preview is hidden immediately while
  // the new one loads; an in-flight response for a superseded date is ignored.
  function selectPreviewDate(date) {
    if (date === previewDate) return;
    previewDate = date;
    previewData = null;
    previewDeadline = null;
    previewExpiredRendered = false;
    previewDatedDeadline = null;
    previewDatedExpiredRendered = false;
    previewError = null;
    previewLoading = true;
    syncChoiceButtons();
    renderPreview();
  }

  async function loadPreview() {
    const input = $('epPreviewDate');
    if (input && input.value) selectPreviewDate(input.value);
    if (!previewDate) {
      previewDate = previewDefaultDate();
      if (input) input.value = previewDate;
    }
    const requestDate = previewDate;
    const token = (previewRequestSeq += 1);
    const issuedAt = monotonicNow();
    previewLoading = true;
    previewError = null;
    renderPreview();
    // A selection whose supporting evidence expired while another date was open is
    // cleared here, BEFORE the `remove` parameter is built: it is never sent.
    const draft = draftFor(requestDate);
    pruneExpiredSelection(draft);
    const query = new URLSearchParams({ date: requestDate });
    for (const key of draft.removals) query.append('remove', key);
    // Phase 3C: the exact capture reference and the event id to project. The Worker
    // reads the dated evidence by that reference (never the Today's bells cache).
    const capture = ($('epPreviewCapture')?.value || '').trim();
    if (capture) query.set('capture', capture);
    const targetEvent = ($('epPreviewEvent')?.value || '').trim();
    if (targetEvent) query.set('event', targetEvent);
    try {
      const data = await api(`/admin/eaglepage/schedule_preview?${query.toString()}`);
      if (token !== previewRequestSeq) return;   // superseded by a newer request
      const lifetime = previewLifetimeMs(data);
      const deadline = lifetime === null ? null : issuedAt + lifetime;
      previewData = data;
      previewDeadline = deadline;
      const datedLifetime = datedLifetimeMs(data);
      previewDatedDeadline = datedLifetime === null ? null : issuedAt + datedLifetime;
      previewDatedExpiredRendered = previewDatedExpired();
      previewError = null;
      // Keep the deadline with this date's draft, so the selection can be
      // revalidated later even after another date has been open. A response that
      // arrives already past its deadline (a late response) never revives a
      // selection: the selection is cleared, not pruned back in.
      draft.removalDeadline = deadline;
      const state = evidenceState(data, deadline);
      if (state !== 'fresh') clearRemovalSelection(requestDate);
      else pruneRemovalSelection(data, requestDate, deadline);
      previewExpiredRendered = state === 'expired' || state === 'stale';
    } catch (error) {
      if (token !== previewRequestSeq) return;   // a superseded error is ignored
      previewError = (error && error.message) ? error.message : String(error);
    }
    previewLoading = false;
    renderPreview();
  }

  $('epRefresh')?.addEventListener('click', () => load());
  const PREVIEW_STATE_CLASS = {
    available: 'good', empty: '', break: 'warn', not_session: 'warn', unpublished: 'warn',
    unavailable: 'warn', not_observed_for_date: 'warn', not_polled: 'warn', pending: 'warn',
    explicit: '', operator_defined: '',
  };
  const previewStateTag = (state) => tag(String(state || '—'), PREVIEW_STATE_CLASS[state] || '');

  function renderPreviewSources() {
    const el = $('epPreviewSources');
    if (!el) return;
    // While a NEW date loads, the prior date's preview is hidden — never shown
    // under the new date's heading. A same-date reload (for example a removal
    // checkbox change) keeps the current preview on screen so a checked selection
    // stays visible until the fresh answer arrives.
    if (previewLoading && !previewData) { el.innerHTML = `<p class="epNote">Loading preview for ${h(previewDate || 'the selected date')}…</p>`; return; }
    if (previewError) { el.innerHTML = `<p class="epNote">${tag('Preview unavailable', 'warn')} ${h(previewError)}</p>`; return; }
    if (!previewData) { el.innerHTML = '<p class="epNote">Load a preview to compare the Algo against a proposed source for a date.</p>'; return; }
    const s = previewData.sources || {};
    const o = previewData.observed || {};
    const dc = s.day_context || {};
    const sh = s.schedule_horizon || {};
    const grid = `<div class="epGrid">
      ${stat('Preview date', h(previewData.date), `Device today ${h(previewData.today)}${previewData.is_today ? ' · today' : ''}`)}
      ${stat('EagleNEST source', previewStateTag(s.eaglenest?.state), `${h(s.eaglenest?.source || '—')} · ${h(s.eaglenest?.day_type || '—')} ${h(s.eaglenest?.schedule_key || '')}`)}
      ${stat('PowerSchool source', previewStateTag(s.powerschool?.state), `found ${h(String(s.powerschool?.found))} · in session ${h(String(s.powerschool?.in_session))}${s.powerschool?.bell_schedule_id ? ` · bell ${h(s.powerschool.bell_schedule_id)}` : ''}${s.powerschool?.cycle_day_letter ? ` · ${h(s.powerschool.cycle_day_letter)}` : ''}`)}
      ${stat('Day Context', dc.found ? tag('Found', 'good') : tag('Missing', 'warn'), dc.found ? `${nice(dc.captured_at)} · ${h(dc.readiness_status || '—')}` : h(dc.error || 'no day context for this date'))}
      ${stat('Schedule Horizon', sh.found ? tag('Found', 'good') : tag('Missing', 'warn'), `${sh.bell_published ? 'bell published' : 'bell not published'}${sh.custom ? ' · custom' : ''}`)}
      ${stat('Algo evidence', previewStateTag(o.state), `${o.observed_date ? `observed ${h(o.observed_date)}` : 'no observation'}${o.stale && (o.state === 'available' || o.state === 'empty') ? ' · last observed (stale)' : ''}${o.state === 'available' ? ` · ${h(o.count)} rows${o.skipped ? ` · ${h(o.skipped)} skipped` : ''}` : ''}`)}
    </div>`;
    let rows = '';
    if (o.state === 'available' && Array.isArray(o.items)) {
      // Each observed row shows its only identity: the Algo event ID (evid), or
      // that it carries none — a label or a time is never an ID.
      const items = o.items.map((item) => `<li><span class="epBellTime">${h(item.time)}</span> <span class="epBellName">${h(item.name)}</span> <span class="epBellName">· sound unknown · ${item.evid ? `event ID ${h(item.evid)}` : 'no event ID'}</span></li>`).join('');
      rows = `<p class="epNote">Algo evidence for ${h(previewData.date)}${o.stale ? ' — last observed (stale)' : ''}.</p><ul class="epList epBellsList">${items}</ul>`;
    } else if (o.state === 'empty') {
      rows = o.stale
        ? `<p class="epNote">The Algo last reported an empty day for ${h(previewData.date)} — last observed, not current. This is not a read failure.</p>`
        : `<p class="epNote">The Algo reported a verified empty day for ${h(previewData.date)} — this is not a read failure.</p>`;
    } else {
      rows = `<p class="epNote">No Algo evidence is available for ${h(previewData.date)}. Missing data never implies “No bells”.</p>`;
    }
    // Removal selection is offered only while the evidence is fresh, COMPLETE, has a
    // stated deadline that has not passed here, and each row has a unique Algo event
    // ID. A selected row stays listed and checked so the selection can be undone;
    // stale, expired, incomplete, undated or ambiguous evidence withholds it.
    const state = previewState();
    const usableObservation = o.state === 'available' || o.state === 'empty';
    const candidates = selectableRemovals(previewData, previewDeadline);
    const expiredUi = (state === 'expired' || state === 'stale') && usableObservation
      ? `<p class="epNote">${tag('Evidence expired', 'warn')} The Algo observation for ${h(previewData.date)} has aged past its freshness deadline here, so the removal selection is hidden and this date's selection was cleared. Reload the preview for current evidence.</p>`
      : '';
    const incompleteUi = state === 'incomplete' && usableObservation
      ? `<p class="epNote">${tag('Evidence incomplete', 'warn')} The observation is not complete (${o.truncated === true ? `rows were dropped: ${h(o.count)} of ${h(o.total ?? 'unknown')} sent` : 'the report carried no completeness evidence'}), so no Algo event ID can be treated as unique. Rows are shown, but nothing is paired and no removal is offered.</p>`
      : '';
    const undatedUi = state === 'undated' && usableObservation
      ? `<p class="epNote">${tag('Freshness not stated', 'warn')} The response stated no freshness deadline for this observation, so its freshness cannot be verified here. The removal selection is withheld; reload the preview.</p>`
      : '';
    const removalUi = candidates.length ? `<p class="epNote">${tag('Verified removal candidate', 'warn')} Select a row to include it in this date-only preview (nothing is removed on the device). A proposed removal is only offered while the evidence is fresh, complete and inside its deadline, and a selection is cleared when its evidence expires or changes.</p>
      <ul class="epList">${candidates.map((key) => `<li><label class="epPreviewInline"><input type="checkbox" data-removal="${h(key)}" ${currentRemovals().includes(key) ? 'checked' : ''}> ${h(key)}</label></li>`).join('')}</ul>` : '';
    el.innerHTML = `${grid}${rows}${expiredUi}${incompleteUi}${undatedUi}${removalUi}`;
  }

  // --- Schedule draft editor -------------------------------------------------
  // The editable draft is keyed by (HS date, source). EagleNEST and PowerSchool
  // seed their rows from the Worker's read-only comparison (`candidate === true`
  // source-proposal rows only — an observed-only Algo row is NEVER seeded); Custom
  // starts blank. Every draft row is held in memory for this page session and
  // clears on reload. The only editable time is the intended AUDIBLE time in ET;
  // the Algo trigger is derived from it by subtracting the seven-second lead
  // exactly once (an observed Algo trigger is never used as an audible input).
  const DRAFT_ORIGIN_LABELS = { eaglenest: 'EagleNEST', powerschool: 'PowerSchool', custom: 'Custom' };
  // UI-only recognition of a Test Bell row (an affordance for the Exclude/Restore
  // control). It never infers a removal, never touches the Phase 3C capture / event
  // selection / hypothetical-skip request, and is never seeded from observed data.
  // The Worker's identity list (empty) still governs any real removal. A source row
  // is a Test Bell only when its label matches the normalized "Test Bell" EXACTLY —
  // a substring match would mislabel an ordinary period such as "Testing Block". A
  // manually added Test Bell row is marked explicitly (`testBell: true`) and does not
  // rely on this test.
  const previewIsTestBell = (row) => String(row && row.label || '').trim().replace(/\s+/g, ' ').toLowerCase() === 'test bell';
  // The labels shown when a draft-row comparison is withheld. A matching key alone
  // is never enough: the source row must still exist AND its relevant values must
  // still match the original seed.
  const DRAFT_WITHHELD = {
    edited: 'Comparison withheld (edited)',
    source_changed: 'Comparison withheld (source changed)',
    seed_changed: 'Comparison withheld (source changed since seed)',
    source_row_gone: 'Comparison withheld (source row no longer present)',
    expired: 'Comparison withheld (evidence expired)',
    excluded: 'Excluded (preview only)',
  };

  // The rows of the selected source's draft for the selected date.
  function currentDraftRows() {
    const draft = draftFor(previewDate);
    if (currentChoice() === 'custom') return draft.customRows;
    const bucket = draft.sources[currentChoice()];
    return bucket ? bucket.rows : [];
  }

  // Seed a source's draft from the Worker's comparison. Only source-proposal rows
  // (`candidate === true`) are seeded; observed-only Algo rows (source 'device',
  // audible_time null) are excluded. The seed snapshot (key + audible time + label)
  // is retained so a later refresh can prove the row still matches before its
  // comparison is reused.
  function seedRowsFromComparison(source) {
    const cmp = previewData && previewData.choices ? previewData.choices[source] : null;
    const rows = cmp && cmp.comparison && Array.isArray(cmp.comparison.rows)
      ? cmp.comparison.rows.filter((row) => row.candidate === true) : [];
    return rows.map((row, index) => ({
      id: `${source}:${row.key}:${index}`, origin: source, key: row.key,
      seedKey: row.key, seedTime: row.audible_time == null ? null : row.audible_time,
      seedLabel: row.label == null ? null : row.label,
      time: row.audible_time == null ? '' : row.audible_time,
      label: row.label || '', sound: row.sound || null,
      edited: false, excluded: false, testBell: previewIsTestBell(row),
    }));
  }

  // A source is "available" when the Worker returned a usable comparison for it — a
  // real answer (available / empty / break / not-in-session / unpublished). An
  // 'unavailable' source has no data to seed from.
  function sourceAvailable(source) {
    const choice = previewData && previewData.choices ? previewData.choices[source] : null;
    return !!choice && choice.state !== 'unavailable'
      && !!choice.comparison && Array.isArray(choice.comparison.rows);
  }

  function ensureDraftSeeded(source) {
    if (source === 'custom' || source === 'no_bells') return;
    const draft = draftFor(previewDate);
    const bucket = draft.sources[source] || (draft.sources[source] = { rows: [], seeded: false });
    if (bucket.seeded) return;
    // A source with no data is NOT marked seeded, so an untouched draft seeds once
    // the source recovers. Any manual rows the operator added while it was missing
    // are kept and appended after the source rows.
    if (!sourceAvailable(source)) return;
    const manual = bucket.rows.filter((row) => row.seedKey == null);
    bucket.rows = seedRowsFromComparison(source).concat(manual);
    bucket.seeded = true;
  }

  // Reset from source: load the LATEST available source values into the current
  // draft (a full re-seed), or clear the Custom draft to blank. When the source is
  // unavailable there is nothing to reload, so the operator's rows are NOT cleared.
  function resetDraftFromSource() {
    const choice = currentChoice();
    const draft = draftFor(previewDate);
    if (choice === 'custom') { draft.customRows = []; renderPreview(); return; }
    if (!sourceAvailable(choice)) { renderPreview(); return; }
    draft.sources[choice] = { rows: [], seeded: false };
    ensureDraftSeeded(choice);
    renderPreview();
  }
  // The reuse rule for a seeded (EagleNEST/PowerSchool) draft row: reuse the CURRENT
  // Worker comparison only when the source row still exists AND its relevant values
  // still match the original seed. After an edit, an exclusion or a source change
  // the comparison is withheld. A matching key alone is insufficient.
  function draftRowComparison(row) {
    if (row.excluded) return { state: 'excluded' };
    if (row.edited) return { state: 'edited' };
    if (row.origin !== currentChoice()) return { state: 'source_changed' };
    // A stale or expired observation can no longer support a current comparison:
    // withhold the status and delta (the audible and trigger times are preserved).
    if (previewEvidenceExpired()) return { state: 'expired' };
    const cmp = previewData && previewData.choices ? previewData.choices[row.origin] : null;
    const wrow = cmp && cmp.comparison && Array.isArray(cmp.comparison.rows)
      ? cmp.comparison.rows.find((x) => x.key === row.seedKey) : null;
    if (!wrow) return { state: 'source_row_gone' };
    const wTime = wrow.audible_time == null ? null : wrow.audible_time;
    const wLabel = wrow.label == null ? null : wrow.label;
    if (wTime !== row.seedTime || wLabel !== row.seedLabel) return { state: 'seed_changed' };
    return { state: 'reused', row: wrow };
  }

  // Custom rows are authored, so their comparison is the existing in-memory
  // evidence-gated rule (`customComparison`), matched by row key.
  function customComparisonMap(usable, fresh, complete) {
    const map = new Map();
    for (const row of customComparison(usable, fresh, complete)) map.set(row.key, row);
    return map;
  }

  function draftComparisonHtml(choice, row) {
    // An excluded row keeps its place in the editor (so it can be Restored) but its
    // draft comparison is withheld for every source.
    if (row.excluded) return `<span class="epNote">${h(DRAFT_WITHHELD.excluded)}</span>`;
    if (choice === 'custom') {
      const usable = !!(previewData && previewData.observed
        && (previewData.observed.state === 'available' || previewData.observed.state === 'empty'));
      const fresh = usable && previewData.observed.stale !== true;
      const complete = usable && previewData.evidence_complete === true && !previewEvidenceExpired();
      const cmp = customComparisonMap(usable, fresh, complete).get(row.key);
      if (!cmp) return '<span class="epNote">—</span>';
      const delta = Number.isFinite(cmp.delta_seconds) ? (cmp.delta_seconds > 0 ? `+${cmp.delta_seconds}` : String(cmp.delta_seconds)) : '';
      return `${h(PREVIEW_CHANGE_LABELS[cmp.change] || cmp.change || '—')}${delta ? ` <span class="epNote">Δ ${h(delta)}s</span>` : ''}`;
    }
    const cmp = draftRowComparison(row);
    if (cmp.state === 'reused') {
      const delta = Number.isFinite(cmp.row.delta_seconds) ? (cmp.row.delta_seconds > 0 ? `+${cmp.row.delta_seconds}` : String(cmp.row.delta_seconds)) : '';
      return `${h(PREVIEW_CHANGE_LABELS[cmp.row.change] || cmp.row.change || '—')}${delta ? ` <span class="epNote">Δ ${h(delta)}s</span>` : ''}`;
    }
    return `<span class="epNote">${h(DRAFT_WITHHELD[cmp.state] || 'Comparison withheld')}</span>`;
  }

  // The derived Algo trigger: the intended audible time in ET with the seven-second
  // lead subtracted exactly once (both ET dates preserved across midnight).
  function draftTriggerHtml(row) {
    const seconds = previewSeconds(row.time);
    if (seconds === null) return '<span class="epNote">—</span>';
    const lead = previewApplyLead(seconds);
    const prev = lead.dayOffset === -1 ? ' <span class="epNote">(prev. day)</span>' : '';
    return `<span class="epBellTime">${h(lead.time)}</span>${prev}`;
  }
  function renderDraftEditor() {
    const el = $('epPreviewCustom');
    if (!el) return;
    const choice = currentChoice();
    if (!previewData || choice === 'no_bells') { el.hidden = true; el.innerHTML = ''; return; }
    el.hidden = false;
    ensureDraftSeeded(choice);
    const rows = currentDraftRows();
    const sounds = (previewData.sounds && Array.isArray(previewData.sounds.items)) ? previewData.sounds.items : [];
    const options = sounds.map((tone) => `<option value="${h(tone.name)}">${h(tone.name)}</option>`).join('');
    const soundNote = sounds.length ? '' : ' No cached sound inventory is available; sound choices are unavailable.';
    const powerschoolNote = choice === 'powerschool'
      ? ' PowerSchool supplies period times only — it carries no bell rule, so every row is a candidate.' : '';
    const hasTestBell = rows.some((row) => row.testBell);
    const body = rows.map((row, index) => {
      const excluded = row.excluded ? ` ${tag('Excluded (preview only)', 'warn')}` : '';
      const testBellCell = row.testBell
        ? `<button type="button" class="ecButton" data-testbell="${index}">${row.excluded ? 'Restore' : 'Exclude'}</button>${excluded}`
        : '<span class="epNote">—</span>';
      return `<tr data-drow="${index}">
        <td><input type="time" step="1" data-crow="${index}" data-field="time" value="${h(row.time)}"></td>
        <td><input type="text" data-crow="${index}" data-field="label" value="${h(row.label)}" placeholder="Period label"></td>
        <td><select data-crow="${index}" data-field="sound"><option value="">(unknown)</option>${options}</select></td>
        <td data-trigger="${index}">${draftTriggerHtml(row)}</td>
        <td data-cmp="${index}">${draftComparisonHtml(choice, row)}</td>
        <td>${testBellCell}</td>
        <td><button type="button" class="ecButton" data-crow="${index}" data-remove="1">Remove</button></td>
      </tr>`;
    }).join('');
    const resetButton = choice === 'custom'
      ? '<button type="button" id="epPreviewReset" class="ecButton">Clear rows</button>'
      : '<button type="button" id="epPreviewReset" class="ecButton">Reset from source</button>';
    const testBellButton = hasTestBell ? ''
      : '<button type="button" id="epPreviewAddTestBell" class="ecButton">Add Test Bell row</button>';
    el.innerHTML = `<p class="epNote">Draft editor — ${h(DRAFT_ORIGIN_LABELS[choice] || choice)} for ${h(previewDate)}. Editable rows are held in memory for this page session and clear on reload; nothing is saved. The Algo trigger is the intended audible time in ET with the seven-second lead subtracted once.${powerschoolNote}${soundNote}</p>
      <table class="epPreviewTable epDraftTable"><thead><tr><th>Audible (ET)</th><th>Label</th><th>Sound</th><th>Algo trigger</th><th>Comparison</th><th>Test Bell</th><th></th></tr></thead><tbody>${body || '<tr><td colspan="7" class="epNote">No draft rows yet.</td></tr>'}</tbody></table>
      <div class="epDraftActions"><button type="button" id="epPreviewAdd" class="ecButton">Add row</button>${resetButton}${testBellButton}</div>`;
    el.querySelectorAll('select[data-field="sound"]').forEach((select) => {
      const index = Number(select.dataset.crow);
      if (rows[index]) select.value = rows[index].sound || '';
    });
  }

  // Recompute one draft row's derived trigger and comparison cell in place, so
  // typing in a time/label input does not lose focus (the comparison table below
  // is re-rendered separately).
  function updateDraftRowCells(index) {
    const el = $('epPreviewCustom');
    if (!el) return;
    const row = currentDraftRows()[index];
    if (!row) return;
    const trigger = el.querySelector(`[data-trigger="${index}"]`);
    if (trigger) trigger.innerHTML = draftTriggerHtml(row);
    const cmp = el.querySelector(`[data-cmp="${index}"]`);
    if (cmp) cmp.innerHTML = draftComparisonHtml(currentChoice(), row);
  }

  function previewRowsForChoice() {
    if (!previewData) return { rows: [], usable: false };
    if (currentChoice() === 'custom') {
      const usable = previewData.observed?.state === 'available' || previewData.observed?.state === 'empty';
      const fresh = usable && previewData.observed?.stale !== true;
      // ID-based pairing also needs COMPLETE evidence (the Worker withholds the
      // pairing itself; the Custom rows apply the same rule in memory).
      const complete = usable && previewData.evidence_complete === true && !previewEvidenceExpired();
      return { rows: customComparison(usable, fresh, complete), usable };
    }
    if (currentChoice() === 'no_bells') return { rows: [], usable: false };
    const choice = previewData.choices?.[currentChoice()];
    return { rows: choice?.comparison?.rows || [], usable: choice?.comparison?.usable === true };
  }

  // The same evidence-gated rule the Worker uses, applied to in-memory Custom
  // rows: a custom row pairs with a uniquely identified Algo event only through an
  // owner-approved correspondence (`approved_correspondence`) AND an EXACT Algo
  // event ID (`evid`) match — the Worker compares `evid` with `===`, so a label or
  // period name in the entry's `observed` field is never an identity, and a
  // different label on the observed row is irrelevant. Match/Time shift require
  // fresh evidence.
  function customComparison(usable, fresh, complete = true) {
    const observed = Array.isArray(previewData?.observed?.items) ? previewData.observed.items : [];
    const approved = (Array.isArray(previewData?.approved_correspondence) ? previewData.approved_correspondence : [])
      .map((entry) => ({ proposed: previewIdentity(entry?.proposed), observed: previewEventId(entry?.observed) }))
      .filter((entry) => entry.proposed && entry.observed);
    const observedIds = observed.map((item) => previewEventId(item?.evid));
    // An excluded row is kept in the editor for Restore, but it is omitted from the
    // Custom proposal comparison entirely.
    const rows = currentCustomRows().filter((row) => row.excluded !== true).map((row) => {
      const seconds = previewSeconds(row.time);
      const lead = previewApplyLead(seconds);
      return {
        key: row.key, label: row.label || '(custom)', audible_time: seconds === null ? null : previewClock(seconds),
        audible_seconds: seconds, proposed_trigger: lead.time, trigger_day_offset: lead.dayOffset,
        sound: row.sound || null, sound_known: !!row.sound, observed_trigger: null, observed_name: null,
        observed_evid: null, delta_seconds: null,
        change: usable ? 'unverified_candidate' : 'not_observed', candidate: true,
        stale: usable && !fresh,
      };
    });
    if (!usable) return rows;
    // Incomplete evidence can never prove an ID unique: the rows stay visible as
    // unverified candidates and nothing is paired (mirrors the Worker).
    if (!complete) {
      rows.forEach((row) => { row.change = row.audible_seconds === null ? 'missing_time' : 'unverified_candidate'; });
      return rows;
    }
    const pairing = new Map();
    const ambiguous = new Set();
    const claims = new Map();
    rows.forEach((row, index) => {
      if (row.audible_seconds === null) { row.change = 'missing_time'; return; }
      const tokens = [row.key, row.label].map(previewIdentity).filter(Boolean);
      const entries = approved.filter((entry) => tokens.includes(entry.proposed));
      if (!entries.length) { row.change = 'unverified_candidate'; return; }
      const matches = new Set();
      let multiple = entries.length > 1;
      for (const entry of entries) {
        const hits = [];
        // Exact `evid` comparison: a duplicated ID cannot identify one event, and a
        // matching name never establishes a pairing on its own.
        observedIds.forEach((id, oi) => { if (id && id === entry.observed) hits.push(oi); });
        if (hits.length > 1) multiple = true;
        hits.forEach((oi) => matches.add(oi));
      }
      // Multiple possible Algo rows are ambiguous; an approved event that is not
      // observed stays an unverified candidate.
      if (multiple || matches.size > 1) { ambiguous.add(index); row.change = 'ambiguous_match'; return; }
      if (matches.size === 0) { row.change = 'unverified_candidate'; return; }
      const oi = [...matches][0];
      pairing.set(index, oi);
      if (!claims.has(oi)) claims.set(oi, []);
      claims.get(oi).push(index);
    });
    for (const [oi, list] of claims) {
      if (list.length > 1) list.forEach((index) => { ambiguous.add(index); pairing.delete(index); rows[index].change = 'ambiguous_match'; });
    }
    rows.forEach((row, index) => {
      if (ambiguous.has(index)) return;
      const oi = pairing.get(index);
      if (oi === undefined) return;
      const item = observed[oi];
      row.observed_trigger = item.time;
      row.observed_name = item.name || null;
      row.observed_evid = observedIds[oi] || null;
      if (!fresh) { row.change = 'last_observed'; row.stale = true; return; }
      // Observed trigger minus proposed trigger; the proposed trigger is the
      // audible time with the seven-second lead subtracted once (midnight-safe).
      const delta = previewSeconds(item.time) - (row.audible_seconds - PREVIEW_LEAD_SECONDS);
      row.delta_seconds = delta;
      row.change = delta === 0 ? 'match' : 'time_shift';
    });
    return rows;
  }

  // Once the open preview ages past its deadline here, a *current* classification
  // can no longer be presented: a proposed removal is not shown and a match / time
  // shift is shown as last observed — the same rule the Worker applies to a stale
  // observation.
  const PREVIEW_EXPIRED_LABELS = {
    proposed_removal: 'Expired — reload', removal_candidate: 'Expired — reload',
    match: 'Last observed (expired)', time_shift: 'Last observed (expired)',
  };
  function previewRowTag(row) {
    if (previewEvidenceExpired()) {
      const expiredLabel = PREVIEW_EXPIRED_LABELS[row.change];
      if (expiredLabel) return tag(expiredLabel, 'warn');
    }
    // A proposed removal is only displayed while the LOCAL draft still holds that
    // selection and the evidence is usable: a late response whose answer was
    // computed for a selection this page has already cleared cannot display it.
    if (row.change === 'proposed_removal' && !(previewSelectable() && currentRemovals().includes(row.key))) {
      return tag(PREVIEW_CHANGE_LABELS.removal_candidate, PREVIEW_CHANGE_CLASS.removal_candidate);
    }
    return tag(PREVIEW_CHANGE_LABELS[row.change] || row.change || '—', PREVIEW_CHANGE_CLASS[row.change] || '');
  }

  function renderPreviewTable() {
    const el = $('epPreviewResult');
    if (!el) return;
    if (previewLoading && !previewData) { el.innerHTML = ''; return; }
    if (previewError) { el.innerHTML = `<p class="epNote">${h(previewError)}</p>`; return; }
    if (!previewData) { el.innerHTML = ''; return; }
    if (currentChoice() === 'no_bells') {
      el.innerHTML = `<p class="epNote">${tag('No bells (explicit)', '')} “No bells” is selected for ${h(previewData.date)} as an explicit, date-only choice. Nothing is written to the device.</p>`;
      return;
    }
    const { rows } = previewRowsForChoice();
    if (!rows.length) { el.innerHTML = '<p class="epNote">No rows to compare for this source and date.</p>'; return; }
    const body = rows.map((row) => {
      const audible = row.audible_time ? `<span class="epBellTime">${h(row.audible_time)}</span>` : '<span class="epNote">—</span>';
      const proposed = row.proposed_trigger ? h(row.proposed_trigger) : '—';
      const observed = row.observed_trigger ? `<span class="epBellTime">${h(row.observed_trigger)}</span>` : '<span class="epNote">not observed</span>';
      const label = row.label ? h(row.label) : '—';
      const sound = row.sound ? h(row.sound) : (row.source === 'device' ? 'unknown' : 'unverified');
      const delta = Number.isFinite(row.delta_seconds) ? (row.delta_seconds > 0 ? `+${row.delta_seconds}` : String(row.delta_seconds)) : '—';
      const midnight = row.trigger_day_offset === -1 ? ' <span class="epNote">(prev. day)</span>' : '';
      return `<tr><td>${audible}${label !== '—' ? `<div class="epNote">${label}</div>` : ''}</td><td>${proposed}${midnight}</td><td>${observed}</td><td>${sound}</td><td>${delta}</td><td>${previewRowTag(row)}</td></tr>`;
    }).join('');
    const expiredNote = previewEvidenceExpired()
      ? `<p class="epNote">${tag('Evidence expired', 'warn')} These rows are no longer current: the observation aged past its deadline while this preview stayed open. Reload to compare against current evidence.</p>`
      : '';
    // The Worker's comparison is kept as a labelled "Original source comparison"
    // section, separate from the editable draft. For Custom it is the in-memory
    // evidence-gated rule (there is no Worker comparison for operator rows).
    const heading = currentChoice() === 'custom'
      ? '<p class="epNote">Original source comparison — Custom (in-memory)</p>'
      : `<p class="epNote">Original source comparison (as read for ${h(previewData.date)})</p>`;
    el.innerHTML = `${heading}${expiredNote}<table class="epPreviewTable"><thead><tr><th>Audible (ET)</th><th>Proposed trigger</th><th>Observed trigger</th><th>Sound</th><th>Δ (s)</th><th>Change</th></tr></thead><tbody>${body}</tbody></table>`;
  }


  function renderPreviewFlags() {
    const el = $('epPreviewFlags');
    if (!el) return;
    if (previewLoading && !previewData) { el.innerHTML = ''; return; }
    if (!previewData) { el.innerHTML = ''; return; }
    const flags = Array.isArray(previewData.flags) ? previewData.flags : [];
    const notes = Array.isArray(previewData.notes) ? previewData.notes : [];
    const flagRows = flags.map((flag) => `<li>${tag(String(flag.kind).replace(/_/g, ' '), 'warn')} ${h(flag.detail)}</li>`).join('');
    const noteRows = notes.map((note) => `<li>${h(note)}</li>`).join('');
    el.innerHTML = `${flags.length ? `<p class="epNote">Findings</p><ul class="epList epPreviewFlagsList">${flagRows}</ul>` : '<p class="epNote">No findings for this source and date.</p>'}
      <p class="epNote">Notes</p><ul class="epList epPreviewFlagsList">${noteRows}</ul>`;
  }

  // Phase 3C — the read-only dated before/after. It is driven by the exact capture
  // reference an operator supplies (from a supervised Ubuntu capture) and the event
  // id to project. It is PREVIEW ONLY: the observed trigger is the device's own time
  // for that date, and "after" is the hypothetical skip of that one event.
  const DATED_STATE_LABELS = {
    no_capture: 'No capture reference', not_visible: 'Not yet visible — retry',
    expired: 'Evidence expired', malformed: 'Evidence malformed', wrong_date: 'Wrong date',
    wrong_connector: 'Wrong connector', unavailable: 'Evidence unavailable',
    missing: 'Event not scheduled', duplicate: 'Duplicate event ID',
    already_skipped: 'Already skipped', no_target: 'No event selected',
    not_future: 'Date is not in the future',
  };
  function renderDatedEvidence() {
    const el = $('epPreviewDated');
    if (!el) return;
    if (previewLoading && !previewData) { el.innerHTML = ''; return; }
    if (previewError) { el.innerHTML = ''; return; }
    const d = previewData && previewData.dated_evidence;
    if (!d) { el.innerHTML = ''; return; }
    if (d.state === 'none') {
      el.innerHTML = '<p class="epNote">Enter a capture reference (and an event ID) from a supervised Ubuntu capture to see the dated before/after. Read-only — nothing is written.</p>';
      return;
    }
    // A dated panel that was open past its own deadline is presented as expired
    // here (no click needed), so a stale before/after is never shown as current.
    const locallyExpired = d.state === 'ok' && previewDatedExpired();
    if (d.state !== 'ok' || locallyExpired) {
      const label = locallyExpired ? 'Evidence expired' : (DATED_STATE_LABELS[d.state] || d.state);
      const hint = locallyExpired ? ' The dated capture aged past its freshness deadline while this preview was open. Reload the preview for current evidence.' : '';
      el.innerHTML = `<p class="epNote">${tag('Dated evidence — ' + label, 'warn')} ${h(d.reason || '')}${hint} No before/after projection is shown.</p>`;
      return;
    }
    const others = Array.isArray(d.other_bells) && d.other_bells.length
      ? `<ul class="epList epBellsList">${d.other_bells.map((r) => `<li><span class="epBellTime">${h(r.time)}</span> <span class="epBellName">${h(r.name || '')}</span> <span class="epBellName">· ${r.evid ? `event ID ${h(r.evid)}` : 'no event ID'}</span></li>`).join('')}</ul>`
      : '<p class="epNote">No other bells on this date.</p>';
    const eventName = d.before && d.before.name ? d.before.name : '—';
    el.innerHTML = `<p class="epNote">${tag('Preview only — nothing is written', '')} Capture <code>${h(d.capture)}</code> observed ${h(nice(d.observed_at))}.</p>
      <div class="epGrid">
        ${stat('Date (ET)', h(d.date), `capture ${h(d.capture)}`)}
        ${stat('Event', `#${h(d.event_id)}`, h(eventName))}
        ${stat("Observed trigger (that date's read)", `<span class="epBellTime">${h(d.observed_trigger)}</span>`, 'before state')}
        ${stat('If event ' + h(d.event_id) + ' is skipped', tag('Skipped', 'warn'), 'hypothetical — preview only')}
      </div>
      <p class="epNote">Before: event ${h(d.event_id)} scheduled at ${h(d.observed_trigger)}. After (hypothetical): event ${h(d.event_id)} skipped for ${h(d.date)} only; the recurring definition stays on Ubuntu and every other bell below is unchanged.</p>
      <p class="epNote">Other bells on ${h(d.date)} (unchanged):</p>${others}`;
  }

  function renderPreview() { renderPreviewSources(); renderDraftEditor(); renderPreviewTable(); renderDatedEvidence(); renderPreviewFlags(); }

  function startPreview() {
    if (previewStarted) return;
    previewStarted = true;
    const dateInput = $('epPreviewDate');
    if (dateInput) { dateInput.value = previewDefaultDate(); previewDate = dateInput.value; }
    $('epPreviewLoad')?.addEventListener('click', () => loadPreview());
    // Changing the date switches to that date's own draft (default choice on first
    // use) and hides the prior date's preview while the new one loads.
    dateInput?.addEventListener('change', () => loadPreview());
    document.querySelectorAll('.epChoice').forEach((button) => button.addEventListener('click', () => {
      draftFor(previewDate).choice = button.dataset.choice || PREVIEW_DEFAULT_CHOICE;
      syncChoiceButtons();
      renderPreview();
    }));
    $('epPreviewSources')?.addEventListener('change', (event) => {
      const key = event.target?.dataset?.removal;
      if (typeof key !== 'string') return;
      const draft = draftFor(previewDate);
      // A key may only be selected while the fresh evidence offers it; unchecking
      // is always allowed so a fresh selection can be undone.
      const selectable = selectableRemovals().includes(key);
      draft.removals = (event.target.checked && selectable)
        ? Array.from(new Set([...draft.removals, key]))
        : draft.removals.filter((value) => value !== key);
      loadPreview();
    });
    $('epPreviewCustom')?.addEventListener('input', (event) => {
      const target = event.target;
      const index = Number(target?.dataset?.crow);
      const field = target?.dataset?.field;
      const rows = currentDraftRows();
      if (!Number.isInteger(index) || !field || !rows[index]) return;
      rows[index][field] = field === 'sound' ? (target.value || null) : target.value;
      // Any edit withholds the draft-row comparison (the seed no longer matches).
      rows[index].edited = true;
      updateDraftRowCells(index);
      renderPreviewTable(); renderPreviewFlags();
    });
    $('epPreviewCustom')?.addEventListener('click', (event) => {
      const target = event.target;
      if (target?.id === 'epPreviewAdd') {
        const rows = currentDraftRows();
        const id = `custom:${Date.now()}:${rows.length}`;
        rows.push({ id, key: id, origin: currentChoice(), seedKey: null, seedTime: null, seedLabel: null,
          time: '08:00:00', label: '', sound: null, edited: true, excluded: false, testBell: false });
        renderPreview(); return;
      }
      // Add a Test Bell row manually to the current draft using an intended audible
      // time in ET (the trigger is derived). Never seeded from observed data.
      if (target?.id === 'epPreviewAddTestBell') {
        const rows = currentDraftRows();
        const id = `testbell:${Date.now()}:${rows.length}`;
        rows.push({ id, key: id, origin: currentChoice(), seedKey: null, seedTime: null, seedLabel: null,
          time: '', label: 'Test Bell', sound: null, edited: true, excluded: false, testBell: true });
        renderPreview(); return;
      }
      if (target?.id === 'epPreviewReset') { resetDraftFromSource(); return; }
      // Test Bell Exclude/Restore is strictly local to the (date, source) draft: it
      // never creates a proposed removal and never alters the Phase 3C capture,
      // event selection or hypothetical-skip request.
      const testBellIndex = Number(target?.dataset?.testbell);
      if (Number.isInteger(testBellIndex)) {
        const rows = currentDraftRows();
        if (rows[testBellIndex] && rows[testBellIndex].testBell) {
          rows[testBellIndex].excluded = !rows[testBellIndex].excluded;
          renderPreview();
        }
        return;
      }
      const index = Number(target?.dataset?.crow);
      const rows = currentDraftRows();
      if (target?.dataset?.remove === '1' && Number.isInteger(index) && rows[index]) {
        rows.splice(index, 1);
        renderPreview();
      }
    });
    loadPreview();
  }


  authenticate();
})();
