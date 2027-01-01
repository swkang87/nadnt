#!/usr/bin/env python3
"""HTML 이 부르는 우리 js, css 주소에 내용으로 만든 버전(?v=...)을 붙인다.
브라우저가 옛 파일을 10분쯤 갖고 있어서, 새 HTML 과 옛 js 가 섞이면 게임이 열리지 않는다.
js, css, html 을 고친 뒤 올리기 전에 저장소 맨 위에서 돌린다: python3 tools/stamp.py"""
import hashlib, pathlib, re

ROOT = pathlib.Path(__file__).resolve().parent.parent
TAG = re.compile(r'(<(?:script|link)\b[^>]*?\b(?:src|href)=")([^":?#]+\.(?:js|css))(?:\?v=\w+)?(")')

for page in sorted([*ROOT.glob('*.html'), *ROOT.glob('games/*.html'), *ROOT.glob('utility/*.html')]):
    def stamp(m):
        path = m[2]
        f = ROOT / path.lstrip('/') if path.startswith('/') else page.parent / path
        if not f.is_file():
            return m[0]
        return f'{m[1]}{path}?v={hashlib.md5(f.read_bytes()).hexdigest()[:8]}{m[3]}'
    with open(page, encoding='utf-8', newline='') as fh:
        old = fh.read()
    new = TAG.sub(stamp, old)
    if new != old:
        with open(page, 'w', encoding='utf-8', newline='') as fh:
            fh.write(new)
        print('바꿈', page.relative_to(ROOT))
