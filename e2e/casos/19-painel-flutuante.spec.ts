import { expect, test } from "@playwright/test";
import { semearCampo } from "../lib/semente";
import { clicarAte, irPara, paginaInterativa } from "../lib/sessao";

// Só o navegador mede isto: o canto do painel é puxado pelo CSS (`resize`), e o teste de unidade não tem layout.
test("Dashboard geral: a página não rola além do rodapé", async ({ browser }) => {
  const campo = await semearCampo(browser, { cargas: 0, previas: 0 });
  const page = campo.admin.page;
  await page.setViewportSize({ width: 1280, height: 800 });
  await irPara(page, "/painel");
  await paginaInterativa(page);
  await expect(page.getByRole("heading", { name: "Por concessão" })).toBeAttached();
  expect(await page.evaluate(() => document.documentElement.scrollHeight - innerHeight)).toBeLessThanOrEqual(0);
});

test("Painel flutuante: abrir não vira preferência, e o canto puxado acompanha o ponteiro", async ({ browser }) => {
  const campo = await semearCampo(browser, { cargas: 0, previas: 0 });
  const page = campo.admin.page;
  await page.setViewportSize({ width: 1280, height: 800 });
  await irPara(page, "/fichas?categoria=concreto");
  await paginaInterativa(page);

  const painel = page.locator("[data-form-panel-body]");
  const abrir = () =>
    clicarAte(
      () => page.getByRole("button", { name: "+ Nova moldagem" }).click(),
      () => expect(painel).toBeVisible({ timeout: 12_000 }),
    );

  await abrir();
  await page.waitForTimeout(700); // passa da espera de gravação da preferência
  await page.keyboard.press("Escape");
  await expect(painel).toBeHidden();
  await abrir();
  await expect(painel, "Abrir o painel gravou um tamanho que ninguém escolheu.").toHaveAttribute("data-ajustado", "false");

  await page.waitForTimeout(400); // fim da animação de entrada
  const antes = (await painel.boundingBox())!;
  const canto = { x: antes.x + antes.width - 4, y: antes.y + antes.height - 4 };
  await page.mouse.move(canto.x, canto.y);
  await page.mouse.down();
  await page.mouse.move(canto.x - 40, canto.y - 30, { steps: 4 });
  await page.mouse.move(canto.x - 80, canto.y - 60, { steps: 4 });
  await page.mouse.up();
  await expect(painel).toHaveAttribute("data-ajustado", "true");
  const depois = (await painel.boundingBox())!;
  expect(Math.abs(depois.x - antes.x), "O canto oposto saiu do lugar.").toBeLessThanOrEqual(3);
  expect(Math.abs(depois.x + depois.width - (antes.x + antes.width - 80)), "O canto não seguiu o ponteiro.").toBeLessThanOrEqual(3);
  expect(Math.abs(depois.y + depois.height - (antes.y + antes.height - 60))).toBeLessThanOrEqual(3);
});
