import { expect, test } from "@playwright/test";
import { contar, textoDaAuditoria } from "../lib/auditoria";
import { abrirUsuario, comoAna, convidarEAtivar, criarClienteComAdmin } from "../lib/usuarios";

test("Incluir, mudar o papel e retirar um vínculo gera um evento cada, com o autor", async ({ browser }) => {
  const ana = await comoAna(browser);
  const admin = await criarClienteComAdmin(browser, ana.page, "vin");
  const alvo = await convidarEAtivar(browser, admin.page, { rotulo: "vera", papel: "Visualizador" });

  // O convite já gerou um evento "incluiu"; conta-se só o que acontece daqui para a frente.
  const incluiuAntes = contar(await textoDaAuditoria(admin.page), `${admin.adminNome} incluiu ${alvo.nome}`);
  await abrirUsuario(admin.page, alvo.email);
  const linha = admin.page.locator("[data-vinculo]");
  await expect(linha, "Esperava a pessoa convidada já vinculada ao projeto do cliente.").toHaveCount(1);
  const nomeProjeto = (await linha.locator("span").first().innerText()).trim();

  // retirar
  await linha.getByRole("button", { name: "Remover" }).click();
  await expect(admin.page.locator("[data-vinculo]"), "Esperava o vínculo sumir depois de Remover.").toHaveCount(0);

  // incluir como Gestor
  await admin.page.locator("label").filter({ hasText: /^Projeto/ }).locator("select").selectOption({ label: nomeProjeto });
  await admin.page.locator("label").filter({ hasText: /^Papel/ }).locator("select").selectOption({ label: "Gestor" });
  await admin.page.getByRole("button", { name: "Adicionar" }).click();
  await expect(admin.page.locator("[data-vinculo]"), "Esperava o vínculo voltar depois de Adicionar.").toHaveCount(1);

  // mudar o papel
  await admin.page.getByLabel(`Papel em ${nomeProjeto}`).selectOption({ label: "Operador" });
  await admin.page.getByRole("button", { name: `Salvar papel em ${nomeProjeto}` }).click();
  await expect(admin.page.getByRole("button", { name: `Salvar papel em ${nomeProjeto}` })).toHaveCount(0);

  const texto = await textoDaAuditoria(admin.page);
  const autor = admin.adminNome;
  expect(contar(texto, `${autor} retirou ${alvo.nome}`), `Esperava 1 evento "retirou", e o texto da auditoria foi:\n${texto.slice(0, 1500)}`).toBe(1);
  expect(contar(texto, `${autor} incluiu ${alvo.nome}`) - incluiuAntes, "Esperava 1 evento \"incluiu\" novo, com o autor.").toBe(1);
  expect(contar(texto, `${autor} mudou o papel de ${alvo.nome}`), "Esperava 1 evento \"mudou o papel\" com o autor.").toBe(1);
});
