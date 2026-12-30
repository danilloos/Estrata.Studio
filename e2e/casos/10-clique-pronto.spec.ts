import { expect, test, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { unico } from "../lib/ambiente";
import { comoAna, criarClienteComAdmin } from "../lib/usuarios";

// "O primeiro clique se perde": a página chega pronta do servidor e aparece antes de a parte interativa carregar.
// Aqui a máquina é lenta de propósito (CPU e rede limitadas) e o clique vem assim que o controle aparece.
// Cada caso diz o que a pessoa vê se o clique se perder.

const CPU = Number(process.env.CLIQUE_CPU ?? 6);
const LATENCIA_MS = Number(process.env.CLIQUE_LATENCIA ?? 120);
const BANDA_KBPS = Number(process.env.CLIQUE_BANDA ?? 1600);

type Cenario = { ctx: BrowserContext; obra: string };
let cenarioPronto: Promise<Cenario> | null = null;

/** Um cliente com administrador e uma obra criada (sem entrar nela). Montado uma vez por processo. */
function cenario(browser: import("@playwright/test").Browser): Promise<Cenario> {
  cenarioPronto ??= (async () => {
    const ana = await comoAna(browser);
    const admin = await criarClienteComAdmin(browser, ana.page, "clq");
    const obra = `Obra ${unico("o")}`;
    await admin.page.goto("/admin/obras");
    await admin.page.getByRole("button", { name: "+ Nova obra" }).click();
    const painel = admin.page.getByRole("dialog");
    await painel.getByLabel("Nome", { exact: true }).fill(obra);
    await painel.getByLabel("Código", { exact: true }).fill(unico("OB").toUpperCase());
    await painel.getByRole("button", { name: "Criar obra" }).click();
    await expect(admin.page.getByRole("cell", { name: obra }), `Esperava a obra ${obra} na lista depois de criar.`).toBeVisible();
    await ana.ctx.close();
    return { ctx: admin.ctx, obra };
  })();
  return cenarioPronto;
}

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

/** Marca, dentro da página, quando o controle apareceu e quando o React o ligou (props do React no elemento). */
const MEDIDOR = `
  (() => {
    const w = window;
    w.__medida = { viu: null, ligou: null, clicou: null, atendeu: null };
    const achar = () => document.querySelector(w.__alvo || "x-nada");
    const ligado = (el) => Object.keys(el).some((k) => k.startsWith("__reactProps$") && el[k] && (el[k].onClick || el[k].onSubmit));
    const olhar = () => {
      const el = achar();
      if (el && w.__medida.viu === null) w.__medida.viu = performance.now();
      if (el && w.__medida.ligou === null && ligado(el)) w.__medida.ligou = performance.now();
      if (w.__medida.ligou === null) requestAnimationFrame(olhar);
    };
    document.addEventListener("click", () => { if (w.__medida.clicou === null) w.__medida.clicou = performance.now(); }, true);
    requestAnimationFrame(olhar);
  })();
`;

type Medida = { viu: number | null; ligou: number | null; clicou: number | null };

async function medir(
  ctx: BrowserContext,
  caminho: string,
  seletor: string,
  controle: (p: Page) => Locator,
  efeito: (p: Page) => Promise<boolean>,
): Promise<{ perdeu: boolean; viuAteClicar: number; ligouAposVer: number; atendeuAposClicar: number | null; navegacoes: number; comServiceWorker: boolean }> {
  const page = await ctx.newPage();
  let navegacoes = 0;
  page.on("framenavigated", (f) => { if (f === page.mainFrame()) navegacoes += 1; });
  try {
    await limitar(page);
    await page.addInitScript(`window.__alvo = ${JSON.stringify(seletor)};`);
    await page.addInitScript(MEDIDOR);
    await page.goto(caminho, { waitUntil: "domcontentloaded" });
    const alvo = controle(page);
    await alvo.waitFor({ state: "visible", timeout: 60_000 });
    await alvo.click({ timeout: 60_000 });
    const t0 = Date.now();
    // O efeito do primeiro clique tem 20 s para aparecer (a página está lenta de propósito).
    let atendeu: number | null = null;
    while (Date.now() - t0 < 20_000) {
      if (await efeito(page)) { atendeu = Date.now() - t0; break; }
      await page.waitForTimeout(100);
    }
    const m = (await page.evaluate("window.__medida").catch(() => null)) as Medida | null;
    return {
      perdeu: atendeu === null,
      viuAteClicar: m && m.viu !== null && m.clicou !== null ? Math.round(m.clicou - m.viu) : -1,
      ligouAposVer: m && m.viu !== null && m.ligou !== null ? Math.round(m.ligou - m.viu) : -1,
      atendeuAposClicar: atendeu,
      navegacoes,
      comServiceWorker: Boolean(await page.evaluate("Boolean(navigator.serviceWorker && navigator.serviceWorker.controller)").catch(() => false)),
    };
  } finally {
    await page.close();
  }
}

test.describe("Clique logo depois de a página abrir (máquina lenta)", () => {
  test("Cartão de obra: o primeiro clique em Entrar leva para a visão geral", async ({ browser }) => {
    test.setTimeout(240_000);
    const { ctx, obra } = await cenario(browser);
    const r = await medir(
      ctx,
      "/obras",
      `button[aria-label="Entrar na obra ${obra}"], a[aria-label="Entrar na obra ${obra}"]`,
      (p) => p.locator(`[aria-label="Entrar na obra ${obra}"]`).first(),
      async (p) => /\/home/.test(p.url()),
    );
    console.log("MEDIDA cartao", JSON.stringify(r));
    expect(r.perdeu, `O primeiro clique em "Entrar na obra" foi perdido: nada aconteceu em 20 s (CPU ${CPU}x, latência ${LATENCIA_MS} ms).`).toBe(false);
  });

  test("Menu lateral: o primeiro clique no grupo muda aberto/fechado", async ({ browser }) => {
    test.setTimeout(240_000);
    const { ctx, obra } = await cenario(browser);
    const p0 = await ctx.newPage();
    await p0.goto("/obras");
    await p0.locator(`[aria-label="Entrar na obra ${obra}"]`).first().click();
    await expect(p0, "Esperava entrar na obra para abrir o menu.").toHaveURL(/\/home/);
    await p0.close();
    const grupo = "[data-nav-group-toggle]:not([data-open='true'])";
    const r = await medir(
      ctx,
      "/home",
      grupo,
      (p) => p.locator(grupo).first(),
      // O grupo clicado deixa de estar na lista dos fechados: abriu.
      async (p) => (await p.locator("[data-nav-group-toggle][data-open='true']").count()) > 1,
    );
    console.log("MEDIDA menu", JSON.stringify(r));
    expect(r.perdeu, `O primeiro clique no grupo do menu foi perdido: nada aconteceu em 20 s (CPU ${CPU}x, latência ${LATENCIA_MS} ms).`).toBe(false);
  });
});
