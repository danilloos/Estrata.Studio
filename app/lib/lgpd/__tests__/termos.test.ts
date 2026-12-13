/**
 * T-259/T-269: versão única dos textos, validação do aceite e paridade com o CHECK da migration 0146.
 */
import { describe, it, expect } from "vitest";
import { linhaDaRestricao } from "@/lib/__tests__/base_sql";
import { AceiteSchema, ANCORA_MOTORISTA, TERMOS_VERSAO, TERMOS_VIGENTE_DESDE, rotaPoliticaCliente } from "../termos";
import { modeloPoliticaPrivacidade, notaPrivacidadeOperador, nomeSeguroNoTexto } from "../textos/privacidade";
import { termosServico } from "../textos/termos";
import { instalacaoFixture } from "@/lib/instalacao/__tests__/fixture";

const INST = instalacaoFixture();
const MODELO = modeloPoliticaPrivacidade({ cliente: "Acme Rodovias S.A." }, INST);
const NOTA_PRIVACIDADE_VDC = notaPrivacidadeOperador(INST);
const TERMOS_SERVICO = termosServico(INST);

describe("termos — versão e aceite", () => {
  it("TERMOS_VERSAO passa no CHECK de formato da migration", () => {
    const m = /versao ~ '([^']+)'/.exec(linhaDaRestricao("aceite_termos_versao_ck"));
    expect(m).not.toBeNull();
    expect(new RegExp((m as RegExpExecArray)[1]).test(TERMOS_VERSAO)).toBe(true);
    expect(TERMOS_VIGENTE_DESDE).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("as duas caixas são obrigatórias", () => {
    expect(AceiteSchema.safeParse({ politica: true, maior18: true }).success).toBe(true);
    expect(AceiteSchema.safeParse({ politica: true, maior18: false }).success).toBe(false);
    expect(AceiteSchema.safeParse({ politica: false, maior18: true }).success).toBe(false);
    expect(AceiteSchema.safeParse(undefined).success).toBe(false);
    expect(AceiteSchema.safeParse({ politica: "true", maior18: "true" }).success).toBe(false);
  });

  it("texto publicado não tem marca interna nem campo por preencher", () => {
    for (const t of [MODELO, NOTA_PRIVACIDADE_VDC, TERMOS_SERVICO]) {
      expect(t).not.toMatch(/CONFERIR|rascunho|nota de revisão|\[\s*\]/i);
    }
  });

  it("identificação do operador nos três textos; canal do operador na nota e nos Termos, sem endereço completo", () => {
    for (const t of [MODELO, NOTA_PRIVACIDADE_VDC, TERMOS_SERVICO]) {
      expect(t).toContain("EXEMPLO SERVIÇOS LTDA");
      expect(t).toContain("00.000.000/0001-91");
      expect(t).toContain("Cidade Exemplo/UF");
    }
    for (const t of [NOTA_PRIVACIDADE_VDC, TERMOS_SERVICO]) expect(t).toContain("privacidade@exemplo.com.br");
  });

  it("T-269: no modelo o controlador é o cliente e o operador é só operador de tudo", () => {
    expect(MODELO).toContain("**Controladora**: Acme Rodovias S.A.");
    expect(MODELO).toContain("**Operadora**: EXEMPLO SERVIÇOS");
    expect(MODELO).not.toMatch(/Exemplo[^.\n]*\*\*Controladora|Controladora dos dados da conta/);
    expect(NOTA_PRIVACIDADE_VDC).toMatch(/operadora/);
    // os Termos não dizem mais que a VDC é controladora de contas/uso
    expect(TERMOS_SERVICO).not.toMatch(/A Exemplo é \*\*controladora\*\*/);
  });

  it("T-269: canal e Encarregado do cliente entram no modelo; sem eles o texto manda procurar o contratante", () => {
    const com = modeloPoliticaPrivacidade({ cliente: "Acme", canalEmail: "lgpd@acme.com", encarregado: "Maria Souza" }, INST);
    expect(com).toContain("lgpd@acme.com");
    expect(com).toContain("Maria Souza");
    expect(MODELO).toContain("procure o setor responsável da empresa contratante");
    expect(MODELO).not.toContain("Encarregado pelo tratamento");
  });

  it("T-269: nome do cliente não quebra o Markdown do modelo", () => {
    expect(nomeSeguroNoTexto("Acme | **X**\n# y")).toBe("Acme X y");
    expect(modeloPoliticaPrivacidade({ cliente: "A|B **C**" }, INST)).not.toContain("A|B");
  });

  it("a âncora usada nos links ao motorista existe no modelo", () => {
    expect(MODELO).toContain(`{#${ANCORA_MOTORISTA}}`);
    expect(rotaPoliticaCliente("acme", ANCORA_MOTORISTA)).toBe("/privacidade/acme#motorista");
    expect(rotaPoliticaCliente("acme")).toBe("/privacidade/acme");
  });
});
