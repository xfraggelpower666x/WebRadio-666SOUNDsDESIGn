// Read-only Pegelbrücke für den bestehenden MiniPlayer-Analyser.
(() => {
  'use strict';
  const allowed = new Set(['https://weblyvra.666soundsdesign-broadcaster.com', 'https://lyvra-living-universe.crisp-siren-2613.chatgpt.site', 'https://webradio.666soundsdesign-broadcaster.com']);
  let subscriber = null, sequence = 0, last = -Infinity, lastGenuinePublish = 0, lastSilentFrameAt = 0, silentFrameCount = 0;
  function send(playing, bands) {
    if (!subscriber) return;
    window.parent.postMessage({ type: 'lyvra:audio:levels', version: 1, sequence: ++sequence, playing, ...bands }, subscriber);
  }
  const zero = { bass: 0, mid: 0, high: 0, energy: 0 };
  function recoverFrequencyData(frequencyData, timeDomainData, minDecibels = -100, maxDecibels = -30) {
    const size = timeDomainData?.length;
    if (!frequencyData?.length || !size || (size & (size - 1)) !== 0 || frequencyData.length < size / 2 || frequencyData.some(value => value > 0) || !Number.isFinite(minDecibels) || !Number.isFinite(maxDecibels) || maxDecibels <= minDecibels) return false;
    const real = new Float64Array(size), imaginary = new Float64Array(size);
    let mean = 0;
    for (let i = 0; i < size; i++) mean += (timeDomainData[i] - 128) / 128;
    mean /= size;
    let windowSum = 0, signalPower = 0;
    for (let i = 0; i < size; i++) {
      const sample = (timeDomainData[i] - 128) / 128 - mean;
      const window = 0.5 * (1 - Math.cos(2 * Math.PI * i / (size - 1)));
      real[i] = sample * window;
      windowSum += window;
      signalPower += sample * sample;
    }
    if (Math.sqrt(signalPower / size) <= 0.001) return false;
    for (let i = 1, j = 0; i < size; i++) {
      let bit = size >> 1;
      while (j & bit) { j ^= bit; bit >>= 1; }
      j ^= bit;
      if (i < j) {
        [real[i], real[j]] = [real[j], real[i]];
        [imaginary[i], imaginary[j]] = [imaginary[j], imaginary[i]];
      }
    }
    for (let length = 2; length <= size; length <<= 1) {
      const angle = -2 * Math.PI / length, stepReal = Math.cos(angle), stepImaginary = Math.sin(angle);
      for (let start = 0; start < size; start += length) {
        let weightReal = 1, weightImaginary = 0;
        for (let offset = 0; offset < length / 2; offset++) {
          const even = start + offset, odd = even + length / 2;
          const productReal = weightReal * real[odd] - weightImaginary * imaginary[odd];
          const productImaginary = weightReal * imaginary[odd] + weightImaginary * real[odd];
          real[odd] = real[even] - productReal;
          imaginary[odd] = imaginary[even] - productImaginary;
          real[even] += productReal;
          imaginary[even] += productImaginary;
          [weightReal, weightImaginary] = [
            weightReal * stepReal - weightImaginary * stepImaginary,
            weightReal * stepImaginary + weightImaginary * stepReal
          ];
        }
      }
    }
    for (let i = 0; i < frequencyData.length; i++) {
      const amplitude = Math.hypot(real[i], imaginary[i]) * 2 / windowSum;
      const decibels = 20 * Math.log10(amplitude);
      frequencyData[i] = Math.max(0, Math.min(255, Math.round((decibels - minDecibels) * 255 / (maxDecibels - minDecibels))));
    }
    return frequencyData.some(value => value > 0);
  }
  window.addEventListener('message', event => {
    const data = event.data;
    if (window.parent === window || event.source !== window.parent || !allowed.has(event.origin) || !data || data.type !== 'lyvra:audio:subscribe' || data.version !== 1 || typeof data.enabled !== 'boolean') return;
    subscriber = data.enabled ? event.origin : null;
    if (subscriber) send(false, zero);
  });
  window.S666AudioLevels = Object.freeze({
    recoverFrequencyData,
    publishVisualFallback(bands) {
      if (!subscriber || document.hidden || !bands || !['bass','mid','high','energy'].every(k=>typeof bands[k]==='number'&&Number.isFinite(bands[k])&&bands[k]>=0&&bands[k]<=1)) return;
      // Separate contract: cannot be mistaken for measured lyvra:audio:levels.
      window.parent.postMessage({type:'lyvra:audio:visual-fallback',version:1,sequence:++sequence,mode:'synthetic',playing:true,...bands},subscriber);
    },
    publish(audio, analyser, data, sampleRate, contextState) {
      if (!subscriber || document.hidden || performance.now() - last < 50) return;
      last = performance.now();
      if (audio.paused || audio.readyState < 3 || contextState !== 'running' || !analyser || !data?.length || !Number.isFinite(sampleRate) || sampleRate <= 0) { send(false, zero); return; }
      const hasFrequencySignal = data.some(value => value > 0);
      if (!hasFrequencySignal) { lastSilentFrameAt = performance.now(); silentFrameCount++; send(false, zero); return; }
      const width = sampleRate / analyser.fftSize;
      function rms(low, high) {
        const start = Math.max(0, Math.floor(low / width));
        const end = Math.min(data.length, Math.ceil(high / width));
        if (start >= end) return 0;
        let sum = 0;
        for (let i = start; i < end; i++) sum += (data[i] / 255) ** 2;
        return Math.min(1, Math.sqrt(sum / (end - start)) * audio.volume);
      }
      const bass = rms(30, 250), mid = rms(250, 2500), high = rms(2500, 10000);
      lastGenuinePublish = performance.now();
      send(!audio.muted, audio.muted ? zero : { bass, mid, high, energy: Math.min(1, (bass * 2 + mid + high) / 4) });
    },
    getDiagnostics() { return Object.freeze({ subscribed: !!subscriber, sequence, lastGenuinePublish, lastSilentFrameAt, silentFrameCount, visible: !document.hidden }); }
  });
  function stop() { send(false, zero); }
  const audio = document.getElementById('radio');
  for (const event of ['pause', 'ended', 'waiting', 'error', 'emptied']) audio?.addEventListener(event, stop);
  document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); });
})();
