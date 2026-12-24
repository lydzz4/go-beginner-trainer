'use strict';
/**
 * go-engine.js —— 围棋规则引擎（中国规则·数子法）
 *
 * 设计要点：
 * - 棋盘用一维数组：0=空 1=黑 2=白；索引 i = y*size + x
 * - 坐标名采用围棋惯例：列 A~J（跳过 I），行号自上而下为 size-y，例如 (0,8) -> A1
 * - 劫争采用简单劫规则：提 exactly 1 子且自身成 1 子 1 气时，对方下一手禁止立即回提该点
 * - 终局数子：数子法（子 + 围住的空点），死子先移除后计空，白棋加贴目
 * - 死活自动判定用 Benson 氏“无条件活”算法；终局预标死子用保守启发式（用户可手动切换）
 */
(function (global) {
  const EMPTY = 0, BLACK = 1, WHITE = 2;
  // 围棋坐标惯例：跳过 I（支持 9/13/19 路盘）
  const COLS = 'ABCDEFGHJKLMNOPQRST'.split('');

  function opp(c) { return c === BLACK ? WHITE : BLACK; }

  function fmtNum(v) {
    const r = Math.round(v * 2) / 2;
    return (r % 1 === 0) ? String(r) : r.toFixed(1);
  }

  function makeNeighborTable(size) {
    const n = size * size, t = new Array(n);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const i = y * size + x, a = [];
        if (x > 0) a.push(i - 1);
        if (x < size - 1) a.push(i + 1);
        if (y > 0) a.push(i - size);
        if (y < size - 1) a.push(i + size);
        t[i] = a;
      }
    }
    return t;
  }

  /** 取出包含 start 的同色连通块（链）及其气 */
  function getGroup(board, neighbors, start) {
    const color = board[start];
    const stones = [start];
    const libsSet = new Set();
    const seen = new Set([start]);
    const stack = [start];
    while (stack.length) {
      const cur = stack.pop();
      for (const nb of neighbors[cur]) {
        const v = board[nb];
        if (v === EMPTY) libsSet.add(nb);
        else if (v === color && !seen.has(nb)) { seen.add(nb); stones.push(nb); stack.push(nb); }
      }
    }
    return { stones, libs: Array.from(libsSet), color };
  }

  /**
   * 纯函数：在给定棋盘上模拟“color 在 i 点落子”，不修改原棋盘。
   * 返回 { legal, reason?, board?, captured?, ko2?, group? }
   * 规则次序：先提对方无气之棋（同时提），再判己方是否自杀。
   */
  function simulate(board, neighbors, koPoint, i, color) {
    if (board[i] !== EMPTY) return { legal: false, reason: 'occupied' };
    if (i === koPoint) return { legal: false, reason: 'ko' };
    const b = board.slice();
    b[i] = color;
    const enemy = opp(color);
    // 先收集所有相邻敌链（基于落子后的棋盘、未提子前），气为 0 的同时提出
    const enemyGroups = [];
    const seen = new Set();
    for (const nb of neighbors[i]) {
      if (b[nb] === enemy && !seen.has(nb)) {
        const g = getGroup(b, neighbors, nb);
        for (const s of g.stones) seen.add(s);
        enemyGroups.push(g);
      }
    }
    const captured = [];
    for (const g of enemyGroups) {
      if (g.libs.length === 0) for (const s of g.stones) { b[s] = EMPTY; captured.push(s); }
    }
    const own = getGroup(b, neighbors, i);
    if (own.libs.length === 0) return { legal: false, reason: 'suicide' };
    // 简单劫：恰好提 1 子、自身恰好 1 子 1 气，则对方下一手不能立即回提
    let ko2 = -1;
    if (captured.length === 1 && own.stones.length === 1 && own.libs.length === 1) ko2 = own.libs[0];
    return { legal: true, board: b, captured, ko2, group: own };
  }

  function allChains(board, neighbors, color) {
    const n = board.length, seen = new Uint8Array(n), out = [];
    for (let i = 0; i < n; i++) {
      if (board[i] !== color || seen[i]) continue;
      const g = getGroup(board, neighbors, i);
      for (const s of g.stones) seen[s] = 1;
      out.push(g);
    }
    return out;
  }

  function chainsInAtari(board, neighbors, color) {
    return allChains(board, neighbors, color).filter(c => c.libs.length === 1);
  }

  /** 真（假）眼近似判定：四邻全为己色；斜角异色数内部<2、边角<1 才算真眼 */
  function isTrueEye(board, neighbors, size, i, color) {
    for (const nb of neighbors[i]) if (board[nb] !== color) return false;
    const x = i % size, y = (i / size) | 0;
    let hostile = 0;
    const diags = [[-1, -1], [1, -1], [-1, 1], [1, 1]];
    for (const [dx, dy] of diags) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= size || ny >= size) continue;
      if (board[ny * size + nx] === opp(color)) hostile++;
    }
    const onEdge = (x === 0 || x === size - 1 || y === 0 || y === size - 1);
    return onEdge ? hostile < 1 : hostile < 2;
  }

  /**
   * Benson 氏无条件活棋判定：返回 color 所有“无条件活”链的棋子集合。
   * 区域 = 非 color 点（空点或对方子）的连通块；“包围区域”= 区域内每点都与 color 棋子正交相邻；
   * “要害区域”= 区域内所有空点都是该链的气。链拥有 ≥2 个要害区域 → 无条件活。
   */
  function bensonPassAlive(board, neighbors, size, color) {
    const n = size * size;
    const chains = allChains(board, neighbors, color);
    if (!chains.length) return new Set();
    // 区域划分
    const regions = [];
    const seen = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      if (board[i] === color || seen[i]) continue;
      const pts = [];
      const stack = [i]; seen[i] = 1;
      let enclosed = true;
      while (stack.length) {
        const cur = stack.pop(); pts.push(cur);
        for (const nb of neighbors[cur]) {
          if (board[nb] === color) continue;
          if (!seen[nb]) { seen[nb] = 1; stack.push(nb); }
        }
      }
      for (const p of pts) {
        if (!neighbors[p].some(nb => board[nb] === color)) { enclosed = false; break; }
      }
      if (enclosed) {
        regions.push({ pts, emptyPts: pts.filter(p => board[p] === EMPTY) });
      }
    }
    let aliveIdx = chains.map((c, ci) => ci);
    let liveRegions = regions.map((r, ri) => ri);
    while (true) {
      // 每条链统计要害区域数
      const keep = [];
      for (const ci of aliveIdx) {
        const chain = chains[ci];
        const libSet = new Set(chain.libs);
        let vital = 0;
        for (const ri of liveRegions) {
          const r = regions[ri];
          if (r.emptyPts.length > 0 && r.emptyPts.every(p => libSet.has(p))) vital++;
        }
        if (vital >= 2) keep.push(ci);
      }
      if (keep.length === aliveIdx.length) break; // 收敛
      aliveIdx = keep;
      if (!aliveIdx.length) break;
      // 区域收缩：区域内每点都必须邻接存活链
      const aliveStones = new Set();
      for (const ci of aliveIdx) for (const s of chains[ci].stones) aliveStones.add(s);
      liveRegions = liveRegions.filter(ri =>
        regions[ri].pts.every(p => neighbors[p].some(nb => aliveStones.has(nb))));
      if (!liveRegions.length) { aliveIdx = []; break; }
    }
    const out = new Set();
    for (const ci of aliveIdx) for (const s of chains[ci].stones) out.add(s);
    return out;
  }

  /** 一条链的“私有眼位”：与该链相邻的空点区域，且区域边界棋子全部属于该链（≤9 点） */
  function privateRegionsOfChain(board, neighbors, chain) {
    const own = new Set(chain.stones);
    const visited = new Set();
    const regions = [];
    for (const s of chain.stones) {
      for (const nb of neighbors[s]) {
        if (board[nb] !== EMPTY || visited.has(nb)) continue;
        const pts = [];
        const stack = [nb]; visited.add(nb);
        const borderStones = new Set();
        while (stack.length) {
          const cur = stack.pop(); pts.push(cur);
          for (const nb2 of neighbors[cur]) {
            if (board[nb2] === EMPTY) {
              if (!visited.has(nb2)) { visited.add(nb2); stack.push(nb2); }
            } else borderStones.add(nb2);
          }
        }
        let isPrivate = true;
        for (const b of borderStones) if (!own.has(b)) { isPrivate = false; break; }
        if (isPrivate && pts.length <= 9) regions.push(pts);
      }
    }
    return regions;
  }

  /** 该链能否沿空点走到一条“无条件活”的同色棋（能连回去则不判死） */
  function canReachAliveFriend(board, neighbors, chain, aliveSet) {
    const color = chain.color;
    const seen = new Set(chain.stones);
    for (const l of chain.libs) seen.add(l);
    const stack = [...chain.libs];
    let steps = 0;
    while (stack.length && steps < 250) {
      const cur = stack.pop(); steps++;
      for (const nb of neighbors[cur]) {
        if (seen.has(nb)) continue;
        seen.add(nb);
        const v = board[nb];
        if (v === color) { if (aliveSet.has(nb)) return true; continue; }
        if (v === EMPTY) stack.push(nb);
      }
    }
    return false;
  }

  /** 疑似双活：与气 ≤2 的相邻敌链共享气（避免把双活判成死棋） */
  function sharesLibWithWeakEnemy(board, neighbors, chain) {
    const libSet = new Set(chain.libs);
    const enemy = opp(chain.color);
    for (const s of chain.stones) {
      for (const nb of neighbors[s]) {
        if (board[nb] !== enemy) continue;
        const g = getGroup(board, neighbors, nb);
        if (g.libs.length <= 2) {
          for (const l of g.libs) if (libSet.has(l)) return true;
        }
      }
    }
    return false;
  }

  /** 终局预标死子（保守启发式，仅作起点，UI 允许手动切换） */
  function guessDeadStones(game) {
    const { board, neighbors, size } = game;
    const alive = new Set([
      ...bensonPassAlive(board, neighbors, size, BLACK),
      ...bensonPassAlive(board, neighbors, size, WHITE),
    ]);
    const out = new Set();
    for (const color of [BLACK, WHITE]) {
      for (const chain of allChains(board, neighbors, color)) {
        if (chain.stones.every(s => alive.has(s))) continue;
        const enemy = opp(color);
        // ① 每口气都紧贴对方棋子（被封死）
        if (!chain.libs.every(l => neighbors[l].some(nb => board[nb] === enemy))) continue;
        // ② 有两只以上“私有眼位”不判死
        if (privateRegionsOfChain(board, neighbors, chain).length >= 2) continue;
        // ③ 还能连回活棋不判死；④ 疑似双活不判死
        if (canReachAliveFriend(board, neighbors, chain, alive)) continue;
        if (sharesLibWithWeakEnemy(board, neighbors, chain)) continue;
        for (const s of chain.stones) out.add(s);
      }
    }
    return out;
  }

  /**
   * Bouzy 影响力图：正=黑势，负=白势。
   * 参数随盘面缩放（不传时自动选择）：9 路 4/13（本应用实测校准），
   * 13 路 5/18，19 路 5/21（Bouzy 经典参数）。
   */
  function influenceMap(board, neighbors, size, dil, ero) {
    if (!dil) dil = size <= 9 ? 4 : size <= 13 ? 5 : 5;
    if (!ero) ero = size <= 9 ? 13 : size <= 13 ? 18 : 21;
    const n = board.length;
    let v = new Float32Array(n);
    for (let i = 0; i < n; i++) v[i] = board[i] === BLACK ? 128 : board[i] === WHITE ? -128 : 0;
    for (let d = 0; d < dil; d++) {
      const nv = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        let pos = 0, neg = 0;
        for (const nb of neighbors[i]) {
          if (v[nb] > 0) pos++; else if (v[nb] < 0) neg++;
        }
        nv[i] = v[i] + pos - neg;
      }
      v = nv;
    }
    for (let e = 0; e < ero; e++) {
      const nv = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        if (v[i] === 0) continue;
        let bad = 0;
        for (const nb of neighbors[i]) {
          if (v[i] > 0 ? v[nb] <= 0 : v[nb] >= 0) bad++;
        }
        // 腐蚀在 0 处截断：不能减穿过 0 变成对方势力
        nv[i] = v[i] > 0 ? Math.max(0, v[i] - bad) : Math.min(0, v[i] + bad);
      }
      v = nv;
    }
    return v;
  }

  function coordName(i, size) {
    const x = i % size, y = (i / size) | 0;
    return COLS[x] + (size - y);
  }

  function parseCoord(s, size) {
    const m = /^([A-HJ-T])(\d{1,2})$/.exec(String(s).trim().toUpperCase());
    if (!m) return -1;
    const x = COLS.indexOf(m[1]);
    const y = size - parseInt(m[2], 10);
    if (x < 0 || y < 0 || y >= size) return -1;
    return y * size + x;
  }

  class GoGame {
    constructor(size = 9, komi = 5.5) {
      this.size = size;
      this.komi = komi;
      this.neighbors = makeNeighborTable(size);
      this.board = new Int8Array(size * size);
      this.turn = BLACK;
      this.captures = { 1: 0, 2: 0 };   // 各方提子数
      this.koPoint = -1;                // 当前一手禁着的劫点
      this.moves = [];                  // 历史（供悔棋）
      this.passStreak = 0;
      this.phase = 'play';              // play | scoring | over
      this.lastMove = null;             // {i,color} 或 {pass:true,color}
      this.moveNumber = 0;
      this.deadSet = new Set();         // 数子阶段死子
      this.result = null;
    }

    idx(x, y) { return y * this.size + x; }

    tryMove(i, color = this.turn) {
      return simulate(this.board, this.neighbors, this.koPoint, i, color);
    }

    legalMoves(color = this.turn) {
      const out = [];
      for (let i = 0; i < this.board.length; i++) {
        if (this.board[i] !== EMPTY) continue;
        const t = simulate(this.board, this.neighbors, this.koPoint, i, color);
        if (t.legal) out.push({ i, sim: t });
      }
      return out;
    }

    /** 落子（使用当前轮次）。非法时返回 {legal:false, reason}，不变更任何状态。 */
    play(i) {
      if (this.phase !== 'play') return { legal: false, reason: 'phase' };
      const color = this.turn;
      const t = simulate(this.board, this.neighbors, this.koPoint, i, color);
      if (!t.legal) return t;
      this.moves.push({
        t: 'm', i, c: color, cap: t.captured.slice(),
        koPrev: this.koPoint, lastPrev: this.lastMove, passPrev: this.passStreak, num: this.moveNumber,
      });
      this.board = t.board;
      this.captures[color] += t.captured.length;
      this.koPoint = t.ko2;
      this.lastMove = { i, color };
      this.passStreak = 0;
      this.moveNumber++;
      this.turn = opp(color);
      return { legal: true, captured: t.captured, ko2: t.ko2 };
    }

    /** 虚着（停一手）。连续两手虚着进入数子阶段。 */
    pass() {
      if (this.phase !== 'play') return false;
      const color = this.turn;
      this.moves.push({ t: 'p', c: color, koPrev: this.koPoint, lastPrev: this.lastMove, passPrev: this.passStreak, num: this.moveNumber });
      this.koPoint = -1;
      this.lastMove = { pass: true, color };
      this.passStreak++;
      this.moveNumber++;
      this.turn = opp(color);
      if (this.passStreak >= 2) {
        this.phase = 'scoring';
        this.deadSet = guessDeadStones(this);
      }
      return true;
    }

    /** 悔一手（可悔落子或虚着）；若处于数子/终局阶段则退回对局 */
    undo() {
      const m = this.moves.pop();
      if (!m) return false;
      if (m.t === 'm') {
        this.board[m.i] = EMPTY;
        for (const s of m.cap) this.board[s] = opp(m.c);
        this.captures[m.c] -= m.cap.length;
      }
      this.koPoint = m.koPrev;
      this.lastMove = m.lastPrev;
      this.passStreak = m.passPrev;
      this.moveNumber = m.num;
      this.turn = m.c;
      if (this.phase !== 'play') { this.phase = 'play'; this.deadSet = new Set(); this.result = null; }
      return true;
    }

    resign(color) {
      if (this.phase === 'over') return;
      this.phase = 'over';
      const winner = opp(color);
      this.result = { winner, kind: 'resign', text: winner === BLACK ? '黑中盘胜' : '白中盘胜' };
    }

    /** 数子阶段点击棋子：整组切换死/活 */
    toggleDead(i) {
      if (this.phase !== 'scoring' || this.board[i] === EMPTY) return false;
      const g = getGroup(this.board, this.neighbors, i);
      const mark = !this.deadSet.has(g.stones[0]);
      for (const s of g.stones) {
        if (mark) this.deadSet.add(s); else this.deadSet.delete(s);
      }
      return true;
    }

    /** 数子法计算。deadSet 不传则用当前 deadSet。 */
    score(deadSet) {
      const ds = deadSet || this.deadSet;
      const size = this.size, n = size * size;
      const b = this.board.slice();
      let deadCount = 0;
      for (const s of ds) if (b[s] !== EMPTY) { b[s] = EMPTY; deadCount++; }
      let black = 0, white = 0;
      for (let i = 0; i < n; i++) {
        if (b[i] === BLACK) black++;
        else if (b[i] === WHITE) white++;
      }
      const seen = new Uint8Array(n);
      for (let i = 0; i < n; i++) {
        if (b[i] !== EMPTY || seen[i]) continue;
        const stack = [i]; seen[i] = 1;
        let cnt = 0;
        const borders = new Set();
        while (stack.length) {
          const cur = stack.pop(); cnt++;
          for (const nb of this.neighbors[cur]) {
            if (b[nb] === EMPTY) { if (!seen[nb]) { seen[nb] = 1; stack.push(nb); } }
            else borders.add(b[nb]);
          }
        }
        if (borders.size === 1) {
          if (borders.has(BLACK)) black += cnt;
          else white += cnt;
        }
        // 双方交界（含双活公气）计为“公气”，双方都不加
      }
      const whiteTotal = white + this.komi;
      const diff = black - whiteTotal;
      const winner = diff > 0 ? BLACK : WHITE;
      const margin = Math.abs(diff);
      const text = (winner === BLACK ? '黑' : '白') + '胜 ' + fmtNum(margin) + ' 点';
      // dame = 双方交界公气（死子点已清空并归入围空，不再重复计）
      return { black, white, komi: this.komi, whiteTotal, diff, winner, margin, text, dame: n - black - white, deadCount };
    }

    toJSON() {
      return {
        size: this.size, komi: this.komi, board: Array.from(this.board),
        turn: this.turn, captures: this.captures, koPoint: this.koPoint,
        moves: this.moves, passStreak: this.passStreak, phase: this.phase,
        lastMove: this.lastMove, moveNumber: this.moveNumber,
        deadSet: Array.from(this.deadSet), result: this.result,
      };
    }

    static fromJSON(o) {
      // 基础校验：损坏存档抛错（上层 catch 后重开新局）
      if (!o || typeof o !== 'object') throw new Error('存档格式错误');
      const size = o.size || 9;
      if (!Array.isArray(o.board) || o.board.length !== size * size) throw new Error('存档棋盘数据损坏');
      if (o.board.some(v => v !== 0 && v !== 1 && v !== 2)) throw new Error('存档棋子数据非法');
      const g = new GoGame(size, o.komi);
      g.board = Int8Array.from(o.board);
      g.turn = o.turn;
      g.captures = o.captures;
      g.koPoint = o.koPoint;
      g.moves = o.moves;
      g.passStreak = o.passStreak;
      g.phase = o.phase;
      g.lastMove = o.lastMove;
      g.moveNumber = o.moveNumber;
      g.deadSet = new Set(o.deadSet);
      g.result = o.result;
      return g;
    }
  }

  const GoEngine = {
    EMPTY, BLACK, WHITE, opp, COLS, fmtNum,
    makeNeighborTable, getGroup, simulate, allChains, chainsInAtari,
    isTrueEye, bensonPassAlive, guessDeadStones, influenceMap,
    coordName, parseCoord, GoGame,
  };

  global.GoEngine = GoEngine;
  if (typeof module !== 'undefined' && module.exports) module.exports = GoEngine;
})(typeof window !== 'undefined' ? window : globalThis);
