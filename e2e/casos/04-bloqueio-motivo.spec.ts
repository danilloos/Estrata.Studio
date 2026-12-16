import { expect, test } from "@playwright/test";
import { textoDaAuditoria } from "../lib/auditoria";
import { abrirUsuario, comoAna, convidarEAtivar, criarClienteComAdmin } from "../lib/usuarios";

test("Bloquear exige motivo: botão desativado com vazio e com espaços, limite de 500, e a auditoria mostra a justificativa", async ({ browser }) => {
  const ana = await comoAna(browser);
  const admin = await criarClienteComAdmin(browser, ana.page, "blq");
  const alvo = await convidarEAtivar(browser, admin.page, { rotulo: "alvo" });
  await abrirUsuario(admin.page, alvo.email);

  await admin.page.getByRole("button", { name: "Bloquear acesso" }).click();
  const dialogo = admin.page.getByRole("dialog");
  const confirmar = dialogo.getByRole("button", { name: "Bloquear acesso" });
  const caixa = dialogo.locator("textarea");

  await expect(confirmar, "Esperava o botão de bloquear desativado com o motivo vazio.").toBeDisabled();
  await caixa.fill("    ");
  await expect(confirmar, "Esperava o botão de bloquear desativado com o motivo só de espaços.").toBeDisabled();
  await caixa.fill("abc");
  await expect(confirmar, "Esperava o botão de bloquear ativo com um motivo escrito.").toBeEnabled();

  await caixa.fill("x".repeat(600));
  expect((await caixa.inputValue()).length, "Esperava o limite de 500 caracteres no motivo.").toBe(500);
  await expect(dialogo.getByText("500/500"), "Esperava o contador 500/500.").toBeVisible();

  const motivo = "Motivo do bloqueio do roteiro de tela";
  await caixa.fill(motivo);
  await confirmar.click();
  await expect(admin.page.getByRole("button", { name: "Liberar acesso" }), "Esperava a ficha mostrar \"Liberar acesso\" depois de bloquear.").toBeVisible();

  const texto = await textoDaAuditoria(admin.page);
  expect(texto, "Esperava a justificativa do bloqueio na auditoria.").toContain(`Justificativa: ${motivo}`);
  expect(texto).toContain(`Acesso do usuário bloqueado para ${alvo.nome}`);
});

test("Liberar o acesso aceita motivo opcional e a auditoria mostra a justificativa", async ({ browser }) => {
  const ana = await comoAna(browser);
  const admin = await criarClienteComAdmin(browser, ana.page, "lib");
  const alvo = await convidarEAtivar(browser, admin.page, { rotulo: "alvo" });
  await abrirUsuario(admin.page, alvo.email);

  await admin.page.getByRole("button", { name: "Bloquear acesso" }).click();
  await admin.page.getByRole("dialog").locator("textarea").fill("Bloqueio para liberar depois");
  await admin.page.getByRole("dialog").getByRole("button", { name: "Bloquear acesso" }).click();
  await expect(admin.page.getByRole("button", { name: "Liberar acesso" })).toBeVisible();

  await admin.page.getByRole("button", { name: "Liberar acesso" }).click();
  const dialogo = admin.page.getByRole("dialog");
  await expect(dialogo.getByRole("button", { name: "Liberar acesso" }), "Esperava liberar sem motivo permitido (campo opcional).").toBeEnabled();
  const motivo = "Liberado depois da revisao do roteiro";
  await dialogo.locator("textarea").fill(motivo);
  await dialogo.getByRole("button", { name: "Liberar acesso" }).click();
  await expect(admin.page.getByRole("button", { name: "Bloquear acesso" }), "Esperava a ficha voltar a \"Bloquear acesso\" depois de liberar.").toBeVisible();

  const texto = await textoDaAuditoria(admin.page);
  expect(texto, "Esperava a justificativa da liberação na auditoria.").toContain(`Justificativa: ${motivo}`);
});
