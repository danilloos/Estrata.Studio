import { describe, it, expect, vi } from "vitest";
import { selosLocalizacao } from "../status";
import { GPS_OPCOES, GPS_REUSO_MS, leituraRecente, lerLocalizacao } from "../gps";

describe("selosLocalizacao (DECISÃO-74: selo no ticket e na saída)", () => {
  it("conforme e precisa: nenhum selo; saída anterior à 4b (nulo): nenhum", () => {
    expect(selosLocalizacao("conforme", false)).toEqual([]);
    expect(selosLocalizacao(null, false)).toEqual([]);
  });
  it("fora do raio: inconformidade de localização", () => {
    expect(selosLocalizacao("fora", false).map((s) => s.texto)).toEqual(["Inconformidade de localização"]);
  });
  it("sem GPS e usina sem coordenada: 'sem localização'", () => {
    expect(selosLocalizacao("sem_gps", false).map((s) => s.texto)).toEqual(["Sem localização"]);
    expect(selosLocalizacao("usina_sem_coordenada", false).map((s) => s.texto)).toEqual(["Usina sem coordenada cadastrada"]);
  });
  it("imprecisa tem selo próprio e soma com a inconformidade", () => {
    expect(selosLocalizacao("conforme", true).map((s) => s.texto)).toEqual(["Localização imprecisa"]);
    expect(selosLocalizacao("fora", true).map((s) => s.texto)).toEqual(["Inconformidade de localização", "Localização imprecisa"]);
  });
});

function geo(impl: (ok: PositionCallback, erro: PositionErrorCallback, op?: PositionOptions) => void): Geolocation {
  return { getCurrentPosition: vi.fn(impl), watchPosition: vi.fn(), clearWatch: vi.fn() } as unknown as Geolocation;
}

describe("lerLocalizacao (GPS do celular, alta precisão)", () => {
  it("devolve lat, lng e precisão; pede alta precisão, sem cache e com tempo limite", async () => {
    const g = geo((ok) => ok({ coords: { latitude: -12.97, longitude: -38.5, accuracy: 12.4 }, timestamp: 1_700_000_000_000 } as GeolocationPosition));
    expect(await lerLocalizacao(g)).toEqual({ ok: true, lat: -12.97, lng: -38.5, precisaoM: 12.4, lidoEm: 1_700_000_000_000 });
    const op = (g.getCurrentPosition as unknown as ReturnType<typeof vi.fn>).mock.calls[0][2];
    expect(op).toEqual(GPS_OPCOES);
    expect(GPS_OPCOES).toMatchObject({ enableHighAccuracy: true, maximumAge: 0 });
  });
  it("permissão negada, sem sinal e tempo esgotado viram motivo", async () => {
    const erro = (code: number) => geo((_ok, e) => e({ code, message: "", PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 }));
    expect(await lerLocalizacao(erro(1))).toEqual({ ok: false, motivo: "negado" });
    expect(await lerLocalizacao(erro(2))).toEqual({ ok: false, motivo: "indisponivel" });
    expect(await lerLocalizacao(erro(3))).toEqual({ ok: false, motivo: "tempo" });
  });
  it("navegador sem geolocalização", async () => {
    expect(await lerLocalizacao(undefined)).toEqual({ ok: false, motivo: "sem_suporte" });
  });
});

describe("leituraRecente (DECISÃO-84: ao gravar vale a leitura de até 2 min)", () => {
  const ok = (lidoEm?: number) => ({ ok: true as const, lat: 1, lng: 2, precisaoM: 5, lidoEm });
  it("até 2 min vale; depois, lê de novo", () => {
    expect(GPS_REUSO_MS).toBe(120_000);
    expect(leituraRecente(ok(1_000), 1_000 + 120_000)).toEqual(ok(1_000));
    expect(leituraRecente(ok(1_000), 1_000 + 120_001)).toBeNull();
  });
  it("falha, leitura sem horário ou nenhuma leitura: lê de novo", () => {
    expect(leituraRecente({ ok: false, motivo: "negado" }, 0)).toBeNull();
    expect(leituraRecente(ok(undefined), 0)).toBeNull();
    expect(leituraRecente(null, 0)).toBeNull();
  });
});
