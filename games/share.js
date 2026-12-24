/* ══════════════════════════════════════════════════════════════
   games/share.js — 게임 공통 스크립트
   · KBG.start(stage)          : 게임(스테이지) 시작 기록 (GA4 game_start)
   · KBG.end(box, {clear,text,rec}): 결과 기록 (GA4 game_end) + 결과 화면에 공유 버튼 추가, rec 가 있으면 랭킹 저장
   · 공유: navigator.share → 없으면 링크 복사
   · gtag 가 없으면 기록은 조용히 건너뛴다. 회사명은 공유 문구에 넣지 않는다.
══════════════════════════════════════════════════════════════ */
(function () {
  'use strict';
  var me = document.currentScript;
  var GAME = (me && me.getAttribute('data-game')) || document.title;

  function ga(ev, params) {
    try {
      if (typeof window.gtag === 'function') window.gtag('event', ev, params);
    } catch (e) { /* 분석 실패는 게임에 영향 주지 않음 */ }
  }

  function pageUrl() {
    return location.origin + location.pathname;
  }

  var toastTimer = 0;
  function toast(msg) {
    var t = document.getElementById('kbg-toast');
    if (!t) {
      t = document.createElement('div');
      t.id = 'kbg-toast';
      t.setAttribute('role', 'status');
      document.body.appendChild(t);
    }
    t.textContent = msg;
    t.className = 'on';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.className = ''; }, 2200);
  }

  function fallbackCopy(s) {
    var ta = document.createElement('textarea');
    ta.value = s;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    var ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    document.body.removeChild(ta);
    return ok;
  }

  function copy(s) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(s).then(function () {
        toast('링크를 복사했어요');
      }, function () {
        toast(fallbackCopy(s) ? '링크를 복사했어요' : '주소창의 링크를 복사해 주세요');
      });
      return;
    }
    toast(fallbackCopy(s) ? '링크를 복사했어요' : '주소창의 링크를 복사해 주세요');
  }

  function share(text) {
    var line = GAME + ' — ' + text;
    var url = pageUrl();
    ga('game_share', { game_name: GAME });
    if (navigator.share) {
      navigator.share({ title: GAME, text: line, url: url }).then(function () {}, function () {});
      return;
    }
    copy(line + '\n' + url);
  }

  window.KBG = {
    start: function (stage, index) {
      if (window.NDRank) { NDRank.stage(index || 0); NDRank.play(); }
      ga('game_start', { game_name: GAME, stage: String(stage || '') });
    },
    end: function (box, o) {
      o = o || {};
      if (window.NDSave) NDSave.best();
      ga('game_end', { game_name: GAME, result: o.clear ? 'clear' : 'fail' });
      if (!box) return;
      var old = box.querySelector('.kbg-share');
      if (old) old.parentNode.removeChild(old);
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'kbg-share';
      b.textContent = '공유하기';
      var text = o.text || '';
      b.addEventListener('click', function (e) {
        e.stopPropagation();
        share(text);
      });
      box.appendChild(b);
      if (o.rec && window.NDRank) NDRank.result(box, o.rec, o.recNote);
    }
  };
})();
