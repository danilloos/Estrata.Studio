import { describe, it, expect } from "vitest";
import { verificarParticao, type MarcoEndereco } from "@/lib/domain/malha/particao";

/** Marcos a cada 100 m de `de` até `ate` (km), numa rodovia. */
function trecho(rodovia: string, de: number, ate: number): MarcoEndereco[] {
  const n = Math.round((ate - de) * 10);
  return Array.from({ length: n + 1 }, (_, i) => ({
    rodovia,
    km: Math.round((de + i / 10) * 1000) / 1000,
    rodovia_coincidente: null,
    km_coincidente: null,
  }));
}

const faixa = (rodovia: string, km_inicial: number, km_final: number, lote = "L001") => ({
  rodovia,
  km_inicial,
  km_final,
  lote,
});

describe("T-169 f5 verificarParticao (§4)", () => {
  it("malha sem faixa nenhuma: 0% e uma lacuna por rodovia, do primeiro ao último marco", () => {
    const r = verificarParticao([...trecho("BR-116/BA", 0, 1), ...trecho("BR-324/BA", 10, 10.5)], []);
    expect(r.coberturaPct).toBe(0);
    expect(r.lacunas).toEqual([
      { rodovia: "BR-116/BA", kmDe: 0, kmAte: 1, marcos: 11 },
      { rodovia: "BR-324/BA", kmDe: 10, kmAte: 10.5, marcos: 6 },
    ]);
  });

  it("faixas encostadas cobrem tudo: intervalo semiaberto [início, fim)", () => {
    const r = verificarParticao(trecho("BR-116/BA", 0, 2), [
      faixa("BR-116/BA", 0, 1, "L001"),
      faixa("BR-116/BA", 1, 2, "L002"),
    ]);
    expect(r.coberturaPct).toBe(100);
    expect(r.lacunas).toEqual([]);
  });

  it("faixa que termina no ÚLTIMO marco da rodovia cobre esse marco (ex.: até 428+930)", () => {
    const marcos = [...trecho("BR-116/BA", 428.5, 428.9), { rodovia: "BR-116/BA", km: 428.93, rodovia_coincidente: null, km_coincidente: null }];
    const r = verificarParticao(marcos, [faixa("BR-116/BA", 428.5, 428.93)]);
    expect(r.coberturaPct).toBe(100);
  });

  it("…mas o fim da faixa continua exclusivo no MEIO da rodovia", () => {
    const r = verificarParticao(trecho("BR-116/BA", 0, 1), [faixa("BR-116/BA", 0, 0.5)]);
    expect(r.lacunas).toEqual([{ rodovia: "BR-116/BA", kmDe: 0.5, kmAte: 1, marcos: 6 }]);
  });

  it("lacunas não contíguas viram itens separados", () => {
    const r = verificarParticao(trecho("BR-116/BA", 0, 1), [
      faixa("BR-116/BA", 0, 0.3),
      faixa("BR-116/BA", 0.6, 0.8),
    ]);
    expect(r.lacunas).toEqual([
      { rodovia: "BR-116/BA", kmDe: 0.3, kmAte: 0.5, marcos: 3 },
      { rodovia: "BR-116/BA", kmDe: 0.8, kmAte: 1, marcos: 3 },
    ]);
    expect(r.cobertos).toBe(5);
    expect(r.coberturaPct).toBeCloseTo((5 / 11) * 100, 5);
  });

  it("leito coincidente: coberto por qualquer um dos dois endereços, contado uma vez", () => {
    const coincidente: MarcoEndereco = {
      rodovia: "BR-116/BA",
      km: 20,
      rodovia_coincidente: "BR-324/BA",
      km_coincidente: 5,
    };
    const r = verificarParticao([coincidente], [faixa("BR-324/BA", 4, 6)]);
    expect(r).toMatchObject({ total: 1, cobertos: 1, coberturaPct: 100 });
  });

  it("faixa de rodovia que não existe na malha não cobre nada (e não quebra)", () => {
    const r = verificarParticao(trecho("BR-116/BA", 0, 0.1), [faixa("BR-999/XX", 0, 100)]);
    expect(r.coberturaPct).toBe(0);
  });

  it("devolve o lote de cada marco coberto, para colorir o mapa", () => {
    const r = verificarParticao(trecho("BR-116/BA", 0, 0.2), [
      faixa("BR-116/BA", 0, 0.1, "L001"),
      faixa("BR-116/BA", 0.1, 0.3, "L002"),
    ]);
    expect(r.lotePorMarco).toEqual(["L001", "L002", "L002"]);
  });

  it("malha vazia: 0% sem dividir por zero", () => {
    expect(verificarParticao([], [])).toMatchObject({ total: 0, coberturaPct: 0, lacunas: [] });
  });
});
