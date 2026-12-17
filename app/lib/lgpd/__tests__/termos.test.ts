/**
 * T-259/T-269: versão única dos textos, validação do aceite e paridade com o CHECK da migration 0146.
 */
import { describe, it, expect } from "vitest";
import { corpoDaFuncao, linhaDaRestricao } from "@/lib/__tests__/base_sql";
import { AceiteSchema, ANCORA_MOTORISTA, TERMOS_VERSAO, TERMOS_VIGENTE_DESDE, TERMOS_VIGENTE_DESDE_TEXTO, rotaPoliticaCliente } from "../termos";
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
      // "rascunho" sozinho é palavra legítima desde o texto do rascunho automático; a marca interna era "rascunho do texto".
      expect(t).not.toMatch(/CONFERIR|rascunho (do texto|jurídico|legal)|nota de revisão|\[\s*\]/i);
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

/**
 * Rascunho automático (texto aprovado pelo dono, 2026-12-17): o que os Termos e a Política dizem sobre o rascunho
 * tem de estar escrito exatamente assim. O que o código faz fica provado em `lib/rascunho/__tests__/` e
 * `lib/offline/__tests__/logout_rascunho.test.ts` (quadro no relatório da fatia).
 */
describe("texto legal do rascunho automático", () => {
  const PARAGRAFO_TERMOS =
    "A Plataforma guarda no aparelho as saídas e fotos ainda não enviadas. Guarda também, só no aparelho, o rascunho de um formulário que você começou e não concluiu (projeto de dosagem, não conformidade, descarga, saída de carga, aplicação, ensaio de campo, cadastro de obra e convite de usuário), até o fim do dia seguinte, para você não perder o que digitou. O rascunho não é enviado ao servidor, não inclui fotos, arquivos nem localização, e o aplicativo só o mostra a você. Ao sair (logout), o aparelho é limpo, inclusive os seus rascunhos. A saída automática por inatividade mantém o rascunho até o fim do dia seguinte ao último salvamento. Se houver item não enviado, a Plataforma avisa e só libera a saída depois de sincronizar. Em aparelho compartilhado, saia ao terminar.";
  const CELULA_POLITICA =
    "Guardar no celular, sem internet, as saídas e fotos até sincronizar, e lembrar que você já viu o aviso de localização. Guardar também, só no aparelho, o rascunho de um formulário que você começou e não concluiu (projeto de dosagem, não conformidade, descarga, saída de carga, aplicação, ensaio de campo, cadastro de obra e convite de usuário), até o fim do dia seguinte, para você não perder o que digitou. O rascunho não é enviado ao servidor, não inclui fotos, arquivos nem localização, e o aplicativo só o mostra a você. Ao sair (logout), limpamos o aparelho, inclusive os seus rascunhos. A saída automática por inatividade mantém o rascunho até o fim do dia seguinte ao último salvamento. Se houver item não enviado, avisamos e só liberamos depois de sincronizar.";

  it("Termos, seção B5: parágrafo aprovado, e a frase antiga sumiu", () => {
    expect(TERMOS_SERVICO).toContain(PARAGRAFO_TERMOS);
    expect(TERMOS_SERVICO).not.toContain("guarda no celular as saídas");
  });

  it("Política, seção 4: a linha do armazenamento local tem a finalidade aprovada, numa só linha de tabela com 2 colunas", () => {
    const linha = MODELO.split("\n").find((l) => l.startsWith("| Armazenamento local do navegador (IndexedDB e localStorage) |"));
    expect(linha).toBe(`| Armazenamento local do navegador (IndexedDB e localStorage) | ${CELULA_POLITICA} |`);
    expect(linha?.match(/\|/g)).toHaveLength(3);
  });

  it("os dois textos dizem as mesmas coisas: oito formulários, fim do dia seguinte, só no aparelho, sem foto/arquivo/localização, só você, sair limpa", () => {
    for (const t of [PARAGRAFO_TERMOS, CELULA_POLITICA]) {
      expect(t).toContain("projeto de dosagem, não conformidade, descarga, saída de carga, aplicação, ensaio de campo, cadastro de obra e convite de usuário");
      expect(t).toContain("até o fim do dia seguinte, para");
      expect(t).not.toContain("24 horas");
      expect(t).toContain("só no aparelho");
      expect(t).toContain("não é enviado ao servidor");
      expect(t).toContain("não inclui fotos, arquivos nem localização");
      expect(t).toContain("só o mostra a você");
      expect(t).toMatch(/inclusive os seus rascunhos/);
      expect(t).toContain("A saída automática por inatividade mantém o rascunho até o fim do dia seguinte ao último salvamento.");
    }
  });

  it("Política, seção 3: linha da proteção contra tentativas repetidas com o texto aprovado (uma só linha de tabela, 4 colunas)", () => {
    const linha = MODELO.split("\n").find((l) => l.startsWith("| Proteger o acesso contra tentativas repetidas |"));
    expect(linha).toBe(
      "| Proteger o acesso contra tentativas repetidas | E-mail digitado e origem da conexão (endereço IP). Para o limite por minuto, ficam como digitados; para a espera crescente e para reconhecer de onde a conta costuma entrar, ficam só como código irreversível | Legítimo interesse (Art. 7º, IX) | Tentativas de acesso: deixam de valer em até 1 dia e são apagadas em até 2 dias após a última. Origens de onde a conta já entrou com sucesso: valem por 30 dias e são apagadas em até 31. A limpeza é diária, enquanto o serviço está em funcionamento. Ao trocar ou redefinir a senha, as esperas são apagadas. |"
    );
    expect(linha?.match(/\|/g)).toHaveLength(5);
    expect(MODELO).not.toContain("janela de bloqueio");
  });

  it("subir a versão registra que o texto mudou (2.5: rascunho em oito formulários até o fim do dia seguinte); a vigência é 17/12/2026", () => {
    expect(TERMOS_VERSAO).toBe("2.5");
    expect(TERMOS_VIGENTE_DESDE).toBe("2026-12-17");
    expect(TERMOS_VIGENTE_DESDE_TEXTO).toBe("17/12/2026");
  });

  it("subir TERMOS_VERSAO NÃO obriga ninguém a aceitar de novo: a trava do banco só compara a versão da política do CLIENTE", () => {
    const corpo = corpoDaFuncao("usuario_aceitou_politica_vigente");
    // Tira as duas leituras permitidas (aceite.politica_versao e a política do cliente); nada de `versao` pode sobrar.
    const sobra = corpo.replace(/a\.politica_versao/g, "").replace(/max\(p\.versao\)/g, "");
    expect(corpo).toContain("a.politica_versao = coalesce");
    expect(corpo).toContain("tenant_politica_privacidade");
    expect(sobra).not.toMatch(/versao/);
    // a coluna que guarda TERMOS_VERSAO (`aceite_termos.versao`) não entra na decisão
    expect(corpo).not.toMatch(/\ba\.versao\b/);
  });
});
