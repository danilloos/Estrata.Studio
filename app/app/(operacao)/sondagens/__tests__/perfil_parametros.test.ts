import { describe, it, expect } from "vitest";
import { lerParametrosPerfil, urlPerfil } from "../perfil/parametros";

const U1 = "11111111-1111-4111-8111-111111111111";
const U2 = "22222222-2222-4222-8222-222222222222";

describe("lerParametrosPerfil", () => {
  it("sem parâmetros: sem seleção, padrões 50 m · 10× · 500 m", () => {
    const p = lerParametrosPerfil({});
    expect(p.sel).toBeNull();
    expect(p).toMatchObject({ corredorM: 50, exagero: 10, vaoMaxM: 500, avisos: [] });
  });

  it("trecho com km em estaca, invertido, vira kmDe ≤ kmAte", () => {
    const p = lerParametrosPerfil({ rodovia: "BR-116/BA", km_de: "60+000", km_ate: "50,5", corredor: "80" });
    expect(p.sel).toEqual({ rodovia: "BR-116/BA", kmDe: 50.5, kmAte: 60, corredorM: 80 });
  });

  it("ids: valida uuid, descarta os inválidos com aviso e remove repetidos", () => {
    const p = lerParametrosPerfil({ ids: `${U1}, ${U2},${U1},abc` });
    expect(p.sel).toEqual({ ids: [U1, U2] });
    expect(p.avisos.join(" ")).toMatch(/1 identificador/);
  });

  it("valores fora da faixa voltam ao padrão com aviso visível", () => {
    const p = lerParametrosPerfil({ rodovia: "BR-116/BA", km_de: "50", km_ate: "60", corredor: "900", exagero: "0", vao: "x" });
    expect(p).toMatchObject({ corredorM: 50, exagero: 10, vaoMaxM: 500 });
    expect(p.avisos).toHaveLength(3);
    expect(p.avisos[0]).toMatch(/Corredor/);
  });

  it("trecho incompleto não seleciona e avisa", () => {
    const p = lerParametrosPerfil({ rodovia: "BR-116/BA", km_de: "50" });
    expect(p.sel).toBeNull();
    expect(p.avisos.join(" ")).toMatch(/km/i);
  });
});

describe("urlPerfil", () => {
  it("monta o link compartilhável com os mesmos nomes de parâmetro", () => {
    expect(urlPerfil({ rodovia: "BR-116/BA", km_de: "50", km_ate: "60", corredor: 50, exagero: 20, vao: 500 })).toBe(
      "/sondagens/perfil?rodovia=BR-116%2FBA&km_de=50&km_ate=60&corredor=50&exagero=20&vao=500"
    );
    expect(urlPerfil({ ids: [U1, U2], exagero: 10 })).toBe(`/sondagens/perfil?ids=${U1}%2C${U2}&exagero=10`);
  });
});
