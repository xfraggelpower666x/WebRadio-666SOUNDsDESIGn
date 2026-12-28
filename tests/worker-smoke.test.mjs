import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import worker from "../worker.js";

if (!globalThis.caches) {
  const memory = new Map();
  globalThis.caches = {
    default: {
      async match(request) { return memory.get(request.url) || null; },
      async put(request, response) { memory.set(request.url, response.clone()); }
    }
  };
}

const root = new URL("../public/", import.meta.url);
const mime = new Map([
  [".html", "text/html; charset=UTF-8"],
  [".css", "text/css; charset=UTF-8"],
  [".js", "application/javascript; charset=UTF-8"],
  [".json", "application/json; charset=UTF-8"],
  [".png", "image/png"],
  [".jpg", "image/jpeg"],
  [".jpeg", "image/jpeg"],
  [".webmanifest", "application/manifest+json"]
]);

const ASSETS = {
  async fetch(request) {
    const url = new URL(request.url);
    const path = decodeURIComponent(url.pathname).replace(/^\/+/, "") || "index.html";
    if (path.includes("..")) return new Response("Not found", { status: 404 });
    try {
      const data = await readFile(new URL(path, root));
      const ext = path.includes(".") ? path.slice(path.lastIndexOf(".")) : "";
      return new Response(data, { status: 200, headers: { "content-type": mime.get(ext) || "application/octet-stream" } });
    } catch {
      return new Response("Not found", { status: 404 });
    }
  }
};

const env = { ASSETS, ENABLE_PUBLIC_DEBUG: "false" };
const ctx = { waitUntil() {}, passThroughOnException() {} };

async function request(path, init = {}) {
  const headers = new Headers(init.headers || {});
  if (!headers.has("origin")) headers.set("origin", "https://radio.test");
  if (!headers.has("accept")) headers.set("accept", "application/json, text/html;q=0.9, */*;q=0.8");
  return worker.fetch(new Request(`https://radio.test${path}`, { ...init, headers }), env, ctx);
}

test("health is operational and does not crash", async () => {
  const response = await request("/health");
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.ok, true);
  assert.equal(data.version, "FULLVERSION_RADIO_ONLY_CLEANUP_v1.2.22");
});

test("runtime configuration is read from static assets", async () => {
  const response = await request("/api/runtime-config/status");
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.ok, true);
  assert.equal(data.source, "asset");
  const config = JSON.parse(await readFile(new URL("../public/config/radio-runtime.json", import.meta.url), "utf8"));
  assert.equal(data.version, config.version);
  assert.equal(data.schema, config.schema);
  assert.equal(data.primaryStream, config.primaryStreams[0]);
  assert.equal(data.backupStream, config.backupStreams[0]);
  assert.equal(data.emergencyStream, config.emergencyStreams[0]);
  assert.equal(data.metadataUpstreamCount, config.metadataUpstreams.length);
});

test("Twitch stream uses runtime sources before unique legacy fallbacks", async () => {
  const originalFetch = globalThis.fetch;
  const primary = "https://configured.radio.test/live";
  const legacy = [
    "https://my.idjstream.com:8686/stream",
    "http://my.idjstream.com:8686/stream",
    "https://my.idjstream.com/666soundsdesign/stream",
    "http://my.idjstream.com/666soundsdesign/stream"
  ];
  const twitchEnv = {
    ...env,
    RADIO_CONFIG_KV: {
      async get() { return { primaryStreams: [primary, primary, legacy[0]] }; }
    }
  };
  try {
    await worker.fetch(new Request("https://radio.test/api/runtime-config/status"), twitchEnv, ctx);
    for (const successUrl of [primary, legacy[0], null]) {
      const attempted = [];
      globalThis.fetch = async (url) => {
        attempted.push(url);
        return new Response(url === successUrl ? "audio" : "unavailable", {
          status: url === successUrl ? 200 : 502
        });
      };
      const response = await worker.fetch(new Request("https://radio.test/TWITCH/stream"), twitchEnv, ctx);
      assert.equal(response.status, successUrl ? 200 : 502);
      assert.deepEqual(attempted, successUrl === primary ? [primary] :
        successUrl === legacy[0] ? [primary, legacy[0]] : [primary, ...legacy]);
      if (successUrl) assert.equal(await response.text(), "audio");
      else assert.equal((await response.json()).error, "twitch_stream_proxy_failed");
    }
  } finally {
    globalThis.fetch = originalFetch;
    await request("/api/runtime-config/status");
  }
});



