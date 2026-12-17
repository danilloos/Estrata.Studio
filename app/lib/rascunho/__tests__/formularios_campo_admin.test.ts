import { describe, expect, it } from "vitest";
import {
  CAMPOS_APLICACAO,
  CAMPOS_ENSAIO_CAMPO,
  CAMPOS_OBRA,
  CAMPOS_SAIDA,
  CAMPOS_USUARIO,
  sanearAplicacao,
  sanearEnsaioCampo,
  sanearObra,
  sanearSaida,
  sanearUsuario,
} from "../formularios";
import { CAMPO_PROIBIDO, soCamposPermitidos } from "../campos";

const TODAS_AS_LISTAS = { CAMPOS_APLICACAO, CAMPOS_SAIDA, CAMPOS_ENSAIO_CAMPO, CAMPOS_OBRA, CAMPOS_USUARIO };

describe("listas brancas dos formulários de campo e de admin", () => {
  it("nenhuma lista tem campo proibido (foto, arquivo, senha, localização, chave de envio)", () => {
    for (const [nome, lista] of Object.entries(TODAS_AS_LISTAS)) {
      expect(lista.length, nome).toBeGreaterThan(0);
      for (const c of lista) {
        expect(CAMPO_PROIBIDO.test(c), `${nome}: ${c}`).toBe(false);
        expect(/envio_id|saida_id|^id$|codigo_idempot|chave/i.test(c), `${nome}: ${c}`).toBe(false);
      }
    }
  });

  it("campo proibido, arquivo e chave de envio nunca passam, mesmo presentes nos valores", () => {
    const valores = {
      rodovia: "BR-999",
      latitude: -23.5,
      longitude: -46.6,
      foto_termometro: new Blob(["x"]),
      senha: "segredo",
      envio_id: "abc",
      saida_id: "def",
    };
    for (const lista of [CAMPOS_APLICACAO, CAMPOS_SAIDA, CAMPOS_ENSAIO_CAMPO]) {
      const saida = soCamposPermitidos(valores, lista);
      expect(Object.keys(saida)).not.toContain("latitude");
      expect(Object.keys(saida)).not.toContain("foto_termometro");
      expect(Object.keys(saida)).not.toContain("senha");
      expect(Object.keys(saida)).not.toContain("envio_id");
      expect(Object.keys(saida)).not.toContain("saida_id");
    }
  });

  it("o formulário de usuário não guarda senha nem token, e o de obra só campos de cadastro", () => {
    expect([...CAMPOS_USUARIO].sort()).toEqual(["email", "nome", "projeto_id", "role"]);
    expect([...CAMPOS_OBRA].sort()).toEqual(["codigo", "contrato", "lote_concessao_id", "nome", "projeto_id", "status"]);
  });
});

describe("sanearAplicacao", () => {
  const o = { lotes: ["l-1"], usinas: ["u-1"], periodos: ["p-1"] };
  it("mantém o válido e ignora opção que não existe mais, tipo errado e motivo desconhecido", () => {
    const r = sanearAplicacao(
      { rodovia: "BR-999", km_inicial: 10, km_final: "12,5", sentido: "crescente", pista: "xx", faixa: "faixa_a", lote_id: "l-9", usina_id: "u-1", periodo_medicao_id: "p-1", data_aplicacao: "2026-12-10", motivo_aplicacao: "inexistente", espessura_mm: 50, observacao: 7 },
      o
    );
    expect(r).toMatchObject({ rodovia: "BR-999", km_inicial: 10, km_final: "12,5", sentido: "crescente", faixa: "faixa_1", usina_id: "u-1", periodo_medicao_id: "p-1", data_aplicacao: "2026-12-10", espessura_mm: 50 });
    expect(r).not.toHaveProperty("pista");
    expect(r).not.toHaveProperty("lote_id");
    expect(r).not.toHaveProperty("motivo_aplicacao");
    expect(r).not.toHaveProperty("observacao");
  });
});

describe("sanearSaida", () => {
  const o = { obras: ["o-1"], termometros: ["t-1"] };
  it("mantém texto, número e escolhas válidas; descarta obra e termômetro que sumiram", () => {
    const r = sanearSaida({ placa: "ABC1D23", obra_id: "o-1", rodovia: "BR-999", km: "412,3", sentido: "crescente", faixa: "faixa_a", peso_t: "30", ticket_balanca: "T1", temperatura_c: "150", termometro_id: "t-9", justificativa_peso: "ok" }, o);
    expect(r).toMatchObject({ placa: "ABC1D23", obra_id: "o-1", km: "412,3", peso_t: "30", ticket_balanca: "T1", temperatura_c: "150", justificativa_peso: "ok" });
    expect(r).not.toHaveProperty("termometro_id");
  });
});

describe("sanearEnsaioCampo", () => {
  it("mantém o cabeçalho e os corpos de prova; ignora tipo de ensaio desconhecido", () => {
    const r = sanearEnsaioCampo(
      { rodovia: "BR-999", km_inicial: 1, tipo_ensaio: "nao_existe", data_ensaio: "2026-12-10", aplicacao_id: "a-1", corpos_prova: [{ cp_numero: "CP1", data_extracao: "2026-12-10", densidade_cp_extraido: 2.4 }, "lixo"] },
      { aplicacoes: ["a-1"] }
    );
    expect(r).toMatchObject({ rodovia: "BR-999", km_inicial: 1, data_ensaio: "2026-12-10", aplicacao_id: "a-1" });
    expect(r).not.toHaveProperty("tipo_ensaio");
    expect(r.corpos_prova).toEqual([{ cp_numero: "CP1", data_extracao: "2026-12-10", densidade_cp_extraido: 2.4 }]);
  });
});

describe("sanearObra e sanearUsuario", () => {
  it("obra: concessão e lote precisam existir; status desconhecido cai fora", () => {
    const r = sanearObra({ nome: "Obra A", codigo: "OB-1", contrato: "C-1", projeto_id: "p-1", status: "zzz", lote_concessao_id: "l-9" }, { projetos: ["p-1"], lotes: ["l-1"] });
    expect(r).toEqual({ nome: "Obra A", codigo: "OB-1", contrato: "C-1", projeto_id: "p-1" });
  });

  it("usuário: papel desconhecido cai fora; senha nunca entra", () => {
    const r = sanearUsuario({ nome: "Ana", email: "ana@exemplo.test", projeto_id: "p-1", role: "deus", senha: "x" }, { projetos: ["p-1"] });
    expect(r).toEqual({ nome: "Ana", email: "ana@exemplo.test", projeto_id: "p-1" });
  });
});
