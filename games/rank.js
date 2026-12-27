/* games/rank.js: 아이디(선택), 내 기록, 랭킹
   게임은 로그인 없이도 그대로 되고, 랭킹에는 noname 으로 오른다. 서버 함수와 표는 db/games.sql 에 있다.
   아래 KEY 는 브라우저에 공개해도 되는 키(publishable)다. */
(function () {
  'use strict';
  var API = 'https://ervvgofkkqjffmegiwss.supabase.co/rest/v1/rpc/';
  var KEY = 'sb_publishable_XxfE1poZuVnPLxW0-oJVvA_557eaHzZ';
  var STORE = 'nd-game-login';
  // 영문 보기(lang.js). 목록 페이지와, 영어가 있는 영주 게임(게임 안에서 고른 언어)에서만 영어가 된다.
  var EN = document.documentElement.lang === 'en';
  if (/\/snow-lord(\.html)?$/.test(location.pathname)) try { EN = localStorage.getItem('lord_language') === '"en"'; } catch (e) {}
  function T(ko, en) { return EN ? en : ko; }

  function num(n) { return Number(n).toLocaleString('ko-KR'); }
  function time(ms) { var s = Math.floor(ms / 1000); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); }

  function clock(s) { return [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60].map(function (n, i) { return i ? String(n).padStart(2, '0') : n; }).join(':'); }
  function hours(s) { var m = Math.floor(s / 60); return m < 60 ? m + T('분', 'm') : Math.floor(m / 60) + T('시간 ', 'h ') + m % 60 + T('분', 'm'); }

  function furnace(a) { return a > 30 ? T('불의 수정 ' + (a - 30) + '단계', 'Fire Crystal ' + (a - 30)) : T('용광로 ' + a + '레벨', 'Furnace Lv. ' + a); }

  // 붕어빵타이쿤의 도달 단계: 101~130 은 노멀, 나이트메어, 헬 1~10단계, 141~160 은 슈크림 헬, 피자 헬 1~10단계, 161 은 엔딩.
  // 131 은 헬이 마지막이던 때(2026-12-25 까지)의 엔딩. 101보다 작으면 날짜로 세던 예전 기록
  function bungeo(b) {
    if (b < 101) return T(b + '일째', 'day ' + b);
    if (b > 160) return T('재벌 등극', 'Tycoon ending');
    if (b === 131) return T('헬 클리어', 'Hell cleared');
    if (b > 140) b -= 10;
    return T(['노멀', '나이트메어', '헬', '슈크림 헬', '피자 헬'], ['Normal', 'Nightmare', 'Hell', 'Custard Hell', 'Pizza Hell'])[Math.floor((b - 101) / 10)] + ' ' + ((b - 101) % 10 + 1) + T('단계', '');
  }

  // 최고 단계 랭킹의 a: 깬 단계 1~50
  function bungeoClear(a) { return a >= 50 ? T('재벌 등극', 'Tycoon ending') : bungeo((a > 30 ? 110 : 100) + a); }

  // 글은 T('한국어', 'English') 로 넣는다. all 이 있으면 랭킹 창에서 단계를 고르지 않고 모두 나란히 보여 준다.
  // 게임 추가: 여기에 이름, 단계, 기록 표시 방법을 넣고 db/games.sql 의 game.boards 에도 단계를 넣는다.
  var GAMES = {
    'bungeo': {
      name: T('붕어빵타이쿤', 'Bungeoppang Tycoon'),
      stages: T(['수익', '최대 콤보', '최고 단계', '무한 경쟁'], ['Profit', 'Best combo', 'Best stage', 'Score attack']),
      all: true,
      show: function (a, b, stage) { return stage === 2 ? bungeoClear(a) : (stage === 1 ? num(a) + T('콤보', ' combo') : T(num(a) + '원', '₩' + num(a))) + (b ? ' · ' + bungeo(b) : ''); }
    },
    'vinyl': {
      name: T('비닐 타이쿤', 'Plastic Bag Tycoon'),
      stages: T(['누적 매출', '버틴 날'], ['Total sales', 'Days survived']),
      show: function (a, b, stage) { return stage === 1 ? num(a) + T('일', ' days') : T(num(a) + '만원 · ' + num(b) + '일차', '₩' + num(a * 10000) + ' · day ' + num(b)); }
    },
    // 0~5 는 우유 공장, 6~8 은 5성 아이템만으로 엔딩이던 때(2026-12-27)의 순위라 고를 수 없게 하고, 지금 순위는 9~11
    'milk': {
      name: T('목장 타이쿤', 'Ranch Tycoon'),
      stages: T(['쉬움 · 번 돈 (예전)', '보통 · 번 돈 (예전)', '하드코어 · 번 돈 (예전)', '쉬움 · 엔딩 (예전)', '보통 · 엔딩 (예전)', '하드코어 · 엔딩 (예전)', '쉬움 · 5성 (예전)', '보통 · 5성 (예전)', '하드코어 · 5성 (예전)', '쉬움 · 9칸 (예전)', '보통 · 9칸 (예전)', '하드코어 · 9칸 (예전)', '쉬움', '하드코어'], ['Easy · Earnings (old)', 'Normal · Earnings (old)', 'Hardcore · Earnings (old)', 'Easy · Ending (old)', 'Normal · Ending (old)', 'Hardcore · Ending (old)', 'Easy · 5 stars (old)', 'Normal · 5 stars (old)', 'Hardcore · 5 stars (old)', 'Easy · 9-cow farm (old)', 'Normal · 9-cow farm (old)', 'Hardcore · 9-cow farm (old)', 'Easy', 'Hardcore']),
      from: 12,
      show: function (a, b, stage) { return stage > 2 ? T('엔딩까지 ', 'Finished in ') + time(a * 1000) : T(num(a) + '만원', '₩' + num(a * 10000)); }
    },
    'drone-survey': {
      name: T('드론 측량 챌린지', 'Drone Survey Challenge'),
      stages: [].concat.apply([], T(['노멀', '나이트메어', '헬'], ['Normal', 'Nightmare', 'Hell']).map(function (m) { return [1, 2, 3, 4, 5].map(function (n) { return m + ' ' + n + T('단계', ''); }); })),
      show: function (a, b) { return T('사진 ' + num(a) + '장', num(a) + ' photos') + ' · ' + time(b); }
    },
    'shoring': {
      name: T('흙막이 굴착 챌린지', 'Excavation Shoring Challenge'),
      stages: T(['1. 풍화토 · 지하 2층', '2. 매립층 · 지하수 · 10m', '3. 연약 점토 · 인접 건물 · 12m', '4. 넓은 부지 · 얕은 굴착 6m', '5. 도심 지하 4층 · 16m'], ['1. Weathered soil · 2 basements', '2. Fill · groundwater · 10m', '3. Soft clay · nearby building · 12m', '4. Wide site · shallow 6m', '5. Downtown · 4 basements · 16m']),
      show: function (a, b) { return (a / 10).toFixed(1) + T('점', ' pts') + ' · ' + num(b) + T('일', ' days'); }
    },
    'retaining-wall': {
      name: T('옹벽 설계 게임', 'Retaining Wall Design'),
      stages: T(['1. 택지 경계 옹벽', '2. 절토부 높은 옹벽', '3. 도로변 옹벽', '4. 장마철 옹벽', '5. 연약지반 위 옹벽'], ['1. Housing lot boundary', '2. High cut slope', '3. Roadside', '4. Rainy season', '5. Soft ground']),
      show: function (a) { return T('공사비 ' + num(a) + '만원', 'Cost ₩' + num(a * 10000)); }
    },
    'boring': {
      name: T('시추 조사 챌린지', 'Boring Survey Challenge'),
      stages: T(['1. 풍화토 평지', '2. 해안 매립지', '3. 연약 점토 렌즈'], ['1. Flat weathered soil', '2. Coastal landfill', '3. Soft clay lens']),
      show: function (a) { return T('이상 비용의 ' + (a / 10).toFixed(1) + '%', (a / 10).toFixed(1) + '% of ideal cost'); }
    },
    'earthwork': {
      name: T('토공량 산정 챌린지', 'Earthwork Volume Challenge'),
      stages: T(['1. 평지 단순 절토', '2. 편절편성', '3. 산지 도로', '4. 계획고 밸런스', '5. 부지 조성'], ['1. Simple cut on flat land', '2. Half cut, half fill', '3. Mountain road', '4. Grade balance', '5. Site grading']),
      show: function (a) { return num(a) + T('점', ' pts'); }
    },
    'bridge': {
      name: T('교량 건설 챌린지', 'Bridge Building Challenge'),
      stages: T(['1. 마을 앞 소하천', '2. 도심 교차로 고가', '3. 철도 횡단 큰 강', '4. 깊은 계곡', '5. 항만 입구', '6. 해협 횡단'], ['1. Village stream', '2. City overpass', '3. Wide river, rail crossing', '4. Deep valley', '5. Harbor entrance', '6. Strait crossing']),
      show: function (a) { return T('공사비 ' + (a / 100).toFixed(2) + '억', 'Cost ₩' + num(a * 1000000)); }
    },
    'snow-lord': {
      name: T('화아서', 'Lord of the Snow'),
      stages: T(['용광로 레벨', '최단 시간 엔딩', '기부왕'], ['Furnace level', 'Fastest ending', 'Top donor']),
      show: function (a, b, stage) { return stage === 1 ? clock(a) : stage === 2 ? num(a) + T('점', ' pts') : furnace(a) + ' · ' + hours(b); }
    }
  };
  var ERR = {
    bad_id: T('아이디: 영문 소문자, 숫자, _ 4~20자', 'ID: 4–20 characters, a–z, 0–9, _'),
    bad_pw: T('비밀번호: 4자 이상', 'Password: 4+ characters'),
    bad_nick: T('닉네임: 한글, 영문, 숫자, _ 2~10자', 'Nickname: 2–10 characters, letters (Korean or A–Z), 0–9, _'),
    id_taken: T('이미 있는 아이디', 'ID already taken'),
    nick_taken: T('이미 있는 닉네임', 'Nickname already taken'),
    nick_limit: T('닉네임은 5개까지', 'Up to 5 nicknames'),
    bad_login: T('아이디 또는 비밀번호 틀림', 'Wrong ID or password'),
    too_many: T('시도가 너무 많음. 잠시 뒤 다시', 'Too many attempts. Try again later'),
    no_session: T('다시 로그인 필요', 'Please log in again'),
    bad_record: T('저장할 수 없는 기록', 'Record cannot be saved'),
    net: T('연결 실패. 잠시 뒤 다시', 'Connection failed. Try again later')
  };

  var file = (location.pathname.split('/').pop() || '').replace(/\.html$/, '');
  var HERE = GAMES[file] ? file : '';
  var last = 0;          // 마지막으로 한 단계
  var pending = null;    // 로그인하면 저장할 기록
  var who = null;
  try { who = JSON.parse(localStorage.getItem(STORE) || 'null'); } catch (e) {}

  function setWho(w) {
    who = w;
    try { if (w) localStorage.setItem(STORE, JSON.stringify(w)); else localStorage.removeItem(STORE); } catch (e) {}
    paint();
  }
  function rpc(name, data, leaving) {
    var text = JSON.stringify(data);
    return fetch(API + name, {
      keepalive: !!leaving && text.length < 20000,   // 브라우저 한도 64KB(한글은 3바이트)
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: KEY },
      body: text
    }).then(function (r) {
      if (!r.ok) throw new Error(r.status);
      return r.status === 204 ? {} : r.json();
    }).catch(function () { return { error: 'net' }; }).then(function (d) {
      if (d && d.error === 'no_session') setWho(null);
      return d || {};
    });
  }

  /* 비회원 기록: 로그인하지 않아도 랭킹에 noname 으로 오른다. 브라우저마다 한 줄이고, 아래 GUEST 가 그 브라우저의 표시다.
     로그인하면 noname 기록은 로그인한 닉네임으로 옮긴다. */
  var GUEST = 'nd-game-guest', NONAME = 'noname';
  function guest() { try { return localStorage.getItem(GUEST); } catch (e) { return null; } }
  // 로그인이 풀린 채 남은 회원의 진행은 noname 으로 올리지 않는다(META 의 주인이 남아 있다)
  function canGuest() {
    if (who) return false;
    try { var m = JSON.parse(localStorage.getItem('nd-game-sync') || '{}'); return !(m.owner || m.bestOwner || m.bunOwner); } catch (e) { return false; }
  }
  var queue = Promise.resolve();   // 첫 기록이 겹쳐 noname 이 두 줄 생기지 않게 하나씩 보낸다
  // 기록 한 개를 회원이면 닉네임으로, 아니면 noname 으로 보낸다
  function submit(game, r) {
    if (who) return rpc('game_submit', { p_token: who.token, p_game: game, p_stage: r.stage, p_a: r.a, p_b: r.b || 0 });
    return queue = queue.then(function () {
      if (!canGuest()) return { error: 'no_guest' };
      return rpc('game_guest_submit', { p_guest: guest(), p_game: game, p_stage: r.stage, p_a: r.a, p_b: r.b || 0 }).then(function (d) {
        if (d.token) try { localStorage.setItem(GUEST, d.token); } catch (e) {}
        return d;
      });
    });
  }
  // 이 브라우저의 noname 기록을 token 의 닉네임으로 옮긴다. 실패하면 다음에 열 때 다시 한다
  function claim(token, game) {
    return queue = queue.then(function () {
      var g = guest();
      if (!g || !token) return;
      return rpc('game_claim', { p_token: token, p_guest: g, p_game: game || null }).then(function (d) {
        if (d.ok && !game) try { localStorage.removeItem(GUEST); } catch (e) {}
      });
    });
  }

  // 화면 만들기. 닉네임 같은 값은 항상 글자로만 넣는다.
  function el(tag, props) {
    var n = document.createElement(tag), k;
    for (k in props || {}) {
      if (k === 'class') n.className = props[k];
      else if (k === 'on') n.addEventListener('click', props[k]);
      else if (k in n) n[k] = props[k];
      else n.setAttribute(k, props[k]);
    }
    for (var i = 2; i < arguments.length; i++) if (arguments[i] != null) n.append(arguments[i]);
    return n;
  }
  function btn(text, fn, cls) { return el('button', { type: 'button', class: 'ndr-btn ' + (cls || ''), textContent: text, on: fn }); }

  var dlg = null, body = null, view = 0;
  function open(title) {
    if (!dlg) {
      dlg = el('dialog', { class: 'ndr' });
      // 게임의 단축키가 입력을 가로채지 않게 한다
      ['keydown', 'keyup', 'keypress', 'input'].forEach(function (t) { dlg.addEventListener(t, function (e) { e.stopPropagation(); }); });
      dlg.addEventListener('click', function (e) { if (e.target === dlg) dlg.close(); });
      document.body.append(dlg);
    }
    var h = el('h2', { id: 'ndr-title', textContent: title });
    body = el('div', { class: 'ndr-body' });
    dlg.setAttribute('aria-labelledby', 'ndr-title');
    dlg.replaceChildren(el('div', { class: 'ndr-in' }, el('div', { class: 'ndr-head' }, h, btn(T('닫기', 'Close'), function () { dlg.close(); }, 'ndr-text')), body));
    if (!dlg.open) dlg.showModal();
    return ++view;
  }

  function field(label, props) {
    var i = el('input', Object.assign({ class: 'ndr-input', required: true, autocapitalize: 'none', spellcheck: false }, props));
    return { row: el('label', { class: 'ndr-field' }, el('span', { textContent: label }), i), input: i };
  }

  function auth(signup) {
    open(signup ? T('아이디 만들기', 'Create ID') : T('로그인', 'Log in'));
    var id = field(T('아이디', 'ID'), { name: 'username', autocomplete: 'username', maxLength: 20, placeholder: signup ? T('영문 소문자, 숫자 4~20자', '4–20 characters, a–z, 0–9') : '' });
    var pw = field(T('비밀번호', 'Password'), { name: 'password', type: 'password', autocomplete: signup ? 'new-password' : 'current-password', maxLength: 72, placeholder: signup ? T('4자 이상', '4+ characters') : '' });
    var nick = signup ? field(T('닉네임', 'Nickname'), { name: 'nickname', autocomplete: 'nickname', maxLength: 10, placeholder: T('랭킹에 표시, 2~10자', 'Shown in rankings, 2–10 characters') }) : null;
    var msg = el('p', { class: 'ndr-msg', role: 'alert' });
    var go = el('button', { type: 'submit', class: 'ndr-btn ndr-main', textContent: signup ? T('만들기', 'Create') : T('로그인', 'Log in') });
    var form = el('form', { class: 'ndr-form', noValidate: true },
      signup ? el('p', { class: 'ndr-lead', textContent: T('인증 없이 바로 만들기. 이메일, 전화번호 필요 없음', 'No verification. No email or phone number') }) : null,
      el('p', { class: 'ndr-note', textContent: T('로그인하면 내 닉네임으로 랭킹 등록, 다른 기기에서 이어하기. 로그인 없이 플레이하면 noname', 'Log in to rank with your nickname and continue on other devices. Without login you rank as noname') }),
      id.row, pw.row, nick && nick.row,
      signup ? el('p', { class: 'ndr-note', textContent: T('비밀번호 찾기 없음. 다른 사이트 비밀번호 사용 금지', 'No password recovery. Do not reuse a password from another site') }) : null,
      msg, go,
      btn(signup ? T('이미 아이디 있음', 'Already have an ID') : T('아이디 만들기 (인증 없음)', 'Create ID (no verification)'), function () { auth(!signup); }, 'ndr-text'));
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var i = id.input.value.trim().toLowerCase(), p = pw.input.value, n = nick && nick.input.value.trim();
      var bad = signup && (!/^[a-z0-9_]{4,20}$/.test(i) ? 'bad_id' : p.length < 4 ? 'bad_pw' : !/^[가-힣A-Za-z0-9_]{2,10}$/.test(n) ? 'bad_nick' : '');
      if (bad) { msg.textContent = ERR[bad]; return; }
      go.disabled = true; msg.textContent = '';
      rpc(signup ? 'game_signup' : 'game_login', signup ? { p_id: i, p_pw: p, p_nick: n } : { p_id: i, p_pw: p }).then(function (d) {
        go.disabled = false;
        if (!d.token) { msg.textContent = ERR[d.error] || ERR.net; return; }
        if (d.nicks > 1) chooser(d, function (n) {
          if (!n || n === d.nickname) return enter(d);
          rpc('game_switch', { p_token: d.token, p_nick: n }).then(function (x) { enter(x.token ? x : d); });
        }); else enter(d);
      });
    });
    body.append(form);
    id.input.focus();
  }

  function enter(d) {
    setWho({ token: d.token, nickname: d.nickname, nicks: d.nicks });
    asked();
    if (pending) { dlg.close(); pending(); } else mine();
    // 진행을 맞추면서 새 닉네임을 만들 수도 있어, noname 기록은 그 뒤에 옮긴다
    (window.NDSave ? NDSave.login() : Promise.resolve()).catch(function () {}).then(function () { return claim(who && who.token); }).then(function () { if (window.NDLive) NDLive.refresh(); });
  }

  /* 닉네임: 아이디 하나에 5개까지. 기록과 진행은 닉네임마다 따로다. 바꾸면 화면을 다시 연다. */
  function nickInfo(n) {
    var r = n.lord, f = n.bungeo;
    if (HERE === 'bungeo') return f ? [f[0] && T('수익 ' + num(f[0]) + '원', 'Profit ₩' + num(f[0])), f[1] && T('최대 ' + num(f[1]) + '콤보', 'Best combo ' + num(f[1])), f[2] && bungeoClear(f[2]), f[3] && T('무한 경쟁 ' + num(f[3]) + '원', 'Score attack ₩' + num(f[3]))].filter(Boolean).join(' · ') : '';
    if (!r) return '';
    var g = GAMES['snow-lord'];
    return [r[0] && furnace(r[0]), r[1] && T('엔딩 ', 'Ending ') + g.show(r[1], 0, 1), r[2] && T('기부 ', 'Donated ') + g.show(r[2], 0, 2)].filter(Boolean).join(' · ');
  }
  // 고르면 그 닉네임을, 그냥 닫거나 목록을 못 받으면 null 을 넘긴다
  function chooser(session, done) {
    var v = open(T('사용할 닉네임', 'Choose a nickname')), ended = false;
    function finish(n) { if (ended) return; ended = true; dlg.removeEventListener('close', closed); if (dlg.open) dlg.close(); done(n); }
    function closed() { finish(null); }
    dlg.addEventListener('close', closed);
    body.append(el('p', { class: 'ndr-empty', textContent: T('불러오는 중', 'Loading') }));
    rpc('game_nicks', { p_token: session.token }).then(function (d) {
      if (v !== view || ended) return;
      if (!d.nicks || d.nicks.length < 2) return finish(null);
      body.replaceChildren(el('div', { class: 'ndr-nicks' }, ...d.nicks.map(function (n) {
        return el('button', { type: 'button', class: 'ndr-btn ndr-pickone', on: function () { finish(n.nickname); } },
          el('b', { textContent: n.nickname + (n.me ? T(' (최근)', ' (last used)') : '') }), el('span', { textContent: nickInfo(n) }));
      })));
      body.querySelector('button').focus();
    });
  }
  // 지금 닉네임의 진행을 계정에 올린 것이 확인된 뒤에만 바꾼다. 못 올리면 false
  function change(next) {
    return (window.NDSave ? NDSave.leave() : Promise.resolve({ ok: true })).then(function (r) {
      if (!r.ok) return false;
      return next().then(function () { asked(); location.reload(); return true; });
    });
  }
  function switchTo(nick) {
    return change(function () {
      return rpc('game_switch', { p_token: who && who.token, p_nick: nick }).then(function (d) {
        if (d.token) setWho({ token: d.token, nickname: d.nickname, nicks: d.nicks });
      });
    });
  }
  function nickForm(title, note, send) {
    open(title);
    var nick = field(T('닉네임', 'Nickname'), { name: 'nickname', autocomplete: 'off', maxLength: 10, placeholder: T('랭킹에 표시, 2~10자', 'Shown in rankings, 2–10 characters') });
    var msg = el('p', { class: 'ndr-msg', role: 'alert' }), go = el('button', { type: 'submit', class: 'ndr-btn ndr-main', textContent: T('만들기', 'Create') });
    var form = el('form', { class: 'ndr-form', noValidate: true }, el('p', { class: 'ndr-note', textContent: note }), nick.row, msg, go);
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var n = nick.input.value.trim();
      if (!/^[가-힣A-Za-z0-9_]{2,10}$/.test(n)) { msg.textContent = ERR.bad_nick; return; }
      go.disabled = true; msg.textContent = '';
      send(n, function (error) { go.disabled = false; msg.textContent = ERR[error] || error; });
    });
    body.append(form);
    nick.input.focus();
  }
  function addNick() {
    nickForm(T('닉네임 추가', 'Add nickname'), T('닉네임마다 기록과 진행 따로 저장. 만들면 새 닉네임으로 바뀜', 'Separate records and progress per nickname. Switches to the new one'), function (n, fail) {
      var old = who && who.token;
      rpc('game_nick_add', { p_token: old, p_nick: n }).then(function (d) {
        if (!d.token) return fail(d.error);
        change(function () {
          setWho({ token: d.token, nickname: d.nickname, nicks: d.nicks });
          return rpc('game_logout', { p_token: old });
        }).then(function (ok) {
          if (ok) return;
          rpc('game_logout', { p_token: d.token });
          if (who) setWho(Object.assign({}, who, { nicks: d.nicks }));
          fail(T('닉네임은 만듦. 지금 진행을 저장하지 못해 바꾸지는 못함', 'Nickname created, but not switched: current progress could not be saved'));
        });
      });
    });
  }
  function nickBar(list) {
    var msg = el('p', { class: 'ndr-msg', role: 'alert' });
    var box = el('div', { class: 'ndr-chips', role: 'group', 'aria-label': T('닉네임', 'Nickname') }, ...list.map(function (n) {
      return el('button', { type: 'button', class: 'ndr-btn' + (n.me ? ' ndr-main' : ''), textContent: n.nickname, 'aria-pressed': n.me, on: function () {
        if (n.me) return;
        box.querySelectorAll('button').forEach(function (b) { b.disabled = true; });
        switchTo(n.nickname).then(function (ok) {
          if (ok) return;
          box.querySelectorAll('button').forEach(function (b) { b.disabled = false; });
          msg.textContent = T('지금 진행을 저장하지 못해 바꿀 수 없음. 잠시 뒤 다시', 'Cannot switch: current progress not saved. Try again later');
        });
      } });
    }), list.length < 5 ? btn(T('+ 닉네임 추가', '+ Add nickname'), addNick, 'ndr-text') : null);
    return el('div', {}, el('p', { class: 'ndr-note', textContent: T('닉네임마다 기록과 진행 따로 저장. 5개까지', 'Separate records and progress per nickname. Up to 5') }), box, msg);
  }

  // 닉네임이 둘 이상이면 게임에 들어올 때 한 번 고른다. 새로고침 때는 다시 묻지 않는다.
  var ASKED = 'nd-nick-asked', entry = Promise.resolve();
  function asked() { try { sessionStorage.setItem(ASKED, HERE); } catch (e) {} }
  function askEntry() {
    var before = null;
    try { before = sessionStorage.getItem(ASKED); if (!HERE) sessionStorage.removeItem(ASKED); } catch (e) {}
    if (!HERE || !who || !(who.nicks > 1) || before === HERE) return;
    entry = new Promise(function (resolve) {
      chooser(who, function (n) {
        asked();
        if (!n || !who || n === who.nickname) return resolve();
        switchTo(n).then(function (ok) { if (!ok) resolve(); });
      });
    });
  }
  // 다른 탭에서 아이디나 닉네임을 바꾸면 이 탭도 따라간다
  window.addEventListener('storage', function (e) {
    if (e.key !== STORE) return;
    var next = null, was = who && who.token;
    try { next = JSON.parse(e.newValue || 'null'); } catch (x) {}
    if ((next && next.token) === was) { who = next; return; }
    if (window.NDSave) NDSave.block();
    if (HERE && (!played || HERE === 'snow-lord')) location.reload();
    else { who = next; paint(); }
  });

  function mine() {
    if (!who) return auth(false);
    var v = open(who.nickname + T(' 기록', ': records'));
    body.append(el('p', { class: 'ndr-empty', textContent: T('불러오는 중', 'Loading') }));
    Promise.all([rpc('game_me', { p_token: who.token }), rpc('game_nicks', { p_token: who.token })]).then(function (both) {
      var d = both[0], nicks = both[1].nicks;
      if (v !== view) return;
      if (d.error === 'no_session') return auth(false);
      body.replaceChildren();
      if (nicks) {
        if (who && who.nicks !== nicks.length) setWho(Object.assign({}, who, { nicks: nicks.length }));
        body.append(nickBar(nicks));
      }
      if (d.error) body.append(el('p', { class: 'ndr-empty', textContent: ERR.net }));
      else if (!d.records.length) body.append(el('p', { class: 'ndr-empty', textContent: T('아직 기록 없음', 'No records yet') }));
      else Object.keys(GAMES).forEach(function (g) {
        var rows = d.records.filter(function (r) { return r.game === g; });
        if (!rows.length) return;
        body.append(el('h3', { textContent: GAMES[g].name }), el('ul', { class: 'ndr-list' }, ...rows.map(function (r) {
          return el('li', {}, el('span', { class: 'ndr-name', textContent: GAMES[g].stages[r.stage] }),
            el('span', { class: 'ndr-rec', textContent: GAMES[g].show(r.a, r.b, r.stage) }), el('b', { textContent: T(r.rank + '위', '#' + r.rank) }));
        })));
      });
      body.append(el('div', { class: 'ndr-foot' },
        btn(T('로그아웃', 'Log out'), logout),
        btn(T('아이디 삭제', 'Delete ID'), remove, 'ndr-text')));
    });
  }

  function logout(e) {
    e.target.disabled = true;
    var token = who && who.token;
    (window.NDSave ? NDSave.logout() : Promise.resolve({})).then(function (r) {
      rpc('game_logout', { p_token: token }).then(function () {
        setWho(null); dlg.close();
        if (r.ok) r.reload();
      });
    });
  }

  function remove() {
    open(T('아이디 삭제', 'Delete ID'));
    var msg = el('p', { class: 'ndr-msg', role: 'alert' });
    body.append(el('p', { textContent: T('아이디, 닉네임, 모든 기록과 계정에 저장된 진행 삭제. 되돌릴 수 없음', 'Deletes your ID, nicknames, all records and saved progress. Cannot be undone') }), msg,
      el('div', { class: 'ndr-foot' }, btn(T('삭제', 'Delete'), function () {
        rpc('game_delete', { p_token: who && who.token }).then(function (d) {
          if (d.ok) { setWho(null); if (window.NDSave) NDSave.forget(); dlg.close(); } else msg.textContent = ERR[d.error] || ERR.net;
        });
      }, 'ndr-danger'), btn(T('취소', 'Cancel'), mine)));
  }

  function ranking(game, stage) {
    game = game || HERE || Object.keys(GAMES)[0];
    stage = Math.max(GAMES[game].from || 0, stage == null ? (game === HERE ? last : 0) : stage);   // from 이 있으면 그 앞 단계는 고를 수 없다
    var v = open(T('랭킹', 'Rankings'));
    var gs = el('select', { class: 'ndr-input', 'aria-label': T('게임', 'Game') }, ...Object.keys(GAMES).map(function (g) { return el('option', { value: g, textContent: GAMES[g].name }); }));
    var ss = el('select', { class: 'ndr-input', 'aria-label': T('단계', 'Stage') }, ...GAMES[game].stages.map(function (s, i) { return el('option', { value: i, textContent: s }); }).slice(GAMES[game].from || 0));
    gs.value = game; ss.value = stage;
    gs.addEventListener('change', function () { ranking(gs.value, 0); });
    ss.addEventListener('change', function () { ranking(game, +ss.value); });
    var out = el('div', { 'aria-live': 'polite' }, el('p', { class: 'ndr-empty', textContent: T('불러오는 중', 'Loading') }));
    var foot = function () { return who ? '' : el('div', { class: 'ndr-foot' }, btn(T('내 닉네임으로 올리기', 'Use my nickname'), function () { auth(true); }, 'ndr-main')); };
    if (GAMES[game].all) {
      body.append(el('div', { class: 'ndr-pick ndr-one' }, gs), out);
      Promise.all(GAMES[game].stages.map(function (s, i) { return rpc('game_ranking', { p_game: game, p_stage: i, p_token: who ? who.token : guest() }); })).then(function (all) {
        if (v !== view) return;
        if (all.every(function (d) { return d.error; })) return out.replaceChildren(el('p', { class: 'ndr-empty', textContent: ERR.net }));
        out.replaceChildren(el('div', { class: 'ndr-all' }, ...all.map(function (d, i) {
          var top = d.top || [], rows = d.me && d.me.rank > top.length ? top.concat({ rank: d.me.rank, nickname: who ? who.nickname : NONAME, a: d.me.a, me: true }) : top;
          return el('section', {}, el('h3', { textContent: GAMES[game].stages[i] }), rows.length ? el('ol', { class: 'ndr-list' }, ...rows.map(function (r) {
            return el('li', { class: r.me ? 'ndr-me' : '' }, el('b', { textContent: r.rank }), el('span', { class: 'ndr-name', textContent: r.nickname }), el('span', { class: 'ndr-rec', textContent: GAMES[game].show(r.a, 0, i) }));
          })) : el('p', { class: 'ndr-note', textContent: d.error ? ERR.net : T('아직 기록 없음', 'No records yet') }));
        })), foot());
      });
      return;
    }
    body.append(el('div', { class: 'ndr-pick' }, gs, ss), out);
    rpc('game_ranking', { p_game: game, p_stage: stage, p_token: who ? who.token : guest() }).then(function (d) {
      if (v !== view) return;
      if (d.error) return out.replaceChildren(el('p', { class: 'ndr-empty', textContent: ERR.net }));
      var row = function (r) {
        return el('li', { class: r.me ? 'ndr-me' : '' }, el('b', { textContent: r.rank }), el('span', { class: 'ndr-name', textContent: r.nickname }),
          el('span', { class: 'ndr-rec', textContent: GAMES[game].show(r.a, r.b, stage) }));
      };
      out.replaceChildren(d.top.length ? el('ol', { class: 'ndr-list ndr-rank' }, ...d.top.map(row)) : el('p', { class: 'ndr-empty', textContent: T('아직 기록 없음. 첫 1위 도전', 'No records yet. Be the first') }));
      if (d.me && d.me.rank > d.top.length) out.append(el('ol', { class: 'ndr-list ndr-rank' }, row({ rank: d.me.rank, nickname: who ? who.nickname : NONAME, a: d.me.a, b: d.me.b, me: true })));
      out.append(foot());
    });
  }

  // 상단 버튼
  var userBtn = null;
  function paint() { if (userBtn) userBtn.textContent = who ? who.nickname : T('로그인', 'Log in'); }
  function mount() {
    var bar = document.querySelector('[data-rank-menu]');
    if (!bar) return;
    userBtn = btn('', function () { pending = null; if (who) mine(); else auth(false); }, 'ndr-menu');
    bar.append(btn(T('랭킹', 'Rankings'), function () { ranking(); }, 'ndr-menu'), userBtn);
    paint();
  }

  // 목록에 인기 표시(많이 한 순서로 온다)
  function popular() {
    var cards = document.querySelectorAll('.game a');
    if (!cards.length) return;
    rpc('game_popular', {}).then(function (list) {
      if (!Array.isArray(list)) return;
      // 앞의 두 자리(data-fixed)는 고정이고, 인기 게임은 그 뒤부터 앞으로 온다
      list.reverse().forEach(function (g) {
        cards.forEach(function (a) {
          if (a.getAttribute('href') !== '/games/' + g + '.html') return;
          a.append(el('strong', { class: 'ndr-hot', textContent: T('인기', 'Popular') }));
          var li = a.closest('li'), fixed = li.parentNode.querySelectorAll('[data-fixed]');
          if (!li.hasAttribute('data-fixed')) fixed[fixed.length - 1].after(li);
        });
      });
    });
  }

  var played = false;
  window.NDRank = {
    // save.js 가 쓰는 것
    games: GAMES, rpc: rpc, T: T, bungeo: bungeo,
    who: function () { return who; },
    token: function () { return who ? who.token : guest(); },   // 랭킹에서 내 줄을 찾는 표시
    canGuest: canGuest, submit: submit, claim: claim,
    entry: function () { return entry; },
    nickForm: nickForm,
    setNicks: function (n) { if (who) setWho(Object.assign({}, who, { nicks: n })); },
    played: function () { return played; },
    ui: { el: el, btn: btn, open: open, body: function () { return body; }, dialog: function () { return dlg; } },
    stage: function (s) { last = s; },
    // 플레이 횟수. 로그인과 관계없이 페이지를 연 뒤 처음 시작할 때 한 번만 센다.
    play: function () {
      if (played || !HERE) return;
      played = true;
      rpc('game_play', { p_game: HERE });
    },
    // 결과 화면에 저장 결과를 붙인다. rec = {stage, a, b}, 단계가 여럿이면 나머지는 rec.more 에. 저장되면 rec.done 을 부른다. note 가 있으면 저장하지 않고 이유만 보인다
    result: function (box, rec, note) {
      if (!box || !HERE) return;
      last = rec.stage;
      var line = el('div', { class: 'ndr-result', role: 'status' });
      var old = box.querySelector('.ndr-result');
      if (old) old.remove();
      box.append(line);
      var rankBtn = function () { return btn(T('랭킹 보기', 'Ranking'), function () { ranking(HERE, rec.stage); }); };
      if (note) return line.replaceChildren(el('span', { textContent: note }), rankBtn());
      // 로그인하면 이 기록을 닉네임으로 다시 올린다
      function loginBtn(text) { return btn(text, function () { pending = save; auth(true); }, 'ndr-main'); }
      function ask() { line.replaceChildren(loginBtn(T('기록 남기기', 'Save record')), rankBtn()); }
      function save() {
        pending = null;
        if (!who && !canGuest()) return ask();
        line.replaceChildren(el('span', { textContent: T('기록 저장 중', 'Saving') }));
        var member = !!who;
        // 방금 로그인했으면 noname 줄부터 옮겨야 내 기록끼리 순위를 다투지 않는다
        (member ? claim(who.token, HERE) : Promise.resolve()).then(function () {
          return Promise.all([rec].concat(rec.more || []).map(function (r) {
            return submit(HERE, r).then(function (d) { d.stage = r.stage; return d; });
          }));
        }).then(function (all) {
          var d = all.filter(function (x) { return x.error; })[0] || all[0];
          if (d.error === 'no_session') return save();
          if (d.error === 'no_guest' || (!member && d.error === 'too_many')) return ask();
          if (d.error) return line.replaceChildren(el('span', { textContent: ERR[d.error] || ERR.net }), d.error === 'net' ? btn(T('다시 저장', 'Save again'), save) : '');
          if (rec.done) rec.done();
          var text = all.length > 1 ? all.map(function (x) { return GAMES[HERE].stages[x.stage] + ' ' + x.rank + T('위', '') + (x.is_best ? T(' (내 최고)', ' (my best)') : ''); }).join(' · ')
            : (d.is_best ? T('최고 기록 저장', 'New best saved') : T('내 최고 ', 'My best ') + GAMES[HERE].show(d.a, d.b, last)) + ' · ' + d.rank + T('위', '');
          line.replaceChildren(el('span', { textContent: (member ? '' : NONAME + ' · ') + text }), member ? '' : loginBtn(T('내 닉네임으로 올리기', 'Use my nickname')), rankBtn());
        });
      }
      save();
    }
  };
  mount();
  popular();
  askEntry();
  // 로그인할 때 옮기지 못한 noname 기록이 남아 있으면 다시 옮긴다
  if (who && guest()) claim(who.token);
})();
