/**
 * Passe visual do rebranding PaviCycle.Studio (T-84/T-85/T-86).
 *
 * Mesma mecânica do `passe-visual-mobile.mjs` (playwright-core + Edge/Chrome
 * do sistema, sem download de browser), mas com outra pergunta: não mede
 * overflow — mede se os TOKENS chegaram na tela e se o acento do tenant foi
 * de fato injetado pelo servidor.
 *
 * Existe porque teste de unidade não pega isto: a suíte mocka o client do
 * Supabase, então nada nela prova que `tenant.cor_acento` viaja do banco até
 * uma CSS var no HTML. É o mesmo motivo pelo qual o passe visual pegou o
 * schema drift do T-66.
 *
 * Uso (dev server de pé na :3000):
 *   node scripts/passe-visual-rebrand.mjs [baseUrl]
 * Screenshots em scripts/__screenshots__/ (gitignored).
 */
import { chromium } from "playwright-core";
import { existsSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const BASE = process.argv[2] ?? "http://localhost:3000";
const OUT = join(dirname(fileURLToPath(import.meta.url)), "__screenshots__");
mkdirSync(OUT, { recursive: true });

const CANDIDATOS = [
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
];
const EXE = CANDIDATOS.find(existsSync);

const browser = await chromium.launch(
  EXE ? { executablePath: EXE, headless: true } : { headless: true }
);
const page = await browser.newPage({
  viewport: { width: 1440, height: 900 },
  deviceScaleFactor: 1,
});
page.setDefaultTimeout(120000);
page.setDefaultNavigationTimeout(120000);

/** Lê as vars que interessam, no escopo do shell quando ele existe. */
async function lerTokens() {
  return page.evaluate(() => {
    const shell = document.querySelector("[data-shell]");
    const alvo = shell ?? document.documentElement;
    const cs = getComputedStyle(alvo);
    const raiz = getComputedStyle(document.documentElement);
    const v = (n) => cs.getPropertyValue(n).trim();
    return {
      temShell: Boolean(shell),
      accent300: v("--accent-300"),
      accent500: v("--accent-500"),
      accent700: v("--accent-700"),
      accent300Raiz: raiz.getPropertyValue("--accent-300").trim(),
      parchment: v("--parchment"),
      forestInk: v("--forest-ink"),
      bodyFont: getComputedStyle(document.body).fontFamily,
      // O canvas é pintado no <html>, não no <body> — ler o body devolve
      // rgba(0,0,0,0) e daria um falso negativo.
      canvas: getComputedStyle(document.documentElement).backgroundColor,
      fontes: [...document.fonts]
        .filter((f) => f.status === "loaded")
        .map((f) => `${f.family} ${f.weight}`),
      marcaAntiga: document.querySelectorAll(
        'img[src*="folha"], img[src*="pavicycle-logo"]'
      ).length,
      navAtivaPilula: (() => {
        const ativo = document.querySelector('[data-nav-item][data-active="true"]');
        return ativo ? getComputedStyle(ativo).borderRadius : null;
      })(),
    };
  });
}

async function foto(nome) {
  await page.screenshot({ path: join(OUT, `rebrand-${nome}.png`) });
}

const falhas = [];
function checar(nome, ok, detalhe) {
  console.log(`${ok ? "✓" : "✗"} ${nome}${detalhe ? ` — ${detalhe}` : ""}`);
  if (!ok) falhas.push(nome);
}

try {
  // ---- 1. Login: escala de marketing, halo, marca nova ----
  await page.goto(`${BASE}/login`, { waitUntil: "load" });
  await page.waitForTimeout(800);
  const login = await lerTokens();
  await foto("01-login");

  checar("login: canvas parchment", login.canvas === "rgb(247, 246, 242)", login.canvas);
  checar("login: Inter carregada", login.fontes.some((f) => f.startsWith("Inter")));
  checar("login: sem marca de concessionária", login.marcaAntiga === 0, `${login.marcaAntiga} img`);
  checar(
    "login: acento é o default VDC (fora do shell)",
    login.accent300 === "34 184 181",
    login.accent300
  );

  // ---- 2. Autentica ----
  await page.locator('input[type="email"], input[name="email"]').first().fill("demo@pavicycle.dev");
  const senha = page.locator('input[type="password"]').first();
  await senha.fill("Demo!2026");
  const btn = page.getByRole("button", { name: /entrar/i });
  if ((await btn.count()) === 1) await btn.click();
  else await senha.press("Enter");
  await page.waitForTimeout(3000);

  await page.goto(`${BASE}/home`, { waitUntil: "load" });
  await page.waitForTimeout(1500);
  if (page.url().includes("picker")) {
    await foto("02-picker");
    await page.locator("[data-obra-option]").first().click();
    await page.waitForTimeout(3000);
    await page.waitForLoadState("load");
    await page.waitForTimeout(1500);
  }

  // ---- 3. Shell: acento do tenant injetado no servidor ----
  await page.goto(`${BASE}/home`, { waitUntil: "load" });
  await page.waitForTimeout(1500);
  const home = await lerTokens();
  await foto("03-home");

  checar("shell: raiz [data-shell] presente", home.temShell);
  checar(
    "shell: acento do tenant SOBRESCREVE o default VDC",
    home.accent300 !== home.accent300Raiz,
    `shell=${home.accent300} raiz=${home.accent300Raiz}`
  );
  checar(
    "shell: passo 500 calibrado (≠ semente crua)",
    home.accent500.length > 0 && home.accent500 !== home.accent300,
    `500=${home.accent500}`
  );
  checar("shell: Forest Ink na estrutura", home.forestInk === "0 31 31", home.forestInk);
  checar("shell: sem marca de concessionária", home.marcaAntiga === 0, `${home.marcaAntiga} img`);
  checar(
    // radius `pill` do token Lattice é 29px (DS §Forma), não 9999px — a
    // altura do item (~40px) já faz o raio ler como pílula fechada.
    "shell: nav ativa é PÍLULA (DS §Shell), não retângulo",
    home.navAtivaPilula === "29px",
    home.navAtivaPilula
  );

  // ---- 4. Swatch: a prova viva dos tokens ----
  await page.goto(`${BASE}/dev/swatch`, { waitUntil: "load" });
  await page.waitForTimeout(1500);
  await page.screenshot({ path: join(OUT, "rebrand-04-swatch.png"), fullPage: true });
  console.log("✓ swatch fotografado (fullPage)");

  // ---- 5. /admin: T-88 — faixa buttercream, matriz de permissões, etc ----
  // Requer que o usuário demo seja platform_admin (script SQL local, fora
  // deste passe — ver Handoff T-88).
  await page.goto(`${BASE}/admin`, { waitUntil: "load" });
  await page.waitForTimeout(1200);
  const admin = await page.evaluate(() => ({
    url: location.pathname,
    faixaButtercream: Boolean(
      [...document.querySelectorAll("div")].find((d) =>
        getComputedStyle(d).backgroundColor.includes("255, 243, 194")
      )
    ),
    h1: document.querySelector("h1")?.textContent,
  }));
  await foto("05-admin-index");
  checar("admin: não foi redirecionado para /home", admin.url.startsWith("/admin"), admin.url);
  checar("admin: faixa de contexto buttercream presente", admin.faixaButtercream);

  await page.goto(`${BASE}/admin/clientes`, { waitUntil: "load" });
  await page.waitForTimeout(1000);
  await foto("06-admin-clientes");
  const temTenants = await page.evaluate(
    () => document.querySelectorAll("[data-row-key]").length > 0
  );
  checar("admin/clientes: lista tenants cross-tenant", temTenants);

  const linkTenant = page.locator("[data-row-key]").first();
  if ((await linkTenant.count()) > 0) {
    await linkTenant.click();
    await page.waitForURL(/\/admin\/clientes\/.+/, { timeout: 15000 });
    await page.waitForTimeout(1200);
    await foto("07-admin-cliente-detalhe");
    const validador = await page.evaluate(() =>
      document.body.textContent?.includes("TenantAccentValidator")
    );
    checar("admin/clientes/[id]: TenantAccentValidator renderizado", Boolean(validador));
  }

  await page.goto(`${BASE}/admin/usuarios`, { waitUntil: "load" });
  await page.waitForTimeout(1000);
  await foto("08-admin-usuarios");

  await page.goto(`${BASE}/admin/auditoria`, { waitUntil: "load" });
  await page.waitForTimeout(1000);
  await foto("09-admin-auditoria");

  await page.goto(`${BASE}/admin/permissoes`, { waitUntil: "load" });
  await page.waitForTimeout(1000);
  await foto("10-admin-permissoes");
  const temMatriz = await page.evaluate(() =>
    document.body.textContent?.includes("Validar ficha")
  );
  checar("admin/permissoes: matriz renderizada", Boolean(temMatriz));

  console.log(
    falhas.length === 0
      ? "\nPASSE VISUAL OK"
      : `\nPASSE VISUAL COM ${falhas.length} FALHA(S): ${falhas.join(", ")}`
  );
} finally {
  await browser.close();
}
