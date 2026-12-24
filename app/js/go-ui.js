'use strict';
/**
 * go-ui.js —— 棋盘渲染（Canvas，自适应高分屏）
 * 视觉升级：自然浅木纹底（程序化生成、确定性）、柔和网格、双层棋子阴影、
 * 落子脉冲反馈（playPulse，纯渲染层动画，不影响业务逻辑）
 */
(function (global) {
  const E = global.GoEngine;
  const { BLACK, WHITE } = E;

  const THEMES = {
    light: {
      woodTop: '#e7c98f', woodBottom: '#d6b273', grainDark: 'rgba(122,88,38,.06)', grainLight: 'rgba(255,244,214,.07)',
      vignette: 'rgba(96,68,26,.10)',
      grid: 'rgba(70,52,24,.78)', coord: 'rgba(70,52,24,.55)',
      black: '#161616', blackHi: '#3a3a3a', white: '#faf8f1', whiteRim: 'rgba(120,112,96,.55)',
      lastB: '#f2df9a', lastW: '#4c4c4c', ghost: .55,
      infB: 'rgba(24,44,36,.26)', infW: 'rgba(255,255,255,.5)',
      deadMark: '#c0392b', hint: '#3f9d6e',
    },
    dark: {
      woodTop: '#a1793f', woodBottom: '#8f6a34', grainDark: 'rgba(46,32,10,.10)', grainLight: 'rgba(255,236,196,.05)',
      vignette: 'rgba(0,0,0,.16)',
      grid: 'rgba(38,28,10,.85)', coord: 'rgba(30,24,10,.6)',
      black: '#101010', blackHi: '#343434', white: '#efece2', whiteRim: 'rgba(150,143,128,.6)',
      lastB: '#f2df9a', lastW: '#3c3c3c', ghost: .55,
      infB: 'rgba(8,18,14,.4)', infW: 'rgba(255,255,255,.46)',
      deadMark: '#e2564a', hint: '#5ec491',
    },
  };

  // 9 路星位（含天元）；13/19 路按惯例生成
  function starPoints(size) {
    if (size >= 19) {
      const o = 3, c = size >> 1, m = size - 1 - o;
      const out = [];
      for (const a of [o, c, m]) for (const b of [o, c, m]) out.push([a, b]);
      return out;
    }
    const o = size >= 13 ? 3 : 2;
    const c = size >> 1;
    return [[o, o], [size - 1 - o, o], [o, size - 1 - o], [size - 1 - o, size - 1 - o], [c, c]];
  }
  const PULSE_MS = 230;

  /** 确定性伪随机（木纹每次重绘完全一致） */
  function grainRng(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  class BoardRenderer {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.themeName = 'light';
      this.cssSize = 0;
      this.dpr = 1;
      this.pulse = null;       // {i, start}
      this._lastGame = null;
      this._lastView = null;
      this._raf = null;
    }

    resize(cssSize) {
      cssSize = Math.max(200, Math.round(cssSize));
      this.cssSize = cssSize;
      this.dpr = (global.devicePixelRatio || 1);
      this.canvas.width = Math.round(cssSize * this.dpr);
      this.canvas.height = Math.round(cssSize * this.dpr);
      this.canvas.style.width = cssSize + 'px';
      this.canvas.style.height = cssSize + 'px';
    }

    metrics(size) {
      const W = this.cssSize;
      const pad = W * 0.105;
      const cell = (W - pad * 2) / (size - 1);
      return { pad, cell };
    }

    pointToPx(i, size) {
      const { pad, cell } = this.metrics(size);
      const x = i % size, y = (i / size) | 0;
      return { x: pad + x * cell, y: pad + y * cell };
    }

    hitTest(px, py, size) {
      const { pad, cell } = this.metrics(size);
      const gx = Math.round((px - pad) / cell);
      const gy = Math.round((py - pad) / cell);
      if (gx < 0 || gy < 0 || gx >= size || gy >= size) return -1;
      const jx = pad + gx * cell, jy = pad + gy * cell;
      if (Math.hypot(px - jx, py - jy) > cell * 0.52) return -1;
      return gy * size + gx;
    }

    /** 落子脉冲反馈：重新绘制最近一次 draw 的内容并附带短动画 */
    playPulse(i) {
      if (!this._lastGame) return;
      this.pulse = { i, start: performance.now() };
      if (this._raf) cancelAnimationFrame(this._raf);
      const step = () => {
        if (!this.pulse) return;
        this.draw(this._lastGame, this._lastView);
        if (performance.now() - this.pulse.start < PULSE_MS) {
          this._raf = requestAnimationFrame(step);
        } else {
          this.pulse = null;
          this._raf = null;
          this.draw(this._lastGame, this._lastView);
        }
      };
      this._raf = requestAnimationFrame(step);
    }

    /** 木纹底：浅木渐变 + 程序化年轮纹理 + 边缘暗角（确定性、无随机抖动） */
    _drawWood(ctx, T, W) {
      const grad = ctx.createLinearGradient(0, 0, W * 0.25, W);
      grad.addColorStop(0, T.woodTop);
      grad.addColorStop(1, T.woodBottom);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, W, W);
      // 年轮纹
      const rng = grainRng(20261120);
      const lines = 26;
      for (let k = 0; k < lines; k++) {
        const y0 = rng() * W;
        const amp = 2.5 + rng() * 7;
        const wl = W * (0.28 + rng() * 0.5);
        const phase = rng() * Math.PI * 2;
        const light = rng() < 0.3;
        ctx.beginPath();
        ctx.strokeStyle = light ? T.grainLight : T.grainDark;
        ctx.lineWidth = 0.8 + rng() * 1.6;
        for (let x = 0; x <= W; x += 8) {
          const y = y0 + Math.sin(x / wl * Math.PI * 2 + phase) * amp * Math.sin(Math.PI * x / W);
          if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
      // 边缘暗角，增加沉稳感
      const vig = ctx.createRadialGradient(W / 2, W / 2, W * 0.42, W / 2, W / 2, W * 0.78);
      vig.addColorStop(0, 'rgba(0,0,0,0)');
      vig.addColorStop(1, T.vignette);
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, W, W);
    }

    draw(game, view) {
      const ctx = this.ctx, size = game.size;
      const T = THEMES[this.themeName] || THEMES.light;
      const { pad, cell } = this.metrics(size);
      const W = this.cssSize;
      this._lastGame = game;
      this._lastView = view || {};
      ctx.save();
      ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      ctx.clearRect(0, 0, W, W);

      this._drawWood(ctx, T, W);

      // 局势提示（影响力染色，画在网格下，裁剪到网格内）
      if (view && view.inf) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(pad, pad, cell * (size - 1), cell * (size - 1));
        ctx.clip();
        for (let i = 0; i < view.inf.length; i++) {
          const v = view.inf[i];
          if (v === 0) continue;
          const p = this.pointToPx(i, size);
          ctx.fillStyle = v > 0 ? T.infB : T.infW;
          ctx.fillRect(p.x - cell * 0.5, p.y - cell * 0.5, cell, cell);
        }
        ctx.restore();
      }

      // 网格
      ctx.strokeStyle = T.grid;
      ctx.lineWidth = Math.max(1, cell * 0.032);
      ctx.beginPath();
      for (let k = 0; k < size; k++) {
        ctx.moveTo(pad, pad + k * cell);
        ctx.lineTo(pad + (size - 1) * cell, pad + k * cell);
        ctx.moveTo(pad + k * cell, pad);
        ctx.lineTo(pad + k * cell, pad + (size - 1) * cell);
      }
      ctx.stroke();
      ctx.lineWidth = Math.max(1.5, cell * 0.06);
      ctx.strokeRect(pad, pad, cell * (size - 1), cell * (size - 1));

      // 星位
      ctx.fillStyle = T.grid;
      const hr = Math.max(1.6, cell * 0.085);
      for (const [sx, sy] of starPoints(size)) {
        ctx.beginPath();
        ctx.arc(pad + sx * cell, pad + sy * cell, hr, 0, Math.PI * 2);
        ctx.fill();
      }

      // 坐标（小盘字号稍大，大盘缩小但保持可读）
      ctx.fillStyle = T.coord;
      const coordPx = Math.max(7, Math.min(Math.round(cell * 0.32), 13));
      ctx.font = coordPx + 'px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (let k = 0; k < size; k++) {
        ctx.fillText(E.COLS[k], pad + k * cell, W - pad * 0.42);
        ctx.fillText(String(size - k), pad * 0.42, pad + k * cell);
      }

      // 棋子
      const r = cell * 0.47;
      const scoring = game.phase === 'scoring';
      const now = this.pulse ? performance.now() - this.pulse.start : -1;
      for (let i = 0; i < game.board.length; i++) {
        const c = game.board[i];
        if (c === 0) continue;
        const p = this.pointToPx(i, size);
        const dead = scoring && game.deadSet.has(i);
        const alpha = dead ? 0.4 : 1;
        // 落子脉冲：前几帧轻微放大
        let scale = 1;
        if (this.pulse && this.pulse.i === i && now >= 0 && now < PULSE_MS) {
          const t = now / PULSE_MS;
          scale = 1 + 0.16 * Math.pow(1 - t, 2);   // ease-out 回落
        }
        const rr = r * scale;
        ctx.globalAlpha = alpha;
        // 柔和投影
        ctx.save();
        ctx.shadowColor = 'rgba(48, 32, 8, .32)';
        ctx.shadowBlur = cell * 0.14;
        ctx.shadowOffsetY = cell * 0.07;
        ctx.beginPath();
        ctx.arc(p.x, p.y, rr, 0, Math.PI * 2);
        if (c === BLACK) {
          const g2 = ctx.createRadialGradient(p.x - rr * 0.35, p.y - rr * 0.42, rr * 0.1, p.x, p.y, rr * 1.05);
          g2.addColorStop(0, T.blackHi);
          g2.addColorStop(0.55, T.black);
          g2.addColorStop(1, '#000');
          ctx.fillStyle = g2;
        } else {
          const g2 = ctx.createRadialGradient(p.x - rr * 0.38, p.y - rr * 0.44, rr * 0.12, p.x, p.y, rr * 1.05);
          g2.addColorStop(0, '#ffffff');
          g2.addColorStop(0.62, T.white);
          g2.addColorStop(1, '#dcd6c6');
          ctx.fillStyle = g2;
        }
        ctx.fill();
        ctx.restore();
        // 白子细描边
        if (c === WHITE) {
          ctx.strokeStyle = T.whiteRim;
          ctx.lineWidth = Math.max(1, cell * 0.028);
          ctx.beginPath();
          ctx.arc(p.x, p.y, rr - ctx.lineWidth / 2, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
        // 死子红点标记
        if (dead) {
          ctx.beginPath();
          ctx.arc(p.x + rr * 0.55, p.y - rr * 0.55, Math.max(3, cell * 0.13), 0, Math.PI * 2);
          ctx.fillStyle = T.deadMark;
          ctx.fill();
          ctx.strokeStyle = 'rgba(255,255,255,.85)';
          ctx.lineWidth = 1.5;
          ctx.stroke();
        }
        // 最后一手：对比色圆点 + 细环
        if (!dead && game.lastMove && !game.lastMove.pass && game.lastMove.i === i && game.phase === 'play') {
          if (!(this.pulse && this.pulse.i === i && now >= 0 && now < PULSE_MS * 0.5)) {
            ctx.beginPath();
            ctx.arc(p.x, p.y, r * 0.3, 0, Math.PI * 2);
            ctx.fillStyle = c === BLACK ? T.lastB : T.lastW;
            ctx.fill();
            ctx.beginPath();
            ctx.arc(p.x, p.y, r * 0.62, 0, Math.PI * 2);
            ctx.strokeStyle = c === BLACK ? 'rgba(242,223,154,.5)' : 'rgba(40,40,40,.35)';
            ctx.lineWidth = Math.max(1, cell * 0.04);
            ctx.stroke();
          }
        }
      }

      // 提示点：墨绿双环 + “荐”字标记
      if (view && view.hint >= 0 && game.board[view.hint] === 0 && game.phase === 'play') {
        const p = this.pointToPx(view.hint, size);
        ctx.fillStyle = T.hint;
        ctx.globalAlpha = 0.16;
        ctx.beginPath();
        ctx.arc(p.x, p.y, r * 0.92, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
        ctx.strokeStyle = T.hint;
        ctx.lineWidth = Math.max(1.5, cell * 0.06);
        ctx.beginPath();
        ctx.arc(p.x, p.y, r * 0.92, 0, Math.PI * 2);
        ctx.stroke();
        ctx.lineWidth = Math.max(1, cell * 0.035);
        ctx.beginPath();
        ctx.arc(p.x, p.y, r * 0.66, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = T.hint;
        ctx.font = 'bold ' + Math.max(9, Math.round(cell * 0.42)) + 'px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('荐', p.x, p.y + cell * 0.02);
      }

      // 劫点提示
      if (game.phase === 'play' && game.koPoint >= 0 && game.board[game.koPoint] === 0) {
        const p = this.pointToPx(game.koPoint, size);
        ctx.strokeStyle = T.deadMark;
        ctx.lineWidth = Math.max(1.5, cell * 0.055);
        const s = cell * 0.22;
        ctx.strokeRect(p.x - s, p.y - s, s * 2, s * 2);
      }

      // 待确认落子（幽灵子 + 虚线环）
      if (view && view.pending >= 0 && game.board[view.pending] === 0) {
        const p = this.pointToPx(view.pending, size);
        ctx.globalAlpha = T.ghost;
        ctx.beginPath();
        ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
        ctx.fillStyle = game.turn === BLACK ? T.black : T.white;
        ctx.fill();
        ctx.globalAlpha = 1;
        ctx.setLineDash([Math.max(3, cell * 0.1), Math.max(3, cell * 0.1)]);
        ctx.strokeStyle = game.turn === BLACK ? 'rgba(20,20,20,.6)' : 'rgba(255,255,255,.8)';
        ctx.lineWidth = Math.max(1.2, cell * 0.045);
        ctx.beginPath();
        ctx.arc(p.x, p.y, r * 1.18, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      ctx.restore();
    }
  }

  global.BoardRenderer = BoardRenderer;
  global.__goUiStarPoints = starPoints;
  if (typeof module !== 'undefined' && module.exports) module.exports = { BoardRenderer, starPoints };
})(typeof window !== 'undefined' ? window : globalThis);
