import { expect, test, type Page } from "@playwright/test";
import { consultarBanco, entrarNoCelular, semearCampo, semearNcs } from "../lib/semente";
import { clicarAte, irPara, paginaInterativa } from "../lib/sessao";

// Quadro de não conformidades: arrastar com o mouse e com o teclado, recusa do servidor, filtros, raias e comentários.
// Dados fictícios.

async function arrastar(page: Page, id: string, etapa: string) {
  // `hover` espera o cartão parar: depois de cada mudança os vizinhos ainda deslizam.
  await page.getByTestId(`nc-card-${id}`).hover();
  const de = (await page.getByTestId(`nc-card-${id}`).boundingBox())!;
  const para = (await page.getByTestId(`nc-coluna-${etapa}`).boundingBox())!;
  await page.mouse.move(de.x + de.width / 2, de.y + 20);
  await page.mouse.down();
  await page.mouse.move(de.x + de.width / 2 + 20, de.y + 30, { steps: 4 });
  await page.mouse.move(para.x + para.width / 2, para.y + 60, { steps: 12 });
  await page.mouse.up();
}

test("O gestor move, filtra, agrupa e comenta no quadro de não conformidades", async ({ browser }) => {
  test.setTimeout(420_000);
  const campo = await semearCampo(browser, { cargas: 0, previas: 0, gestor: true });
  const ids = await semearNcs(campo, [
    { titulo: "Trinca na camada de base", etapa: "aberta", prioridade: "urgente", prazoEmDias: -3, idadeEmDias: 10, responsavel: campo.gestor },
    { titulo: "Grau de compactação baixo", etapa: "aberta", prioridade: "alta", prazoEmDias: 1, idadeEmDias: 4 },
    { titulo: "Espessura abaixo do projeto", etapa: "disposicao", prioridade: "media", idadeEmDias: 2 },
  ]);
  const trinca = ids["Trinca na camada de base"];
  const etapa = async (id: string) => (await consultarBanco(`select etapa_nc from tarefa where id = '${id}'`))[0];
  const { page } = await entrarNoCelular(browser, campo.gestor!, campo, "/nc", { largura: 1440 });
  const coluna = (e: string) => page.getByTestId(`nc-coluna-${e}`);

  await expect(page.getByTestId(`nc-card-${trinca}`)).toContainText("Venceu há 3 dias");
  await expect(coluna("aberta")).toHaveAttribute("data-count", "2");

  // Mouse: solta na coluna vizinha e a etapa muda no banco.
  await arrastar(page, trinca, "disposicao");
  await expect(coluna("disposicao").getByTestId(`nc-card-${trinca}`)).toBeVisible();
  await expect.poll(() => etapa(trinca), { message: "Esperava a etapa gravada.", timeout: 45_000 }).toBe("disposicao");
  await expect(page.getByTestId("nc-painel"), "Soltar o cartão não abre o painel.").toHaveCount(0);

  // Falta a disposição: em vez de mover, o painel abre no campo que falta.
  await arrastar(page, trinca, "analise_causa");
  await expect(page.getByTestId("nc-painel")).toBeVisible();
  expect(await etapa(trinca)).toBe("disposicao");
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("nc-painel")).toHaveCount(0);

  // Teclado: Espaço pega, seta leva, Espaço solta.
  const segunda = ids["Grau de compactação baixo"];
  await page.getByTestId(`nc-card-${segunda}`).focus();
  await page.keyboard.press("Space");
  await expect(page.getByText(/na coluna Aberta\./)).toBeAttached();
  // A biblioteca só passa a ouvir as setas no ciclo seguinte ao Espaço.
  await page.waitForTimeout(300);
  await page.keyboard.press("ArrowRight");
  await expect(page.getByText(/na coluna Disposição\./)).toBeAttached();
  await page.keyboard.press("Space");
  await expect.poll(() => etapa(segunda), { message: "Esperava a etapa mudada pelo teclado.", timeout: 45_000 }).toBe("disposicao");

  // Filtros e raias.
  await page.getByRole("button", { name: /^1 vencida/i }).click();
  await expect(page.getByTestId(`nc-card-${segunda}`)).toHaveCount(0);
  await expect(page.getByTestId(`nc-card-${trinca}`)).toBeVisible();
  await page.getByRole("button", { name: /^1 vencida/i }).click();
  await page.getByLabel("Agrupar").selectOption("responsavel");
  await expect(page).toHaveURL(/raia=responsavel/);
  await expect(page.getByRole("button", { name: /^Sem responsável/ })).toBeVisible();

  // Comentário no painel; o cartão passa a mostrar a contagem.
  await clicarAte(
    () => page.getByTestId(`nc-card-${trinca}`).click(),
    () => expect(page.getByTestId("chat-textarea")).toBeVisible({ timeout: 5_000 }),
  );
  await page.getByTestId("chat-textarea").fill("Refazer a base entre as estacas 10 e 12.");
  await page.getByTestId("chat-btn-enviar").click();
  await expect(page.getByTestId("nc-conversa")).toContainText("Refazer a base entre as estacas 10 e 12.");
  await page.keyboard.press("Escape");
  await expect(page.getByTestId(`nc-card-${trinca}`)).toContainText("1 comentário", { timeout: 45_000 });

  // Celular: o quadro rola dentro dele, a página não.
  await page.setViewportSize({ width: 390, height: 844 });
  await irPara(page, "/nc");
  await paginaInterativa(page);
  await expect(coluna("disposicao").getByTestId(`nc-card-${trinca}`)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "A página não devia rolar para o lado.").toBe(true);
});
