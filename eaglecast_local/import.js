/* EAGLECAST_PHASE4A — local rehearsal: import, ordered preview, publish.
 *
 * Local only: an explicit local API target (meta api-base) and a seeded synthetic
 * super-admin session (?sid=). It loads no Google sign-in and never receives a
 * Google credential or a temporary thumbnail URL — only the rendered private PNG
 * bytes, fetched with the admin session and shown from a blob URL.
 */
(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const API_BASE = (document.querySelector('meta[name="api-base"]')?.content || '').replace(/\/+$/, '') + '/';
  const CHANNEL = 'hs-daily';
  const LOCAL_SID = new URLSearchParams(location.search).get('sid') || '';
  const sid = () => LOCAL_SID || (window.EAGLENEST_AUTH?.getSid?.() || '');
  const url = (path) => new URL(String(path).replace(/^\/+/, ''), API_BASE);
  const h = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const msg = (text, kind = '') => { const e = $('ecMessage'); e.className = `ecMessage ${kind}`.trim(); e.textContent = text; };

  let preview = null;
  // Monotonic token: every loadPreview() bumps it. A superseded load (a newer preview
  // started, or a failure) must never (re-)enable Publish.
  let previewToken = 0;
  const objectUrls = [];
  const clearObjectUrls = () => { while (objectUrls.length) { try { URL.revokeObjectURL(objectUrls.pop()); } catch { /* best effort */ } } };

  function setPublishEnabled(enabled) {
    const btn = $('ecPublish');
    btn.disabled = !enabled;
    btn.title = enabled ? '' : 'Publish is disabled until every preview image has decoded.';
  }

  // Resolve true only once the image has actually DECODED (naturalWidth > 0), false on
  // error or after a bounded wait. It ALWAYS settles, so a superseded preview can
  // never hang the UI.
  function imageDecoded(img) {
    if (img.complete) return Promise.resolve(img.naturalWidth > 0);
    return new Promise((resolve) => {
      img.addEventListener('load', () => resolve(img.naturalWidth > 0), { once: true });
      img.addEventListener('error', () => resolve(false), { once: true });
      setTimeout(() => resolve(false), 10000);
    });
  }

  async function api(path, method = 'GET', payload) {
    const headers = new Headers();
    if (sid()) headers.set('x-admin-session', sid());
    if (payload !== undefined) headers.set('content-type', 'application/json');
    const res = await fetch(url(path), { method, headers, cache: 'no-store', ...(payload !== undefined ? { body: JSON.stringify(payload) } : {}) });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.ok) throw new Error(data?.error || `HTTP ${res.status}`);
    return data;
  }

  async function apiBlob(path) {
    const headers = new Headers();
    if (sid()) headers.set('x-admin-session', sid());
    const res = await fetch(url(path), { headers, cache: 'no-store' });
    if (!res.ok) throw new Error(`asset_http_${res.status}`);
    return res.blob();
  }

  function renderPlan(plan) {
    const video = (plan.video_slides || []).length
      ? `<p class="ecMessage error">Refused: ${plan.video_slides.length} included slide(s) contain video — ${plan.video_slides.map((s) => `#${s.index} "${h(s.title)}"`).join(', ')}.</p>`
      : '';
    $('ecPlan').innerHTML = `
      <p><span class="ecTag">${h(plan.deck.title || plan.deck.deck_id)}</span>
      deck <code>${h(plan.deck.deck_id)}</code> · version <code>${h(plan.deck.version)}</code></p>
      <p>Current revision ${h(plan.current_revision ?? '—')} → proposed ${h(plan.target_revision)} ·
      ${h(plan.include_count)} included · ${h(plan.skip_count)} skipped · ${h(plan.default_seconds)}s per slide</p>
      ${video}`;
  }

  async function loadPlan() {
    msg('Loading the approved deck…');
    try {
      const plan = await api(`/admin/eaglecast/import_plan?channel_id=${encodeURIComponent(CHANNEL)}`);
      renderPlan(plan);
      msg(plan.ready ? 'Plan ready. Import renders the deck server-side.' : 'Plan not ready — see the deck notes above.', plan.ready ? '' : 'error');
    } catch (e) { msg('Unable to load the plan: ' + e.message, 'error'); }
  }

  async function doImport() {
    msg('Importing… rendering every slide server-side.');
    try {
      const result = await api('/admin/eaglecast/import', 'POST', { channel_id: CHANNEL });
      if (result.kind === 'already_published') {
        const why = result.reason === 'content_unchanged' ? 'the deck content already matches the live revision' : 'this import already completed';
        msg(`No new revision: ${why}.`, 'success');
        await loadPlan();
        return;
      }
      // "Preview is ready" is reported by loadPreview ONLY once every staged image
      // has decoded; here we only confirm the staged revision.
      msg(`Imported as revision ${result.revision} (${result.retry ? 'retry of the same operation' : 'new draft'}).`, 'success');
      await loadPreview(result.revision);
    } catch (e) { msg('Import failed: ' + e.message, 'error'); }
  }

  async function loadPreview(revision) {
    const token = ++previewToken;
    clearObjectUrls();
    preview = null;
    $('ecPreviewCard').hidden = false;
    $('ecSkipped').innerHTML = '';
    $('ecSlides').innerHTML = '<p class="ecMuted">Loading preview…</p>';
    setPublishEnabled(false);
    let data;
    try {
      data = await api(`/admin/eaglecast/import_preview?channel_id=${encodeURIComponent(CHANNEL)}&revision=${encodeURIComponent(revision)}`);
    } catch (e) {
      // A preview FAILURE keeps Publish disabled.
      if (token === previewToken) { $('ecSlides').innerHTML = `<p class="ecMessage error">Preview failed: ${h(e.message)}</p>`; setPublishEnabled(false); }
      return;
    }
    if (token !== previewToken) return; // a newer preview started while loading
    $('ecPreviewStatus').className = `ecTag ${data.ready ? 'good' : 'warn'}`;
    $('ecPreviewStatus').textContent = data.ready ? 'ready' : (data.import_status || data.status);
    $('ecPreviewMeta').innerHTML = `Revision ${h(data.revision)} (<code>${h(data.revision_id)}</code>) · ${h(data.staged_count)}/${h(data.asset_count)} staged · expected active revision ${h(data.expected_active_revision)}<br>manifest sha256 <code>${h(data.manifest_sha256)}</code>`;
    const cards = [];
    for (const item of data.items) {
      let blob;
      try {
        blob = await apiBlob(`/admin/eaglecast/import_asset/${encodeURIComponent(data.revision_id)}/${encodeURIComponent(item.file)}?channel_id=${encodeURIComponent(CHANNEL)}`);
      } catch (e) {
        if (token === previewToken) { $('ecSlides').innerHTML = `<p class="ecMessage error">Preview failed: ${h(e.message)}</p>`; setPublishEnabled(false); }
        return;
      }
      if (token !== previewToken) return; // a newer preview started while fetching
      const objectUrl = URL.createObjectURL(blob);
      objectUrls.push(objectUrl);
      cards.push(`<figure class="ecSlide"><span class="ecIdx">${h(item.id)}</span><img alt="${h(item.title)}" src="${objectUrl}"><figcaption>${h(item.title)}<div class="ecMuted">${h(item.seconds)}s · ${h(item.bytes)} bytes</div></figcaption></figure>`);
    }
    $('ecSlides').innerHTML = cards.join('');
    $('ecSkipped').innerHTML = (data.skipped || []).length
      ? data.skipped.map((s) => `<li class="ecSkipped">#${h(s.index)} ${h(s.title)}</li>`).join('')
      : '<li>None</li>';
    // Publish stays disabled until THIS preview's images have all DECODED. The token is
    // re-checked after the wait so a newer preview can never enable Publish.
    const imgs = Array.from($('ecSlides').querySelectorAll('img'));
    const decoded = await Promise.all(imgs.map(imageDecoded));
    if (token !== previewToken) return; // superseded while decoding
    const allDecoded = decoded.length > 0 && decoded.every(Boolean);
    preview = data;
    setPublishEnabled(Boolean(data.ready) && allDecoded);
    // Report readiness ONLY after every staged image has decoded. A failed or
    // superseded decode never reports "Preview is ready" and never enables Publish.
    if (allDecoded && data.ready) msg('Preview is ready.', 'success');
    else if (!allDecoded) msg('Preview images failed to decode — publishing is disabled.', 'error');
  }

  async function doPublish() {
    if (!preview) return;
    if (!window.confirm(`Publish revision ${preview.revision} as the new HS Lobby bulletin?`)) return;
    msg('Publishing…');
    try {
      const result = await api('/admin/eaglecast/import_publish', 'POST', {
        channel_id: CHANNEL,
        revision_id: preview.revision_id,
        manifest_sha256: preview.manifest_sha256,
        expected_active_revision: preview.expected_active_revision
      });
      msg(`Published revision ${result.revision}${result.already_published ? ' (already published)' : ''}.`, 'success');
      await loadPlan();
    } catch (e) {
      const stale = e.message === 'import_confirmation_stale' || e.message === 'import_superseded';
      msg(stale ? 'Confirmation was stale — review the plan and preview again.' : 'Publish failed: ' + e.message, 'error');
      if (stale && preview) { await loadPlan(); await loadPreview(preview.revision); }
    }
  }

  $('ecImport').addEventListener('click', doImport);
  $('ecRefresh').addEventListener('click', loadPlan);
  $('ecPublish').addEventListener('click', doPublish);
  loadPlan();
})();

