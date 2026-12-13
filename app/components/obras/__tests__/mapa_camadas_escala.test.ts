import { describe, it, expect, vi } from "vitest";
import { adicionarCamadaPontos, adicionarCamadasObras } from "../mapa_camadas";
import { LARGURA_PADRAO } from "@/lib/domain/obra/estilo_linha";
import { exprPorZoom } from "@/lib/domain/obra/escala";

const VAZIO = { type: "FeatureCollection" as const, features: [] };
const mapa = () => ({ hasImage: () => true, addImage: vi.fn(), addSource: vi.fn(), addLayer: vi.fn() });
const camada = (m: ReturnType<typeof mapa>, id: string) => m.addLayer.mock.calls.map((c) => c[0]).find((l) => l.id === id);

describe("T-216 camadas do mapa escalam com o zoom", () => {
  it("marcadores de obra e halo de destaque", () => {
    const m = mapa();
    adicionarCamadasObras(m as never, VAZIO, null);
    expect(camada(m, "obras-marcador").layout["icon-size"]).toEqual(exprPorZoom(1));
    expect(camada(m, "obras-destaque-ponto").paint["circle-radius"]).toEqual(exprPorZoom(20));
  });

  it("pontos de material e halo de destaque", () => {
    const m = mapa();
    adicionarCamadaPontos(m as never, VAZIO, null);
    expect(camada(m, "pontos-marcador").layout["icon-size"]).toEqual(exprPorZoom(1));
    expect(camada(m, "pontos-destaque").paint["circle-radius"]).toEqual(exprPorZoom(20));
  });

  it("a linha de trecho mantém a espessura (T-281: vem da propriedade `largura`; a padrão é 5)", () => {
    const m = mapa();
    adicionarCamadasObras(m as never, VAZIO, null);
    expect(camada(m, "obras-linha").paint["line-width"]).toEqual(["get", "largura"]);
    expect(LARGURA_PADRAO).toBe(5);
  });
});
