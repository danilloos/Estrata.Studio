import { deflateSync } from "node:zlib";
import { expect, test } from "@playwright/test";
import { ANA_EMAIL } from "../lib/ambiente";
import { textoDoEmail } from "../lib/correio";
import { comoAna, convidarEAtivar, criarClienteComAdmin } from "../lib/usuarios";
import { entrar, irPara, paginaInterativa } from "../lib/sessao";

/** PNG de 120 × 40 com fundo transparente e uma faixa cheia da cor no meio. */
function logoPng([r, g, b]: [number, number, number]): Buffer {
  const L = 120;
  const A = 40;
  const linhas = Buffer.alloc(A * (1 + L * 4));
  for (let y = 10; y < 30; y++) for (let x = 10; x < 110; x++) linhas.set([r, g, b, 255], y * (1 + L * 4) + 1 + x * 4);
  const crc = (buf: Buffer) => {
    let c = ~0;
    for (const byte of buf) {
      c ^= byte;
      for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
    }
    return ~c >>> 0;
  };
  const bloco = (tipo: string, dados: Buffer) => {
    const corpo = Buffer.concat([Buffer.from(tipo), dados]);
    const tam = Buffer.alloc(4);
    tam.writeUInt32BE(dados.length);
    const soma = Buffer.alloc(4);
    soma.writeUInt32BE(crc(corpo));
    return Buffer.concat([tam, corpo, soma]);
  };
  const cab = Buffer.alloc(13);
  cab.writeUInt32BE(L, 0);
  cab.writeUInt32BE(A, 4);
  cab.set([8, 6], 8);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    bloco("IHDR", cab),
    bloco("IDAT", deflateSync(linhas)),
    bloco("IEND", Buffer.alloc(0)),
  ]);
}

test("Minha empresa: o administrador do cliente muda cadastro, logos, cor e prazo; o visualizador não entra", async ({ browser }) => {
  const ana = await comoAna(browser);
  const admin = await criarClienteComAdmin(browser, ana.page, "emp");
  const page = admin.page;
  await irPara(page, "/admin/minha-empresa");
  await paginaInterativa(page);
  await expect(page.getByRole("heading", { level: 1, name: "Minha empresa" })).toBeVisible();
  await expect(page.getByLabel("Slug"), "O slug é só do Master.").toHaveCount(0);

  const enviar = async (n: number, cor: [number, number, number]) => {
    await page.locator('input[type="file"]').nth(n).setInputFiles({ name: "logo.png", mimeType: "image/png", buffer: logoPng(cor) });
    await page.getByRole("button", { name: "Enviar logo" }).nth(n).click();
    await expect(page.getByText(/^Logo atualizado/).nth(n)).toBeVisible();
  };
  await enviar(0, [122, 31, 92]);
  await expect(page.getByLabel("Cor do cliente"), "A cor não veio da logo.").toHaveValue("#7a1f5c");
  await enviar(1, [255, 255, 255]);

  const nome = `${admin.nome} Renomeada`;
  await page.getByLabel("Nome", { exact: true }).fill(nome);
  await page.getByLabel("Município").fill("Cidade de Teste");
  await page.getByLabel("Prazo da NC automática (dias corridos)").fill("12");
  await page.getByRole("button", { name: "Salvar", exact: true }).click();
  await expect(page.getByText("Salvo.")).toBeVisible();

  await page.reload();
  await paginaInterativa(page);
  await expect(page.getByLabel("Nome", { exact: true })).toHaveValue(nome);
  await expect(page.getByLabel("Município")).toHaveValue("Cidade de Teste");
  await expect(page.getByLabel("Prazo da NC automática (dias corridos)")).toHaveValue("12");
  await expect(page.getByLabel("Cor do cliente")).toHaveValue("#7a1f5c");
  await expect(page.getByAltText("Logo atual")).toHaveCount(2);

  // A troca de nome avisa a administradora da plataforma, com o valor antigo e o novo.
  const aviso = await textoDoEmail(ANA_EMAIL, nome);
  expect(aviso).toContain(`Nome antes: ${admin.nome}`);
  expect(aviso).toContain(`Nome agora: ${nome}`);

  // A trilha mostra quem mudou, também nas duas logos.
  await irPara(page, "/admin/auditoria?entidade=tenant&acao=UPDATE");
  const linhas = page.locator("div.data-border", { hasText: "tenant · alteração" });
  await expect(linhas, "Esperava três mudanças na trilha: duas logos e o cadastro.").toHaveCount(3);
  await expect(linhas.filter({ hasText: admin.adminNome }), "Mudança da empresa sem o autor na trilha.").toHaveCount(3);
  await expect(linhas.filter({ hasText: nome })).toHaveCount(1);

  const leitor = await convidarEAtivar(browser, page, { rotulo: "leitor", papel: "Visualizador" });
  const outro = await entrar(browser, leitor.email);
  await outro.page.goto("/admin/minha-empresa");
  await expect(outro.page.getByRole("heading", { name: "Minha empresa" })).toHaveCount(0);
});
