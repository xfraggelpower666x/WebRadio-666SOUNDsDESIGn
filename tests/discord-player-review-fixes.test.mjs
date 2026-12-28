import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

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
  assert.ok(root.includes("summary.warning ? 'warning' : 'success'"));
});

test('watcher only records a changed track after a successful post or known dedupe', () => {
  const start = root.indexOf('  function scheduleWatcher(');
  const end = root.indexOf('  function loadScriptOnce(', start);
  const watcher = root.slice(start, end);
  const post = watcher.indexOf("await postTrackIfChanged(false, 'watcher-track-change')");
  const commit = watcher.indexOf('lastTrackKey = current;');
  assert.ok(post >= 0 && commit > post);
  const settled = "(summary.sent && !summary.warning) || (summary.skipped && (result.reason === 'unchanged' || result.reason === 'duplicate track cooldown'))";
  assert.ok(watcher.includes(settled));
  assert.ok(root.includes(`${settled})) lastPostedKey = key`));
});

test('watcher settles Worker dedupe after partial delivery but retries failures and other skips', async () => {
  for (const reason of ['duplicate track cooldown', 'other cooldown', 'unchanged', 'failure']) {
    const responses = [
      { ok: true, partial: true },
      reason === 'failure' ? new Error('network failure') : { ok: true, skipped: true, reason }
    ];
    let requests = 0;
    let tick;
    const context = vm.createContext({
      activeRequestId: 0, lifecycleGeneration: 0, lastPostedKey: '', lastTrackKey: '',
      directPlaybackStarted: true, DIRECT_CATEGORY_IDS: [], VERSION: 'test',
      watcherTimer: 0, watcherRunning: false, lifecycleSuspended: false,
      document: { hidden: false },
      clearTimeout() {},
      setTimeout(callback) { tick = callback; return 1; },
      readTrackFromDom: () => ({ title: 'track' }),
      trackKey: data => data.title,
      lifecycleIsCurrent: generation => generation === 0,
      transportMode: () => 'worker',
      postJson: async () => {
        requests++;
        const response = responses.shift() || { ok: true, skipped: true, reason: 'other cooldown' };
        if (response instanceof Error) throw response;
        return response;
      },
      deliverySummary: result => ({ sent: !result.skipped, skipped: !!result.skipped, warning: !!result.partial })
    });
    const post = root.slice(root.indexOf('  async function postTrackIfChanged('), root.indexOf('  function tryStartupAutoPost()'));
    const watcher = root.slice(root.indexOf('  function scheduleWatcher('), root.indexOf('  function clearScriptLoadEntry('));
    vm.runInContext(`${post}\n${watcher}`, context);
    context.scheduleWatcher(0);
    await tick();
    assert.equal(context.lastPostedKey, '');
    assert.equal(context.lastTrackKey, '');
    await tick();
    const settled = reason === 'duplicate track cooldown' || reason === 'unchanged';
    assert.equal(context.lastPostedKey, settled ? 'track' : '');
    assert.equal(context.lastTrackKey, settled ? 'track' : '');
    await tick();
    assert.equal(requests, settled ? 2 : 3);
  }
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
  assert.ok(root.includes("credentials: 'same-origin'"));
});
