// 게임 목록 분류: 전체보기 / 건설 / 기타. 고른 분류는 주소 끝(#build, #etc)에 남아 링크로 보낼 수 있다.
(function () {
  'use strict';
  var bar = document.querySelector('.kinds');
  var buttons = [].slice.call(bar.querySelectorAll('button'));
  function show(kind) {
    if (!buttons.some(function (b) { return b.dataset.kind === kind; })) kind = '';
    buttons.forEach(function (b) { b.setAttribute('aria-pressed', b.dataset.kind === kind); });
    document.querySelectorAll('.game').forEach(function (g) { g.hidden = !!kind && g.dataset.kind !== kind; });
  }
  bar.addEventListener('click', function (e) {
    var b = e.target.closest('button');
    if (!b) return;
    history.replaceState(null, '', b.dataset.kind ? '#' + b.dataset.kind : location.pathname + location.search);
    show(b.dataset.kind);
  });
  window.addEventListener('hashchange', function () { show(location.hash.slice(1)); });
  show(location.hash.slice(1));
  bar.hidden = false;
})();
