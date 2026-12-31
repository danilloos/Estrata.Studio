"""
Gera as duas fontes do laudo em PDF (public/fonts/Overpass-Regular.ttf e Overpass-Bold.ttf).

O react-pdf não lê fonte variável nem woff2 comprimido da tela, e não liga recurso OpenType. Por isso, aqui:
  - cada peso vira um arquivo estático;
  - os algarismos já saem com largura fixa (tnum), para a coluna de números alinhar;
  - o kerning sai, para a vírgula alinhar nas colunas;
  - as marcas de acento (GDEF) saem: a Overpass põe o ponto médio entre elas, e o react-pdf o desenhava sem largura ("v3 ·Validado");
  - o delta grego usa o desenho do incremento, que a Overpass tem.

Entrada: Overpass[wght].ttf de https://github.com/google/fonts/tree/main/ofl/overpass (licença OFL, sem nome reservado).
Uso: uv run --python 3.12 --with fonttools==4.59.0 python scripts/assets/gerar_fonte_laudo.py <Overpass[wght].ttf> public/fonts
"""
import sys
from pathlib import Path

from fontTools.subset import Options, Subsetter
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

ALGARISMOS = "0123456789"
SIMBOLOS = [0x0394, 0x03A9, 0x03BC, 0x03C0, 0x03C1, 0x2070, 0x2074, *range(0x2010, 0x2027), 0x2030, 0x20AC, 0x2122, 0x2190, 0x2192, 0x2194,
            0x2206, 0x2211, 0x2212, 0x221A, 0x221E, 0x2248, 0x2260, 0x2264, 0x2265]
CARACTERES = [*range(0x20, 0x7F), *range(0xA0, 0x180), *SIMBOLOS]


def largura_fixa(fonte):
    trocas = {}
    gsub = fonte["GSUB"].table
    for registro in gsub.FeatureList.FeatureRecord:
        if registro.FeatureTag != "tnum":
            continue
        for i in registro.Feature.LookupListIndex:
            for sub in gsub.LookupList.Lookup[i].SubTable:
                trocas.update(getattr(sub, "ExtSubTable", sub).mapping)
    for tabela in fonte["cmap"].tables:
        for c in ALGARISMOS:
            if ord(c) in tabela.cmap:
                atual = tabela.cmap[ord(c)]  # as subtabelas dividem o mesmo mapa: a segunda volta já acha o trocado
                tabela.cmap[ord(c)] = trocas.get(atual, atual)
        if tabela.isUnicode() and 0x2206 in tabela.cmap:
            tabela.cmap.setdefault(0x0394, tabela.cmap[0x2206])


def gerar(origem, destino, nome, peso):
    fonte = instantiateVariableFont(TTFont(origem), {"wght": peso}, updateFontNames=True)
    largura_fixa(fonte)
    opcoes = Options(layout_features=[], drop_tables=["GDEF", "GPOS", "GSUB"], hinting=False, notdef_outline=True)
    corte = Subsetter(opcoes)
    corte.populate(unicodes=CARACTERES)
    corte.subset(fonte)
    larguras = {fonte["hmtx"][fonte.getBestCmap()[ord(c)]][0] for c in ALGARISMOS}
    assert len(larguras) == 1, "algarismos com larguras diferentes"
    fonte.save(Path(destino) / f"Overpass-{nome}.ttf")


if __name__ == "__main__":
    gerar(sys.argv[1], sys.argv[2], "Regular", 400)
    gerar(sys.argv[1], sys.argv[2], "Bold", 700)
