/* EAGLECAST_PHASE4C — super-admin HS Lobby bulletin import (saved Google Slides source).
 *
 * Production page: it uses the shared EagleNEST admin session (no session token in the
 * URL) and the approved production API base. Saving a URL and importing a preview NEVER
 * change the TV; only the explicit guarded "Publish this revision" moves the slide
 * pointer. The saved source is validated against the approved deck by the Worker.
 */
(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const API_BASE = (document.querySelector('meta[name="api-base"]')?.content || '').replace(/\/+$/, '') + '/';
  const CHANNEL = 'hs-daily';
  const CLIENT_ID = document.querySelector('meta[name="google-client-id"]')?.content || '';
  const sid = () => (window.EAGLENEST_AUTH?.getSid?.() || '');
  const url = (path) => new URL(String(path).replace(/^\/+/, ''), API_BASE);
  const h = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const msg = (text, kind = '') => { const e = $('ecMessage'); e.className = `ecMessage ${kind}`.trim(); e.textContent = text; };

  // `savedSource` is the last saved source the preview is sealed to. `preview` is the
  // publishable review: it is cleared whenever the input is edited, the source is saved
  // or a new import starts, so a stale review can never be published.
  let savedSource = null;
  let preview = null;
  // Monotonic token: a late response to a superseded request is ignored.
  let previewToken = 0;
  const objectUrls = [];
  const clearObjectUrls = () => { while (objectUrls.length) { try { URL.revokeObjectURL(objectUrls.pop()); } catch { /* best effort */ } } };

  function setPublishEnabled(enabled) {
    const btn = $('ecPublish');
    if (!btn) return;
    btn.disabled = !enabled;
    btn.title = enabled ? '' : 'Publish is disabled until every preview image has loaded and decoded.';
  }

  // Break the publish seal: bump the token so any in-flight preview is ignored, drop the
  // publishable preview, and hide the preview card. Returns the NEW token so a caller that
  // needs to carry it across an await (an import) can reserve it up front.
  function clearPreview() {
    previewToken += 1;
    const token = previewToken;
    preview = null;
    clearObjectUrls();
    const card = $('ecPreviewCard');
    if (card) card.hidden = true;
    if ($('ecSlides')) $('ecSlides').innerHTML = '';
    if ($('ecSkipped')) $('ecSkipped').innerHTML = '';
    setPublishEnabled(false);
    return token;
  }

  async function api(path, method = 'GET', payload) {
    const headers = new Headers();
    if (sid()) headers.set('x-admin-session', sid());
    if (payload !== undefined) headers.set('content-type', 'application/json');
    const res = await fetch(url(path), { method, headers, credentials: 'include', cache: 'no-store', ...(payload !== undefined ? { body: JSON.stringify(payload) } : {}) });
    const next = res.headers.get('x-admin-session');
    if (next) window.EAGLENEST_AUTH?.setSid?.(next);
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.ok) throw new Error(data?.error || `HTTP ${res.status}`);
    return data;
  }
  async function apiBlob(path) {
    const headers = new Headers();
    if (sid()) headers.set('x-admin-session', sid());
    const res = await fetch(url(path), { headers, credentials: 'include', cache: 'no-store' });
    if (!res.ok) throw new Error(`asset_http_${res.status}`);
    return res.blob();
  }

  // Resolve true only once the image has actually DECODED (naturalWidth > 0), false on
  // error or after a bounded wait. It always settles.
  function imageDecoded(img) {
    if (img.complete) return Promise.resolve(img.naturalWidth > 0);
    return new Promise((resolve) => {
      img.addEventListener('load', () => resolve(img.naturalWidth > 0), { once: true });
      img.addEventListener('error', () => resolve(false), { once: true });
      setTimeout(() => resolve(false), 10000);
    });
  }

  // ---- Saved source --------------------------------------------------------
  function renderSource(info) {
    savedSource = info.saved ? { source_url: info.saved.source_url, deck_id: info.saved.deck_id } : null;
    const configured = info.google_configured === true;
    $('ecConfig').innerHTML = `Google import configured: <span class="ecTag ${configured ? 'good' : 'warn'}">${configured ? 'yes' : 'no'}</span> · channel <code>${h(info.channel_id)}</code> · adapter <code>${h(info.adapter)}</code>`;
    // Option 1 — the service-account SHARE TARGET (email only, never a key/token) with a Copy
    // button, so the operator can share a new deck after a refused Save.
    const email = String(info.service_account_email || '').trim();
    $('ecServiceEmail').textContent = email || '—';
    const copy = $('ecCopyEmail');
    if (copy) copy.disabled = !email;
    $('ecSavedUrl').textContent = info.saved?.source_url || '—';
    // On reload (and after a save) show the saved CANONICAL URL in the field unless the
    // operator is actively editing it.
    if (info.saved?.source_url && document.activeElement !== $('ecSourceUrl')) $('ecSourceUrl').value = info.saved.source_url;
  }

  async function copyEmail() {
    const email = String($('ecServiceEmail').textContent || '').trim();
    if (!email || email === '—') { msg('No service-account email is configured.', 'error'); return; }
    try {
      if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(email);
      else {
        const range = document.createRange(); range.selectNodeContents($('ecServiceEmail'));
        const selection = getSelection(); selection.removeAllRanges(); selection.addRange(range);
        document.execCommand('copy'); selection.removeAllRanges();
      }
      msg(`Copied ${email} — share the deck with this address as Viewer.`, 'success');
    } catch { msg(`Copy failed. The service-account email is ${email}.`, 'error'); }
  }

  // Operator-facing message for a refused Save, by the mapped Worker error code. Inaccessible
  // decks get Viewer-sharing guidance; configuration and temporary Google failures are distinct.
  function saveFailureMessage(error) {
    const email = String($('ecServiceEmail').textContent || '').trim();
    const share = (email && email !== '—')
      ? `In Google Slides open the deck → Share, add ${email} as Viewer, then press Save URL again.`
      : 'Share the deck with the EagleCast service account as Viewer, then press Save URL again.';
    switch (String(error?.message || '')) {
      case 'import_source_not_readable':
        return `The service account cannot read this deck. ${share} The previously saved source is unchanged.`;
      case 'eaglecast_import_google_not_configured':
        return 'Google import is not configured on the server, so the deck cannot be verified. Ask the system administrator. The previously saved source is unchanged.';
      case 'import_source_read_failed':
        return 'Google did not respond while verifying the deck (temporary failure). Try Save URL again. The previously saved source is unchanged.';
      case 'import_source_not_approved':
        return 'This channel is not an approved Google-import channel. Ask the system administrator. The previously saved source is unchanged.';
      default:
        return `Could not save the source: ${error?.message || error}. The previously saved source is unchanged.`;
    }
  }

  async function loadSource() {
    try {
      const info = await api(`/admin/eaglecast/import_source?channel_id=${encodeURIComponent(CHANNEL)}`);
      renderSource(info);
    } catch (e) { msg('Unable to load the saved source: ' + e.message, 'error'); }
  }

  async function saveSource() {
    const value = $('ecSourceUrl').value.trim();
    if (!value) { msg('Paste a Google Slides URL first.', 'error'); return; }
    // A Save invalidates the current review. Capture the token BEFORE the first await so a late
    // response for a superseded Save (or an in-flight import) can never restore the review or
    // overwrite newer state.
    const token = clearPreview();
    msg('Verifying the deck with the service account…');
    let result;
    try {
      const payload = { channel_id: CHANNEL, source_url: value };
      result = await api('/admin/eaglecast/import_source_save', 'POST', payload);
    } catch (e) {
      if (token !== previewToken) return; // superseded by a newer edit/save/import
      msg(saveFailureMessage(e), 'error');
      return; // the pasted URL is left in place for retry; the saved source is untouched
    }
    if (token !== previewToken) return; // superseded
    savedSource = { source_url: result.saved.source_url, deck_id: result.saved.deck_id };
    $('ecSavedUrl').textContent = result.saved.source_url;
    $('ecSourceUrl').value = result.saved.source_url;
    await loadSource();
    if (token === previewToken) msg('Saved and verified. Import preview to review the new deck, then Publish this revision.', 'success');
  }

  // ---- Import + ordered preview -------------------------------------------
  // No eager deck read: the page performs NO Google Slides/Drive call on load or reload, and the
  // only deck reads happen server-side inside an explicit Import. The preview shows the sealed
  // revision metadata (`#ecPreviewMeta`) instead of a separate Plan card.
  async function doImport() {
    if (!savedSource) { msg('Save a Google Slides URL first — the import uses the saved source.', 'error'); return; }
    // A new import starts: the previous review can no longer be published. Capture the preview
    // token BEFORE the first await so this import owns EXACTLY this token — an obsolete response
    // can never acquire a fresh token or change the current preview, Publish state or status.
    const token = clearPreview();
    msg('Importing from the saved source… rendering every slide server-side.');
    let result;
    try {
      // saved_source mode: the Worker loads the saved source for the channel and
      // re-validates its deck ID against the current allow-list; a body deck_id is ignored.
      result = await api('/admin/eaglecast/import', 'POST', { channel_id: CHANNEL, saved_source: true });
    } catch (e) {
      if (token === previewToken) msg('Import failed: ' + e.message, 'error');
      return;
    }
    if (token !== previewToken) return; // edited, saved, or a newer import superseded this import
    if (result.kind === 'already_published') {
      const why = result.reason === 'content_unchanged' ? 'the deck content already matches the live revision' : 'this import already completed';
      msg(`No new revision: ${why}.`, 'success');
      return;
    }
    // "Preview is ready" is reported by loadPreview ONLY once every staged image
    // has decoded; here we only confirm the staged revision.
    msg(`Imported as revision ${result.revision}${result.retry ? ' (retry of the same operation)' : ''}.`, 'success');
    await loadPreview(result.revision, token); // carry the SAME token across the handoff
  }


  async function loadPreview(revision, token = ++previewToken) {
    // The caller (doImport) reserves the token BEFORE its first await and carries it here, so an
    // obsolete response never acquires a fresh token. A default bump keeps the contract correct
    // for any token-less caller.
    if (token !== previewToken) return; // obsolete
    clearObjectUrls();
    preview = null;
    setPublishEnabled(false);
    $('ecPreviewCard').hidden = false;
    $('ecSkipped').innerHTML = '';
    $('ecSlides').innerHTML = '<p class="ecMuted">Loading preview…</p>';
    let data;
    try {
      data = await api(`/admin/eaglecast/import_preview?channel_id=${encodeURIComponent(CHANNEL)}&revision=${encodeURIComponent(revision)}`);
    } catch (e) {
      if (token === previewToken) { $('ecSlides').innerHTML = `<p class="ecMessage error">Preview failed: ${h(e.message)}</p>`; setPublishEnabled(false); }
      return;
    }
    if (token !== previewToken) return; // a newer review started while loading
    $('ecPreviewStatus').className = `ecTag ${data.ready ? 'good' : 'warn'}`;
    $('ecPreviewStatus').textContent = data.ready ? 'ready' : (data.import_status || data.status);
    // Seal the review to the SAVED SOURCE and this exact revision.
    $('ecPreviewMeta').innerHTML = `Saved source <code>${h(savedSource?.source_url || '')}</code> · revision ${h(data.revision)} (<code>${h(data.revision_id)}</code>) · ${h(data.staged_count)}/${h(data.asset_count)} staged · expected active revision ${h(data.expected_active_revision)}<br>manifest sha256 <code>${h(data.manifest_sha256)}</code>`;
    const cards = [];
    // Fetch every staged image in MANIFEST ORDER.
    for (const item of data.items) {
      let blob;
      try {
        blob = await apiBlob(`/admin/eaglecast/import_asset/${encodeURIComponent(data.revision_id)}/${encodeURIComponent(item.file)}?channel_id=${encodeURIComponent(CHANNEL)}`);
      } catch (e) {
        if (token === previewToken) { $('ecSlides').innerHTML = `<p class="ecMessage error">Preview failed: ${h(e.message)}</p>`; setPublishEnabled(false); }
        return;
      }
      if (token !== previewToken) return;
      const objectUrl = URL.createObjectURL(blob);
      objectUrls.push(objectUrl);
      cards.push(`<figure class="ecSlide"><span class="ecIdx">${h(item.id)}</span><img alt="${h(item.title)}" src="${objectUrl}"><figcaption>${h(item.title)}<div class="ecMuted">${h(item.seconds)}s · ${h(item.bytes)} bytes</div></figcaption></figure>`);
    }
    $('ecSlides').innerHTML = cards.join('');
    $('ecSkipped').innerHTML = (data.skipped || []).length
      ? data.skipped.map((s) => `<li class="ecSkipped">#${h(s.index)} ${h(s.title)}</li>`).join('')
      : '<li>None</li>';
    // Publish stays disabled until EVERY staged image has LOADED and DECODED, checked in
    // manifest order. The token is re-checked after the wait.
    const imgs = Array.from($('ecSlides').querySelectorAll('img'));
    const decoded = [];
    for (const img of imgs) decoded.push(await imageDecoded(img));
    if (token !== previewToken) return; // superseded while decoding
    const allDecoded = decoded.length > 0 && decoded.every(Boolean);
    preview = {
      revision: data.revision, revision_id: data.revision_id, manifest_sha256: data.manifest_sha256,
      expected_active_revision: data.expected_active_revision,
      source_url: savedSource?.source_url || '', deck_id: savedSource?.deck_id || ''
    };
    setPublishEnabled(Boolean(data.ready) && allDecoded);
    // Report readiness ONLY after every staged image has decoded. A failed or
    // superseded decode never reports "Preview is ready" and never enables Publish.
    if (allDecoded && data.ready) msg('Preview is ready.', 'success');
    else if (!allDecoded) msg('Preview images failed to decode — publishing is disabled.', 'error');
  }

  async function doPublish() {
    if (!preview) return;
    if (!window.confirm(`Publish revision ${preview.revision} as the new HS Lobby bulletin? The TV updates on its next sync.`)) return;
    msg('Publishing…');
    try {
      const result = await api('/admin/eaglecast/import_publish', 'POST', {
        channel_id: CHANNEL,
        revision_id: preview.revision_id,
        manifest_sha256: preview.manifest_sha256,
        expected_active_revision: preview.expected_active_revision
      });
      msg(`Published revision ${result.revision}${result.already_published ? ' (already published)' : ''}.`, 'success');
      clearPreview();
    } catch (e) {
      const stale = e.message === 'import_confirmation_stale' || e.message === 'import_superseded';
      msg(stale ? 'Confirmation was stale — import and preview again before publishing.' : 'Publish failed: ' + e.message, 'error');
      if (stale) clearPreview();
    }
  }


  async function authenticate() {
    try {
      const access = await api('/admin/access');
      const role = String(access.role || '').trim().toLowerCase();
      // Mutation-borne page: a read-only View As session must never open it (the menu is
      // hidden in View As too).
      if (access.view_as?.active === true || access.view_as?.read_only === true) {
        const err = new Error('View as Teacher is read-only. Exit View as Teacher to open EagleCast Bulletin Import.');
        err.accessDenied = true; throw err;
      }
      // Super Admin (independent of the new grant) OR an admin-role account holding the
      // effective eaglecast_bulletin_import capability. Both the role and the capability
      // are required for delegated access.
      const canSuper = role === 'super_admin' && access.can?.super_admin === true;
      const canDelegated = role === 'admin' && access.can?.eaglecast_bulletin_import === true;
      if (!canSuper && !canDelegated) {
        const err = new Error('EagleCast Bulletin Import requires an admin account with the EagleCast Bulletin Import permission.');
        err.accessDenied = true; throw err;
      }
      $('ecLogin').hidden = true; $('ecApp').hidden = false;
      await loadSource();
    } catch (e) {
      $('ecLoginStatus').textContent = e.message || String(e);
      if (e?.accessDenied) return; // signed in but not authorized (or read-only View As): do not start sign-in
      let retries = 0;
      while (!window.google?.accounts?.id && retries++ < 60) await new Promise((r) => setTimeout(r, 100));
      if (!window.google?.accounts?.id) { $('ecLoginStatus').textContent = 'Google sign-in could not load.'; return; }
      window.google.accounts.id.initialize({ client_id: CLIENT_ID, callback: async (result) => {
        try {
          const response = await fetch(url('/admin/session/login_google'), { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ id_token: result.credential }).toString(), credentials: 'include' });
          const payload = await response.json();
          if (!response.ok || !payload.ok) throw new Error(payload.error || 'Sign-in failed');
          window.EAGLENEST_AUTH?.setSid?.(payload.sid || response.headers.get('x-admin-session'));
          await authenticate();
        } catch (error) { $('ecLoginStatus').textContent = error.message || String(error); }
      } });
      window.google.accounts.id.renderButton($('g_id_signin'), { theme: 'outline', size: 'large' });
      $('ecLoginStatus').textContent = 'Sign in with your school account.';
    }
  }

  // Editing the URL breaks the review seal — a preview of a different source can never
  // be published.
  $('ecSourceUrl').addEventListener('input', clearPreview);
  $('ecSaveSource').addEventListener('click', saveSource);
  $('ecCopyEmail').addEventListener('click', copyEmail);
  $('ecImport').addEventListener('click', doImport);
  $('ecPublish').addEventListener('click', doPublish);
  authenticate();
})();

