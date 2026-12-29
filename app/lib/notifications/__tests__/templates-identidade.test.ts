import { describe, it, expect, vi, beforeEach } from "vitest";
import { NOME_PRODUTO } from "@/lib/brand";
import { APP_URL } from "@/lib/app-url";

const { enviar } = vi.hoisted(() => ({ enviar: vi.fn().mockResolvedValue(true) }));
vi.mock("../enviar", () => ({ sendSystemEmail: enviar }));

import {
  notificarCadastroEmpresaAlterado,
  notificarAcessoCancelado,
  notificarAtribuicaoTarefa,
  notificarContestacaoNc,
  notificarConvite,
  notificarLinkSenhaGerado,
  notificarMencaoTarefa,
  notificarDecisaoCancelamentoNc,
  notificarNcAberta,
  notificarObraAtribuida,
  notificarPedidoCancelamentoNc,
  notificarPerfilAlterado,
  notificarPrazoNc,
  notificarRecalculoConcluido,
  notificarRecuperacaoSenha,
  notificarResponsavelNc,
  notificarRespostaContestacaoNc,
  notificarRestauracaoConta,
  notificarResumoSemanalNc,
  notificarSenhaAlterada,
} from "../templates";

/**
 * Cada e-mail do sistema: marca, botão certo, prazo do link, alternativa em texto e retrato do HTML.
 * Dados fictícios e estáveis.
 */

const LINK_TOKEN = "https://app.exemplo.test/x?token=abc123";

interface Caso {
  nome: string;
  chamar: () => Promise<unknown>;
  botao: string | null;
  href: string | null;
  prazo: string | null;
}

