import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { unico } from "../lib/ambiente";
import { linkDoConvite } from "../lib/correio";
import { consultarBanco, entrarNoCelular, fotoPequena, semearCampo } from "../lib/semente";
import { comoAna, convidar, criarClienteComAdmin, entrarNaObra } from "../lib/usuarios";

// DECISÃO-230 A: o toque que o apontador e o administrador dão logo depois de a tela abrir tem de valer. Aqui a máquina é
// lenta de propósito (CPU e rede limitadas, como em `10-clique-pronto.spec.ts`) e o toque vem UMA vez, assim que o controle
// aparece, sem repetir. Cada caso diz o que a pessoa vê se o toque se perder. Casos 4 e 5: dois toques rápidos gravam uma vez.

const CPU = Number(process.env.CLIQUE_CPU ?? 6);
const LATENCIA_MS = Number(process.env.CLIQUE_LATENCIA ?? 120);
const BANDA_KBPS = Number(process.env.CLIQUE_BANDA ?? 1600);

/** Máquina lenta: CPU e rede limitadas, cache de rede desligado (primeira visita depois de uma implantação). */
async function limitar(page: Page): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: CPU });
  await cdp.send("Network.enable");
  await cdp.send("Network.setCacheDisabled", { cacheDisabled: true });
  await cdp.send("Network.emulateNetworkConditions", {
    offline: false,
    latency: LATENCIA_MS,
    downloadThroughput: (BANDA_KBPS * 1024) / 8,
    uploadThroughput: (BANDA_KBPS * 1024) / 8,
  });
}

async function semLimite(page: Page): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
  await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
}

type Admin = Awaited<ReturnType<typeof criarClienteComAdmin>>;
async function clienteNovo(browser: Browser, rotulo: string): Promise<Admin> {
  const ana = await comoAna(browser);
  const admin = await criarClienteComAdmin(browser, ana.page, rotulo);
  await ana.ctx.close();
  return admin;
}

test("Ativar conta: o toque único no botão logo que ele aparece ativa a conta (máquina lenta)", async ({ browser }) => {
  test.setTimeout(300_000);
  const admin = await clienteNovo(browser, "atv");
  const email = `novo.${unico("n")}@exemplo.com.br`.toLowerCase();
  await convidar(admin.page, `Pessoa ${unico("p")}`, email);
  const link = await linkDoConvite(email);

  const ctx: BrowserContext = await browser.newContext({ ignoreHTTPSErrors: true, locale: "pt-BR" });
  const page = await ctx.newPage();
  await limitar(page);
  await page.goto(link, { waitUntil: "domcontentloaded" });
  await page.locator("#nova-senha").fill("Senha-E2E-12345", { timeout: 120_000 });
  await page.locator("#nova-senha-confirmacao").fill("Senha-E2E-12345");
  await page.locator("input[type=checkbox]").nth(0).check();
  await page.locator("input[type=checkbox]").nth(1).check();
  await page.getByRole("button", { name: "Ativar conta" }).click({ timeout: 120_000 }); // UM toque, sem repetir
  await expect(page, "O toque em 'Ativar conta' se perdeu: a pessoa continuou na tela do convite.").not.toHaveURL(/\/convite/, { timeout: 90_000 });
  await ctx.close();
});

test("Troca de obra no topo: o toque único no seletor e na obra troca a obra (máquina lenta)", async ({ browser }) => {
  test.setTimeout(300_000);
  const admin = await clienteNovo(browser, "trc");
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

  const page = await admin.ctx.newPage();
  await limitar(page);
  await page.goto("/home", { waitUntil: "domcontentloaded" });
  await page.locator("[data-context-switcher-button]").click({ timeout: 120_000 }); // UM toque
  const item = page.getByRole("menuitem", { name: new RegExp(obraB) });
  await expect(item, "O toque no seletor de obra se perdeu: o menu não abriu.").toBeVisible({ timeout: 30_000 });
  await item.click();
  await expect(page.locator("[data-switcher-obra]").first(), "A obra não trocou depois do toque.").toContainText(obraB, { timeout: 90_000 });
  await page.close();
});

