import { describe, it, expect } from "vitest";
import { instalacaoFixture } from "@/lib/instalacao/__tests__/fixture";
import { modeloPoliticaPrivacidade, notaPrivacidadeOperador } from "../textos/privacidade";
import { termosServico } from "../textos/termos";

/**
 * Prova de equivalência (Onda 3): os arquivos de `__snapshots__/` foram capturados do texto ANTERIOR à troca do
 * operador por parâmetro, e os dados reais do operador então vigente foram trocados por valores fictícios. Com os
 * mesmos valores como configuração, o texto renderizado hoje tem de ser idêntico, caractere a caractere.
 * (No ato da troca a prova foi feita também com os valores reais; ver relatório da onda.)
 */
describe("textos legais: igualdade com o texto de antes", () => {
  it("termos", async () => {
    await expect(termosServico(instalacaoFixture())).toMatchFileSnapshot("./__snapshots__/termos.md");
  });
  it("modelo de política", async () => {
    await expect(modeloPoliticaPrivacidade({ cliente: "Acme Rodovias S.A." }, instalacaoFixture())).toMatchFileSnapshot("./__snapshots__/modelo.md");
  });
  it("modelo de política com canal e encarregado", async () => {
    await expect(
      modeloPoliticaPrivacidade({ cliente: "Acme", canalEmail: "lgpd@acme.com", encarregado: "Maria Souza" }, instalacaoFixture()),
    ).toMatchFileSnapshot("./__snapshots__/modelo_canal.md");
  });
  it("nota", async () => {
    await expect(notaPrivacidadeOperador(instalacaoFixture())).toMatchFileSnapshot("./__snapshots__/nota.md");
  });
});

describe("textos legais: instalação sem transferência ao exterior", () => {
  const so_brasil = JSON.stringify([{ nome: "Provedor", servico: "Tudo", pais: "Brasil (Recife)" }]);
  const extra = { INSTALACAO_SUBOPERADORES: so_brasil, INSTALACAO_SUBOPERADORES_POLITICA: undefined, INSTALACAO_NOTA_TRANSFERENCIA: undefined, INSTALACAO_LOCAL_DADOS: "Tudo fica no Brasil (Recife)." };

  it("não afirma nada sobre Estados Unidos e declara que não há transferência", () => {
    const i = instalacaoFixture(extra);
    for (const t of [termosServico(i), modeloPoliticaPrivacidade({ cliente: "Acme" }, i)]) {
      expect(t).not.toContain("Estados Unidos");
    }
    expect(termosServico(i)).toContain("Esta instalação não transfere dados pessoais ao exterior.");
    expect(modeloPoliticaPrivacidade({ cliente: "Acme" }, i)).toContain("Não há transferência internacional");
    expect(termosServico(i)).toContain("| Provedor | Tudo | Brasil (Recife) |");
  });

  it("exterior sem Estados Unidos: não cita o país errado", () => {
    const i = instalacaoFixture({
      INSTALACAO_SUBOPERADORES: JSON.stringify([{ nome: "Provedor", servico: "Tudo", pais: "Irlanda" }]),
      INSTALACAO_SUBOPERADORES_POLITICA: undefined,
      INSTALACAO_NOTA_TRANSFERENCIA: undefined,
      INSTALACAO_LOCAL_DADOS: "Tudo fica na Irlanda.",
    });
    expect(termosServico(i)).not.toContain("Estados Unidos");
    expect(modeloPoliticaPrivacidade({ cliente: "Acme" }, i)).not.toContain("Estados Unidos");
    expect(termosServico(i)).toContain("sem decisão de adequação da ANPD");
  });
});
