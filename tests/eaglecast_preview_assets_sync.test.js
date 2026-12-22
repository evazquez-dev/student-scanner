// EAGLECAST Display Settings — drift guard for the delivered preview assets.
//
// The Display Settings preview must render with the SAME renderer as the player.
// The preview assets are generated from the canonical player files by
// `tools/eaglecast_preview_sync.cjs`; this test recomputes them and fails if the
// delivered copies drift. Auto-discovered by `npm test` (student-scanner/tests).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { DELIVER_DIR, buildPreviewArtifacts, deliveredPath } = require('../../tools/eaglecast_preview_assets.cjs');

test('the Display Settings preview assets match the canonical player renderer', () => {
  const artifacts = buildPreviewArtifacts();
  for (const [name, expected] of Object.entries(artifacts)) {
    const file = deliveredPath(name);
    assert.ok(fs.existsSync(file), `${DELIVER_DIR}/${name} must exist (run: node tools/eaglecast_preview_sync.cjs)`);
    assert.equal(
      fs.readFileSync(file, 'utf8'),
      expected,
      `${DELIVER_DIR}/${name} has drifted from the canonical player renderer (re-run the sync)`
    );
  }
});

test('the preview host boots the canonical renderer in preview mode (not synced)', () => {
  const boot = fs.readFileSync(deliveredPath('preview-boot.mjs'), 'utf8');
  assert.match(boot, /__EAGLECAST_PREVIEW__\s*=\s*true/);
  assert.match(boot, /import\(['"]\.\/display\.mjs['"]\)/);
  // The sample bell is confined to the preview and clearly labelled.
  assert.match(boot, /SAMPLE DATA/);
});

test('the generated preview page loads the preview host, not the player entry', () => {
  const html = fs.readFileSync(deliveredPath('preview.html'), 'utf8');
  assert.match(html, /<script type="module" src="\.\/preview-boot\.mjs"><\/script>/);
  assert.match(html, /href="\.\/style\.css"/);
});
