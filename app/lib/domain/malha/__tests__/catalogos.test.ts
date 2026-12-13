import { describe, it, expect } from "vitest";
import {
  CAMPOS_OBRIGATORIOS,
  CAMPOS_RECONHECIDOS,
  campoPorRotulo,
} from "@/lib/domain/malha/campos";
import {
  FAMILIAS_OBRA,
  tipoObraPorRotuloArquivo,
  TIPOS_OBRA,
  tipoObraPorChave,
  colideComCatalogo,
} from "@/lib/domain/malha/tipos_obra";

describe("T-169 catálogo de campos da malha (§2)", () => {
  it("obrigatórios são exatamente Rodovia, UF, Km e Km coincidente", () => {
    expect(CAMPOS_OBRIGATORIOS.map((c) => c.rotulo)).toEqual([
      "Rodovia",
      "UF",
      "Km",
      "Km coincidente",
    ]);
  });

  it("reconhecidos são os 14 rótulos do KMZ PerfilPER de uma concessão mais Zona de projeto e Município (T-208)", () => {
    expect(CAMPOS_RECONHECIDOS.map((c) => c.rotulo)).toEqual([
      "Estado",
      "Trecho de origem",
      "Pista Atual",
      "Pista Pós-PER",
      "Acostamento Atual (TH)",
      "Zona",
      "Sobre Ponte (OAE)",
      "TH",
      "Zona de projeto",
      "Município",
      "Km SNV (DNIT)",
      "Trecho SNV",
      "Obra PER Prevista",
      "Obra PER - Sentido",
      "Ano Previsto (Obra PER)",
      "Prazo de Execução",
    ]);
  });

  it("nenhuma chave nem rótulo se repete entre obrigatórios e reconhecidos", () => {
    const todos = [...CAMPOS_OBRIGATORIOS, ...CAMPOS_RECONHECIDOS];
    expect(new Set(todos.map((c) => c.chave)).size).toBe(todos.length);
    expect(new Set(todos.map((c) => c.rotulo)).size).toBe(todos.length);
  });

  it("chaves são snake_case (viram chave do jsonb `atributos`)", () => {
    for (const c of [...CAMPOS_OBRIGATORIOS, ...CAMPOS_RECONHECIDOS]) {
      expect(c.chave).toMatch(/^[a-z][a-z0-9_]*$/);
    }
  });

  it("acha o campo pelo rótulo do KMZ; rótulo desconhecido vai para extras", () => {
    expect(campoPorRotulo("Km SNV (DNIT)")?.chave).toBe("km_snv");
    expect(campoPorRotulo("Km SNV (DNIT)")?.tipo).toBe("numero");
    expect(campoPorRotulo("Divergência vs SNV (m)")).toBeUndefined();
  });

  it("T-208: Município e Zona de projeto são texto; Zona (Rural/Urbana) continua separada", () => {
    expect(campoPorRotulo("Município")).toMatchObject({ chave: "municipio", tipo: "texto" });
    expect(campoPorRotulo("Zona de projeto")).toMatchObject({ chave: "zona_projeto", tipo: "texto" });
    expect(campoPorRotulo("Zona")?.chave).toBe("zona");
  });
});

describe("T-169 catálogo de tipos de obra (§6.1)", () => {
  it("16 tipos: os 15 dos KMZ per_obras + restauração de pavimento", () => {
    expect(TIPOS_OBRA).toHaveLength(16);
    expect(tipoObraPorChave("restauracao_pavimento")?.familia).toBe("restauracao");
  });

  it("toda família do CHECK da mig 0082 tem ao menos um tipo, e só elas existem", () => {
    const usadas = new Set(TIPOS_OBRA.map((t) => t.familia));
    expect([...usadas].sort()).toEqual([...FAMILIAS_OBRA.map((f) => f.chave)].sort());
  });

  it("chaves únicas e no formato do CHECK de tipo_obra_cliente.codigo", () => {
    expect(new Set(TIPOS_OBRA.map((t) => t.chave)).size).toBe(TIPOS_OBRA.length);
    for (const t of TIPOS_OBRA) expect(t.chave).toMatch(/^[a-z0-9_]{2,40}$/);
  });

  it("geometria segue o KMZ PER: duplicação é linha, passarela é ponto", () => {
    expect(tipoObraPorChave("duplicacao")?.geometria).toBe("linha");
    expect(tipoObraPorChave("passarela")?.geometria).toBe("ponto");
  });

  it("tipo do cliente não pode reusar chave do catálogo fixo", () => {
    expect(colideComCatalogo("duplicacao")).toBe(true);
    expect(colideComCatalogo("ciclovia")).toBe(false);
  });

  it("tipoObraPorRotuloArquivo: nome do arquivo PER sugere o tipo (§6.2)", () => {
    expect(tipoObraPorRotuloArquivo("ObrasPER_Duplicacao_R01.kmz")?.chave).toBe("duplicacao");
    expect(tipoObraPorRotuloArquivo("ObrasPER_PraçaDePedágio_v2.kmz")?.chave).toBe("praca_pedagio");
    expect(tipoObraPorRotuloArquivo("obrasper_oae_final.kml")?.chave).toBe("oae");
    expect(tipoObraPorRotuloArquivo("ObrasPER_Intersecoes_novas_PERVol2_20260923.kmz")?.chave).toBe("intersecao");
    expect(tipoObraPorRotuloArquivo("ObrasPER_ParadasOnibus_PERVol2_20260923.kmz")?.chave).toBe("parada_onibus");
    expect(tipoObraPorRotuloArquivo("ObrasPER_ContornoSerrinha_PERVol2_20260923.kmz")?.chave).toBe("contorno");
    expect(tipoObraPorRotuloArquivo("Malha_R03.kmz")).toBeUndefined();
  });
});
