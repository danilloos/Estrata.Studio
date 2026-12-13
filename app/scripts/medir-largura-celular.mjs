// Mede, em viewport de celular, se alguma tela é mais larga que a janela (rolagem horizontal da página).
// Sai com código 1 se qualquer tela passar da largura. Somente leitura: abre telas, não grava registro.
// Uso (dentro do contêiner do Playwright, com o app no ar): ver docs/desenvolvimento.md, seção "Largura no celular".
// Entrada por ambiente:
//   BASE            endereço do app (padrão http://localhost:3100)
//   TELAS_EMAIL     e-mail do login de ensaio
//   SENHA_ARQUIVO   arquivo com a senha (padrão /segredo/senha.txt; a senha final é "E" + conteúdo + "!a")
//   TELAS_OBRA      id da obra do cookie pavicycle_obra_id
//   LARGURAS        larguras em px, separadas por vírgula (padrão 390,360). Largura >= 768 só captura, não reprova.
//   ALTURA_REF      altura da janela de celular (padrão 844)
//   SAIDA           pasta para PNGs de página inteira (opcional)
//   SO              regex: mede só as telas cuja rota casa
//   ROTAS_JSON      rotas.json do inventário de telas: inclui as rotas estáticas dele além das 8 do núcleo
//   JSON_SAIDA      arquivo para gravar o resultado em JSON (opcional)
import { chromium } from "playwright";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";

const BASE = process.env.BASE || "http://localhost:3100";
const EMAIL = process.env.TELAS_EMAIL || "ensaio.fase2@example.com";
const OBRA = process.env.TELAS_OBRA || "cccc3333-0000-0000-0000-00000000000d";
const FICHA_CONHECIDA = process.env.TELAS_FICHA || "00251a46-40ff-4888-b93c-552ef340414e";
const LARGURAS = (process.env.LARGURAS || "390,360").split(",").map((n) => Number(n.trim())).filter(Boolean);
const ALTURA = Number(process.env.ALTURA_REF || 844);
const SAIDA = process.env.SAIDA || "";
const SO = process.env.SO ? new RegExp(process.env.SO) : null;
const FOLGA = 1; // px de tolerância de arredondamento
const senha = "E" + readFileSync(process.env.SENHA_ARQUIVO || "/segredo/senha.txt", "utf8").trim() + "!a";
const dorme = (ms) => new Promise((r) => setTimeout(r, ms));
const slug = (s) => s.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").toLowerCase() || "raiz";

// Telas que já estouraram a largura (TELAS.md de 2026-12-12). `lista` é onde achar um id real.
const NUCLEO = [
  { rota: "/campo" },
  { rota: "/fichas/nova" },
  { rota: "/admin/plano-controle" },
  { rota: "/admin/sondagens/cota-malha" },
  { rota: "/fichas/[id]", lista: "/fichas", base: "/fichas", fixos: [FICHA_CONHECIDA, "73b19dca-9ce1-4a4c-9abd-b304513113b8"] },
  // /fichas/[id]/grade redireciona (308) para /fichas/[id]: é a mesma tela, medida acima.
  { rota: "/sondagens/[id]", lista: "/sondagens", base: "/sondagens", fixos: ["efa53ffa-6808-4c2c-bc6d-13b82bb8f98c"] },
  { rota: "/admin/obras/[id]", lista: "/admin/obras", base: "/admin/obras", fixos: [] },
];

function telasAlvo() {
  const telas = [...NUCLEO];
  if (process.env.ROTAS_JSON) {
    const inv = JSON.parse(readFileSync(process.env.ROTAS_JSON, "utf8"));
    const jaTem = new Set(telas.map((t) => t.rota));
    for (const r of inv.rotas) if (!r.dinamica && !jaTem.has(r.padrao)) telas.push({ rota: r.padrao });
  }
  return telas.filter((t) => !SO || SO.test(t.rota));
}

async function entrar(ctx) {
  const page = await ctx.newPage();
  await page.goto(BASE + "/login", { waitUntil: "networkidle" });
  await page.fill("#login-email", EMAIL);
  await page.fill("#login-password", senha);
  await Promise.all([
    page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 30000 }).catch(() => null),
    page.click('button[type="submit"]'),
  ]);
  await page.waitForLoadState("networkidle").catch(() => null);
  await ctx.addCookies([{ name: "pavicycle_obra_id", value: OBRA, url: BASE }]);
  for (let i = 0; i < 4; i++) {
    await page.goto(BASE + "/home", { waitUntil: "domcontentloaded" });
    await page.waitForLoadState("networkidle", { timeout: 9000 }).catch(() => null);
    if (!new URL(page.url()).pathname.startsWith("/aceite")) break;
    for (const c of await page.locator('input[type="checkbox"]').all()) await c.check().catch(() => null);
    await page.locator('button:has-text("Continuar"), button[type="submit"]').first().click().catch(() => null);
    await dorme(2500);
  }
  return page;
}

