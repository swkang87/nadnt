// 파일 정리 예시: 기본 배치는 "정리된 상태"이고, 스크립트가 흩어진 위치를 계산합니다.
(function () {
  var desk = document.getElementById('desk');
  var btn = document.getElementById('tidy');
  var area = desk.querySelector('.groups');
  var files = [].slice.call(desk.querySelectorAll('.file'));
  // 흩어진 위치(가로·세로 비율)와 기울기
  var spots = [
    [.62, .02, -5], [.04, .40, 4], [.36, .74, -3],
    [.02, .04, 3], [.72, .46, 7], [.30, .30, -8],
    [.33, .00, 5], [.60, .78, -4], [.05, .80, 6]
  ];

  function scatter() {
    var a = area.getBoundingClientRect();
    files.forEach(function (f, i) {
      var x = 0, y = 0, n = f;
      while (n && n !== desk) { x += n.offsetLeft; y += n.offsetTop; n = n.offsetParent; }
      if (n !== desk) { x -= desk.offsetLeft; y -= desk.offsetTop; }
      var tx = area.offsetLeft - desk.offsetLeft + spots[i][0] * (a.width - f.offsetWidth) / .72;
      var ty = area.offsetTop - desk.offsetTop + spots[i][1] * (a.height - f.offsetHeight) / .8;
      f.style.setProperty('--dx', Math.round(tx - x) + 'px');
      f.style.setProperty('--dy', Math.round(ty - y) + 'px');
      f.style.setProperty('--r', spots[i][2] + 'deg');
      f.style.setProperty('--i', i);
    });
  }

  function still(fn) {
    desk.classList.add('still');
    fn();
    void desk.offsetWidth;
    desk.classList.remove('still');
  }

  still(function () { scatter(); desk.classList.add('messy'); });
  btn.hidden = false;
  btn.addEventListener('click', function () {
    var messy = desk.classList.toggle('messy');
    btn.querySelector('[lang=ko]').textContent = messy ? '정리하기' : '다시 흩어 놓기';
    btn.querySelector('[lang=en]').textContent = messy ? 'Tidy up' : 'Scatter again';
  });
  window.addEventListener('resize', function () { still(scatter); });
  if (document.fonts) document.fonts.ready.then(function () { still(scatter); });
})();
