'use strict';
/**
 * go-sound.js —— 落子/提子音效（Web Audio 程序化合成）
 * 声音设计（v1.5 重做）：真实棋子敲木盘是“高频脆响 + 中频木质短共鸣”，没有低音。
 *  - 接触瞬态：2~6ms 带通噪声（4~5kHz）
 *  - 棋子脆响：2.3~2.8kHz 正弦 ping，约 30ms 衰减
 *  - 木盘共鸣：430~900Hz 两层正弦，60~90ms 快速衰减，低增益
 *  - 每次随机 ±4% 音高微调，避免机械感
 * 提子 = 两声脆响；AudioContext 首次手势懒创建（自动播放策略）。
 */
(function (global) {
  let ctx = null;
  let master = null;
  let noiseBuf = null;
  let enabled = true;

  function ensureContext() {
    if (typeof AudioContext === 'undefined' && typeof global.webkitAudioContext === 'undefined') return null;
    if (!ctx) {
      try {
        const AC = global.AudioContext || global.webkitAudioContext;
        ctx = new AC();
        master = ctx.createGain();
        master.gain.value = 1.0;
        master.connect(ctx.destination);
        const len = Math.floor(ctx.sampleRate * 0.01);
        noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
        const d = noiseBuf.getChannelData(0);
        for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
      } catch (e) { ctx = null; }
    }
    if (ctx && ctx.state === 'suspended') { ctx.resume().catch(() => {}); }
    return (ctx && ctx.state === 'running') ? ctx : null;
  }

  /** 正弦 ping：快速衰减，用于棋子脆响与木盘共鸣层 */
  function ping(t, freq, gain, decay) {
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + decay);
    o.connect(g); g.connect(master);
    o.start(t); o.stop(t + decay + 0.02);
  }

  /** 单次“嗒”：瞬态 + 脆响 + 共鸣，无任何低频体 */
  function tok(t, vol, bright) {
    const detune = 0.96 + Math.random() * 0.08; // ±4% 自然感
    // 1) 接触瞬态：6ms 带通噪声
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = (bright ? 5200 : 4200) * detune;
    bp.Q.value = 1.1;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(vol * 1.0, t);
    ng.gain.exponentialRampToValueAtTime(0.001, t + 0.012);
    src.connect(bp); bp.connect(ng); ng.connect(master);
    src.start(t); src.stop(t + 0.008);
    // 2) 棋子脆响（高频玻璃感）
    ping(t, (bright ? 2800 : 2300) * detune, vol * 0.42, 0.028);
    // 3) 木盘共鸣（中频两层，快衰减）
    ping(t + 0.002, (bright ? 900 : 720) * detune, vol * 0.2, 0.06);
    ping(t + 0.004, (bright ? 620 : 460) * detune, vol * 0.14, 0.085);
  }

  /** 落子声 */
  function stone() {
    if (!enabled) return;
    if (!ensureContext()) return;
    try { tok(ctx.currentTime, 0.85, false); } catch (e) { /* 忽略音频异常 */ }
  }

  /** 提子声：两声脆响 */
  function capture() {
    if (!enabled) return;
    if (!ensureContext()) return;
    try {
      const t = ctx.currentTime;
      tok(t, 0.85, true);
      tok(t + 0.06, 0.6, true);
    } catch (e) { /* 忽略 */ }
  }

  /** 停一手/轻提示音（柔和短音） */
  function soft() {
    if (!enabled) return;
    if (!ensureContext()) return;
    try {
      const t = ctx.currentTime;
      const o = ctx.createOscillator();
      o.type = 'triangle';
      o.frequency.setValueAtTime(520, t);
      o.frequency.exponentialRampToValueAtTime(330, t + 0.12);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.18, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
      o.connect(g); g.connect(master);
      o.start(t); o.stop(t + 0.18);
    } catch (e) { /* 忽略 */ }
  }

  function setEnabled(v) { enabled = !!v; }
  function isEnabled() { return enabled; }

  const GoSound = { stone, capture, soft, setEnabled, isEnabled, _ensure: ensureContext };
  global.GoSound = GoSound;
  if (typeof module !== 'undefined' && module.exports) module.exports = GoSound;
})(typeof window !== 'undefined' ? window : globalThis);
