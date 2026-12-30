import { expect, type Page } from "@playwright/test";
import { clicarAte, irPara, paginaInterativa } from "./sessao";

/** Data (AAAA-MM-DD) de hoje em Brasília, deslocada em `dias` (a regra do aplicativo usa o dia de Brasília, não o UTC). */
export function dataEmBrasilia(dias = 0): string {
  const hoje = new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
  const d = new Date(`${hoje}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

/** Abre a ficha de umidade (FE36) pelo assistente "Nova ficha de ensaio" e deixa a grade aberta. Devolve o id da ficha. */
export async function abrirFichaUmidade(page: Page, obraId: string): Promise<string> {
  await irPara(page, `/fichas/nova?obra=${obraId}`);
  await paginaInterativa(page);
  await clicarAte(
    () => page.getByTestId("nova-ficha-btn-pular-equipamento").click(),
    () => expect(page.getByTestId("nova-ficha-select-trecho"), "Esperava o passo de trecho e etapa do assistente.").toBeVisible({ timeout: 12_000 }),
  );
  await page.getByTestId("nova-ficha-select-trecho").selectOption({ index: 1 });
  await page.getByTestId("nova-ficha-select-etapa").selectOption({ index: 1 });
  await page.getByTestId("nova-ficha-btn-avancar-classe").click();
  await page.getByTestId("nova-ficha-classe-solos").click();
  await page.getByTestId("nova-ficha-btn-avancar-ensaio").click();
  await page.getByTestId("nova-ficha-select-fe").selectOption("FE36");
  await page.getByTestId("nova-ficha-btn-revisar").click();
  await page.getByTestId("nova-ficha-btn-abrir").click();
  // Passos lentos (servidor com 2 núcleos): prazo largo, só para estes dois.
  await expect(page, "Esperava a ficha aberta depois de o assistente terminar.").toHaveURL(/\/fichas\/[0-9a-f-]{36}$/, { timeout: 60_000 });
  const id = /\/fichas\/([0-9a-f-]{36})$/.exec(page.url())![1];
  await irPara(page, `/fichas/${id}/grade`);
  await expect(page.locator("#grade-cell-data_coleta"), "Esperava a grade da ficha com o campo Data da coleta.").toBeVisible({ timeout: 90_000 });
  // O HTML chega antes da hidratação: o que se digita antes dela é descartado. Espera a página sossegar.
  await paginaInterativa(page);
  return id;
}

/** Linha de determinação (as três massas) da ficha de umidade; devolve os três campos numéricos. */
export async function preencherLinha(page: Page, massas: [capsula: string, umido: string, seco: string]) {
  await page.getByRole("button", { name: "+ Adicionar linha" }).click();
  const campos = page.locator("input[type=number]");
  for (const [i, valor] of massas.entries()) await campos.nth(i).fill(valor);
  return campos;
}

export async function salvarRascunho(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Salvar rascunho" }).click();
}
