import { describe, it, expect, vi } from "vitest";

const { sendSystemEmailMock } = vi.hoisted(() => ({
  sendSystemEmailMock: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("../enviar", () => ({ sendSystemEmail: sendSystemEmailMock }));

import {
  notificarAcessoCancelado,
  notificarConvite,
  notificarLinkSenhaGerado,
  notificarMencaoTarefa,
  notificarNcAberta,
  notificarObraAtribuida,
  notificarPerfilAlterado,
  notificarRecalculoConcluido,
  notificarRestauracaoConta,
  notificarSenhaAlterada,
} from "../templates";

describe("notificarRestauracaoConta (§Conta-Cancelamento §5)", () => {
  it("envia o link de restauração ao e-mail digitado", async () => {
    sendSystemEmailMock.mockClear();
    await notificarRestauracaoConta({
      email: "volta@x.com",
      link: "https://app.test/restaurar-conta/nova?token=abc",
    });
    expect(sendSystemEmailMock).toHaveBeenCalledTimes(1);
    const call = sendSystemEmailMock.mock.calls[0][0];
    expect(call.to).toBe("volta@x.com");
    expect(call.subject).toContain("Restaurar");
    expect(call.html).toContain("https://app.test/restaurar-conta/nova?token=abc");
  });
});

describe("notificarLinkSenhaGerado (0181)", () => {
  it("avisa o dono da conta que um administrador gerou um link, SEM link e sem botão; devolve se o motor aceitou", async () => {
    sendSystemEmailMock.mockClear();
    sendSystemEmailMock.mockResolvedValueOnce(true);
    expect(await notificarLinkSenhaGerado({ email: "a@b.com" })).toBe(true);
    const call = sendSystemEmailMock.mock.calls[0][0];
    expect(call.to).toBe("a@b.com");
    expect(call.html).toContain("Um administrador gerou um link para você criar uma nova senha.");
    expect(call.html).toContain("Se você não pediu, fale com o administrador do seu cliente.");
    expect(call.text).toContain("Um administrador gerou um link para você criar uma nova senha.");
    expect(call.html).not.toMatch(/token=|recuperar-senha|<a href="https?:\/\/[^"]*(senha|convite|token)/);
  });

  it("e-mail que não sai: devolve false", async () => {
    sendSystemEmailMock.mockResolvedValueOnce(false);
    expect(await notificarLinkSenhaGerado({ email: "a@b.com" })).toBe(false);
  });
});

describe("notificarPerfilAlterado", () => {
  it("não envia nada quando não há mudança", async () => {
    sendSystemEmailMock.mockClear();
    await notificarPerfilAlterado({ email: "a@b.com", nome: "Ana", mudou: [] });
    expect(sendSystemEmailMock).not.toHaveBeenCalled();
  });

  it("envia com o diff de/para no corpo", async () => {
    sendSystemEmailMock.mockClear();
    await notificarPerfilAlterado({
      email: "a@b.com",
      nome: "Ana",
      mudou: [{ campo: "Nome", de: "Ana S.", para: "Ana Silva" }],
    });
    expect(sendSystemEmailMock).toHaveBeenCalledTimes(1);
    const call = sendSystemEmailMock.mock.calls[0][0];
    expect(call.to).toBe("a@b.com");
    expect(call.html).toContain("Ana S.");
    expect(call.html).toContain("Ana Silva");
  });
});

describe("notificarObraAtribuida", () => {
  it("envia com nome do projeto e papel no assunto/corpo", async () => {
    sendSystemEmailMock.mockClear();
    await notificarObraAtribuida({
      email: "a@b.com",
      nome: "Ana",
      projetoNome: "BR-116 Norte",
      papel: "Gestor",
    });
    expect(sendSystemEmailMock).toHaveBeenCalledTimes(1);
    const call = sendSystemEmailMock.mock.calls[0][0];
    expect(call.subject).toContain("BR-116 Norte");
    expect(call.html).toContain("Gestor");
  });
});

describe("notificarAcessoCancelado", () => {
  it("bloqueio: assunto e corpo falam de bloqueio", async () => {
    sendSystemEmailMock.mockClear();
    await notificarAcessoCancelado({
      email: "a@b.com",
      nome: "Ana",
      restaurado: false,
    });
    const call = sendSystemEmailMock.mock.calls[0][0];
    expect(call.subject).toMatch(/bloqueado/i);
    expect(call.html).toMatch(/bloqueado/i);
  });

  it("restauração: assunto e corpo falam de restauração", async () => {
    sendSystemEmailMock.mockClear();
    await notificarAcessoCancelado({
      email: "a@b.com",
      nome: "Ana",
      restaurado: true,
    });
    const call = sendSystemEmailMock.mock.calls[0][0];
    expect(call.subject).toMatch(/restaurado/i);
    expect(call.html).toMatch(/restaurado/i);
  });
});

describe("notificarSenhaAlterada", () => {
  it("avisa o dono da conta e aponta para a redefinição", async () => {
    sendSystemEmailMock.mockClear();
    await notificarSenhaAlterada({ email: "a@b.com" });
    expect(sendSystemEmailMock).toHaveBeenCalledTimes(1);
    const call = sendSystemEmailMock.mock.calls[0][0];
    expect(call.to).toBe("a@b.com");
    expect(call.subject).toContain("senha foi alterada");
    expect(call.html).toContain("/recuperar-senha");
  });
});

// T-177: texto de usuário entra no HTML do e-mail escapado — sem isso, um
// comentário com <a href> vira phishing assinado pelo remetente oficial.
describe("escape de texto do usuário nos e-mails", () => {
  const ATAQUE = '<a href="https://evil.example">Redefina sua senha</a>';

  it("comentário, autor e título da menção saem como texto", async () => {
    sendSystemEmailMock.mockClear();
    await notificarMencaoTarefa({
      email: "a@b.com",
      nomeMencionado: ATAQUE,
      autorNome: ATAQUE,
      tarefaTitulo: ATAQUE,
      tarefaId: "t1",
      comentario: ATAQUE,
    });
    const { html } = sendSystemEmailMock.mock.calls[0][0];
    expect(html).not.toContain("evil.example\">");
    expect(html).not.toMatch(/<a href="https:\/\/evil/);
    expect(html).toContain("&lt;a href=");
  });

  it("título e descrição da NC saem como texto", async () => {
    sendSystemEmailMock.mockClear();
    await notificarNcAberta({ email: "a@b.com", nome: "Ana", numero: "NC-1", titulo: ATAQUE, descricao: ATAQUE, tarefaId: "t1" });
    const { html } = sendSystemEmailMock.mock.calls[0][0];
    expect(html).not.toMatch(/<a href="https:\/\/evil/);
  });

  it("nome do cliente no convite sai como texto", async () => {
    sendSystemEmailMock.mockClear();
    await notificarConvite({ email: "a@b.com", tenantNome: ATAQUE, actionLink: "https://app/convite?token=x" });
    const { html } = sendSystemEmailMock.mock.calls[0][0];
    expect(html).not.toMatch(/<a href="https:\/\/evil/);
    expect(html).toContain('href="https://app/convite?token=x"');
  });
});

describe("notificarConvite — conteúdo", () => {
  it("apresenta a ferramenta, diz quem convidou e o prazo do link", async () => {
    sendSystemEmailMock.mockClear();
    await notificarConvite({
      email: "a@b.com",
      tenantNome: "Concessionária Exemplo",
      actionLink: "https://app/convite?token=x",
    });
    const { subject, html } = sendSystemEmailMock.mock.calls[0][0];
    expect(subject).toContain("Concessionária Exemplo");
    expect(html).toContain("<strong>Concessionária Exemplo</strong>");
    expect(html).toContain("controle tecnológico");
    expect(html).toContain("24 horas");
    expect(html).toContain("Se você não esperava este convite");
  });
});

describe("notificarRecalculoConcluido (T-227 S2.5)", () => {
  it("concluído: escopo, tipo e contagens no corpo", async () => {
    sendSystemEmailMock.mockClear();
    await notificarRecalculoConcluido({
      para: "ana@x.com", escopo: "Obra Norte", tipo: "meta_gc", recalculadas: 5, falhas: 2, status: "concluido",
    });
    const c = sendSystemEmailMock.mock.calls[0][0];
    expect(c.to).toBe("ana@x.com");
    expect(c.subject).toContain("Recálculo");
    expect(c.html).toContain("Obra Norte");
    expect(c.html).toContain("5");
    expect(c.html).toContain("2");
  });

  it("singular e plural iguais aos da faixa", async () => {
    sendSystemEmailMock.mockClear();
    await notificarRecalculoConcluido({
      para: "ana@x.com", escopo: "Cliente", tipo: "meta_gc", recalculadas: 1, falhas: 0, status: "concluido",
    });
    expect(sendSystemEmailMock.mock.calls[0][0].html).toContain("1 ficha recalculada, 0 com falha");
    sendSystemEmailMock.mockClear();
    await notificarRecalculoConcluido({
      para: "ana@x.com", escopo: "Cliente", tipo: "meta_gc", recalculadas: 5, falhas: 2, status: "concluido",
    });
    expect(sendSystemEmailMock.mock.calls[0][0].html).toContain("5 fichas recalculadas, 2 com falha");
  });

  it("falhou: inclui o texto do erro, escapado", async () => {
    sendSystemEmailMock.mockClear();
    await notificarRecalculoConcluido({
      para: "ana@x.com", escopo: "Cliente", tipo: "meta_gc", recalculadas: 0, falhas: 0, status: "falhou", erro: "JWT <expired>",
    });
    const html = sendSystemEmailMock.mock.calls[0][0].html;
    expect(html).toContain("JWT &lt;expired&gt;");
    expect(html).not.toContain("<expired>");
  });

  it("falhou: assunto diz que falhou e escapa o escopo", async () => {
    sendSystemEmailMock.mockClear();
    await notificarRecalculoConcluido({
      para: "ana@x.com", escopo: "<b>X</b>", tipo: "meta_gc", recalculadas: 0, falhas: 0, status: "falhou",
    });
    const c = sendSystemEmailMock.mock.calls[0][0];
    expect(c.subject).toContain("falhou");
    expect(c.html).not.toContain("<b>X</b>");
  });
});