async function acharIds(page, t) {
  await page.goto(BASE + t.lista, { waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle", { timeout: 9000 }).catch(() => null);
  await dorme(1200);
  const re = new RegExp("^" + t.base + "/([0-9a-f-]{36})(?:[/?#]|$)");
  const hrefs = await page.$$eval("a[href]", (as) => as.map((a) => a.getAttribute("href") || ""));
  const h = hrefs.map((x) => x.match(re)).find(Boolean);
  return [...new Set([h && h[1], ...(t.fixos || [])].filter(Boolean))];
}

// Roda dentro da página: largura do documento e elementos que passam da janela sem estar recortados por um ancestral.
function medirNaPagina() {
  const vw = document.documentElement.clientWidth;
  const sw = document.documentElement.scrollWidth;
  const recortado = (el) => {
    for (let p = el.parentElement; p && p !== document.documentElement; p = p.parentElement) {
      const o = getComputedStyle(p).overflowX;
      if (o === "auto" || o === "scroll" || o === "hidden" || o === "clip") {
        const r = p.getBoundingClientRect();
        if (r.right <= vw + 1) return true;
      }
    }
    return false;
  };
  const cam = (el) => {
    const partes = [];
    for (let e = el, n = 0; e && e !== document.body && n < 4; e = e.parentElement, n++) {
      const c = (typeof e.className === "string" ? e.className : "").trim().split(/\s+/).slice(0, 4).join(".");
      partes.unshift(e.tagName.toLowerCase() + (c ? "." + c : ""));
    }
    return partes.join(" > ");
  };
  const culpados = [];
  for (const el of document.body.querySelectorAll("*")) {
    const cs = getComputedStyle(el);
    if (cs.display === "none" || cs.position === "fixed") continue;
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.right <= vw + 1) continue;
    if (recortado(el)) continue;
    culpados.push({
      tag: el.tagName.toLowerCase(),
      classe: (typeof el.className === "string" ? el.className : "").slice(0, 120),
      texto: (el.innerText || "").trim().replace(/\s+/g, " ").slice(0, 50),
      largura: Math.round(r.width),
      direita: Math.round(r.right),
      caminho: cam(el),
    });
  }
  culpados.sort((a, b) => b.direita - a.direita);
  return { vw, sw, culpados: culpados.slice(0, 12) };
}

const browser = await chromium.launch();
const login = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const pagLogin = await entrar(login);
const estado = await login.storageState();

const resultados = [];
const telas = telasAlvo();
if (SAIDA) mkdirSync(SAIDA, { recursive: true });

for (const t of telas) {
  let urls = [t.rota];
  if (t.rota.includes("[id]")) {
    const ids = await acharIds(pagLogin, t);
    if (!ids.length) {
      console.log(`PULOU ${t.rota}: nenhum id encontrado em ${t.lista}`);
      resultados.push({ rota: t.rota, pulou: true });
      continue;
    }
    urls = ids.map((id) => t.base + "/" + id + (t.cauda || ""));
  }
  for (const url of urls)
  for (const w of LARGURAS) {
    const ctx = await browser.newContext({ viewport: { width: w, height: ALTURA }, deviceScaleFactor: w >= 768 ? 1 : 2, storageState: estado });
    const p = await ctx.newPage();
    await p.goto(BASE + url, { waitUntil: "domcontentloaded", timeout: 60000 }).catch(() => null);
    await p.waitForLoadState("networkidle", { timeout: 12000 }).catch(() => null);
    await dorme(/\/fichas\/[0-9a-f-]{36}/.test(url) ? 4500 : 1500);
    const final = new URL(p.url()).pathname;
    // Redirecionamento do lado do cliente destrói o contexto no meio da medição: espera e mede de novo.
    const m = await p.evaluate(medirNaPagina).catch(async () => {
      await dorme(3000);
      return p.evaluate(medirNaPagina).catch(() => ({ vw: w, sw: 0, culpados: [] }));
    });
    // Redirecionou (sessão caída, tela sem permissão): não mediu a tela pedida, então não vale como "ok".
    const redirecionou = final !== url.split("?")[0];
    const reprova = w < 768 && (m.sw > m.vw + FOLGA || redirecionou);
    resultados.push({ rota: t.rota, url, largura: w, vw: m.vw, scrollWidth: m.sw, reprova, redirecionou: redirecionou ? final : null, culpados: m.culpados });
    console.log(`${reprova ? "FALHA" : "ok   "} ${String(w).padStart(4)} ${t.rota} (${url})  scrollWidth=${m.sw} clientWidth=${m.vw}${redirecionou ? "  [redirecionou para " + final + "]" : ""}`);
    if (reprova) for (const c of m.culpados.slice(0, 6)) console.log(`        direita=${c.direita} largura=${c.largura} <${c.tag}> ${c.caminho} "${c.texto}"`);
    if (SAIDA) {
      const n = `${SAIDA}/${slug(urls.length > 1 ? url : t.rota)}--${w}.png`;
      await p.screenshot({ path: n, fullPage: true }).catch(() => null);
    }
    await ctx.close();
  }
}
await browser.close();

const falhas = resultados.filter((r) => r.reprova);
console.log(`\n${resultados.filter((r) => !r.pulou).length} medições, ${falhas.length} acima da largura da janela.`);
if (process.env.JSON_SAIDA) writeFileSync(process.env.JSON_SAIDA, JSON.stringify(resultados, null, 1) + "\n");
process.exit(falhas.length ? 1 : 0);
