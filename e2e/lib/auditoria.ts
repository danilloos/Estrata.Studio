import type { Page } from "@playwright/test";

/** Texto da página de auditoria do cliente em que a pessoa está. */
export async function textoDaAuditoria(page: Page): Promise<string> {
  await page.goto("/admin/auditoria");
  await page.getByRole("heading", { name: /Trilha/ }).or(page.getByText("Trilha com diff antes/depois")).first().waitFor();
  return page.locator("main").innerText();
}

export function contar(texto: string, trecho: string | RegExp): number {
  if (typeof trecho === "string") return texto.split(trecho).length - 1;
  const g = new RegExp(trecho.source, trecho.flags.includes("g") ? trecho.flags : `${trecho.flags}g`);
  return (texto.match(g) ?? []).length;
}
