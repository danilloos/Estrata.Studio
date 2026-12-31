"""
Corrige o ponto médio ("·") na fonte das telas (public/fonts/Overpass-var-2.woff2).

A Overpass classifica o ponto médio como marca de acento (GDEF, classe 3) e o navegador o desenha sem largura: "Crescente ·Faixa 1".
Aqui ele volta a ser letra comum. O nome do arquivo muda a cada correção: o service worker guarda /fonts sem prazo.

Uso: uv run --python 3.12 --with fonttools==4.59.0 --with brotli==1.1.0 python scripts/assets/ponto_medio_da_tela.py <entrada.woff2> <saida.woff2>
"""
import sys

from fontTools.ttLib import TTFont

fonte = TTFont(sys.argv[1])
classes = fonte["GDEF"].table.GlyphClassDef.classDefs
classes[fonte.getBestCmap()[0xB7]] = 1
fonte.flavor = "woff2"
fonte.save(sys.argv[2])