test("metadata proxy maps AutoDJ to LYVRA DJ and preserves a real live DJ", async () => {
  const originalFetch = globalThis.fetch;
  let upstreamPayload = { title: "Test Track", dj: "AutoDJ", listeners: 3, bitrate: 320 };
  globalThis.fetch = async () => new Response(JSON.stringify(upstreamPayload), {
    status: 200,
    headers: { "content-type": "application/json" }
  });
  try {
    const autoResponse = await request("/api/nowplaying");
    assert.equal(autoResponse.status, 200);
    const autoData = await autoResponse.json();
    assert.equal(autoData.dj, "LYVRA DJ");
    assert.equal(autoData.dj_display, "LYVRA DJ");
    assert.equal(autoData.dj_mode, "autodj");

    upstreamPayload = { title: "Live Track", dj: "FragglePower666", listeners: 5, bitrate: 320 };
    const liveResponse = await request("/api/nowplaying");
    assert.equal(liveResponse.status, 200);
    const liveData = await liveResponse.json();
    assert.equal(liveData.dj, "FragglePower666");
    assert.equal(liveData.dj_display, "FragglePower666");
    assert.equal(liveData.dj_mode, "live");
  } finally {
    globalThis.fetch = originalFetch;
  }
});


test("metadata proxy de-duplicates branded titles and prefixes bare titles consistently", async () => {
  const originalFetch = globalThis.fetch;
  let upstreamPayload = {
    title: "666SOUNDSDESIGN - FRAGGELPOWER666 - - Ghost Inside The Line_1",
    dj: "No DJ",
    listeners: 34,
    bitrate: 320
  };
  globalThis.fetch = async () => new Response(JSON.stringify(upstreamPayload), {
    status: 200,
    headers: { "content-type": "application/json" }
  });
  try {
    const brandedResponse = await request("/api/nowplaying");
    const branded = await brandedResponse.json();
    assert.equal(branded.display_title, "666SOUNDsDESIGn - FRAGGELPOWER666 - Ghost Inside The Line_1");
    assert.equal(branded.normalized_title, branded.display_title);
    assert.equal(branded.dj, "LYVRA DJ");
    assert.doesNotMatch(branded.display_title, /666SOUNDsDESIGn.*666SOUNDsDESIGn/i);

    upstreamPayload = { title: "Signal Through The Dark", dj: "AutoDJ", listeners: 5, bitrate: 320 };
    const bareResponse = await request("/api/nowplaying");
    const bare = await bareResponse.json();
    assert.equal(bare.display_title, "LYVRA is alive · 666SOUNDsDESIGn · Signal Through The Dark");

    upstreamPayload = { title: "Neon Memory", artist: "FragglePower666", dj: "Live Ruby", listeners: 5, bitrate: 320 };
    const liveResponse = await request("/api/nowplaying");
    const live = await liveResponse.json();
    assert.equal(live.display_title, "FragglePower666 - Neon Memory");
    assert.equal(live.dj, "Live Ruby");
    assert.equal(live.dj_mode, "live");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("debug endpoints are hidden without debug token", async () => {
  const response = await request("/debug");
  assert.equal(response.status, 404);
  assert.equal((await response.json()).error, "not_found");
});

test("skip compatibility handler exists", async () => {
  const response = await request("/api/skip/status");
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.ok, true);
  assert.equal(data.protectedWriteRoute, "/api/admin/skip");
  assert.equal(data.compatibilityProtection, "player-admin-gate");

  const unauthenticatedWrite = await request("/api/radio/skip", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{}"
  });
  assert.equal(unauthenticatedWrite.status, 401);
  assert.equal((await unauthenticatedWrite.json()).error, "auth_token_missing");
});


test("unknown API and missing assets return real 404 responses", async () => {
  const api = await request("/api/does-not-exist");
  assert.equal(api.status, 404);
  assert.match(api.headers.get("content-type") || "", /application\/json/);
  const asset = await request("/assets/missing.js", { headers: { accept: "application/javascript" } });
  assert.equal(asset.status, 404);
  assert.doesNotMatch(asset.headers.get("content-type") || "", /text\/html/);
});

test("dark dancer html alias is available", async () => {
  const response = await request("/The-Dark-Dancer.html", { headers: { accept: "text/html" } });
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") || "", /text\/html/);
});

test("root and CSS are served from ASSETS", async () => {
  const rootResponse = await request("/", { headers: { accept: "text/html" } });
  assert.equal(rootResponse.status, 200);
  assert.match(rootResponse.headers.get("content-type") || "", /text\/html/);
  const cssResponse = await request("/css/base.css", { headers: { accept: "text/css" } });
  assert.equal(cssResponse.status, 200);
  assert.match(cssResponse.headers.get("content-type") || "", /text\/css/);
});


test("VELUNA is canonical and AMARIS legacy aliases redirect to /veluna/", async () => {
  for (const path of ["/veluna", "/veluna/", "/VELUNA", "/VELUNA/", "/veluna/index.html", "/VELUNA/index.html"]) {
    const veluna = await request(path, { headers: { accept: "text/html" } });
    assert.equal(veluna.status, 200, path);
    assert.match(veluna.headers.get("content-type") || "", /text\/html/, path);
    assert.equal(veluna.headers.get("x-player-mode"), "veluna-lyvra-minimal", path);
    assert.equal(veluna.headers.get("x-veluna-route-lock"), "standalone-only", path);
    const html = await veluna.text();
    assert.match(html, /VELUNA · LYVRA[\s\S]*MINIMAL WEBRADIO/, path);
    assert.match(html, /WORKER AUTO SWITCH/, path);
    assert.match(html, /\/api\/runtime-config\/status/, path);
    assert.match(html, /LYVRA DJ/, path);
    assert.match(html, /veluna-theme\.css/, path);
    assert.doesNotMatch(html, /id="mffApp"|Starting Audio Systems/, path);
  }

  for (const path of ["/amaris", "/amaris/", "/AMARIS", "/AMARIS/", "/amaris/index.html", "/AMARIS/index.html"]) {
    const redirected = await request(path, { headers: { accept: "text/html" }, redirect: "manual" });
    assert.equal(redirected.status, 308, path);
    assert.equal(redirected.headers.get("location"), "/veluna/", path);
    assert.match(redirected.headers.get("cache-control") || "", /max-age=3600/, path);
    assert.equal(redirected.headers.get("x-legacy-route"), "amaris-to-veluna", path);
  }

  const velunaPost = await request("/veluna", { method: "POST", headers: { accept: "application/json" } });
  assert.equal(velunaPost.status, 405);

  const internal = await request("/internal", { headers: { accept: "text/html" } });
  assert.equal(internal.status, 200);
  const internalHtml = await internal.text();
  assert.match(internalHtml, /666SOUNDsDESIGn RADIO/);
  assert.match(internalHtml, /LYVRA DJ/);
  assert.match(internalHtml, /data-veluna-page="internal"/);
  assert.match(internalHtml, /veluna-ui\.js/);
  assert.match(internalHtml, /id="reconnectBtn"/);
  assert.match(internalHtml, /id="skipBtn"/);
  assert.match(internalHtml, /id="discordBtn"/);
  assert.match(internalHtml, /id="internalMessageBtn"/);
  assert.match(internalHtml, /admin-auth-client\.js/);
  assert.match(internalHtml, /skip-control\.js\?v=2026-07-24-autoskip-authority-v2/);
  assert.match(internalHtml, /player-alert-client\.js/);
  assert.match(internalHtml, /messenger-overlay\.js/);
  assert.match(internalHtml, /discord-player-addon-v3\.js\?v=2026-07-19-overlay-inert-v52/);
  assert.match(internalHtml, /S666SkipControl\.skip/);
  assert.match(internalHtml, /S666DiscordPlayerAddonV3\.messagePost/);
  assert.match(internalHtml, /S666Messenger\.open/);
  assert.doesNotMatch(internalHtml, /Admin-Passwort für den Discord Shooter/);

  const rootPlayer = await request("/", { headers: { accept: "text/html" } });
  const rootHtml = await rootPlayer.text();
  assert.match(rootHtml, /Root Main Player/);
  assert.match(rootHtml, /VELUNA PLAYER/);
  assert.doesNotMatch(rootHtml, /VELUNA · LYVRA[\s\S]*MINIMAL WEBRADIO/);
});


test("Internal player loads the shared touch feedback authority", async () => {
  const internal = await request("/internal", { headers: { accept: "text/html" } });
  assert.equal(internal.status, 200);
  const html = await internal.text();
  assert.match(html, /veluna-theme\.css\?v=2026-07-19-overlay-inert-v1226/);
  assert.match(html, /veluna-ui\.js\?v=2026-07-19-touch-feedback-v1225/);
});



test("internal player serves the inert Player Message overlay authorities", async () => {
  const response = await request("/internal", { headers: { accept: "text/html" } });
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html, /player-alert-client\.js\?v=2026-07-19-overlay-inert-v121/);
  assert.match(html, /discord-player-addon-v3\.js\?v=2026-07-19-overlay-inert-v52/);
  assert.match(html, /veluna-theme\.css\?v=2026-07-19-overlay-inert-v1226/);
});
