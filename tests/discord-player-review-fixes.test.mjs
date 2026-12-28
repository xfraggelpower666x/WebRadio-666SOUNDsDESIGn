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
  assert.ok(watcher.includes("(summary.sent && !summary.warning) || (summary.skipped && result.reason === 'unchanged')"));
  assert.ok(root.includes("(summary.sent && !summary.warning) || (summary.skipped && result.reason === 'unchanged'))) lastPostedKey = key"));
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

test('Discord requests use Worker endpoints and same-origin credentials regardless of local settings', async () => {
  for (const source of [root, mirror]) {
    for (const [transport, hasTarget] of [[undefined, false], ['direct', false], ['direct', true]]) {
      const calls = [];
      const stored = hasTarget ? JSON.stringify({
        migrated: true,
        categories: [{ id: 'main', webhook: 'https://discord.com/api/webhooks/123/example' }]
      }) : null;
      const document = {
        readyState: 'loading',
        addEventListener() {},
        querySelector(selector) { return selector === '#trackTitle' ? { textContent: 'Test track' } : null; }
      };
      const window = {
        S666_DISCORD_PLAYER_CONFIG: { transport },
        addEventListener() {},
        dispatchEvent() {}
      };
      vm.runInNewContext(source, {
        window, document,
        location: { origin: 'https://radio.example', pathname: '/' },
        localStorage: { length: 0, getItem() { return stored; }, setItem() {} },
        fetch: async (url, options) => {
          calls.push({ url, options });
          return { ok: true, status: 200, json: async () => ({ ok: true }) };
        },
        setTimeout, clearTimeout, AbortController
      });
      const addon = window.S666DiscordPlayerAddonV3;
      assert.equal(addon.transportMode(), 'worker');
      await addon.messagePost('Hello');
      await addon.manualPost();
      await addon.postTrackIfChanged(true, 'test');
      await addon.checkStatus();
      assert.deepEqual(calls.map(call => call.url.split('?')[0]), [
        '/api/discord/message', '/api/discord/manual', '/api/discord/nowplaying', '/api/discord/status'
      ]);
      for (const call of calls) assert.equal(call.options.credentials, 'same-origin');
      assert.equal(JSON.parse(calls[0].options.body).message, 'Hello');
    }
  }
});
