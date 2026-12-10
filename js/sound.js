// ==================== 童趣音效与简短中文语音引擎 ====================
(function () {
  let ctx = null;
  let enabled = localStorage.getItem('lele_sound_enabled') !== '0';

  function getCtx() {
    if (!enabled) return null;
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
    }
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    return ctx;
  }

  function tone(freq, start, dur, type = 'sine', vol = 0.16, endFreq = null) {
    const c = getCtx();
    if (!c) return;
    const t0 = c.currentTime + start;
    const osc = c.createOscillator();
    const g = c.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (endFreq) {
      osc.frequency.exponentialRampToValueAtTime(endFreq, t0 + dur);
    }
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(vol, t0 + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g);
    g.connect(c.destination);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  function noiseBurst(start, dur, vol = 0.07, filterFreq = 900) {
    const c = getCtx();
    if (!c) return;
    const t0 = c.currentTime + start;
    const len = Math.floor(c.sampleRate * dur);
    const buf = c.createBuffer(1, len, c.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    const src = c.createBufferSource();
    src.buffer = buf;
    const filt = c.createBiquadFilter();
    filt.type = 'bandpass';
    filt.frequency.value = filterFreq;
    const g = c.createGain();
    g.gain.setValueAtTime(vol, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    src.connect(filt);
    filt.connect(g);
    g.connect(c.destination);
    src.start(t0);
    src.stop(t0 + dur + 0.02);
  }

  const Sound = {
    isEnabled() { return enabled; },
    toggle() {
      enabled = !enabled;
      localStorage.setItem('lele_sound_enabled', enabled ? '1' : '0');
      if (enabled) this.click();
      return enabled;
    },
    click() {
      tone(520, 0, 0.08, 'sine', 0.12, 740);
    },
    upload() {
      tone(523.25, 0, 0.12, 'triangle', 0.15);
      tone(659.25, 0.09, 0.14, 'triangle', 0.16);
      tone(783.99, 0.18, 0.22, 'sine', 0.18);
    },
    orbFly() {
      tone(380, 0, 0.35, 'sine', 0.13, 980);
    },
    chargeHit() {
      tone(660, 0, 0.12, 'triangle', 0.18, 880);
    },
    whistle() {
      // 经典两声童趣汽笛“嘀——嘀——”
      tone(622, 0.0, 0.28, 'triangle', 0.18);
      tone(784, 0.0, 0.28, 'sine', 0.12);
      tone(622, 0.36, 0.45, 'triangle', 0.20);
      tone(784, 0.36, 0.45, 'sine', 0.14);
    },
    chug() {
      // 况且况且加速声
      const offsets = [0, 0.24, 0.46, 0.66, 0.84, 1.0, 1.15, 1.29];
      offsets.forEach((t, i) => {
        noiseBurst(t, 0.13, 0.08, i % 2 === 0 ? 700 : 1200);
      });
    },
    starFanfare() {
      const notes = [523.25, 659.25, 783.99, 1046.5];
      notes.forEach((n, i) => tone(n, i * 0.1, 0.28, 'triangle', 0.18));
      tone(1046.5, 0.42, 0.5, 'sine', 0.18);
    },
    firework() {
      tone(300, 0, 0.25, 'sine', 0.08, 900);
      noiseBurst(0.24, 0.35, 0.11, 1400);
      tone(880, 0.25, 0.2, 'triangle', 0.14, 1320);
    },
    speak(text) {
      if (!enabled || !('speechSynthesis' in window)) return;
      try {
        window.speechSynthesis.cancel();
        const u = new SpeechSynthesisUtterance(text);
        u.lang = 'zh-CN';
        u.rate = 1.05;
        u.pitch = 1.18;
        const voices = window.speechSynthesis.getVoices();
        const zh = voices.find(v => /zh|cmn|Chinese/i.test(v.lang));
        if (zh) u.voice = zh;
        window.speechSynthesis.speak(u);
      } catch (e) {
        // 忽略部分浏览器不支持语音合成
      }
    }
  };

  window.Sound = Sound;
})();
