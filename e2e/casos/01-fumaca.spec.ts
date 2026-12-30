import { expect, test } from "@playwright/test";
import { unico } from "../lib/ambiente";
import { comoAna, criarClienteComAdmin, criarObraEEntrar, entrarNaObra } from "../lib/usuarios";
import { clicarAte, entrarNaPagina, paginaInterativa } from "../lib/sessao";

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
  await entrarNaObra(admin.page, obra);
  await paginaInterativa(admin.page);
  await clicarAte(
    () => admin.page.getByRole("button", { name: "Laboratório" }).click(),
    () => expect(admin.page.getByRole("link", { name: "Fichas de ensaio" }), "Esperava o grupo Laboratório abrir no menu.").toBeVisible({ timeout: 12_000 }),
  );
  await clicarAte(
    () => admin.page.getByRole("link", { name: "Fichas de ensaio" }).click(),
    () => expect(admin.page, "Esperava abrir a lista de fichas pelo menu.").toHaveURL(/\/fichas$/, { timeout: 30_000 }),
    100_000,
  );

  // o assistente de nova ficha abre
  await admin.page.goto("/fichas/nova");
  await expect(admin.page.getByText("Nova ficha de ensaio").first(), "Esperava o assistente de nova ficha abrir.").toBeVisible();
});
