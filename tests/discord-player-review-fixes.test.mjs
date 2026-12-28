import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const root = fs.readFileSync('js/addons/discord-player-addon-v3.js', 'utf8');
const mirror = fs.readFileSync('public/js/addons/discord-player-addon-v3.js', 'utf8');

test('Discord player runtime mirrors remain byte-identical', () => {
  assert.equal(root, mirror);
});

test('Discord requests time out through response-body parsing', () => {
  const start = root.indexOf('  function fetchWithTimeout(');
  const end = root.indexOf('  function lifecycleIsCurrent', start);
  const block = root.slice(start, end);
  const bodyRead = block.indexOf('response.json()');
  const resolution = block.indexOf('resolve({ response: response, data: data })');
  assert.ok(bodyRead >= 0 && bodyRead < resolution);
  assert.ok(block.includes("timer = setTimeout(function () { cancelRequest('timeout'); }, limit)"));
  assert.ok(block.includes('controller.abort()'));
  assert.ok(block.includes('clearTimeout(timer)'));
  assert.ok(block.includes('releaseFetchController(controllerId, entry)'));
});

test('delivery outcomes distinguish skipped, partial, and successful sends', () => {
  const outcomeStart = root.indexOf('  function deliverySummary(');
  const outcomeEnd = root.indexOf('  function releaseFetchController', outcomeStart);
  const outcome = root.slice(outcomeStart, outcomeEnd);
  assert.ok(outcome.includes('data.skipped === true'));
  assert.ok(outcome.includes("data.reason === 'unchanged'"));
  assert.ok(outcome.includes('data.partial === true || data.led === \'warning\' || okCount !== deliveries.length'));
  assert.ok(outcome.includes('summary.sent = okCount > 0'));
  assert.ok(outcome.includes('summary.warning = data.partial === true'));
  const messageStart = root.indexOf('  async function sendMessageFromOverlay()');
  const messageEnd = root.indexOf('  async function sendNowPlayingFromOverlay()', messageStart);
  const message = root.slice(messageStart, messageEnd);
  assert.ok(message.includes('if (summary.skipped || !summary.sent)'));
  assert.ok(message.includes('if (discordDraftRevision === inputRevision && discordDraftState === inputSnapshot)'));
  assert.ok(root.includes("phase: summary.skipped ? 'skipped' : (summary.warning ? 'partial' : 'success')"));
});

test('settings reconciliation preserves the active draft and skipped delivery is warned', () => {
  assert.ok(root.includes('var directSettingsDraftActive = false'));
  assert.ok(root.includes('syncDirectSettingsUi(true)'));
  assert.ok(root.includes('var preserveDraft = directSettingsDraftActive && resetDraft !== true'));
  assert.ok(root.includes('if (label && !preserveDraft) label.value = category.label'));
  assert.ok(root.includes('if (webhook && !preserveDraft) webhook.value = category.webhook'));
  assert.ok(root.includes('directSettingsDraftActive = true'));
  const outcomeStart = root.indexOf('  function deliverySummary(');
  const outcomeEnd = root.indexOf('  function releaseFetchController', outcomeStart);
  const outcome = root.slice(outcomeStart, outcomeEnd);
  assert.ok(outcome.includes('summary.skipped = true;\n      summary.warning = true'));
});

test('watcher only records a changed track after a successful post or known dedupe', () => {
  const start = root.indexOf('  function scheduleWatcher(');
  const end = root.indexOf('  function loadScriptOnce(', start);
  const watcher = root.slice(start, end);
  const post = watcher.indexOf("await postTrackIfChanged(false, 'watcher-track-change')");
  const commit = watcher.indexOf('lastTrackKey = current;');
  assert.ok(post >= 0 && commit > post);
  assert.ok(watcher.includes('(summary.sent && !summary.warning) || knownTrackDedup(result)'));
  assert.ok(root.includes('knownTrackDedup(result)'));
});

test('script loader resolves only loaded nodes and removes failed nodes for retry', () => {
  const start = root.indexOf('  function loadScriptOnce(');
  const end = root.indexOf('  function ensureVelunaMessengerOverlay()', start);
  const loader = root.slice(start, end);
  assert.ok(loader.includes('if (pending.source === requestedSource && pending.forceRecovery === Boolean(forceRecovery)) return pending.promise'));
  assert.ok(loader.includes("script.dataset.s666Loaded === '1'"));
  assert.ok(loader.includes("script.readyState === 'loaded' || script.readyState === 'complete'"));
  assert.ok(loader.includes("script.dataset.s666Loaded = '1'"));
  assert.ok(loader.includes('if (entry.createdByAddon && script && script.parentNode) script.parentNode.removeChild(script)'));
  assert.ok(loader.includes('removeBrokenScript();'));
  assert.ok(loader.includes('clearScriptLoadEntry(id, entry)'));
  assert.ok(root.includes('if (scriptLoads[id] === entry) delete scriptLoads[id]'));
});

test('Discord requests retain same-origin endpoints and credentials', () => {
  for (const endpoint of ['/api/discord/message', '/api/discord/manual', '/api/discord/nowplaying']) {
    assert.ok(root.includes(endpoint), endpoint);
  }
  const postStart = root.indexOf('  async function postJson(');
  const postEnd = root.indexOf('  function ensureStyle(', postStart);
  const post = root.slice(postStart, postEnd);
  assert.ok(post.includes('var requestUrl = path'));
  assert.ok(post.includes("credentials: 'same-origin'"));
  assert.ok(post.includes("transport: 'worker'"));
  assert.equal(post.includes("requestOptions.credentials = 'omit'"), false);
  assert.equal(post.includes('directCategoryState.webhook'), false);
  assert.ok(root.includes("function transportMode() {\n    return 'worker';\n  }"));
});

test('terminal delivery phases remain visible and DISC leaves busy state', () => {
  assert.ok(root.includes("phase: summary.skipped ? 'skipped' : (summary.warning ? 'partial' : 'success')"));
  for (const listener of [
    'public/veluna/index.html',
    'veluna/index.html',
    'worker.js',
    'workers/webradio-666soundsdesign-worker/worker.js',
  ]) {
    const content = fs.readFileSync(listener, 'utf8');
    assert.match(content, /(?:partial|skipped)/);
  }
});

test('explicit cooldown dedupe is settled without layout or artwork synchronization', () => {
  assert.ok(root.includes('function knownTrackDedup(data)'));
  assert.ok(root.includes('/(?:duplicate|dedup|cooldown)/i'));
  assert.doesNotMatch(root, /TRACK_MS|cover.*15s|header.*!important|now-playing.*!important/i);
});
