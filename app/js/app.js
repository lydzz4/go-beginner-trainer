'use strict';
/**
 * app.js —— 界面控制器：对局流程、按钮、讲解流水、存档、触控交互
 */
(function () {
  const E = window.GoEngine, AI = window.GoAI, T = window.GoTeach, L = window.GoTeachLog;
  const $ = id => document.getElementById(id);
  const SAVE_KEY = 'gotrainer.v1';
  const LEVEL_NAMES = { 2: '围棋萌新（初级）', 3: '初入棋道（入门进阶）', 4: '柯洁（KataGo 实验挑战）' };
  function neuralSupported() {
    return (location.protocol === 'http:' || location.protocol === 'https:') && typeof Worker !== 'undefined' && !!window.GoNeural;
  }
  function normalizeAppLevel(level) {
    return Number(level) === 4 ? (neuralSupported() ? 4 : 3) : AI.normalizeTrainingLevel(level);
  }
  const KOMI_BY_SIZE = { 9: 5.5, 13: 6.5, 19: 7.5 };
  const SIZE_NAMES = { 9: '9 路', 13: '13 路', 19: '19 路' };

  const App = {
    game: null,
    level: 2,
    boardSize: 9,
    playerColor: E.BLACK,
    sound: true,
    aiThinking: false,
    aiTimer: null,
    aiEpoch: 0, neuralSession: null, neuralPending: false,
    pending: -1,
    hint: -1,
    showOverlay: false,
    inf: null,
    theme: 'auto',
    confirmMode: true, confirmModeExplicit: false,
    resultAnnounced: false, teaching: [], teachCount: 1,
  };

  function stopNeural() {
    if (App.neuralSession) { App.neuralSession.close(); App.neuralSession = null; }
    App.neuralPending = false;
  }
  function cancelAITimer() {
    App.aiEpoch++;
    if (App.neuralPending) stopNeural();
    if (App.aiTimer) { clearTimeout(App.aiTimer); App.aiTimer = null; }
    App.aiThinking = false;
  }

  let renderer = null;

  // ---------- 小工具 ----------
  function toast(msg, ms = 1900) {
    const el = $('toast');
    el.textContent = msg;
    el.hidden = false;
    el.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => {
      el.classList.remove('show');
      setTimeout(() => { el.hidden = true; }, 300);
    }, ms);
  }
  function showModal(id) { $(id).hidden = false; }
  function hideModal(id) { $(id).hidden = true; }
  function confirmBox(title, text, onYes) {
    $('confirmTitle').textContent = title;
    $('confirmText').textContent = text;
    showModal('mConfirm');
    const yes = $('btnConfirmYes'), no = $('btnConfirmNo');
    const cleanup = () => { yes.onclick = null; no.onclick = null; hideModal('mConfirm'); };
    yes.onclick = () => { cleanup(); onYes(); };
    no.onclick = cleanup;
  }

  function makeTeach(e){
    const div=document.createElement('div');div.className='teach-item '+(e.level||'info');
    const head=document.createElement('div');head.className='head';
    const tag=document.createElement('span');tag.className='tag';tag.textContent=e.tag;head.appendChild(tag);
    if(e.move){const n=document.createElement('span');n.className='mvno';n.textContent='第 '+e.move+' 手';head.appendChild(n);}
    const body=document.createElement('div');body.className='teach-body';body.textContent=e.text;div.append(head,body);return div;
  }
  function renderTeach(){
    const v=L.view(App.teaching,App.game?App.game.moveNumber:0,App.teachCount);
    const log=$('teachLog'),history=$('teachHistory');
    log.replaceChildren(...v.current.map(makeTeach));
    if(!v.current.length){const empty=document.createElement('div');empty.className='teach-empty';empty.textContent='下完一手后，这里会显示该手的讲解。旧版存档没有讲解时不补写历史。';log.appendChild(empty);}
    history.replaceChildren(...v.history.map(makeTeach));
    $('teachHistorySummary').textContent='复盘记录（'+v.history.length+' 手）';
  }
  function clearTeachNotice(){$('teachNotice').replaceChildren();$('teachNotice').hidden=true;}
  function addTeach(tag,text,level,mv){
    if(Number.isInteger(mv)&&mv>0){App.teaching=L.add(App.teaching,{move:mv,tag,text,level},App.game.moveNumber);clearTeachNotice();renderTeach();}
    else{const notice=$('teachNotice');notice.replaceChildren(makeTeach({tag,text,level}));notice.hidden=false;}
  }

  // ---------- 存档 ----------
  function persist() {
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify({
        settings: { level: App.level, boardSize: App.boardSize, playerColor: App.playerColor, theme: App.theme, confirmMode: App.confirmMode, confirmModeExplicit: App.confirmModeExplicit, sound: App.sound },
        game: App.game ? App.game.toJSON() : null, teaching: App.teaching,
      }));
    } catch (e) { /* 存储不可用时忽略 */ }
  }
  function restore() {
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (!raw) return false;
      const o = JSON.parse(raw);
      if (o.settings) {
        App.level = normalizeAppLevel(o.settings.level);
        App.boardSize = KOMI_BY_SIZE[o.settings.boardSize] ? o.settings.boardSize : 9;
        App.playerColor = o.settings.playerColor || E.BLACK;
        App.theme = o.settings.theme || 'auto';
        App.confirmModeExplicit = o.settings.confirmModeExplicit === true && typeof o.settings.confirmMode === 'boolean'; App.confirmMode = App.confirmModeExplicit ? o.settings.confirmMode : true;
        App.sound = o.settings.sound !== false;
      }
      if (o.game && typeof o.game === 'object') {
        App.game = E.GoGame.fromJSON(o.game); App.teaching=L.valid(o.teaching,App.game.moveNumber);
        return true;
      }
    } catch (e) { /* 损坏则重新开始 */ }
    return false;
  }

  // ---------- 对局流程 ----------
  function newGame() {
    cancelAITimer();
    App.level = normalizeAppLevel(App.level);
    stopNeural();
    const size = App.boardSize;
    App.game = new E.GoGame(size, KOMI_BY_SIZE[size]);
    const sub = document.getElementById('ruleSub');
    if (sub) sub.textContent = `${SIZE_NAMES[size]} · 数子法 · 黑贴${KOMI_BY_SIZE[size]}点`;
    App._recCount = -1;
    App.aiThinking = false;
    App.pending = -1;
    App.showOverlay = false;
    App.inf = null;
    App.resultAnnounced = false;
    App.teaching=[]; clearTeachNotice(); $('teachHistoryDetails').open=false; renderTeach();
    addTeach('对局开始', `AI 难度：${LEVEL_NAMES[App.level]}；你执${App.playerColor === E.BLACK ? '黑（先手）' : '白'}。${SIZE_NAMES[size]}棋盘、中国数子规则、黑贴${KOMI_BY_SIZE[size]}点。祝下得开心！`, 'info');
    persist();
    render();
    if (App.game.turn !== App.playerColor) scheduleAI();
  }

  function scheduleAI() {
    if (!App.game || App.game.phase !== 'play') return;
    if (App.game.turn === App.playerColor) return; // 不抢玩家的回合
    cancelAITimer();
    App.aiThinking = true;
    render();
    const ticket = App.aiEpoch, game = App.game;
    App.aiTimer = setTimeout(async () => {
      App.aiTimer = null;
      if (!App.game || App.game.phase !== 'play' || App.game.turn === App.playerColor) {
        App.aiThinking = false; render(); return;
      }
      let mv;
      try {
        if (App.level === 4) {
          if (!App.neuralSession) App.neuralSession = window.GoNeural.createSession({
            workerUrl: new URL('katago/katago-worker.js', location.href).href,
            modelUrl: new URL('katago/models/balanced.binpack', location.href).href,
            timeoutMs: 25000,
          });
          App.neuralPending = true;
          try {
            const result = await App.neuralSession.analyze(game, { backend: 'wasm', visits: 12, maxTimeMs: 2500 });
            if (ticket !== App.aiEpoch || game !== App.game || game.phase !== 'play') return;
            App.neuralPending = false;
            mv = { ...result.move, visits: result.visits, engine: 'KataGo', reviewText: result.review?.text };
          } catch (err) {
            if (ticket !== App.aiEpoch || game !== App.game || game.phase !== 'play') return;
            stopNeural();
            App.level = 3;
            toast('KataGo 无法运行，已切回入门进阶（非神经网络）');
            addTeach('引擎降级', 'KataGo 本地引擎未能完成本手，已明确切回入门进阶。', 'warn');
            mv = AI.chooseMove(game, 3);
          }
        } else mv = AI.chooseMove(game, App.level);
      }
      catch (e) { console.error('AI 异常', e); mv = { pass: true, reason: 'no-profit' }; }
      if (ticket !== App.aiEpoch || game !== App.game || game.phase !== 'play') return;
      applyAIMove(mv);
    }, 380 + Math.random() * 420);
  }

  function applyAIMove(mv) {
    const game = App.game;
    if (game.phase !== 'play' || game.turn === App.playerColor) {
      cancelAITimer(); render(); return; // 过期定时器：不应代玩家落子
    }
    if (mv.pass) {
      const text = mv.reviewText || T.explainAIMove(game, { pass: true, reason: mv.reason }, App.level);
      game.pass();
      addTeach(mv.reviewText ? 'KataGo 落子·实战讲解' : mv.engine ? 'KataGo 落子·规则讲解' : 'AI 讲解', text, 'ai', game.moveNumber);
    } else {
      const text = mv.reviewText || T.explainAIMove(game, { i: mv.i }, App.level);
      const r = game.play(mv.i);
      if (!r.legal) { // 兜底：AI 意外非法则停一手
        console.warn('AI 非法着，改为停一手', mv.i, r.reason);
        game.pass();
        addTeach('AI 讲解', 'AI 未能合法落子，改为停一手。', 'ai', game.moveNumber);
      } else {
        renderer.playPulse(mv.i);
        if (r.captured && r.captured.length > 0) window.GoSound.capture(); else window.GoSound.stone();
        addTeach(mv.reviewText ? 'KataGo 落子·实战讲解' : mv.engine ? 'KataGo 落子·规则讲解' : 'AI 讲解', text, 'ai', game.moveNumber);
      }
    }
    App.aiThinking = false;
    App.hint = -1;
    persist();
    render();
  }

  /** 无思路时：用进阶 AI 算一手好棋，棋盘标出 + 讲解（不影响任何业务逻辑） */
  async function requestHint() {
    const game = App.game;
    if (game.phase !== 'play') { toast('对局已结束'); return; }
    if (game.turn !== App.playerColor) { toast('还没轮到你'); return; }
    if (App.aiThinking) { toast('AI 正在思考…'); return; }
    let mv, reviewText, hintSource = '基础规则';
    if (App.level === 4) {
      cancelAITimer();
      const ticket = App.aiEpoch;
      App.aiThinking = true;
      App.neuralPending = true;
      render();
      try {
        if (!App.neuralSession) App.neuralSession = window.GoNeural.createSession({
          workerUrl: new URL('katago/katago-worker.js', location.href).href,
          modelUrl: new URL('katago/models/balanced.binpack', location.href).href,
          timeoutMs: 25000,
        });
        const result = await App.neuralSession.analyze(game, { backend: 'wasm', visits: 12, maxTimeMs: 2500 });
        if (ticket !== App.aiEpoch || game !== App.game || game.phase !== 'play') return;
        mv = result.move;
        reviewText = result.review?.text;
        hintSource = 'KataGo（' + result.visits + ' 次搜索）';
      } catch (e) {
        if (ticket !== App.aiEpoch || game !== App.game || game.phase !== 'play') return;
        stopNeural();
        hintSource = 'KataGo 不可用，改用基础规则';
        try { mv = AI.chooseMove(game, 3); } catch (e) { toast('提示生成失败，再试一次'); }
      } finally {
        if (ticket === App.aiEpoch && game === App.game) { App.neuralPending = false; App.aiThinking = false; render(); }
      }
      if (!mv) return;
    } else {
      try { mv = AI.chooseMove(game, 3); }
      catch (e) { console.error('提示异常', e); toast('提示生成失败，再试一次'); return; }
    }
    if (mv.pass) {
      addTeach('提示', reviewText ? reviewText : hintSource + '建议考虑停一手；不代表棋局已经结束。', 'info');
      toast('未找到满意落点，可考虑停一手');
      return;
    }
    App.hint = mv.i;
    const coord = E.coordName(mv.i, game.size);
    const text = reviewText ? reviewText : hintSource + '建议下在 ' + coord + '。局部规则说明：' + T.explainAIMove(game, { i: mv.i }, 3);
    addTeach('提示', text, 'hint');
    toast('建议：' + coord + '（已标在棋盘上）');
    persist();
    render();
  }

  function doPlayerMove(i) {
    const game = App.game;
    if (game.phase !== 'play') return;
    if (game.turn !== App.playerColor) { toast('还没轮到你'); return; }
    if (App.aiThinking) { toast('AI 正在思考…'); return; }
    const t = game.tryMove(i, App.playerColor);
    if (!t.legal) {
      const why = {
        occupied: '这里已经有棋子了',
        suicide: '不能自杀：下这里这块棋就没气了（能提子时才允许）',
        ko: '劫争：刚被提的子不能马上回提，先在别处下一手（找劫材）',
        phase: '对局已结束',
      }[t.reason] || '这里不能下';
      toast(why);
      return;
    }
    const ev = T.evaluatePlayerMove(game, i);
    const r = game.play(i);
    renderer.playPulse(i);
    if (r.legal && r.captured && r.captured.length > 0) window.GoSound.capture(); else window.GoSound.stone();
    App.hint = -1;
    addTeach('落子评价', ev.text, ev.level, game.moveNumber);
    App.pending = -1;
    persist();
    render();
    scheduleAI();
  }

  function playerPass() {
    const game = App.game;
    if (game.phase !== 'play' || game.turn !== App.playerColor || App.aiThinking) return;
    game.pass();
    addTeach('你停一手', game.phase === 'scoring' ? '你停了一手，双方都停着 → 进入数子阶段。' : '你停了一手（虚着），轮到 AI。', 'info',game.moveNumber);
    persist();
    render();
    if (game.phase !== 'play') return;
    scheduleAI();
  }

  function undo() {
    cancelAITimer();
    const game = App.game;
    if (game.phase === 'over') { toast('对局已结束'); return; }
    if (!game.moves.length) { toast('没有可以悔的棋'); return; }
    do { game.undo(); } while (game.moves.length && game.turn !== App.playerColor); App.teaching=L.valid(App.teaching,game.moveNumber); clearTeachNotice(); renderTeach();
    App.pending = -1;
    App.hint = -1;
    App.showOverlay = false;
    App.inf = null;
    persist();
    render();
    toast('已悔棋');
    if (game.turn !== App.playerColor) scheduleAI(); // 执白且撤掉了 AI 开局
  }

  function resign() {
    const game = App.game;
    if (game.phase === 'over') return;
    confirmBox('认输', '确定认输吗？本局将以中盘胜负结束。', () => {
      cancelAITimer(); stopNeural();
      game.resign(App.playerColor);
      persist();
      render();
    });
  }

  function confirmScore() {
    const game = App.game;
    if (game.phase !== 'scoring') return;
    const r = game.score();
    game.phase = 'over';
    game.result = {
      winner: r.winner, kind: 'score',
      black: r.black, white: r.white, komi: r.komi, whiteTotal: r.whiteTotal, text: r.text,
      deadCount: r.deadCount, margin: r.margin,
    };
    App.resultAnnounced = false;
    persist();
    render();
  }

  function resumePlay() {
    const game = App.game;
    if (game.phase !== 'scoring') return;
    game.phase = 'play';
    game.passStreak = 0;
    game.deadSet.clear();
    addTeach('继续对局', '你们选择继续下棋（退出了数子阶段）。', 'info');
    persist();
    render();
  }

  function showResult() {
    const game = App.game;
    if (!game || game.phase !== 'over' || !game.result) return;
    const res = game.result;
    $('scoringPanel').hidden = true;
    let title = '对局结束', text = '';
    if (res.kind === 'resign') {
      const playerWon = res.winner === App.playerColor;
      title = playerWon ? '对方认输，你赢了！' : '你认输了';
      text = `${res.text}。` + (playerWon ? '稳住优势，漂亮！' : '没关系，看看上面的讲解复盘，再试一次！');
    } else {
      const playerWon = res.winner === App.playerColor;
      title = playerWon ? '恭喜，你赢了！' : 'AI 赢了这局';
      text = `数子结果：黑 ${res.black} 点，白 ${res.white} 点 + 贴目 ${res.komi} = ${res.whiteTotal} 点 → ${res.text}。` +
        (res.deadCount ? `（移除死子 ${res.deadCount} 颗）` : '') +
        (playerWon ? (App.level === 2 ? ' 再接再厉，可以试试入门进阶！' : (App.level === 3 && neuralSupported() ? ' 可以试试 KataGo 实验挑战！' : ' 再接再厉，复盘并巩固基础！'))
          : (res.margin <= 10 ? ' 差距不大，离赢就很近了。' : ' 这局差距有点大——回看讲解里哪里被提了子，下局记得先保护自己的棋。'));
    }
    $('resultTitle').textContent = title;
    $('resultText').textContent = text;
    $('resultPanel').hidden = false;
    addTeach('终局', `${title} ${text}`, 'info');
    App.resultAnnounced = true;
  }

  // ---------- 渲染 ----------
  function updateInfo(game) {
    if (!$('infoMove')) return;
    if (game.phase === 'over') {
      $('infoMove').textContent = '终局';
      $('infoTurn').textContent = game.result ? game.result.text : '—';
      $('infoEst').textContent = '—';
    } else {
      $('infoMove').textContent = `第 ${game.moveNumber + 1} 手`;
      $('infoTurn').textContent = game.phase === 'scoring' ? '数子阶段'
        : game.turn === App.playerColor ? '你'
        : (App.aiThinking ? 'AI 思考中…' : 'AI');
      if (App.showOverlay && App.inf) {
        let b = 0, w = 0;
        for (const v of App.inf) { if (v > 0) b++; else if (v < 0) w++; }
        const diff = b - (w + game.komi);
        const lead = Math.abs(Math.round(diff * 2) / 2);
        $('infoEst').innerHTML = diff === 0 ? '均势'
          : `<span class="est-green">${diff > 0 ? '黑' : '白'}领先约 ${lead} 点</span>`;
      } else if (game.phase === 'scoring') {
        $('infoEst').textContent = '数子确认中';
      } else {
        $('infoEst').textContent = '点「局势」查看粗估';
      }
    }
    $('infoCapB').textContent = game.captures[E.BLACK];
    $('infoCapW').textContent = game.captures[E.WHITE];
  }

  function updateRecord(game) {
    const el = $('recordLog');
    if (!el || game.moves.length === App._recCount) return;
    App._recCount = game.moves.length;
    if (!game.moves.length) { el.innerHTML = '<div class="rec-empty">还没有落子。</div>'; return; }
    const parts = [];
    let n = 0;
    for (const m of game.moves) {
      n++;
      if (m.t === 'p') {
        parts.push(`<span class="rec-chip pass">${n} ${m.c === E.BLACK ? '黑' : '白'}停一手</span>`);
      } else {
        parts.push(`<span class="rec-chip ${m.c === E.BLACK ? 'b' : 'w'}">${n} ${m.c === E.BLACK ? '黑' : '白'}${E.coordName(m.i, game.size)}</span>`);
      }
    }
    el.innerHTML = parts.join('');
    el.scrollTop = el.scrollHeight;
  }

  function render() {
    const game = App.game;
    if (!game || !renderer) return;
    if (App.showOverlay && game.phase !== 'over') {
      App.inf = E.influenceMap(game.board, game.neighbors, game.size);
    }
    renderer.draw(game, { pending: App.pending, inf: App.showOverlay ? App.inf : null, hint: App.hint });
    $('statusBar').innerHTML = computeStatus();
    updateInfo(game);
    updateRecord(game);
    $('btnUndo').disabled = App.aiThinking || !game.moves.length || game.phase === 'over';
    $('btnPass').disabled = App.aiThinking || game.phase !== 'play' || game.turn !== App.playerColor;
    $('btnHint').disabled = game.phase === 'over';
    $('btnResign').disabled = game.phase === 'over';
    if (game.phase === 'scoring') {
      if ($('scoringPanel').hidden) $('scoringText').textContent = T.scoringIntro(game);
      $('scoringPanel').hidden = false;
    } else {
      $('scoringPanel').hidden = true;
    }
    if (game.phase === 'over') {
      if (!App.resultAnnounced) showResult();
    } else {
      $('resultPanel').hidden = true;
    }
  }

  function computeStatus() {
    const game = App.game;
    if (!game) return '准备开始…';
    if (game.phase === 'over') return '对局结束 · ' + (game.result ? game.result.text : '');
    const capB = game.captures[E.BLACK], capW = game.captures[E.WHITE];
    let turnTxt;
    if (game.phase === 'scoring') turnTxt = '数子阶段：点击棋子切换死/活';
    else if (game.turn === App.playerColor) turnTxt = '轮到你（' + (App.playerColor === E.BLACK ? '黑' : '白') + '棋）';
    else turnTxt = App.aiThinking ? 'AI 思考中…' : '轮到 AI（' + (game.turn === E.BLACK ? '黑' : '白') + '棋）';
    let s = `第 ${game.moveNumber + 1} 手 · <span class="turn-strong">${turnTxt}</span> · <span class="dim">黑提${capB} 白提${capW}</span>`;
    if (App.showOverlay && App.inf) {
      let b = 0, w = 0;
      for (const v of App.inf) { if (v > 0) b++; else if (v < 0) w++; }
      const diff = b - (w + game.komi);
      s += ` · <span class="dim">粗估 ${diff >= 0 ? '黑' : '白'}领先 ${Math.abs(Math.round(diff * 2) / 2)} 点</span>`;
    }
    return s;
  }

  function toggleOverlay() {
    const game = App.game;
    if (game.phase === 'over') { toast('对局已结束'); return; }
    App.showOverlay = !App.showOverlay;
    if (App.showOverlay) {
      App.inf = E.influenceMap(game.board, game.neighbors, game.size);
      addTeach('局势', T.situationText(game), 'info');
    }
    render();
  }

  // ---------- 指针交互 ----------
  function onTap(i) {
    const game = App.game;
    if (!game) return;
    if (game.phase === 'scoring') {
      if (game.board[i] !== 0) { game.toggleDead(i); persist(); render(); }
      else toast('点击棋子标记死子');
      return;
    }
    if (game.phase !== 'play') { toast('对局已结束，开一局新的吧'); return; }
    if (game.turn !== App.playerColor) { toast('还没轮到你'); return; }
    if (App.aiThinking) { toast('AI 正在思考…'); return; }
    if (App.confirmMode) {
      if (App.pending === i) doPlayerMove(i);
      else {
        App.pending = i;
        render();
        toast('再点一次确认落子（点别处可换点）');
      }
    } else {
      doPlayerMove(i);
    }
  }

  function initBoardEvents() {
    const canvas = renderer.canvas;
    let downX = 0, downY = 0, downT = 0;
    canvas.addEventListener('pointerdown', ev => {
      downX = ev.clientX; downY = ev.clientY; downT = Date.now();
    });
    canvas.addEventListener('pointerup', ev => {
      if (Date.now() - downT > 900) return;
      if (Math.hypot(ev.clientX - downX, ev.clientY - downY) > 14) return;
      const rect = canvas.getBoundingClientRect();
      const i = renderer.hitTest(ev.clientX - rect.left, ev.clientY - rect.top, App.game.size);
      if (i >= 0) onTap(i);
    });
    canvas.addEventListener('pointermove', ev => {
      if (App.confirmMode || !App.game || App.game.phase !== 'play' || App.game.turn !== App.playerColor || App.aiThinking) return;
      const rect = canvas.getBoundingClientRect();
      const i = renderer.hitTest(ev.clientX - rect.left, ev.clientY - rect.top, App.game.size);
      if (i !== App.pending) {
        App.pending = i;
        renderer.draw(App.game, { pending: App.pending, inf: App.showOverlay ? App.inf : null, hint: App.hint });
      }
    });
    canvas.addEventListener('pointerleave', () => {
      if (!App.confirmMode && App.pending >= 0) { App.pending = -1; render(); }
    });
  }

  function resizeBoard() {
    const wrap = $('boardWrap');
    if (!wrap) return;
    const avail = Math.min(wrap.clientWidth || 400, 520, Math.max(280, window.innerHeight - 220));
    renderer.resize(avail);
    if (App.game) render();
  }

  function applyTheme() {
    const dark = App.theme === 'dark' || (App.theme === 'auto' && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
    document.body.classList.toggle('dark', dark);
    renderer.themeName = dark ? 'dark' : 'light';
  }

  // ---------- 初始化 ----------
  function init() {
    renderer = new window.BoardRenderer($('board'));
    applyTheme();
    window.GoSound.setEnabled(App.sound);
    const restored = restore();
    if (!restored || !App.game) App.game = new E.GoGame(9, 5.5);

    $('katagoLevel').disabled = !neuralSupported();
    $('katagoModeTip').textContent = neuralSupported() ? '实验档在本机运行 11 MB 模型，无需联网 API；运行失败会明确切回入门进阶。' : '直接打开 HTML 时保留两档离线陪练；实验挑战请用本地网页服务器或 Android 容器。';
    window.addEventListener('pagehide', () => { cancelAITimer(); stopNeural(); });
    $('teachScope').onchange=()=>{App.teachCount=$('teachScope').value==='3'?3:1;renderTeach();}; renderTeach();
    $('btnUndo').onclick = undo;
    $('btnPass').onclick = playerPass;
    $('btnHint').onclick = toggleOverlay;
    $('btnSuggest').onclick = requestHint;
    $('btnResign').onclick = resign;
    $('btnNew').onclick = () => {
      document.querySelector(`input[name="bsize"][value="${App.boardSize}"]`).checked = true;
      App.level = normalizeAppLevel(App.level);
      document.querySelector('input[name="level"][value="' + App.level + '"]').checked = true;
      document.querySelector(`input[name="color"][value="${App.playerColor}"]`).checked = true;
      showModal('mNew');
    };
    $('btnStart').onclick = () => {
      App.boardSize = parseInt(document.querySelector('input[name="bsize"]:checked').value, 10);
      App.level = normalizeAppLevel(document.querySelector('input[name="level"]:checked')?.value);
      App.playerColor = parseInt(document.querySelector('input[name="color"]:checked').value, 10);
      hideModal('mNew');
      newGame();
    };
    $('btnCancelNew').onclick = () => hideModal('mNew');
    $('btnScoreOk').onclick = confirmScore;
    $('btnScoreBack').onclick = resumePlay;
    $('btnAgain').onclick = () => { $('resultPanel').hidden = true; newGame(); };
    $('btnNewFromResult').onclick = () => { $('resultPanel').hidden = true; showModal('mNew'); };
    $('btnHelp').onclick = () => showModal('mHelp');
    $('btnCloseHelp').onclick = () => hideModal('mHelp');
    $('btnSettings').onclick = () => {
      $('selTheme').value = App.theme;
      $('chkConfirm').checked = App.confirmMode;
      $('chkSound').checked = App.sound;
      showModal('mSettings');
    };
    $('btnCloseSettings').onclick = () => {
      App.theme = $('selTheme').value;
      const confirmChoice = $('chkConfirm').checked;
      if (confirmChoice !== App.confirmMode) { App.confirmModeExplicit = true; App.pending = -1; }
      App.confirmMode = confirmChoice;
      App.sound = $('chkSound').checked;
      window.GoSound.setEnabled(App.sound);
      applyTheme();
      persist();
      render();
      hideModal('mSettings');
    };

    initBoardEvents();
    window.addEventListener('resize', resizeBoard);
    if (window.ResizeObserver) new ResizeObserver(resizeBoard).observe($('boardWrap'));

    resizeBoard();
    render();

    if (!restored) {
      newGame();
      showModal('mHelp'); // 首次使用：弹规则说明
    } else if (App.game.moves.length) {
      renderTeach();
      if (App.game.phase === 'play' && App.game.turn !== App.playerColor) scheduleAI();
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();

  // 调试/自动化测试钩子
  window.GoApp = {
    App,
    get game() { return App.game; },
    tap: onTap,
    doPlayerMove, undo, playerPass, newGame, confirmScore, resumePlay, toggleOverlay, requestHint,
    getRenderer: () => renderer,
    E, AI, T,
  };
})();
