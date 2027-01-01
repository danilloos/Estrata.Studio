import { expect, test } from "@playwright/test";
import { entrarNoCelular, semearCampo } from "../lib/semente";
import { entrar, irPara, paginaInterativa } from "../lib/sessao";
import { entrarNaObra } from "../lib/usuarios";

// Tela de entrada por perfil (0262): quem só descarrega cai em Descarga, quem só dá saída cai em Saídas de carga, os demais na
// Visão geral. Vale ao entrar na obra e ao abrir o aplicativo ("/"); a Visão geral continua aberta para todos.

test("Cada perfil entra na tela do trabalho dele, e o menu do operador não tem Descarga nem Saídas de carga", async ({ browser }) => {
  test.setTimeout(420_000);
  const campo = await semearCampo(browser, { cargas: 0, previas: 0, operador: true, fiscal: true });

  for (const [pessoa, tela] of [
    [campo.apontador, "/descarga"],
    [campo.fiscal!, "/saidas"],
    [campo.operador!, "/home"],
  ] as const) {
    const { ctx, page } = await entrar(browser, pessoa.email);
    await entrarNaObra(page, campo.obra);
    await expect(page, `Ao entrar na obra, ${pessoa.nome} devia cair em ${tela}.`).toHaveURL(new RegExp(`${tela}$`));
    await irPara(page, "/");
    await expect(page, `Ao abrir o aplicativo, ${pessoa.nome} devia cair em ${tela}.`).toHaveURL(new RegExp(`${tela}$`));
    await irPara(page, "/home");
    await paginaInterativa(page);
    await expect(page, "A Visão geral devia continuar aberta.").toHaveURL(/\/home$/);
    await ctx.close();
  }

  const { page } = await entrarNoCelular(browser, campo.operador!, campo, "/home", { largura: 1280 });
  // Pelo endereço, e não pelo nome: item de grupo fechado fica escondido, e o "não tem" passaria sem provar nada.
  await expect(page.locator('[data-nav-item="/lotes"]'), "O menu do operador devia estar montado.").toHaveCount(1);
  await expect(page.locator('[data-nav-item="/descarga"]')).toHaveCount(0);
  await expect(page.locator('[data-nav-item="/saidas"]')).toHaveCount(0);
});