test("Fechar aplicação (campo): o toque único logo que o botão aparece abre o fechamento (máquina lenta)", async ({ browser }) => {
  test.setTimeout(420_000);
  const campo = await semearCampo(browser, { cargas: 1, previas: 1 });
  const cel = await entrarNoCelular(browser, campo.apontador, campo, "/descarga");
  await limitar(cel.page);
  await cel.page.goto("/descarga", { waitUntil: "domcontentloaded" });
  await cel.page.getByRole("button", { name: "Fechar aplicação" }).click({ timeout: 120_000 }); // UM toque
  await expect(
    cel.page.getByRole("button", { name: "Confirmar fechamento" }),
    "O toque em 'Fechar aplicação' se perdeu: o painel de fechamento não abriu.",
  ).toBeVisible({ timeout: 30_000 });
});

test("Dois toques rápidos em 'Confirmar fechamento' fecham a aplicação uma vez", async ({ browser }) => {
  test.setTimeout(300_000);
  const campo = await semearCampo(browser, { cargas: 1, previas: 1 });
  const cel = await entrarNoCelular(browser, campo.apontador, campo, "/descarga");
  await semLimite(cel.page);
  await cel.page.getByRole("button", { name: "Fechar aplicação" }).click();
  await cel.page.getByLabel(/^Área/).fill("350");
  const respostas: string[] = [];
  cel.page.on("response", (r) => { if (r.request().method() === "POST" && r.request().headers()["next-action"]) respostas.push(String(r.status())); });
  await cel.page.getByRole("button", { name: "Confirmar fechamento" }).dblclick();
  await expect(cel.page.getByRole("button", { name: "Confirmar fechamento" }), "Esperava o fechamento concluído e o painel fechado.").toHaveCount(0, { timeout: 30_000 });
  // (o anunciador de rota do Next também é role=alert, mas vazio: só conta alerta com texto)
  await expect(cel.page.getByRole("alert").filter({ hasText: /\S/ }), "O segundo toque não devia gerar erro ('já está fechada').").toHaveCount(0);
  expect(respostas.length, "Dois toques rápidos mandaram mais de um fechamento ao servidor.").toBe(1);
  const [n] = await consultarBanco(`select count(*) from aplicacao_cbuq where id = '${campo.ids.aplicacao}' and fechada_em is not null`);
  expect(Number(n)).toBe(1);
});

test("Dois toques rápidos em 'Registrar descarga' gravam uma descarga só", async ({ browser }) => {
  test.setTimeout(300_000);
  const campo = await semearCampo(browser, { cargas: 2, previas: 1 });
  const cel = await entrarNoCelular(browser, campo.apontador, campo, "/descarga");
  await semLimite(cel.page);
  await cel.page.locator("#descarga-codigo").fill(campo.ids.codigo_2);
  await cel.page.getByRole("button", { name: "Conferir carga" }).click();
  await expect(cel.page.getByRole("region", { name: "Carga conferida" })).toBeVisible();
  await cel.page.getByRole("button", { name: /^Somar à aplicação aberta/ }).click();
  await cel.page.locator("#descarga-temp").fill("160");
  await cel.page.locator("#descarga-termometro").selectOption({ index: 1 });
  await cel.page.getByTestId("descarga-foto-termometro").setInputFiles(await fotoPequena(cel.page, "termometro.jpg"));
  await cel.page.getByTestId("camera-caminhao-sistema").setInputFiles(await fotoPequena(cel.page, "descarga.jpg"));
  await expect(cel.page.getByTestId("descarga-gps")).toContainText("Localização: ±");
  await cel.page.getByRole("button", { name: "Registrar descarga" }).dblclick();
  await expect(cel.page.getByTestId("descarga-resultado"), "Esperava a descarga registrada.").toContainText("Descarga registrada");
  const linhas = await consultarBanco(`select status from descarga_carga d where d.obra_id = '${campo.ids.obra}'`);
  expect(linhas.length, "Dois toques rápidos gravaram mais de uma descarga (a obra tem a prévia e a nova: 2 no total).").toBe(2);
});
