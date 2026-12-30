import { expect, test, type Browser } from "@playwright/test";
import { contar, textoDaAuditoria } from "../lib/auditoria";
import { chamarApi, UUID_ZERO, type Chamada, type Resposta } from "../lib/api";
import { comoAna, convidarEAtivar, criarClienteComAdmin } from "../lib/usuarios";

function recusada(r: Resposta, esperado: number[], contexto: string): void {
  expect(esperado, `${contexto}: esperava recusa (${esperado.join(" ou ")}) e a API respondeu ${r.status}: ${r.texto.slice(0, 200)}`).toContain(r.status);
  if (r.status === 403 || r.status === 401) expect(r.texto, `${contexto}: esperava o código 42501 (sem permissão).`).toContain("42501");
}

async function ids(email: string, alvoEmail: string) {
  const [u, p] = await chamarApi(email, [
    { metodo: "GET", caminho: `/app_user?select=id&email=eq.${encodeURIComponent(alvoEmail)}` },
    { metodo: "GET", caminho: "/projeto?select=id,nome" },
  ]);
  const alvo = (u!.json as { id: string }[])[0]?.id;
  const projeto = (p!.json as { id: string }[])[0]?.id;
  expect(alvo && projeto, `Esperava achar o alvo e o projeto pela API como ${email}.`).toBeTruthy();
  return { alvo: alvo!, projeto: projeto! };
}

test("A API de dados recusa escrever direto em vínculo, em app_user, em auditoria e nas funções internas", async ({ browser }) => {
  const ana = await comoAna(browser);
  const admin = await criarClienteComAdmin(browser, ana.page, "api");
  const alvo = await convidarEAtivar(browser, admin.page, { rotulo: "alvo" });
  const { alvo: alvoId, projeto } = await ids(admin.adminEmail, alvo.email);

  const escritas: Chamada[] = [
    { metodo: "POST", caminho: "/projeto_membership", corpo: { user_id: alvoId, projeto_id: projeto, role: "gestor" } },
    { metodo: "PATCH", caminho: `/projeto_membership?user_id=eq.${alvoId}`, corpo: { role: "gestor" } },
    { metodo: "DELETE", caminho: `/projeto_membership?user_id=eq.${alvoId}` },
    { metodo: "POST", caminho: "/app_user", corpo: { id: UUID_ZERO, email: "invasor@exemplo.com.br" } },
    { metodo: "PATCH", caminho: `/app_user?id=eq.${alvoId}`, corpo: { is_tenant_admin: true } },
    { metodo: "DELETE", caminho: `/app_user?id=eq.${alvoId}` },
    { metodo: "POST", caminho: "/auditoria", corpo: { acao: "EVENTO", entidade_tipo: "app_user" } },
    { metodo: "PATCH", caminho: "/auditoria?acao=eq.EVENTO", corpo: { acao: "INSERT" } },
    { metodo: "DELETE", caminho: "/auditoria?acao=eq.EVENTO" },
    {
      metodo: "POST",
      caminho: "/rpc/registrar_evento_acesso_app",
      corpo: { p_autor: alvoId, p_cliente: UUID_ZERO, p_alvo: alvoId, p_evento: "usuario_bloqueado", p_justificativa: "invasor" },
    },
    { metodo: "POST", caminho: "/rpc/administrador_pode_entrar", corpo: { p_id: alvoId } },
  ];
  const nomes = ["inserir vínculo", "mudar vínculo", "apagar vínculo", "inserir em app_user", "tornar administrador direto", "apagar app_user", "inserir na auditoria", "mudar a auditoria", "apagar da auditoria", "registrar_evento_acesso_app", "administrador_pode_entrar"];

  const comoAdmin = await chamarApi(admin.adminEmail, escritas);
  comoAdmin.forEach((r, i) => recusada(r, [403], `Administrador do cliente tentando ${nomes[i]}`));

  const anonimo = await chamarApi(null, escritas);
  anonimo.forEach((r, i) => recusada(r, [401, 403], `Sem login tentando ${nomes[i]}`));

  // A função antiga, que aceitava os eventos de vínculo, não existe mais na API.
  const [antiga] = await chamarApi(admin.adminEmail, [
    { metodo: "POST", caminho: "/rpc/registrar_evento_acesso", corpo: { p_alvo: alvoId, p_evento: "vinculo_projeto_incluido" } },
  ]);
  recusada(antiga!, [404, 400, 403], "Chamar a função antiga registrar_evento_acesso com um evento de vínculo");

  // Nada mudou: o vínculo do convite continua lá e o alvo não virou administrador.
  const [m, u] = await chamarApi(admin.adminEmail, [
    { metodo: "GET", caminho: `/projeto_membership?user_id=eq.${alvoId}&select=role` },
    { metodo: "GET", caminho: `/app_user?id=eq.${alvoId}&select=is_tenant_admin` },
  ]);
  expect((m!.json as unknown[]).length, "Esperava o vínculo original intacto depois das chamadas recusadas.").toBe(1);
  expect((u!.json as { is_tenant_admin: boolean }[])[0]?.is_tenant_admin, "Esperava o alvo ainda sem a marca de administrador.").toBe(false);
});

