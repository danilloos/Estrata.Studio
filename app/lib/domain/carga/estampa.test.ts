import { describe, it, expect } from "vitest";
import { escolherLogo, linhasEstampa, logoDesenhavel } from "./estampa";

const BASE = {
  capturadaEm: new Date("2026-12-01T18:24:00Z"),
  placa: "ABC1D23",
  usina: "Usina Feira",
  traco: "DOS-12",
  pesoT: 18.5,
  destino: { rodovia: "BR-116", km: 412.3, sentido: "Norte", faixa: "Faixa A" },
};

describe("linhasEstampa (DECISÃO-74: data, hora, placa, usina, traço, peso, destino e localização)", () => {
  it("monta as linhas na ordem, com data e hora de Brasília", () => {
    const l = linhasEstampa({ ...BASE, localizacao: { lat: -12.97, lng: -38.5 } });
    expect(l).toEqual([
      "01/12/2026 15:24 (Brasília)",
      "Placa ABC1D23",
      "Usina Feira · Traço DOS-12",
      "Peso 18,500 t",
      "Destino BR-116 km 412+300 · Norte · Faixa A",
      "Local -12.970000, -38.500000",
    ]);
  });

  it("sem GPS: 'Sem localização'; sem peso: traço no lugar", () => {
    const l = linhasEstampa({ ...BASE, pesoT: null, localizacao: null });
    expect(l[3]).toBe("Peso —");
    expect(l[5]).toBe("Sem localização");
  });

  it("virada de dia em Brasília (02:30 UTC = 23:30 do dia anterior)", () => {
    const l = linhasEstampa({ ...BASE, capturadaEm: new Date("2026-12-02T02:30:00Z"), localizacao: null });
    expect(l[0]).toBe("01/12/2026 23:30 (Brasília)");
  });
});

describe("escolherLogo (DECISÃO-81)", () => {
  it("logo da concessão primeiro", () => {
    expect(escolherLogo({ projetoLogo: "/p.png", clienteLogo: "/c.png", concessao: "Rota" })).toEqual({ tipo: "imagem", url: "/p.png" });
  });
  it("sem a da concessão, a do cliente", () => {
    expect(escolherLogo({ projetoLogo: null, clienteLogo: "/c.png", concessao: "Rota" })).toEqual({ tipo: "imagem", url: "/c.png" });
  });
  it("sem as duas, o nome da concessão em texto", () => {
    expect(escolherLogo({ projetoLogo: " ", clienteLogo: null, concessao: "Concessão Exemplo" })).toEqual({ tipo: "texto", texto: "Concessão Exemplo" });
  });
});

describe("logoDesenhavel (canvas 'tainted' não exporta: só logo da MESMA origem)", () => {
  const ORIGEM = "https://app-exemplo.onrender.com";
  it("caminho relativo do app (rota pública de logos) pode", () => {
    expect(logoDesenhavel("/api/arquivos/publico/tenant-logos/t/logo.png", ORIGEM)).toBe(true);
  });
  it("URL absoluta da mesma origem pode", () => {
    expect(logoDesenhavel(`${ORIGEM}/api/arquivos/publico/tenant-logos/x.png`, ORIGEM)).toBe(true);
  });
  it("outra origem, protocolo relativo ou data:/javascript: não", () => {
    expect(logoDesenhavel("https://xyz.supabase.co/storage/v1/object/public/tenant-logos/x.png", ORIGEM)).toBe(false);
    expect(logoDesenhavel("//evil.example/x.png", ORIGEM)).toBe(false);
    expect(logoDesenhavel("javascript:alert(1)", ORIGEM)).toBe(false);
    expect(logoDesenhavel("", ORIGEM)).toBe(false);
  });
});
