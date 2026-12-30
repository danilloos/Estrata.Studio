import { expect, test } from "@playwright/test";
import { existsSync, writeFileSync } from "node:fs";
import { unico } from "../lib/ambiente";
import { comoAna, criarClienteComAdmin, entrarNaObra } from "../lib/usuarios";

// DECISÃO-230 B: tela aberta quando sai uma versão nova. NÃO roda no roteiro normal: precisa que alguém troque o servidor
// no meio do caso (duas construções com números de build diferentes). Duas fases, combinadas por arquivos em `.estado/`:
//   1. o caso abre a tela e grava `.estado/versao.pronto`;
//   2. quem roda troca o contêiner do aplicativo por outra construção e grava `.estado/versao.trocou`;
//   3. o caso usa a tela antiga (troca de obra pelo seletor, que chama uma Server Action) e conta o que a pessoa vê.
// Ligar com E2E_VERSAO_NOVA=1. Medições em .claude/coord/out/TOQUE.e-versao.md.

const ATIVO = process.env.E2E_VERSAO_NOVA === "1";
const PRONTO = ".estado/versao.pronto";
const TROCOU = ".estado/versao.trocou";

test.skip(!ATIVO, "Caso manual de duas fases (E2E_VERSAO_NOVA=1); ver o comentário do arquivo.");

test("Tela antiga chamando o servidor novo: o que a pessoa vê", async ({ browser }) => {
  test.setTimeout(900_000);
  const ana = await comoAna(browser);
  const admin = await criarClienteComAdmin(browser, ana.page, "ver");
  await ana.ctx.close();
  const [obraA, obraB] = [`Obra ${unico("a")}`, `Obra ${unico("b")}`];
  for (const [nome, cod] of [[obraA, unico("A")], [obraB, unico("B")]] as const) {
    await admin.page.goto("/admin/obras");
    await admin.page.getByRole("button", { name: "+ Nova obra" }).click();
    const painel = admin.page.getByRole("dialog");
    await painel.getByLabel("Nome", { exact: true }).fill(nome);
    await painel.getByLabel("Código", { exact: true }).fill(cod.toUpperCase().slice(0, 10));
    await painel.getByRole("button", { name: "Criar obra" }).click();
    await expect(admin.page.getByRole("cell", { name: nome })).toBeVisible();
  }
  await entrarNaObra(admin.page, obraA);
  const page = admin.page;
  await page.goto("/home");
  await expect(page.locator("[data-context-switcher-button]")).toBeVisible();
  await page.waitForLoadState("networkidle", { timeout: 20_000 }).catch(() => undefined); // tela interativa (build antigo não tem data-pronto)

  const consolas: string[] = [];
  page.on("console", (m) => { if (m.type() === "error" || m.type() === "warning") consolas.push(`${m.type()}: ${m.text().slice(0, 200)}`); });
  page.on("pageerror", (e) => consolas.push(`pageerror: ${e.message.slice(0, 200)}`));
  const acoes: string[] = [];
  page.on("response", (r) => {
    if (r.request().method() === "POST" && r.request().headers()["next-action"]) {
      acoes.push(`${r.status()} not-found=${r.headers()["x-nextjs-action-not-found"] ?? "-"}`);
    }
  });

  writeFileSync(PRONTO, "1");
  await expect.poll(() => existsSync(TROCOU), { timeout: 600_000, intervals: [1000] }).toBe(true);

  await page.locator("[data-context-switcher-button]").click();
  await page.getByRole("menuitem", { name: new RegExp(obraB) }).click();
  await page.waitForTimeout(6_000);

  const faixa = await page.getByRole("status").filter({ hasText: /versão nova/i }).count();
  const alertas = await page.getByRole("alert").allTextContents();
  const obraNoTopo = (await page.locator("[data-switcher-obra]").first().textContent()) ?? "";
  console.log("MEDIDA versao", JSON.stringify({
    acoes, faixaVersaoNova: faixa, alertas, obraNoTopoTrocou: obraNoTopo.includes(obraB), url: page.url(), consolas: consolas.slice(0, 6),
  }));
  await page.screenshot({ path: "resultado/versao-depois-da-troca.png" });

  if (faixa > 0) {
    await page.getByRole("button", { name: "Recarregar" }).click();
    await page.waitForLoadState("load");
    const v = await (await page.request.get("/api/versao")).json();
    await page.locator("[data-context-switcher-button]").click();
    await page.getByRole("menuitem", { name: new RegExp(obraB) }).click();
    await expect(page.locator("[data-switcher-obra]").first(), "Depois de Recarregar, a troca de obra devia funcionar.").toContainText(obraB, { timeout: 60_000 });
    console.log("MEDIDA recarregou", JSON.stringify({ versaoDoServidor: v.versao, faixaSumiu: (await page.getByRole("status").filter({ hasText: /versão nova/i }).count()) === 0 }));
  }
});
