import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const root = fs.readFileSync('js/addons/discord-player-addon-v3.js', 'utf8');
const mirror = fs.readFileSync('public/js/addons/discord-player-addon-v3.js', 'utf8');

test('Discord player runtime mirrors remain byte-identical', () => {
  assert.equal(root, mirror);
});

test('Discord requests time out through response-body parsing', () => {
  const start = root.indexOf('  async function postJson(');
  const end = root.indexOf('  function ensureStyle()', start);
  const block = root.slice(start, end);
  const bodyRead = block.indexOf('response.json()');
  const race = block.indexOf('Promise.race([request, timeout])');
  assert.ok(bodyRead >= 0 && bodyRead < race);
  assert.ok(block.includes('setTimeout(function () {'));
  assert.ok(block.includes('controller.abort()'));
  assert.ok(block.includes('clearTimeout(timeoutId)'));
});

test('delivery outcomes distinguish skipped, partial, and successful sends', () => {
  const outcomeStart = root.indexOf('  function discordDeliveryOutcome(');
  const outcomeEnd = root.indexOf('  /*', outcomeStart);
  const outcome = root.slice(outcomeStart, outcomeEnd);
  assert.ok(outcome.includes('data.skipped === true'));
  assert.ok(outcome.includes('data.partial === true'));
  assert.ok(outcome.includes('delivery.partial === true'));
  assert.ok(outcome.includes('failed > 0'));
  assert.ok(outcome.includes('delivered === 0'));
  assert.ok(outcome.includes('delivered < count'));
  const classify = new Function(`${outcome}; return discordDeliveryOutcome;`)();
  assert.equal(classify({ ok: true, skipped: true }), 'skipped');
  assert.equal(classify({ ok: true, partial: true, discord: { delivered: 1, failed: 1, count: 2 } }), 'partial');
  assert.equal(classify({ ok: true, discord: { delivered: 1, failed: 0, count: 1 } }), 'success');
  assert.equal(classify({ ok: true, discord: { delivered: 0, failed: 0, count: 0 } }), 'skipped');
  const messageStart = root.indexOf('  async function sendMessageFromOverlay()');
  const messageEnd = root.indexOf('  async function sendNowPlayingFromOverlay()', messageStart);
  const message = root.slice(messageStart, messageEnd);
  assert.ok(message.includes("if (outcome === 'success')"));
  assert.ok(message.includes('Text bleibt erhalten'));
  assert.ok(root.includes("dispatch('s666:discord-state', { phase: discordDeliveryOutcome(data)"));
});

test('watcher only records a changed track after a successful post or known dedupe', () => {
  const start = root.indexOf('  function scheduleWatcher(');
  const end = root.indexOf('  function loadScriptOnce(', start);
  const watcher = root.slice(start, end);
  const post = watcher.indexOf('await postTrackIfChanged(false)');
  const commit = watcher.indexOf('lastTrackKey = current;');
  assert.ok(post >= 0 && commit > post);
  assert.ok(watcher.includes("discordDeliveryOutcome(result) === 'success' || result.reason === 'unchanged'"));
  assert.ok(root.includes("if (discordDeliveryOutcome(result) === 'success') lastPostedKey = key"));
});

test('script loader resolves only loaded nodes and removes failed nodes for retry', () => {
  const start = root.indexOf('  function loadScriptOnce(');
  const end = root.indexOf('  function ensureVelunaMessengerOverlay()', start);
  const loader = root.slice(start, end);
  assert.ok(loader.includes('if (scriptLoads[id]) return scriptLoads[id]'));
  assert.ok(loader.includes("script.getAttribute('data-s666-script-loaded') === '1'"));
  assert.ok(loader.includes("script.readyState === 'loaded' || script.readyState === 'complete'"));
  assert.ok(loader.includes("script.setAttribute('data-s666-script-loaded', '1')"));
  assert.ok(loader.includes("if (script.parentNode) script.parentNode.removeChild(script)"));
  assert.ok(loader.includes('delete scriptLoads[id]'));
});

test('Discord requests retain same-origin endpoints and credentials', () => {
  for (const endpoint of ['/api/discord/message', '/api/discord/manual', '/api/discord/nowplaying']) {
    assert.ok(root.includes(endpoint), endpoint);
  }
  assert.ok(root.includes("credentials: 'same-origin'"));
});