const CASOS: Caso[] = [
  {
    nome: "convite",
    chamar: () =>
      notificarConvite({
        email: "ana@exemplo.test",
        nome: "Ana Souza",
        tenantNome: "Cliente Teste",
        projetoNome: "Obra Norte",
        papel: "Gestor",
        actionLink: LINK_TOKEN,
      }),
    botao: "Definir senha",
    href: LINK_TOKEN,
    prazo: "24 horas",
  },
  {
    nome: "convite-sem-projeto",
    chamar: () => notificarConvite({ email: "ana@exemplo.test", tenantNome: "Cliente Teste", actionLink: LINK_TOKEN }),
    botao: "Definir senha",
    href: LINK_TOKEN,
    prazo: "24 horas",
  },
  {
    nome: "recuperacao-senha",
    chamar: () => notificarRecuperacaoSenha({ email: "ana@exemplo.test", link: LINK_TOKEN }),
    botao: "Criar nova senha",
    href: LINK_TOKEN,
    prazo: "1 hora",
  },
  {
    nome: "senha-alterada",
    chamar: () => notificarSenhaAlterada({ email: "ana@exemplo.test" }),
    botao: "Criar nova senha",
    href: `${APP_URL}/recuperar-senha`,
    prazo: null,
  },
  {
    nome: "restauracao-conta",
    chamar: () => notificarRestauracaoConta({ email: "ana@exemplo.test", link: LINK_TOKEN }),
    botao: "Restaurar conta",
    href: LINK_TOKEN,
    prazo: "1 hora",
  },
  {
    nome: "perfil-alterado",
    chamar: () =>
      notificarPerfilAlterado({
        email: "ana@exemplo.test",
        nome: "Ana Souza",
        mudou: [{ campo: "Nome", de: "Ana S.", para: "Ana Souza" }],
      }),
    botao: null,
    href: null,
    prazo: null,
  },
  {
    nome: "obra-atribuida",
    chamar: () =>
      notificarObraAtribuida({ email: "ana@exemplo.test", nome: "Ana Souza", projetoNome: "Obra Norte", papel: "Gestor" }),
    botao: "Entrar",
    href: `${APP_URL}/login`,
    prazo: null,
  },
  {
    nome: "acesso-bloqueado",
    chamar: () => notificarAcessoCancelado({ email: "ana@exemplo.test", nome: "Ana Souza", restaurado: false }),
    botao: null,
    href: null,
    prazo: null,
  },
  {
    nome: "acesso-restaurado",
    chamar: () => notificarAcessoCancelado({ email: "ana@exemplo.test", nome: "Ana Souza", restaurado: true }),
    botao: "Entrar",
    href: `${APP_URL}/login`,
    prazo: null,
  },
  {
    nome: "mencao-tarefa",
    chamar: () =>
      notificarMencaoTarefa({
        email: "ana@exemplo.test",
        nomeMencionado: "Ana Souza",
        autorNome: "Bruno Lima",
        tarefaTitulo: "Revisar ficha de compactação",
        tarefaId: "t-1",
        comentario: "Ana, confira o valor da densidade.",
      }),
    botao: "Abrir tarefa",
    href: `${APP_URL}/minhas-tarefas?tarefa=t-1`,
    prazo: null,
  },
  {
    nome: "atribuicao-tarefa",
    chamar: () =>
      notificarAtribuicaoTarefa({
        email: "ana@exemplo.test",
        nome: "Ana Souza",
        atribuidorNome: "Bruno Lima",
        tarefaTitulo: "Revisar ficha de compactação",
        tarefaId: "t-1",
        papel: "responsavel",
      }),
    botao: "Abrir tarefa",
    href: `${APP_URL}/minhas-tarefas?tarefa=t-1`,
    prazo: null,
  },
  {
    nome: "nc-aberta",
    chamar: () =>
      notificarNcAberta({
        email: "ana@exemplo.test",
        nome: "Ana Souza",
        numero: "NC-2026-0007",
        titulo: "Ficha reprovada",
        descricao: "Teor de ligante fora da faixa.",
        tarefaId: "t-9",
      }),
    botao: "Abrir não conformidade",
    // O botão abre o quadro de NC com o painel da NC (a tela de tarefas não mostra o tratamento da NC).
    href: `${APP_URL}/nc?nc=t-9`,
    prazo: null,
  },
  {
    nome: "nc-pedido-cancelamento",
    chamar: () =>
      notificarPedidoCancelamentoNc({
        email: "ana@exemplo.test",
        nome: "Ana Souza",
        numero: "NC-2026-0007",
        titulo: "Ficha reprovada",
        categoria: "Duplicada",
        solicitante: "Bruno Lima",
        tarefaId: "t-9",
      }),
    botao: "Conferir pedido",
    href: `${APP_URL}/nc?nc=t-9`,
    prazo: null,
  },
  {
    nome: "nc-decisao-cancelamento",
    chamar: () =>
      notificarDecisaoCancelamentoNc({
        email: "ana@exemplo.test",
        nome: "Ana Souza",
        numero: "NC-2026-0007",
        titulo: "Ficha reprovada",
        aceito: false,
        decisor: "Bruno Lima",
        nota: "A outra NC não é igual.",
        tarefaId: "t-9",
      }),
    botao: "Abrir não conformidade",
    href: `${APP_URL}/nc?nc=t-9`,
    prazo: null,
  },
  {
    nome: "nc-responsavel-transferido",
    chamar: () =>
      notificarResponsavelNc({
        email: "ana@exemplo.test",
        nome: "Ana Souza",
        numero: "NC-2026-0007",
        titulo: "Ficha reprovada",
        quemPassou: "Bruno Lima",
        tarefaId: "t-9",
      }),
    botao: "Abrir não conformidade",
    href: `${APP_URL}/nc?nc=t-9`,
    prazo: null,
  },
  {
    nome: "nc-prazo-vence-hoje",
    chamar: () =>
      notificarPrazoNc({
        email: "ana@exemplo.test",
        nome: "Ana Souza",
        numero: "NC-2026-0007",
        titulo: "Ficha reprovada",
        prazo: "2026-12-28",
        venceHoje: true,
        responsavel: true,
        tarefaId: "t-9",
      }),
    botao: "Abrir não conformidade",
    href: `${APP_URL}/nc?nc=t-9`,
    prazo: null,
  },
  {
    nome: "nc-prazo-vencido-sem-responsavel",
    chamar: () =>
      notificarPrazoNc({
        email: "ana@exemplo.test",
        nome: "Ana Souza",
        numero: "NC-2026-0007",
        titulo: "Ficha reprovada",
        prazo: "2026-12-28",
        venceHoje: false,
        responsavel: false,
        tarefaId: "t-9",
      }),
    botao: "Abrir não conformidade",
    href: `${APP_URL}/nc?nc=t-9`,
    prazo: null,
  },
  {
    nome: "cadastro-empresa-alterado",
    chamar: () =>
      notificarCadastroEmpresaAlterado({
        email: "ana@exemplo.test",
        nome: "Ana Souza",
        tenantId: "c-1",
        antes: { nome: "Concessionária Exemplo", cnpj: null },
        depois: { nome: "Concessionária Modelo", cnpj: "11222333000181" },
      }),
    botao: "Abrir cadastro",
    href: `${APP_URL}/admin/clientes/c-1`,
    prazo: null,
  },
  {
    nome: "recalculo-concluido",
    chamar: () =>
      notificarRecalculoConcluido({
        para: "ana@exemplo.test",
        escopo: "Obra Norte",
        tipo: "meta_gc",
        recalculadas: 5,
        falhas: 2,
        status: "concluido",
      }),
    botao: "Abrir calibração",
    href: `${APP_URL}/admin/plano-controle`,
    prazo: null,
  },
  {
    nome: "recalculo-falhou",
    chamar: () =>
      notificarRecalculoConcluido({
        para: "ana@exemplo.test",
        escopo: "Obra Norte",
        tipo: "meta_gc",
        recalculadas: 0,
        falhas: 0,
        status: "falhou",
        erro: "tempo esgotado",
      }),
    botao: "Abrir calibração",
    href: `${APP_URL}/admin/plano-controle`,
    prazo: null,
  },
  {
    nome: "nc-contestacao",
    chamar: () =>
      notificarContestacaoNc({
        email: "ana@exemplo.test",
        nome: "Ana Souza",
        numero: "NC-2026-0007",
        titulo: "Ficha reprovada",
        autor: "Bruno Lima",
        reabertura: false,
        texto: "A causa não explica o resultado.",
        prazo: "2027-01-04",
        tarefaId: "t-9",
      }),
    botao: "Responder",
    href: `${APP_URL}/nc?nc=t-9`,
    prazo: null,
  },
  {
    nome: "nc-reabertura-aceita",
    chamar: () =>
      notificarRespostaContestacaoNc({
        email: "ana@exemplo.test",
        nome: "Ana Souza",
        numero: "NC-2026-0007",
        titulo: "Ficha reprovada",
        reabertura: true,
        aceita: true,
        quem: "Bruno Lima",
        resposta: "O reparo soltou mesmo.",
        ncNova: { id: "t-10", numero: "NC-2026-0012" },
        tarefaId: "t-9",
      }),
    botao: "Abrir a NC nova",
    href: `${APP_URL}/nc?nc=t-10`,
    prazo: null,
  },
  {
    nome: "nc-contestacao-recusada",
    chamar: () =>
      notificarRespostaContestacaoNc({
        email: "ana@exemplo.test",
        nome: "Ana Souza",
        numero: "NC-2026-0007",
        titulo: "Ficha reprovada",
        reabertura: false,
        aceita: false,
        quem: "Bruno Lima",
        resposta: "O ensaio foi conferido.",
        ncNova: null,
        tarefaId: "t-9",
      }),
    botao: "Abrir não conformidade",
    href: `${APP_URL}/nc?nc=t-9`,
    prazo: null,
  },
  {
    nome: "nc-resumo-semanal",
    chamar: () =>
      notificarResumoSemanalNc({
        email: "ana@exemplo.test",
        nome: "Ana Souza",
        semana: "2026-12-28",
        itens: [
          { grupo: "cancelada", id: "t-1", numero: "NC-2026-0001", titulo: "Ficha reprovada", obra: "Obra Norte", detalhe: "Digitada duas vezes" },
          { grupo: "voltou", id: "t-2", numero: "NC-2026-0009", titulo: "Trinca na placa", obra: "Obra Norte", detalhe: "NC-2026-0004" },
          { grupo: "vencida", id: "t-3", numero: "NC-2026-0005", titulo: "Espessura menor", obra: "Obra Sul", detalhe: "2026-12-20" },
        ],
      }),
    botao: "Abrir não conformidades",
    href: `${APP_URL}/nc?obra=todas&canceladas=1`,
    prazo: null,
  },
  // No fim: outros testes deste arquivo acham o caso por posição.
  {
    nome: "link-senha-gerado",
    chamar: () => notificarLinkSenhaGerado({ email: "ana@exemplo.test" }),
    botao: null,
    href: null,
    prazo: null,
  },
];

