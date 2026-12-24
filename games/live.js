/* games/live.js: "광고 보고 온 영주" 화면의 실시간 랭킹(최단 시간 엔딩, 기부왕).
   마을 화면에서 보이는 동안에만 15초마다 새로 받는다. 누르면 5위까지 펼쳐진다. */
(function () {
  'use strict';
  var R = window.NDRank, el = R.ui.el, box = document.getElementById('live');
  var EVERY = 15000;
  var BOARDS = [{ stage: 1, ko: '최단 시간 엔딩', en: 'Fastest ending', short: ['엔딩', 'Ending'] }, { stage: 2, ko: '기부왕', en: 'Top donor', short: ['기부왕', 'Donor'] }];
  var data = null, open = false, busy = false, at = 0, first = {}, painted = '';

  function en() { return document.documentElement.lang === 'en'; }
  function show(stage, a) { return stage === 2 && en() ? a.toLocaleString('en-US') + ' pts' : R.games['snow-lord'].show(a, 0, stage); }
  // 접힌 한 줄에는 큰 점수를 줄여 쓴다
  function brief(stage, a) {
    if (stage !== 2 || a < 1e6) return show(stage, a);
    if (en()) return a < 1e9 ? (a / 1e6).toFixed(1) + 'M' : (a / 1e9).toFixed(1) + 'B';
    return a < 1e8 ? Math.floor(a / 1e4).toLocaleString('ko-KR') + '만점' : (Math.floor(a / 1e7) / 10).toLocaleString('ko-KR') + '억점';
  }
  function board(stage) { return data && data.filter(function (d) { return d.stage === stage; })[0] || { top: [], me: null }; }

  function summary(b) {
    var t = board(b.stage).top[0], key = t ? t.nickname + t.a : '';
    var fresh = data && first[b.stage] != null && first[b.stage] !== key;
    if (data) first[b.stage] = key;
    return el('span', { class: 'top' + (fresh ? ' new' : '') },
      el('small', { textContent: b.short[+en()] }),
      el('span', { class: 'name', textContent: t ? t.nickname : data ? (en() ? 'No record yet' : '첫 1위 도전') : '…' }),
      t ? el('span', { textContent: brief(b.stage, t.a) }) : null);
  }
  function list(b) {
    var d = board(b.stage), rows = d.top.map(function (r, i) { return { rank: i + 1, name: r.nickname, a: r.a, me: r.me }; });
    if (d.me && d.me.rank > rows.length) rows.push({ rank: d.me.rank, name: R.who() ? R.who().nickname : '', a: d.me.a, me: true });
    return [el('h4', { textContent: en() ? b.en : b.ko }), el('ol', {}, ...(rows.length ? rows.map(function (r) {
      return el('li', { class: r.me ? 'me' : '' }, el('b', { textContent: r.rank }), el('span', { class: 'name', textContent: r.name }), el('span', { textContent: show(b.stage, r.a) }));
    }) : [el('li', {}, el('b'), el('span', { textContent: en() ? 'No record yet' : '첫 1위 도전' }))]))];
  }
  function paint() {
    var state = JSON.stringify([data, open, en(), !!R.who()]);
    if (state === painted) return;
    painted = state;
    box.classList.toggle('open', open);
    var button = el('button', { type: 'button', 'aria-expanded': open, on: function () {
      open = !open;
      paint(); box.querySelector('button').focus({ preventScroll: true });
    } }, ...(open ? [en() ? 'Close ranking' : '랭킹 접기'] : BOARDS.map(summary)));
    var full = open ? el('div', { class: 'full' }, ...[].concat.apply([], BOARDS.map(list)),
      R.who() ? null : el('p', { textContent: en() ? 'Log in to enter the ranking' : '로그인하면 랭킹 등록' })) : null;
    box.replaceChildren(...[full, button].filter(Boolean));
  }
  function refresh() {
    if (busy) return;
    busy = true; at = Date.now();
    R.rpc('game_live', { p_game: 'snow-lord', p_stages: [1, 2], p_token: R.who() ? R.who().token : null }).then(function (d) {
      busy = false;
      if (Array.isArray(d)) data = d;
      paint();
    });
  }
  setInterval(function () {
    if (document.hidden || box.hidden || !box.offsetParent) return;
    if (Date.now() - at >= EVERY) refresh(); else paint();
  }, 1000);
  window.NDLive = { refresh: refresh, toggle: function () { open = !open; paint(); } };
  paint();
})();
