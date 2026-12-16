import { expect, test } from "@playwright/test";
import { unico } from "../lib/ambiente";
import { comoAna, criarClienteComAdmin, criarObraEEntrar } from "../lib/usuarios";
import { entrarNaPagina } from "../lib/sessao";

test("Fumaça: entrar, ver a lista de obras, abrir uma obra, usar o menu e chegar nas fichas", async ({ browser }) => {
  const ana = await comoAna(browser);
  const admin = await criarClienteComAdmin(browser, ana.page, "fum");
  const obra = `Obra ${unico("o")}`;

  // sair e entrar de novo pela tela de login
  await admin.ctx.clearCookies();
  await entrarNaPagina(admin.page, admin.adminEmail);

  await criarObraEEntrar(admin.page, obra, unico("OB").toUpperCase());
  await expect(admin.page, "Esperava chegar na visão geral depois de abrir a obra.").toHaveURL(/\/home/);

  // a lista de obras mostra a obra criada
  await admin.page.goto("/obras");
  await expect(admin.page.getByRole("button", { name: `Entrar na obra ${obra}` }), "Esperava a obra criada na lista de obras.").toBeVisible();

  // menu: abre o grupo Laboratório e vai para as fichas
  await admin.page.getByRole("button", { name: `Entrar na obra ${obra}` }).click();
  await expect(admin.page).toHaveURL(/\/home/);
  await admin.page.getByRole("button", { name: "Laboratório" }).click();
  await admin.page.getByRole("link", { name: "Fichas de ensaio" }).click();
  await expect(admin.page, "Esperava abrir a lista de fichas pelo menu.").toHaveURL(/\/fichas$/);

  // o assistente de nova ficha abre
  await admin.page.goto("/fichas/nova");
  await expect(admin.page.getByText("Nova ficha de ensaio").first(), "Esperava o assistente de nova ficha abrir.").toBeVisible();
});
