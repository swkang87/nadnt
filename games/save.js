/* games/save.js: 로그인하면 진행을 계정에 저장하고 다른 기기에서 이어 한다. rank.js 다음에 넣는다.
   - best: 건설 게임 6개의 단계별 최고 등급. 두 기기의 기록을 합쳐 좋은 쪽을 남긴다.
   - snow-lord: "화아서"의 진행. 합칠 수 없으므로 서로 다르면 어느 쪽을 쓸지 묻는다.
   - bungeo: "붕어빵타이쿤"의 진행. 영주 게임과 같은 방식이다.
   로그인하지 않으면 지금까지처럼 이 브라우저에만 저장된다. */
(function () {
  'use strict';
  var R = window.NDRank, ui = R.ui, el = ui.el, btn = ui.btn;
  var T = (R && R.T) || function (ko) { return ko; };   // 옛 rank.js 가 캐시에 남아 있어도 저장은 된다
  var META = 'nd-game-sync';                       // 이 기기의 진행이 누구 것이고 어디까지 계정에 올렸는지
  var LORD = 'lord_camp_v4';
  var LORD_KEYS = [LORD, LORD + '_previous', LORD + '_archive'];
  var EVERY = 30000;

  function get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function set(k, v) { try { localStorage.setItem(k, v); return true; } catch (e) { return false; } }
  function del(k) { try { localStorage.removeItem(k); } catch (e) {} }
  function parse(s) { try { return JSON.parse(s); } catch (e) { return null; } }
  function meta() { return parse(get(META)) || {}; }
  function patch(o) { set(META, JSON.stringify(Object.assign(meta(), o))); }
  function newTag() { return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12); }
  function me() { var w = R.who(); return w && w.nickname; }

  /* 저장 한 번. 응답을 못 받은 지난 저장이 실제로는 들어갔을 수 있어, 보낸 표시를 기억해 두고 내 것으로 본다. */
  function put(slot, data, base, leaving) {
    var w = R.who(); if (!w) return Promise.resolve({ error: 'no_session' });
    var tag = newTag(), sent = (meta()[slot + 'Sent'] || []).slice(-4).concat(tag), o = {};
    o[slot + 'Sent'] = sent; patch(o);
    return R.rpc('game_save', { p_token: w.token, p_slot: slot, p_data: data, p_tag: tag, p_base: base || null }, leaving).then(function (d) {
      if (d.ok) { d.tag = tag; return d; }
      if (d.error === 'conflict' && d.tag && d.tag !== base && sent.indexOf(d.tag) >= 0) return put(slot, data, d.tag, leaving);
      return d;
    });
  }
  function load(slot) {
    var w = R.who();
    return Promise.race([R.rpc('game_load', { p_token: w && w.token, p_slot: slot }),
      new Promise(function (r) { setTimeout(r, 6000, { error: 'net' }); })]);
  }

  /* ---------- 건설 게임 최고 등급 ---------- */
  var GRADE = 'DCBAS';
  function letter(v) { return GRADE.indexOf(typeof v === 'string' ? v : v && v.g); }
  function better(pickB) {
    return function (a, b) {
      var o = Object.assign({}, a);
      Object.keys(b).forEach(function (k) { if (o[k] == null || pickB(o[k], b[k])) o[k] = b[k]; });
      return o;
    };
  }
  var grades = better(function (a, b) { return letter(b) > letter(a); });
  function walls(a, b) {
    var o = { stars: Object.assign({}, a.stars), designs: Object.assign({}, a.designs) };
    Object.keys(b.stars || {}).forEach(function (k) {
      if ((b.stars[k] || 0) > (o.stars[k] || 0)) { o.stars[k] = b.stars[k]; if (b.designs && b.designs[k]) o.designs[k] = b.designs[k]; }
    });
    Object.keys(b.designs || {}).forEach(function (k) { if (!o.designs[k]) o.designs[k] = b.designs[k]; });
    return o;
  }
  function flights(a, b) { return b.n < a.n || (b.n === a.n && b.t < a.t) ? b : a; }
  var BEST = { 'bh-game-best': grades, 'bridge-best': grades, 'tgc-best': grades, 'shoring-best': grades, 'retwall-v1': walls };
  for (var m = 0; m < 3; m++) for (var s = 0; s < 5; s++) BEST['drone-survey-best-v4-' + m + '-' + s] = flights;

  function same(a, b) {
    if (a === b) return true;
    if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
    var k = Object.keys(a);
    return k.length === Object.keys(b).length && k.every(function (x) { return same(a[x], b[x]); });
  }
  function localBest() {
    var o = {};
    Object.keys(BEST).forEach(function (k) { var v = parse(get(k)); if (v && typeof v === 'object') o[k] = v; });
    return o;
  }
  function syncBest(tries) {
    var name = me(); if (!name) return Promise.resolve(false);
    return load('best').then(function (d) {
      if (d.error || me() !== name) return false;
      var owner = meta().bestOwner, mineLocal = !owner || owner === name;
      var here = mineLocal ? localBest() : {}, cloud = parse(d.data) || {}, all = {}, changed = false;
      Object.keys(BEST).forEach(function (k) {
        var a = here[k], b = cloud[k], v = a && b ? BEST[k](a, b) : a || b;
        if (v) { all[k] = v; if (!same(v, a)) { set(k, JSON.stringify(v)); changed = true; } }
        else if (!mineLocal) del(k);
      });
      if (same(all, cloud)) return done(changed);
      return put('best', JSON.stringify(all), d.tag).then(function (r) {
        if (r.ok) return done(changed);
        return r.error === 'conflict' && (tries || 0) < 3 ? syncBest((tries || 0) + 1) : false;
      });
    });
    function done(changed) { patch({ bestOwner: name }); return { changed: changed }; }
  }

  /* ---------- 화아서 ---------- */
  var game = null;        // 게임이 넘겨 준 {flush, block}. 게임 화면에서만 있다.
  var ready = false;      // 계정 진행과 맞춰 본 뒤에만 자동으로 올린다
  var busy = null, level = 0, gift = 0;

  function local() { var raw = get(LORD), d = parse(raw); return d && d.V ? { raw: raw, d: d, at: d.at } : null; }
  function rankOf(d) { return { a: d.V.fur + (d.V.fc || 0), b: Math.floor(d.V.time || 0) }; }
  function describe(d) {
    var r = rankOf(d);
    return R.games['snow-lord'].show(r.a, r.b) + '\n' + T('', 'Saved ') + new Date(d.at).toLocaleString(T('ko-KR', 'en-US'), { dateStyle: 'medium', timeStyle: 'short' }) + T(' 저장', '');
  }
  function status(text) {
    text = text || (R.who() ? T('계정에 자동 저장. 다른 기기에서 로그인하면 이어하기', 'Saved to your account. Log in on another device to continue') : T('로그인 없이 플레이 가능. 로그인하면 계정에 저장, 다른 기기에서 이어하기', 'Login optional. Log in to save and continue on other devices'));
    document.querySelectorAll('[data-cloud-note]').forEach(function (n) { n.textContent = text; });
  }
  /* 랭킹 기록은 저장된 진행에서 다시 계산한 값이라 여러 번 보내도 더해지지 않는다. 서버에는 가장 좋은 값만 남는다.
     단계: 0 용광로 레벨, 1 엔딩까지 걸린 플레이 시간(초), 2 누적 연맹 기부 점수(게임 안 등급 점수와 같은 계산) */
  function giftOf(V) { var g = V.given || {}; return (g.cash || 0) + (g.m || 0) * 500 + (g.l || 0) * 250; }
  function records(V) {
    var r = rankOf({ V: V }), out = [];
    if (r.a >= 2) out.push([0, r.a, r.b]);
    if (V.end === 2 && V.endTime > 0) out.push([1, Math.floor(V.endTime), 0]);
    if (giftOf(V) > 0) out.push([2, giftOf(V), 0]);
    return out;
  }
  var sending = false, retryAt = 0;
  function submit(V, skipGift) {
    var name = me(), sent = meta().lordSent || {};
    if (!(name || R.canGuest()) || sending || Date.now() < retryAt) return;
    var todo = records(V).filter(function (r) { return sent[r[0]] !== r[1] && !(skipGift && r[0] === 2); });
    if (!todo.length) return;
    sending = true;
    Promise.all(todo.map(function (r) {
      return R.submit('snow-lord', { stage: r[0], a: r[1], b: r[2] }).then(function (x) {
        if (x.error && x.error !== 'bad_record') { retryAt = Date.now() + EVERY; return; }
        if (me() !== name) return;
        var s = Object.assign({}, meta().lordSent); s[r[0]] = r[1]; patch({ lordSent: s });
      });
    })).then(function () { sending = false; if (window.NDLive) NDLive.refresh(); });
  }
  function uploaded(l, tag) {
    patch({ lordTag: tag, lordAt: l.at, lordTime: l.d.V.time || 0 });
    status(T('계정에 저장됨 · ', 'Saved to account · ') + new Date().toLocaleTimeString(T('ko-KR', 'en-US'), { timeStyle: 'short' }));
    submit(l.d.V);
  }
  function upload(leaving) {
    var l = local(), mt = meta();
    if (busy) return busy;
    if (!l || !R.who()) return Promise.resolve({ ok: true });
    if (l.at === mt.lordAt) { submit(l.d.V); return Promise.resolve({ ok: true }); }
    busy = put('snow-lord', l.raw, mt.lordTag, leaving).then(function (r) {
      busy = null;
      if (r.ok) uploaded(l, r.tag);
      else if (r.error === 'conflict') { ready = false; if (!leaving) syncLord(); }
      else if (r.error === 'no_session') { ready = false; status(T('로그인 풀림. 이 기기에는 저장됨', 'Logged out. Saved on this device')); }
      else status(T('계정 저장 실패, 다시 시도 예정. 이 기기에는 저장됨', 'Account save failed, will retry. Saved on this device'));
      return r;
    });
    return busy;
  }
  function takeCloud(d) {
    if (game) game.block();
    if (!set(LORD, d.data)) { if (game) game.unblock(); status(T('보관 공간 부족. 계정 진행을 받지 못함', 'Not enough storage. Account progress not loaded')); return false; }
    var c = parse(d.data);
    patch({ lordTag: d.tag, lordAt: c.at, lordTime: c.V.time || 0, lordSent: {} });
    ready = true; status();
    if (game && game.started) location.reload();
    else if (game) game.unblock();
    return true;
  }
  var LORD_PICK = {
    slot: 'snow-lord', title: T('이어 할 진행 선택', 'Choose progress to continue'), note: T('한쪽만 고르면 다른 쪽은 이 기기의 게임 안 "저장 관리"에 보관', 'The other one is kept on this device, in the in-game save menu (저장 관리)'), describe: describe,
    records: function (l) { return records(l.d.V); },
    keep: function (raw) { return set(LORD + '_archive', raw); },
    take: takeCloud,
    kept: function (l, tag) { ready = true; uploaded(l, tag); }
  };
  function choose(l, cloud, d, o) {
    return new Promise(function (resolve) {
      var msg = el('p', { class: 'ndr-msg', role: 'alert' });
      if (game && game.started) game.pause();
      ui.open(o.title);
      var stop = function () { status(T('계정 저장 꺼짐. 진행을 고르면 다시 저장', 'Account saving off. Choose progress to resume')); resolve(); };
      function card(title, text, pick) {
        return el('button', { type: 'button', class: 'ndr-btn ndr-pickone', on: function () { ui.dialog().removeEventListener('close', stop); pick(); } }, el('b', { textContent: title }), el('span', { textContent: text }));
      }
      function both() {
        var made = null;   // 저장만 실패했을 때 같은 닉네임을 다시 만들지 않는다
        R.nickForm(T('둘 다 남기기', 'Keep both'), T('이 기기 진행을 저장할 새 닉네임', 'New nickname for the progress on this device'), function (n, err) {
          (made ? Promise.resolve(made) : R.rpc('game_nick_add', { p_token: R.who() && R.who().token, p_nick: n })).then(function (x) {
            if (!x.token) return err(x.error);
            made = x; R.setNicks(x.nicks);
            return R.rpc('game_save', { p_token: x.token, p_slot: o.slot, p_data: l.raw, p_tag: newTag(), p_base: null }).then(function (r) {
              if (!r.ok) return err(T('저장 실패. 다시 누르면 이어서 저장', 'Save failed. Press again to retry'));
              return R.claim(x.token, o.slot).then(function () { return Promise.all(o.records(l).map(function (q) {
                return R.rpc('game_submit', { p_token: x.token, p_game: o.slot, p_stage: q[0], p_a: q[1], p_b: q[2] });
              })); }).then(function () {
                R.rpc('game_logout', { p_token: x.token });
                ui.dialog().removeEventListener('close', stop); ui.dialog().close(); o.take(d); resolve();
              });
            });
          });
        });
        ui.dialog().addEventListener('close', stop, { once: true });
      }
      function fail(t) { msg.textContent = t; ui.dialog().addEventListener('close', stop, { once: true }); }
      ui.body().append(
        el('p', { textContent: T('닉네임 ' + me() + ': 계정과 이 기기의 진행이 다름', me() + ': account and device progress differ') }),
        el('div', { class: 'ndr-two' },
          (R.who().nicks || 1) < 5 ? card(T('둘 다 남기기', 'Keep both'), T('계정 진행은 그대로, 이 기기 진행은 새 닉네임으로', 'Account progress stays. This device goes to a new nickname'), both) : null,
          card(T('계정 진행', 'Account progress'), o.describe(cloud), function () {
            if (!o.keep(l.raw, l)) return fail(T('보관 공간 부족', 'Not enough storage'));
            ui.dialog().close(); o.take(d); resolve();
          }),
          card(T('이 기기 진행', 'This device'), o.describe(l.d), function () {
            if (!o.keep(d.data)) return fail(T('보관 공간 부족', 'Not enough storage'));
            put(o.slot, l.raw, d.tag).then(function (r) {
              if (!r.ok) return fail(T('저장 실패. 잠시 뒤 다시', 'Save failed. Try again later'));
              o.kept(l, r.tag); ui.dialog().close(); resolve();
            });
          })),
        el('p', { class: 'ndr-note', textContent: o.note }), msg);
      ui.dialog().addEventListener('close', stop, { once: true });
    });
  }
  function syncLord() {
    var name = me(); if (!name) { status(); return Promise.resolve(); }
    return load('snow-lord').then(function (d) {
      if (me() !== name) return;
      var mt = meta(), l = local(), mine = mt.owner === name, cloud = parse(d.data);
      if (d.error) { ready = d.error === 'net' && mine; status(T('계정 연결 안 됨. 이 기기에는 저장됨', 'Account not connected. Saved on this device')); return; }
      // 로그인이 풀린 채 남은 다른 아이디의 진행은 내 계정에 올리지 않는다
      if (l && mt.owner && !mine) { set(LORD + '_archive', l.raw); del(LORD); del(LORD + '_previous'); l = null; if (game && game.started) { game.block(); if (!cloud) { location.reload(); return; } } }
      if (!mine) patch({ lordTag: null, lordAt: null, lordTime: null, lordSent: {}, 'snow-lordSent': [], owner: name }), mt = meta();
      if (!cloud || !cloud.V) { ready = true; status(); return l ? upload() : null; }
      if (!l) return void takeCloud(d);
      var fromHere = d.tag === mt.lordTag || (mt['snow-lordSent'] || []).indexOf(d.tag) >= 0;
      if (fromHere) { patch({ lordTag: d.tag }); ready = true; status(); return upload(); }
      if (l.raw === d.data) return void takeCloud(d);
      // 이 기기에서 올린 뒤로 더 한 것이 없으면 계정 진행을 따른다(다른 기기에서 새로 시작한 경우 포함)
      if (mine && l.at === mt.lordAt && set(LORD + '_archive', l.raw)) return void takeCloud(d);
      // 다른 기기에서 더 한 경우. 창을 닫을 때 못 올린 1분 이내의 차이는 묻지 않고 보관만 한다
      var extra = (l.d.V.time || 0) - (mt.lordTime || 0);
      if (mine && mt.lordTime != null && extra < 60 && (cloud.V.time || 0) >= (l.d.V.time || 0) && rankOf(cloud).a >= rankOf(l.d).a && set(LORD + '_archive', l.raw)) return void takeCloud(d);
      return choose(l, cloud, d, LORD_PICK);
    });
  }

  var syncing = null;     // 맞추는 중에 게임을 시작하면 끝난 뒤에 시작한다
  function syncAll() {
    // 고르는 창이 겹치지 않게 진행은 차례로 맞춘다
    var p = syncing = Promise.all([syncBest(), syncLord().then(function () { return syncBun(); })]).then(function (r) { return r[0]; });
    p.catch(function () {}).then(function () { if (syncing === p) syncing = null; });
    return p;
  }

  /* ---------- 붕어빵타이쿤 ----------
     게임은 장사 중 1초마다 BUN 에 저장한다. 계정에는 단계가 끝날 때, 멈출 때, 30초마다 올린다. */
  var BUN = 'bungeo-night-1', bun = null, bunReady = false, bunBusy = null;
  function bunLocal() { var raw = get(BUN), d = parse(raw); return d && d.day > 0 ? { raw: raw, d: d } : null; }
  // 소리 설정과 최고 날짜는 진행으로 치지 않는다
  function bunCore(d) { var c = Object.assign({}, d); delete c.mute; delete c.best; return c; }
  function bunSame(a, b) { return !!a && !!b && same(bunCore(a), bunCore(b)); }
  function bunNew(d) { return d.day === 1 && !d.mid && !d.total; }
  function bunStage(d) { return d.v ? (d.day > 30 ? 110 : 100) + d.day : d.day; }   // v 가 없으면 날짜로 세던 예전 진행. 신제품 난이도(31~50)는 141~160
  // e 가 없으면 랭킹을 비우기(2026-12-24) 전에 번 것이라 보내지 않는다. bunSent1 은 그 뒤로 보낸 기록
  // 0 은 base(뒷단계부터 시작할 때 쳐 준 금액)보다 더 벌었을 때만. 2 는 가장 높이 깬 단계(1~50), 3 은 무한 경쟁 최고 수익
  function bunRecords(l) { return !l.d.e ? [] : [[0, l.d.total > (l.d.base || 0) ? l.d.total : 0, bunStage(l.d)], [1, l.d.combo, bunStage(l.d)], [2, l.d.v ? l.d.clear : 0, 0], [3, l.d.duel || 0, 0]].filter(function (r) { return r[1] > 0; }); }
  function bunSubmit(l) {
    var name = me(), sent = meta().bunSent1 || {};
    if (!name && !R.canGuest()) return;
    bunRecords(l).forEach(function (r) {
      if (sent[r[0]] >= r[1]) return;
      R.submit('bungeo', { stage: r[0], a: r[1], b: r[2] }).then(function (x) {
        var s = Object.assign({}, meta().bunSent1), n = {};
        if (x.error || me() !== name) return;
        n[r[0]] = Math.max(r[1], s[r[0]] || 0); patch({ bunSent1: Object.assign(s, n) });
      });
    });
  }
  function bunDone(l, tag) {
    patch({ bunTag: tag, bunData: l.raw }); bunReady = true;
    if (bun) status(T('계정에 저장됨 · ', 'Saved to account · ') + new Date().toLocaleTimeString(T('ko-KR', 'en-US'), { timeStyle: 'short' }));
    bunSubmit(l);
  }
  // 깬 단계는 어느 쪽 진행을 고르든 더 높은 쪽을 남긴다
  function bunClear(clear) {
    var l = bunLocal();
    if (l && clear > (l.d.clear || 0)) set(BUN, JSON.stringify(Object.assign(l.d, { clear: clear })));
  }
  function bunTake(d) {
    var l = bunLocal(), clear = l && l.d.clear;
    if (!set(BUN, d.data)) return;
    patch({ bunTag: d.tag, bunData: d.data }); bunReady = true;
    bunClear(clear);
    if (bun) { status(); bun.load(); }
  }
  // quiet: 떠나는 중이라 다른 기기와 어긋나도 묻지 않는다
  function bunUp(quiet, leaving) {
    if (bunBusy) return bunBusy.then(function () { return bunUp(quiet, leaving); });
    var l = bunLocal(), mt = meta();
    if (!l || !R.who() || bunSame(l.d, parse(mt.bunData)) || (!mt.bunTag && bunNew(l.d) && !l.d.clear)) return Promise.resolve({ ok: true });
    bunBusy = put('bungeo', l.raw, mt.bunTag, leaving).then(function (r) {
      bunBusy = null;
      if (r.ok) bunDone(l, r.tag);
      else if (r.error === 'conflict') { bunReady = false; if (!quiet) syncBun(); }
      else if (bun) status(r.error === 'no_session' ? T('로그인 풀림. 이 기기에는 저장됨', 'Logged out. Saved on this device') : T('계정 저장 실패, 다시 시도 예정. 이 기기에는 저장됨', 'Account save failed, will retry. Saved on this device'));
      return r;
    });
    return bunBusy;
  }
  function syncBun() {
    var name = me(); if (!name) return Promise.resolve();
    return load('bungeo').then(function (d) {
      if (me() !== name) return;
      var mt = meta(), l = bunLocal(), mine = mt.bunOwner === name, cloud = parse(d.data);
      if (d.error) { bunReady = d.error === 'net' && mine; if (bun) status(T('계정 연결 안 됨. 이 기기에는 저장됨', 'Account not connected. Saved on this device')); return; }
      // 로그인이 풀린 채 남은 다른 닉네임의 진행은 이 계정에 올리지 않는다
      if (l && mt.bunOwner && !mine) { del(BUN); l = null; if (bun && !cloud) bun.load(); }
      if (!mine) { patch({ bunOwner: name, bunTag: null, bunData: null, bunSent1: {}, bungeoSent: [] }); mt = meta(); }
      if (bun) status();
      if (!cloud) { bunReady = true; return bunUp(); }
      if (l && cloud.clear) { bunClear(cloud.clear); l = bunLocal(); }
      if (!l || bunSame(l.d, cloud)) return bunTake(d);
      if (d.tag === mt.bunTag || (mt.bungeoSent || []).indexOf(d.tag) >= 0) { patch({ bunTag: d.tag }); bunReady = true; return bunUp(); }
      // 이 기기에서 따로 더 한 것이 없으면 계정 진행을 따른다
      if (mine ? bunSame(l.d, parse(mt.bunData)) : bunNew(l.d)) return bunTake(d);
      if (bunNew(cloud)) return put('bungeo', l.raw, d.tag).then(function (r) { if (r.ok) bunDone(l, r.tag); });
      return choose(l, cloud, d, {
        slot: 'bungeo', title: T('이어 할 붕어빵 장사 선택', 'Choose Bungeoppang Tycoon progress'), note: T('한쪽만 고르면 다른 쪽 진행은 지워짐', 'The one you do not choose is deleted'),
        describe: function (x) { var won = (x.total || 0).toLocaleString('ko-KR'); return T(R.bungeo(bunStage(x)) + (x.mid ? ' 장사 중' : '') + '\n총수익 ' + won + '원', R.bungeo(bunStage(x)) + (x.mid ? ', open' : '') + '\nTotal profit ₩' + won); },
        records: bunRecords,
        keep: function (raw, here) { if (here) bunSubmit(here); return true; },
        take: bunTake, kept: bunDone
      });
    });
  }

  window.NDSave = {
    // 게임이 시작 화면을 띄우기 전에 부른다. 계정 진행을 먼저 받아 온 뒤 이어진다.
    ready: function (g) { game = g; status(); return R.entry().then(function () { return R.who() ? syncAll().catch(function () {}) : null; }); },
    readyBungeo: function (g) { bun = g; return R.entry().then(function () { return R.who() ? syncAll().catch(function () {}) : null; }); },
    // 붕어빵 게임에서 하루가 끝나거나 멈췄을 때
    bungeo: function () { if (bunReady) bunUp(); else if (R.canGuest() && bunLocal()) bunSubmit(bunLocal()); },
    note: function () { status(); },
    syncing: function () { return syncing; },
    // 게임이 브라우저에 저장할 때마다(2초) 부른다. 레벨이 오르면 바로 올리고, 기부는 멈춘 뒤에 랭킹에 보낸다.
    saved: function (V) {
      var lv = rankOf({ V: V }).a, g = giftOf(V);
      if (ready && lv > level && level) upload();
      if (ready || R.canGuest()) submit(V, g !== gift);
      level = lv; gift = g;
    },
    // 게임 화면을 떠나기 전에 남은 진행을 계정에 올린다
    push: function () { return ready ? upload() : Promise.resolve(); },
    // 건설 게임 한 판이 끝났을 때
    best: function () { if (R.who()) syncBest(); },
    login: function () {
      if (game) game.flush();
      if (bun) bun.flush();
      return syncAll().then(function (b) { refresh(b); });
    },
    // 올린 것이 확인됐을 때만 이 기기에서 지운다
    logout: function () {
      kick();
      if (game) game.flush();
      if (bun) bun.flush();
      return Promise.all([syncBest(), ready || !game ? pushLord() : { error: 'off' }, pushBun()]).then(function (r) {
        if (r[0]) Object.keys(BEST).forEach(del);
        if (r[1].ok) { ready = false; if (game) game.block(); LORD_KEYS.forEach(del); }
        if (r[2].ok) { bunReady = false; if (bun) bun.block(); del(BUN); }
        var ok = !!(r[0] && r[1].ok && r[2].ok);
        if (ok) del(META);
        return { ok: ok, reload: function () { if (game || bun || document.querySelector('.kbg-bar')) location.reload(); } };
      });
    },
    // 닉네임을 바꾸기 전: 다른 탭의 게임을 멈추고, 계정과 맞춘 뒤 올리고, 이 기기에서 비운다
    leave: function () {
      kick();
      if (game) game.flush();
      return new Promise(function (r) { setTimeout(r, 400); }).then(function () { return ready && game ? null : syncAll(); })
        .then(function () { return NDSave.logout(); }).catch(function () { return { ok: false }; });
    },
    block: function () { ready = bunReady = false; if (game) game.block(); if (bun) bun.block(); },
    forget: function () { del(META); ready = bunReady = false; status(); }
  };
  // 로그아웃하거나 닉네임을 바꾸는 동안 다른 탭의 저장을 멈춘다. 끝나면 로그인 상태가 바뀌어 그 탭이 다시 열리고(rank.js), 실패하면 잠시 뒤 다시 연다
  function kick() { set('nd-game-leave', String(Date.now())); }
  window.addEventListener('storage', function (e) {
    if (e.key !== 'nd-game-leave' || !(game || bun)) return;
    NDSave.block(); setTimeout(function () { location.reload(); }, 10000);
  });
  function pushBun() {
    var l = bunLocal();
    if (!l || (bunNew(l.d) && !meta().bunTag)) return Promise.resolve({ ok: true });
    return meta().bunOwner === me() ? bunUp(true) : Promise.resolve({ error: 'off' });
  }
  // 게임 화면이 아닌 곳에서 로그아웃할 때: 내 진행이 맞고 올릴 것이 남았으면 올린다
  function pushLord() {
    var l = local(), mt = meta();
    if (!l) return Promise.resolve({ ok: true });
    if (mt.owner !== me()) return Promise.resolve({ error: 'off' });
    return upload();
  }
  function refresh(b) { if (b && b.changed && document.querySelector('.kbg-bar') && !game && !bun && !R.played() && !(ui.dialog() && ui.dialog().open)) location.reload(); }

  setInterval(function () { if (document.hidden) return; if (game && ready) upload(); if (bun && bunReady) bunUp(); }, EVERY);
  document.addEventListener('visibilitychange', function () { if (document.hidden && game && ready) { game.flush(); upload(true); } if (document.hidden && bun) { bun.flush(); if (bunReady) bunUp(true, true); } });
  if (document.querySelector('.kbg-bar') && !document.querySelector('[data-cloud-note]') && R.who()) R.entry().then(function () { return syncBest(); }).then(refresh);
})();
