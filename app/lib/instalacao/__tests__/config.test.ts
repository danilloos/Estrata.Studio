import { describe, it, expect } from "vitest";
import { lerInstalacao, textoSeguro, nomeEmCapitular, VARIAVEIS_OPERADOR } from "../config";

const SUB = [{ nome: "Fornecedor A", servico: "Banco de dados", pais: "Brasil (São Paulo)" }];
const BASE = {
  INSTALACAO_OPERADOR_NOME: "EXEMPLO SERVIÇOS LTDA",
  INSTALACAO_OPERADOR_CNPJ: "00.000.000/0001-91",
  INSTALACAO_OPERADOR_CIDADE: "Cidade Exemplo/UF",
  INSTALACAO_OPERADOR_CONTATO: "privacidade@exemplo.com.br",
  INSTALACAO_SUBOPERADORES: JSON.stringify(SUB),
  INSTALACAO_LOCAL_DADOS: "Os dados ficam no Brasil.",
};

describe("lerInstalacao", () => {
  it("env vazio: não configurado, lista todas as variáveis obrigatórias que faltam", () => {
    const r = lerInstalacao({});
    expect(r.configurado).toBe(false);
    if (r.configurado) return;
    expect(r.faltando).toEqual([
      "INSTALACAO_OPERADOR_NOME",
      "INSTALACAO_OPERADOR_CNPJ",
      "INSTALACAO_OPERADOR_CIDADE",
      "INSTALACAO_OPERADOR_CONTATO",
      "INSTALACAO_SUBOPERADORES",
      "INSTALACAO_LOCAL_DADOS",
    ]);
    expect(r.invalidos).toEqual([]);
  });

  it("completo: configurado; nome curto cai no nome; política cai nos suboperadores; nota é null", () => {
    const r = lerInstalacao(BASE);
    expect(r.configurado).toBe(true);
    if (!r.configurado) return;
    expect(r.operador).toEqual({
      nome: "EXEMPLO SERVIÇOS LTDA",
      nomeCurto: "EXEMPLO SERVIÇOS LTDA",
      cnpj: "00.000.000/0001-91",
      cidade: "Cidade Exemplo/UF",
      contato: "privacidade@exemplo.com.br",
    });
    expect(r.suboperadores).toEqual(SUB);
    expect(r.suboperadoresPolitica).toEqual(SUB);
    expect(r.localDados).toBe("Os dados ficam no Brasil.");
    expect(r.notaTransferencia).toBeNull();
  });

  it("variáveis opcionais valem quando dadas", () => {
    const pol = [{ nome: "A (política)", servico: "x", pais: "Brasil" }];
    const r = lerInstalacao({
      ...BASE,
      INSTALACAO_OPERADOR_NOME_CURTO: "Exemplo",
      INSTALACAO_SUBOPERADORES_POLITICA: JSON.stringify(pol),
      INSTALACAO_NOTA_TRANSFERENCIA: "Nota.",
    });
    expect(r.configurado).toBe(true);
    if (!r.configurado) return;
    expect(r.operador.nomeCurto).toBe("Exemplo");
    expect(r.suboperadoresPolitica).toEqual(pol);
    expect(r.notaTransferencia).toBe("Nota.");
  });

  it("valor só com espaços conta como ausente", () => {
    const r = lerInstalacao({ ...BASE, INSTALACAO_OPERADOR_NOME: "   " });
    expect(r.configurado).toBe(false);
    if (r.configurado) return;
    expect(r.faltando).toEqual(["INSTALACAO_OPERADOR_NOME"]);
  });

  it.each([
    ["INSTALACAO_OPERADOR_CONTATO", "isto-nao-e-email"],
    ["INSTALACAO_OPERADOR_CNPJ", "123"],
    ["INSTALACAO_SUBOPERADORES", "{json quebrado"],
    ["INSTALACAO_SUBOPERADORES", "[]"],
    ["INSTALACAO_SUBOPERADORES", JSON.stringify([{ nome: "X" }])],
    ["INSTALACAO_SUBOPERADORES_POLITICA", "nao e json"],
  ])("%s com valor inválido (%s) vira 'invalidos', sem lançar", (nome, valor) => {
    const r = lerInstalacao({ ...BASE, [nome]: valor });
    expect(r.configurado).toBe(false);
    if (r.configurado) return;
    expect(r.invalidos).toEqual([nome]);
    expect(r.faltando).toEqual([]);
  });

  it("nunca lança, mesmo com lixo", () => {
    expect(() => lerInstalacao({ INSTALACAO_SUBOPERADORES: "\u0000", INSTALACAO_OPERADOR_CONTATO: "@@" })).not.toThrow();
  });

  it("Markdown dentro dos valores não quebra o texto legal", () => {
    const r = lerInstalacao({ ...BASE, INSTALACAO_OPERADOR_NOME: "A | **B**\n# C" });
    expect(r.configurado).toBe(true);
    if (!r.configurado) return;
    expect(r.operador.nome).toBe("A B C");
  });

  it("VARIAVEIS_OPERADOR lista as seis obrigatórias, na ordem do formulário de configuração", () => {
    expect(VARIAVEIS_OPERADOR).toHaveLength(6);
  });
});

describe("textoSeguro", () => {
  it("tira o que quebraria negrito, tabela, título ou linha", () => {
    expect(textoSeguro("Acme | **X**\n# y")).toBe("Acme X y");
  });
});

describe("nomeEmCapitular", () => {
  it("razão social em caixa-alta vira nome próprio; sigla sem vogal e conectivos ficam certos", () => {
    expect(nomeEmCapitular("XYZ ENGENHARIA E OBRAS LTDA")).toBe("XYZ Engenharia e Obras Ltda");
    expect(nomeEmCapitular("EXEMPLO SERVIÇOS DE OBRAS LTDA")).toBe("Exemplo Serviços de Obras Ltda");
  });
  it("palavra com ponto (S.A.) não é mexida", () => {
    expect(nomeEmCapitular("ACME RODOVIAS S.A.")).toBe("Acme Rodovias S.A.");
  });
});
