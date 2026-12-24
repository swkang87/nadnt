// 한국어/영어 보기. 고른 언어는 브라우저에 기억하고, 주소의 ?lang=en 이 있으면 그것이 먼저다.
// 화면이 깜빡이지 않게 <head> 에서 바로 실행한다. 글은 각 HTML 에 lang="ko", lang="en" 으로 나란히 있다.
(function () {
  'use strict';
  var KEY = 'nd-lang', root = document.documentElement;
  var asked = (/[?&]lang=(ko|en)\b/.exec(location.search) || [])[1];
  function saved() { try { return localStorage.getItem(KEY); } catch (e) { return null; } }
  // 영주 게임은 안에 영어가 있어서, 언어를 바꾸면 그 게임의 언어도 맞춘다
  if (asked && asked !== saved()) try {
    localStorage.setItem(KEY, asked);
    localStorage.setItem('lord_language', JSON.stringify(asked));
  } catch (e) {}
  root.lang = (asked || saved()) === 'en' ? 'en' : 'ko';

  document.addEventListener('DOMContentLoaded', function () {
    if (root.lang === 'en') {
      document.title = document.querySelector('title').dataset.en || document.title;
      document.querySelectorAll('[data-en-label]').forEach(function (n) { n.setAttribute('aria-label', n.dataset.enLabel); });
    }
    // 고른 게임 분류(#build)는 언어를 바꿔도 남긴다
    document.querySelectorAll('a.lang').forEach(function (a) {
      a.addEventListener('click', function () { a.hash = location.hash; });
    });
  });
  // 뒤로 가기로 돌아온 화면이 그 사이 바꾼 언어와 다르면 다시 연다
  window.addEventListener('pageshow', function (e) {
    if (e.persisted && !asked && (saved() === 'en' ? 'en' : 'ko') !== root.lang) location.reload();
  });
})();
