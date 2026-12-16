import { expect, test, type Browser, type Page } from "@playwright/test";
import { linkDoConvite } from "../lib/correio";
import { ativarConta, entrar } from "../lib/sessao";
import { abrirUsuario, comoAna, convidar, convidarEAtivar, criarClienteComAdmin } from "../lib/usuarios";

async function larguras(page: Page): Promise<{ rolavel: number; visivel: number; culpado: string }> {
  return page.evaluate(() => {
    const visivel = document.documentElement.clientWidth;
    const fora = [...document.querySelectorAll("body *")].find((e) => e.getBoundingClientRect().right > visivel + 1 && getComputedStyle(e).position !== "fixed");
    const culpado = fora ? `${fora.tagName.toLowerCase()}.${String(fora.className).slice(0, 60)} "${(fora.textContent ?? "").trim().slice(0, 40)}"` : "nenhum elemento identificado";
    return { rolavel: document.documentElement.scrollWidth, visivel, culpado };
  });
}

async function semRolagemHorizontal(page: Page, onde: string): Promise<void> {
  const l = await larguras(page);
  expect(
    l.rolavel,
    `Esperava ${onde} sem rolagem horizontal em 360 px (largura da página ${l.rolavel}, visível ${l.visivel}; primeiro elemento para fora: ${l.culpado}).`,
  ).toBeLessThanOrEqual(l.visivel);
}

/** Administrador num celular de 360 px, com um alvo de e-mail curto, na ficha do alvo. */
async function celularNaFichaDoAlvo(browser: Browser, emailLongo: boolean) {
  const ana = await comoAna(browser);
  const admin = await criarClienteComAdmin(browser, ana.page, "cel");
  let email: string;
  if (emailLongo) {
    // E-mail de ~60 caracteres SEM ponto de quebra no início (o limite do campo local é 64): a largura passa de 360 px em
    // qualquer fonte do sistema (no GitHub, com outra fonte, o e-mail com pontos de 48 caracteres cabia na tela).
    email = (await convidarEAtivar(browser, admin.page, { rotulo: `alvo${"m".repeat(44)}` })).email;
  } else {
    email = `${Math.random().toString(36).slice(2, 7)}@exemplo.com.br`;
    await convidar(admin.page, "Alvo Curto", email);
    await ativarConta(browser, await linkDoConvite(email));
  }
  const cel = await entrar(browser, admin.adminEmail);
  await cel.page.setViewportSize({ width: 360, height: 740 });
  return { cel, email };
}

test("Em 360 px, a tela de usuários e o diálogo de bloqueio não rolam na horizontal", async ({ browser }) => {
  const { cel, email } = await celularNaFichaDoAlvo(browser, false);

  await cel.page.goto("/admin/usuarios");
  await expect(cel.page.getByRole("heading", { name: /Usuários do cliente/ })).toBeVisible();
  await semRolagemHorizontal(cel.page, "a tela de usuários");

  await abrirUsuario(cel.page, email);
  await cel.page.getByRole("button", { name: "Bloquear acesso" }).click();
  const dialogo = cel.page.getByRole("dialog");
  await expect(dialogo).toBeVisible();
  await semRolagemHorizontal(cel.page, "o diálogo de bloqueio");
  const caixa = await dialogo.boundingBox();
  expect(caixa && caixa.x >= 0 && caixa.x + caixa.width <= 360, `Esperava o diálogo inteiro dentro da tela de 360 px, e ele ocupou x=${caixa?.x} largura=${caixa?.width}.`).toBe(true);
  await expect(dialogo.getByRole("button", { name: "Bloquear acesso" })).toBeInViewport();
  await expect(dialogo.getByRole("button", { name: "Cancelar" })).toBeInViewport();
});

// Defeito conhecido, achado ao montar este roteiro: com um e-mail longo, o título da ficha do usuário não quebra a linha e
// a página passa de 360 px. `test.fail` faz o caso PASSAR enquanto o defeito existir e FALHAR quando ele for corrigido
// (aí, remova a marca e deixe o caso valendo como regressão).
test("Em 360 px, a ficha do usuário com e-mail longo não rola na horizontal (defeito conhecido)", async ({ browser }) => {
  test.fail(true, "O título da ficha do usuário (form.rounded-card) não quebra um e-mail longo e alarga a página em 360 px.");
  const { cel, email } = await celularNaFichaDoAlvo(browser, true);
  await abrirUsuario(cel.page, email);
  await cel.page.getByRole("button", { name: "Bloquear acesso" }).click();
  await expect(cel.page.getByRole("dialog")).toBeVisible();
  await cel.page.evaluate(() => document.fonts.ready); // mede com as fontes já carregadas
  await semRolagemHorizontal(cel.page, "a ficha do usuário com e-mail longo, com o diálogo de bloqueio aberto");
});