beforeEach(() => enviar.mockClear());

describe.each(CASOS)("e-mail $nome", (caso) => {
  async function enviado() {
    await caso.chamar();
    expect(enviar).toHaveBeenCalledTimes(1);
    return enviar.mock.calls[0][0] as { to: string; subject: string; html: string; text: string };
  }

  it("sai pela moldura da marca: logo, assinatura, pré-cabeçalho, pt-BR", async () => {
    const { html } = await enviado();
    // Uma logomarca e, quando há situação, a amostra dela; nenhuma outra imagem.
    expect((html.match(/<img\b[^>]*>/g) ?? []).filter((i) => !/\/brand\/(situacao\/|grafismo-email)/.test(i))).toHaveLength(1);
    expect(html).toContain(`alt="${NOME_PRODUTO}"`);
    expect(html).toContain("PaviTrack.Studio by vdc.studio");
    expect(html).toContain('lang="pt-BR"');
    expect(html).toMatch(/display:none[^>]*mso-hide:all/);
  });

  it("assunto em uma linha, com o nome do produto ou o assunto da ação", async () => {
    const { subject } = await enviado();
    expect(subject).toBeTruthy();
    expect(subject).not.toMatch(/[\r\n<>]/);
    expect(subject.length).toBeLessThanOrEqual(120);
  });

  it("tem alternativa em texto puro com o mesmo assunto de título e o rodapé", async () => {
    const { text, html } = await enviado();
    expect(typeof text).toBe("string");
    expect(text).not.toMatch(/<[a-z!/][^>]*>/i);
    expect(text).toContain(NOME_PRODUTO);
    expect(text).toContain("PaviTrack.Studio by vdc.studio");
    expect(html).not.toContain("&amp;amp;");
  });

  it("botão e endereço certos, repetidos no texto puro; prazo nos dois", async () => {
    const { html, text } = await enviado();
    if (!caso.botao) {
      expect(html).not.toMatch(/<a\b/);
      return;
    }
    expect(html).toContain(`>${caso.botao}</a>`);
    expect(html).toContain(`href="${caso.href?.replaceAll("&", "&amp;")}"`);
    expect(text).toContain(`${caso.botao}: ${caso.href}`);
    if (caso.prazo) {
      expect(html).toContain(`O link vale por ${caso.prazo} e só funciona uma vez.`);
      expect(text).toContain(`O link vale por ${caso.prazo} e só funciona uma vez.`);
    }
  });

  it("não usa ponto de exclamação nem saudação enfática", async () => {
    const { html, text } = await enviado();
    expect(text).not.toContain("!");
    expect(html).not.toMatch(/Olá!/);
  });

  it("retrato do HTML", async () => {
    const { html } = await enviado();
    expect(html).toMatchSnapshot();
  });
});