async function quatroPerfis(browser: Browser) {
  const ana = await comoAna(browser);
  const a = await criarClienteComAdmin(browser, ana.page, "fa");
  const leitor = await convidarEAtivar(browser, a.page, { rotulo: "leitor", papel: "Visualizador" });
  const gestor = await convidarEAtivar(browser, a.page, { rotulo: "gestor", papel: "Gestor" });
  const alvo = await convidarEAtivar(browser, a.page, { rotulo: "alvo" });
  const b = await criarClienteComAdmin(browser, ana.page, "fb");
  return { a, b, leitor, gestor, alvo };
}

test("As funções atômicas de vínculo e de administrador recusam leitor, gestor e administrador de outro cliente", async ({ browser }) => {
  const { a, b, leitor, gestor, alvo } = await quatroPerfis(browser);
  const { alvo: alvoId, projeto } = await ids(a.adminEmail, alvo.email);
  const chamadas: Chamada[] = [
    { metodo: "POST", caminho: "/rpc/definir_vinculo_projeto", corpo: { p_alvo: alvoId, p_projeto: projeto, p_papel: "gestor" } },
    { metodo: "POST", caminho: "/rpc/definir_administrador_cliente", corpo: { p_alvo: alvoId, p_administrador: true } },
  ];
  for (const [quem, email] of [["leitor", leitor.email], ["gestor", gestor.email], ["administrador de outro cliente", b.adminEmail]] as const) {
    const rs = await chamarApi(email, chamadas);
    recusada(rs[0]!, [403], `${quem} chamando definir_vinculo_projeto`);
    recusada(rs[1]!, [403], `${quem} chamando definir_administrador_cliente`);
  }
  const [v, adm] = await chamarApi(a.adminEmail, [
    { metodo: "GET", caminho: `/projeto_membership?user_id=eq.${alvoId}&select=role` },
    { metodo: "GET", caminho: `/app_user?id=eq.${alvoId}&select=is_tenant_admin` },
  ]);
  expect((v!.json as { role: string }[])[0]?.role, "Esperava o papel do alvo intacto (operador).").toBe("operador");
  expect((adm!.json as { is_tenant_admin: boolean }[])[0]?.is_tenant_admin).toBe(false);
});

test("Enviar duas vezes a mesma mudança de vínculo não duplica o evento", async ({ browser }) => {
  const ana = await comoAna(browser);
  const admin = await criarClienteComAdmin(browser, ana.page, "idem");
  const alvo = await convidarEAtivar(browser, admin.page, { rotulo: "alvo" });
  const { alvo: alvoId, projeto } = await ids(admin.adminEmail, alvo.email);
  // O convite já gerou um evento "incluiu"; conta-se só o que as chamadas abaixo acrescentam.
  const antes = contar(await textoDaAuditoria(admin.page), `${admin.adminNome} incluiu ${alvo.nome}`);
  const retirar: Chamada ={ metodo: "POST", caminho: "/rpc/definir_vinculo_projeto", corpo: { p_alvo: alvoId, p_projeto: projeto, p_papel: null } };
  const incluir: Chamada = { metodo: "POST", caminho: "/rpc/definir_vinculo_projeto", corpo: { p_alvo: alvoId, p_projeto: projeto, p_papel: "gestor" } };

  const rs = await chamarApi(admin.adminEmail, [retirar, retirar, incluir, incluir]);
  const mudou = rs.map((r) => (r.json as { mudou: boolean }[] | null)?.[0]?.mudou);
  expect(mudou, `Esperava mudou = [true, false, true, false] (a repetição não muda nada), e a API respondeu: ${rs.map((r) => r.texto).join(" | ")}`).toEqual([true, false, true, false]);

  const texto = await textoDaAuditoria(admin.page);
  expect(contar(texto, `${admin.adminNome} retirou ${alvo.nome}`), "Esperava 1 só evento \"retirou\" depois de enviar a retirada duas vezes.").toBe(1);
  expect(contar(texto, `${admin.adminNome} incluiu ${alvo.nome}`) - antes, "Esperava 1 só evento \"incluiu\" novo depois de enviar a inclusão duas vezes.").toBe(1);
});
