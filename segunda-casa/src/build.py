#!/usr/bin/env python3
"""Gera o site num arquivo HTML único a partir de template.html + img/.

Uso:  python3 build.py            -> escreve ../index.html
      python3 build.py saida.html -> escreve no caminho indicado

As fotos ficam em img/ como JPG/PNG originais; aqui elas viram WebP
e entram embutidas (base64). No navegador, o script converte cada uma
em Blob URL uma vez só, para não duplicar texto gigante no DOM.
"""
import base64
import io
import json
import os
import sys

from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
TEMPLATE = os.path.join(HERE, 'template.html')
IMG = os.path.join(HERE, 'img')
OUT = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, '..', 'index.html')

PHOTOS = ['modelo', 'conjunto-sh', 'kit-anjos', 'kit-cinza', 'stranger', 'bone', 'calcada']


def b64(data):
    return base64.b64encode(data).decode('ascii')


def to_webp(path, **opts):
    buf = io.BytesIO()
    Image.open(path).save(buf, 'WEBP', method=6, **opts)
    return buf.getvalue()


assets = {}
for name in PHOTOS:
    assets[name] = {'t': 'image/webp', 'd': b64(to_webp(os.path.join(IMG, name + '.jpg'), quality=78))}
assets['logo'] = {'t': 'image/webp', 'd': b64(to_webp(os.path.join(IMG, 'logo.png'), lossless=True))}
assets['stroke'] = {'t': 'image/webp', 'd': b64(to_webp(os.path.join(IMG, 'stroke.png'), quality=85))}

# favicon 64x64 a partir do logo
logo = Image.open(os.path.join(IMG, 'logo.png')).convert('RGBA')
fav = Image.new('RGBA', (64, 64), (255, 255, 255, 255))
small = logo.copy()
small.thumbnail((58, 58))
fav.paste(small, ((64 - small.width) // 2, (64 - small.height) // 2), small)
buf = io.BytesIO()
fav.save(buf, 'PNG', optimize=True)

tpl = open(TEMPLATE, encoding='utf-8').read()
for marker in ('{{ASSETS}}', '{{FAVICON}}'):
    if tpl.count(marker) != 1:
        raise SystemExit('template inválido: esperado 1x ' + marker)

html = (tpl
        .replace('{{FAVICON}}', 'data:image/png;base64,' + b64(buf.getvalue()))
        .replace('{{ASSETS}}', json.dumps(assets, separators=(',', ':'))))
if '{{' in html:
    raise SystemExit('sobrou marcador {{...}} no HTML')

with open(OUT, 'w', encoding='utf-8') as f:
    f.write(html)

img_bytes = sum(len(a['d']) for a in assets.values())
print(f'ok: {OUT}  total {len(html)/1024:.0f} KB  (imagens base64 {img_bytes/1024:.0f} KB)')
