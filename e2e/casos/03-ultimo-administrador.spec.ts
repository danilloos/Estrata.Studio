import { expect, test, type Browser } from "@playwright/test";
import { unico } from "../lib/ambiente";
import {
  abrirUsuario,
  assumirCliente,
  bloquearComMotivo,
  cancelarMinhaConta,
  comoAna,
  convidar,
  convidarEAtivar,
  criarClienteComAdmin,
  criarObraEEntrar,
  definirAdministrador,
  fraseUltimoAdmin,
  promover,
} from "../lib/usuarios";

/** Cliente novo com um administrador que entra (o único) e uma obra. Devolve também a sessão da plataforma. */
async function cenario(browser: Browser, rotulo: string) {
  const ana = await comoAna(browser);
  const admin = await criarClienteComAdmin(browser, ana.page, rotulo);
  const obra = `Obra ${unico("o")}`;
  await criarObraEEntrar(admin.page, obra, unico("OB").toUpperCase());
  return { ana, admin, obra };
}

/** Convite aceito, pessoa vira administradora e depois é bloqueada (administrador que não entra). */
async function administradorBloqueado(browser: Browser, admin: Awaited<ReturnType<typeof cenario>>["admin"]) {
  const p = await convidarEAtivar(browser, admin.page, { rotulo: "bloq" });
  await promover(admin.page, p.email);
  await bloquearComMotivo(admin.page, "Bloqueada para o roteiro de tela");
  await expect(admin.page.getByText("Salvo.").first(), "Esperava bloquear a segunda administradora (o primeiro ainda entra).").toBeVisible();
  return p;
}

/** Convite pendente (nunca aceito) marcado como administrador. */
async function administradorPendente(admin: Awaited<ReturnType<typeof cenario>>["admin"]) {
  const id = unico("pend");
  const email = `pend.${id}@exemplo.com.br`.toLowerCase();
  await convidar(admin.page, `Pendente ${id}`, email);
  await promover(admin.page, email);
}

test("Cancelar a conta do único administrador que entra é recusado com a frase única", async ({ browser }) => {
  const { admin, obra } = await cenario(browser, "uc");
  await administradorPendente(admin);
  await cancelarMinhaConta(admin.page, obra);
  await expect(admin.page.getByText(fraseUltimoAdmin("cancelar a conta")), "Esperava a frase única de recusa ao cancelar a conta do último administrador.").toBeVisible();
  await admin.page.goto("/home");
  await expect(admin.page, "Esperava a conta continuar ativa (ainda logado) depois da recusa.").toHaveURL(/\/home/);
});

test("Com o outro administrador bloqueado, cancelar a conta do único que entra é recusado", async ({ browser }) => {
  const { admin, obra } = await cenario(browser, "ub");
  await administradorBloqueado(browser, admin);
  await cancelarMinhaConta(admin.page, obra);
  await expect(admin.page.getByText(fraseUltimoAdmin("cancelar a conta")), "Esperava recusa: o outro administrador está bloqueado e não conta.").toBeVisible();
});

test("Rebaixar o único administrador que entra é recusado com a frase única", async ({ browser }) => {
  const { ana, admin } = await cenario(browser, "ur");
  await administradorPendente(admin);
  await assumirCliente(ana.page, admin.nome);
  await abrirUsuario(ana.page, admin.adminEmail);
  const msg = await definirAdministrador(ana.page, false);
  expect(msg, "Esperava a frase única ao retirar o papel de administrador do último que entra.").toMatch(fraseUltimoAdmin("retirar o papel de administrador"));
});

test("Bloquear o único administrador que entra é recusado com a frase única, e o diálogo fica aberto", async ({ browser }) => {
  const { ana, admin } = await cenario(browser, "ubl");
  await administradorPendente(admin);
  await assumirCliente(ana.page, admin.nome);
  await abrirUsuario(ana.page, admin.adminEmail);
  await bloquearComMotivo(ana.page, "Teste de recusa do último administrador");
  await expect(ana.page.getByRole("dialog").getByText(fraseUltimoAdmin("bloquear o acesso")), "Esperava a frase única dentro do diálogo de bloqueio.").toBeVisible();
});

test("Com o outro administrador bloqueado, rebaixar o único que entra também é recusado", async ({ browser }) => {
  const { ana, admin } = await cenario(browser, "urb");
  await administradorBloqueado(browser, admin);
  await assumirCliente(ana.page, admin.nome);
  await abrirUsuario(ana.page, admin.adminEmail);
  const msg = await definirAdministrador(ana.page, false);
  expect(msg).toMatch(fraseUltimoAdmin("retirar o papel de administrador"));
});

test("Com dois administradores que entram, rebaixar um deles funciona", async ({ browser }) => {
  const { admin } = await cenario(browser, "dois");
  const outro = await convidarEAtivar(browser, admin.page, { rotulo: "cris" });
  await promover(admin.page, outro.email);
  await abrirUsuario(admin.page, outro.email);
  const msg = await definirAdministrador(admin.page, false);
  expect(msg, "Esperava rebaixar um dos dois administradores ativos (\"Salvo.\").").toBe("Salvo.");
});

test("Com dois administradores que entram, um deles cancela a conta e o outro continua administrador", async ({ browser }) => {
  const { admin, obra } = await cenario(browser, "dc");
  const cris = await convidarEAtivar(browser, admin.page, { rotulo: "cris", entrar: true });
  await promover(admin.page, cris.email);
  await cancelarMinhaConta(cris.sessao!.page, obra);
  await expect(cris.sessao!.page, "Esperava a conta cancelada (vai para o login) quando há outro administrador que entra.").toHaveURL(/\/login\?conta=cancelada/);
  await admin.page.goto("/admin/usuarios");
  await expect(admin.page.locator("tr", { hasText: admin.adminEmail }).getByRole("img", { name: "sim" })).toBeVisible();
});
