import { describe, it, expect } from "vitest";
import { lerSuperficieCompleta, lerSuperficiePontos } from "../fluxo";

// Tudo fictício.
const XML =
  '<?xml version="1.0"?><LandXML version="1.2"><Surfaces>' +
  '<Surface name="A"><Definition surfType="TIN"><Pnts><P id="1">10 20 30</P><P id="2">11 21 31</P><P id="3">12 22 32</P><P id="x">a b c</P></Pnts>' +
  '<Faces><F>1 2 3</F><F i="1">1 2 3</F><F>1 2 99</F><F>1 2</F></Faces></Definition></Surface>' +
  '<Surface name="B"><Definition surfType="TIN"><Pnts><P id="1">50 60 70</P></Pnts><Faces></Faces></Definition></Surface>' +
  "</Surfaces></LandXML>";

async function* pedacos(texto: string, tamanho: number) {
  const b = new TextEncoder().encode(texto);
  for (let i = 0; i < b.length; i += tamanho) yield b.subarray(i, i + tamanho);
}

describe("leitor em fluxo: modo só pontos", () => {
  it("entrega os mesmos pontos do modo completo, sem faces", async () => {
    const completo: number[][] = [];
    await lerSuperficieCompleta(pedacos(XML, 7), (s) => completo.push([...s.pontos]));
    const so: number[][] = [];
    const faces: number[] = [];
    await lerSuperficiePontos(pedacos(XML, 7), (s, i) => {
      so.push([...s.pontos]);
      faces.push(i);
    });
    expect(so).toEqual(completo);
    expect(faces).toEqual([0, 1]);
  });

  it("conta o que é barato (lidas, invisíveis) e devolve null no que exigiria guardar os ids", async () => {
    const r = await lerSuperficiePontos(pedacos(XML, 1000), () => {});
    expect(r).toEqual({
      superficies: 2,
      pontosLidos: 4,
      pontosInvalidos: 1,
      facesLidas: 4,
      facesInvisiveis: 1,
      facesValidas: null,
      facesSemPonto: null,
      facesInvalidas: null,
    });
  });

  it("não guarda o mapa de ids: ponto e face sem pareamento seguem a leitura (nenhum erro)", async () => {
    const r = await lerSuperficiePontos(pedacos(XML, 3), () => {});
    expect(r.pontosLidos).toBe(4);
  });

  it("o modo completo segue contando faces como antes", async () => {
    const r = await lerSuperficieCompleta(pedacos(XML, 1000), () => {});
    expect(r).toMatchObject({ facesLidas: 4, facesInvisiveis: 1, facesValidas: 1, facesSemPonto: 1, facesInvalidas: 1 });
  });

  it("arquivo cortado continua recusado no modo só pontos", async () => {
    await expect(lerSuperficiePontos(pedacos(XML.replace("</LandXML>", ""), 50), () => {})).rejects.toThrow(/incompleto|cortado/);
  });

  it("respeita maxPontos", async () => {
    await expect(lerSuperficiePontos(pedacos(XML, 50), () => {}, { maxPontos: 2 })).rejects.toThrow(/mais de 2 pontos/);
  });
});