describe("conteúdo que cada e-mail precisa ter", () => {
  async function ultimo(chamar: () => Promise<unknown>) {
    enviar.mockClear();
    await chamar();
    return enviar.mock.calls[0][0] as { to: string; subject: string; html: string; text: string };
  }

  it("convite: quem convidou, projeto e papel (quando existem), aceite da política, 18 anos, prazo e aviso", async () => {
    const { text, subject } = await ultimo(CASOS[0].chamar);
    expect(subject).toBe(`Convite para o ${NOME_PRODUTO} — Cliente Teste`);
    expect(text).toContain("Olá, Ana Souza.");
    expect(text).toContain("Cliente Teste convidou você");
    expect(text).toContain("projeto Obra Norte como Gestor");
    expect(text).toMatch(/Política de Privacidade do seu cliente/);
    expect(text).toMatch(/18 anos ou mais/);
    expect(text).toContain("Cliente: Cliente Teste");
    expect(text).toContain("Se você não esperava este convite, ignore este e-mail.");
  });

  it("convite sem projeto não inventa projeto nem papel", async () => {
    const { text } = await ultimo(CASOS[1].chamar);
    expect(text).not.toMatch(/projeto/i);
    expect(text).not.toContain("Olá,");
  });

  it("recuperação de senha: o aviso de segurança abre a frase e a senha atual continua valendo", async () => {
    const { text } = await ultimo(CASOS[2].chamar);
    expect(text).toContain("Se você não pediu esta troca, ignore este e-mail. Sua senha atual continua valendo.");
  });

  it("senha alterada: o aviso de segurança abre a frase e manda criar nova senha", async () => {
    const { text } = await ultimo(CASOS[3].chamar);
    expect(text).toContain("Se você não fez esta troca, crie uma nova senha agora");
    expect(text).toContain("administrador do seu cliente");
  });

  it("acesso bloqueado leva status com palavra; restaurado também", async () => {
    const b = await ultimo(CASOS[7].chamar);
    expect(b.subject).toMatch(/bloqueado/i);
    expect(b.html).toContain("Acesso bloqueado");
    const r = await ultimo(CASOS[8].chamar);
    expect(r.subject).toMatch(/restaurado/i);
    expect(r.html).toContain("Acesso restaurado");
  });

  it("NC aberta: número em mono, status e a ação pedida", async () => {
    const { html, text } = await ultimo(CASOS[11].chamar);
    expect(html).toMatch(/font-weight:600[^>]*>NC-2026-0007<\/td>/);
    expect(html).toContain("Não conformidade aberta");
    expect(text).toContain("Cadastre as datas de tratamento, os responsáveis e o plano de ação na tarefa.");
  });

  it("recálculo: contagens no singular e plural como antes", async () => {
    const { text } = await ultimo(CASOS.find((c) => c.nome === "recalculo-concluido")!.chamar);
    expect(text).toContain("5 fichas recalculadas, 2 com falha.");
  });

  it("resumo semanal: conta por grupo, diz o período e o detalhe de cada NC", async () => {
    const { text, subject } = await ultimo(CASOS.find((c) => c.nome === "nc-resumo-semanal")!.chamar);
    expect(subject).toBe("Resumo de não conformidades, 21/12 a 27/12/2026");
    expect(text).toContain("1 cancelada, 1 que voltou e 1 vencida.");
    expect(text).toContain("NC-2026-0001: Cancelada. Ficha reprovada (Obra Norte). Motivo: Digitada duas vezes");
    expect(text).toContain("NC-2026-0009: Voltou. Trinca na placa (Obra Norte). Continua a NC-2026-0004");
    expect(text).toContain("NC-2026-0005: Vencida. Espessura menor (Obra Sul). Prazo: 20/12/2026");
  });

  it("resumo semanal: lista longa é cortada em 20 e diz quantas faltam", async () => {
    const { text } = await ultimo(() =>
      notificarResumoSemanalNc({
        email: "a@b.test",
        nome: "Ana",
        semana: "2026-12-28",
        itens: Array.from({ length: 23 }, (_, i) => ({
          grupo: "vencida" as const, id: `t-${i}`, numero: `NC-2026-${String(i + 1).padStart(4, "0")}`, titulo: "T", obra: "O", detalhe: "2026-12-20",
        })),
      })
    );
    expect(text.match(/^NC-2026-/gm)).toHaveLength(20);
    expect(text).toContain("Mais 3 não conformidades estão no quadro.");
    expect(text).toContain("23 vencidas.");
  });

  it("nome com marcação não vira HTML em nenhum e-mail que o usa", async () => {
    const ataque = '<img src="https://evil.example/p.gif"><script>1</script>';
    const { html } = await ultimo(() =>
      notificarMencaoTarefa({
        email: "a@b.test",
        nomeMencionado: ataque,
        autorNome: ataque,
        tarefaTitulo: ataque,
        tarefaId: "t1",
        comentario: ataque,
      })
    );
    expect(html).not.toContain("evil.example/p.gif\"");
    expect(html.match(/<img\b/g)).toHaveLength(2); // logomarca e grafismo do pé
    expect(html).not.toContain("<script");
  });

  it("título com quebra de linha não vira cabeçalho extra no assunto", async () => {
    const { subject } = await ultimo(() =>
      notificarMencaoTarefa({
        email: "a@b.test",
        nomeMencionado: "Ana",
        autorNome: "Bruno",
        tarefaTitulo: "Linha 1\r\nBcc: alguem@evil.example",
        tarefaId: "t1",
        comentario: "x",
      })
    );
    expect(subject).not.toMatch(/[\r\n]/);
  });
});
