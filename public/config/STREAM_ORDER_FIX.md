# Stream-Reihenfolge-Korrektur (2026-12-22)

## Live-Befunde vor dem Fix (2026-12-22)
- `https://my.idjstream.com:8686/stream` -> 200 `audio/mpeg` (funktioniert)
- `https://my.idjstream.com/666soundsdesign/stream` -> 502
- `https://my.idjstream.com/8686/stream` -> 502
- `/api/nowplaying` (443) -> 200 JSON
- `/stream`, `/fallback-stream`, `/TWITCH/stream` (443) -> 502, leerer Body,
  `Server: Kestrel`, ohne Worker-Header (d.h. diese Routen werden nicht vom Worker bedient)

## Änderungen (2026-12-22)
1. `config/radio-runtime.json` + `public/config/radio-runtime.json` (v5)
   - `primaryStream` / `emergencyStream` = `https://my.idjstream.com:8686/stream`
   - `primaryStreams` beginnt mit `:8686/stream` (https/http)
   - die 502-Quellen bleiben als später Fallback erhalten
   - `notes`, `updatedAt`, `updatedBy`, `cacheBurst = stream-order-fix-2026-12-22-v1`
2. `worker.js` + `workers/webradio-666soundsdesign-worker/worker.js`
   - `PRIMARY_STREAM_URLS` = `:8686/stream` zuerst, danach `/666soundsdesign/stream`
   - `FALLBACK_STREAM_URLS` = `/666soundsdesign/stream` zuerst, danach `:8686/stream`
   - `DEFAULT_RADIO_RUNTIME_CONFIG.version` = 5 (spiegelt die Config)
   - `proxyTwitchStream` nutzt jetzt `loadRadioRuntimeConfig(request, env)` statt harter URLs
3. `public/TWITCH/index.html` + `TWITCH/index.html`
   - SOURCES: `/stream` -> `/TWITCH/stream` -> `/fallback-stream`
   - Fehler-Event markiert jetzt die tatsächlich gesetzte Quelle (`lastAppliedSource`),
     nicht `pickSource()` (dessen war nach dem Fehlschlag schon der nächste Kandidat)
   - Ticker ohne Dopplung, `aria-live`, `prefers-reduced-motion`, rAF-Stopp bei verstecktem Tab

## Nach dem Deploy prüfen
```
curl -sI https://webradio.666soundsdesign-broadcaster.com/stream
# erwartet: 200/206 mit audio/mpeg, x-radio-proxy: 666soundsdesign-worker
#          x-active-stream-target: my.idjstream.com:8686/stream

curl -sI https://webradio.666soundsdesign-broadcaster.com/TWITCH/stream
curl -sI https://webradio.666soundsdesign-broadcaster.com/fallback-stream
curl -s  https://webradio.666soundsdesign-broadcaster.com/api/runtime-config/status | jq '.primaryStream'

# Live-Stream testweise lesen (erste Bytes)
curl -s -r 0-1023 https://webradio.666soundsdesign-broadcaster.com/stream | head -c 2 | xxd
```
Wenn `/stream` weiter `Server: Kestrel` ohne `x-radio-proxy` liefert, wird die Route
nicht vom Worker bedient -> dann muss die 443-/stream-Route auf den Worker zeigen,
der Worker-Code ist dafür nicht verantwortlich.
