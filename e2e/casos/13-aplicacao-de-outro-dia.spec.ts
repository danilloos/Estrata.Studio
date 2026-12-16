import { expect, test, type Page } from "@playwright/test";
import { consultarBanco, entrarNoCelular, fotoPequena, semearCampo } from "../lib/semente";
import { irPara, paginaInterativa } from "../lib/sessao";

// Fatia 4 de "a aplicação nasce da descarga" (DECISÃO-223): a descarga entra na aplicação aberta de OUTRO dia do mesmo mês
// (mesmo período de medição); a aplicação aberta há mais de 12 horas aparece em destaque ("Aberta há N horas. Feche informando
// a área."), nunca fecha sozinha e fecha com a área. Os dados nascem dentro do caso (nada muda na semente compartilhada).

/** Digita o código da carga e confere (o QR é só um atalho para o mesmo campo). */
async function conferirCarga(page: Page, codigo: string): Promise<void> {
  await page.locator("#descarga-codigo").fill(codigo);
  await page.getByRole("button", { name: "Conferir carga" }).click();
  await expect(page.getByRole("region", { name: "Carga conferida" }), `Esperava a carga ${codigo} conferida na tela de descarga.`).toBeVisible();
}

/**
 * Faz a aplicação semeada parecer aberta há 13 horas, em OUTRO dia do mês atual: dia 1 do mês (ou dia 2, se hoje for dia 1; a regra
 * vale nos dois sentidos, então o caso não depende da data da execução). Devolve a data no formato da tela (dd/mm/aaaa).
 */
async function envelhecerAplicacao(aplicacao: string): Promise<string> {
  const hoje = "(now() at time zone 'America/Sao_Paulo')::date";
  const primeiro = "date_trunc('month', now() at time zone 'America/Sao_Paulo')::date";
  const linhas = await consultarBanco(
    `update aplicacao_cbuq set data_aplicacao = case when ${hoje} > ${primeiro} then ${primeiro} else ${primeiro} + 1 end, criado_em = now() - interval '13 hours'
      where id = '${aplicacao}' returning to_char(data_aplicacao, 'DD/MM/YYYY')`,
  );
  return linhas[0];
}

test("Aplicação aberta há 13 horas em outro dia: aparece em destaque, recebe a descarga de hoje e fecha com a área", async ({ browser }) => {
  const campo = await semearCampo(browser, { cargas: 2, previas: 1 });
  const dataAbertura = await envelhecerAplicacao(campo.ids.aplicacao);
  const cel = await entrarNoCelular(browser, campo.apontador, campo, "/descarga");

  // O aviso é só aviso: texto claro, com o número de horas, e a aplicação continua aberta.
  const destaque = cel.page.getByRole("region", { name: "Abertas há mais de 12 horas" });
  await expect(destaque, "Esperava a aplicação aberta há 13 horas em destaque.").toBeVisible();
  await expect(destaque).toContainText("Aberta há 13 horas. Feche informando a área.");
  await expect(destaque).toContainText(dataAbertura);

  // A descarga de hoje soma na aplicação de outro dia com um toque; o botão diz de que dia ela é.
  await conferirCarga(cel.page, campo.ids.codigo_2);
  const somar = cel.page.getByRole("button", { name: /^Somar à aplicação aberta/ });
  await expect(somar, "Esperava o botão de somar na aplicação aberta em outro dia.").toBeVisible();
  await expect(somar).toContainText(`Aberta em ${dataAbertura}`);
  await somar.click();
  await expect(somar).toHaveAttribute("aria-pressed", "true");
  await cel.page.locator("#descarga-temp").fill("160");
  await cel.page.locator("#descarga-termometro").selectOption({ index: 1 });
  await cel.page.getByTestId("descarga-foto-termometro").setInputFiles(await fotoPequena(cel.page, "termometro.jpg"));
  await cel.page.getByTestId("camera-caminhao-sistema").setInputFiles(await fotoPequena(cel.page, "descarga.jpg"));
  await expect(cel.page.getByTestId("descarga-gps")).toContainText("Localização: ±");
  await cel.page.getByRole("button", { name: "Registrar descarga" }).click();
  await expect(cel.page.getByTestId("descarga-resultado"), "Esperava a descarga de hoje registrada na aplicação de outro dia.").toContainText("Descarga registrada");

  const [ligacao] = await consultarBanco(
    `select d.aplicacao_id::text || '|' || a.quantidade_t::text || '|' || to_char(a.data_aplicacao, 'DD/MM/YYYY') from descarga_carga d join aplicacao_cbuq a on a.id = d.aplicacao_id
      where d.obra_id = '${campo.ids.obra}' order by d.criado_em desc limit 1`,
  );
  const [aplicacaoId, quantidade, dataDepois] = ligacao.split("|");
  expect(aplicacaoId, "A descarga de hoje devia estar na aplicação aberta em outro dia.").toBe(campo.ids.aplicacao);
  expect(Number(quantidade), "A quantidade devia ser a soma das duas cargas.").toBe(Number(campo.ids.peso_da_carga_1) + Number(campo.ids.peso_da_carga_2));
  expect(dataDepois, "A data da aplicação continua sendo a da abertura.").toBe(dataAbertura);

  // A esquecida continua aceitando o fechamento com a área.
  await irPara(cel.page, "/descarga");
  await paginaInterativa(cel.page);
  const velha = cel.page.getByRole("region", { name: "Abertas há mais de 12 horas" });
  await velha.getByRole("button", { name: "Fechar aplicação" }).click();
  await velha.getByLabel("Área (m²)").fill("120");
  await velha.getByRole("button", { name: "Confirmar fechamento" }).click();
  await expect(cel.page.getByRole("region", { name: "Abertas há mais de 12 horas" }), "Fechada, a aplicação devia sair do destaque.").toHaveCount(0);
  const [fechada] = await consultarBanco(`select area_m2::text || '|' || (fechada_em is not null)::text from aplicacao_cbuq where id = '${campo.ids.aplicacao}'`);
  expect(fechada, "Esperava a aplicação fechada com a área informada.").toBe("120.000|true");
});

test("Aplicação aberta há menos de 12 horas em outro dia NÃO é destacada, mas recebe a descarga de hoje", async ({ browser }) => {
  const campo = await semearCampo(browser, { cargas: 2, previas: 1 });
  const dataAbertura = (
    await consultarBanco(
      `update aplicacao_cbuq set data_aplicacao = case when (now() at time zone 'America/Sao_Paulo')::date > date_trunc('month', now() at time zone 'America/Sao_Paulo')::date
          then date_trunc('month', now() at time zone 'America/Sao_Paulo')::date else date_trunc('month', now() at time zone 'America/Sao_Paulo')::date + 1 end,
          criado_em = now() - interval '2 hours' where id = '${campo.ids.aplicacao}' returning to_char(data_aplicacao, 'DD/MM/YYYY')`,
    )
  )[0];
  const cel = await entrarNoCelular(browser, campo.apontador, campo, "/descarga");

  await expect(cel.page.getByRole("region", { name: "Abertas há mais de 12 horas" }), "Com 2 horas de aberta não devia haver destaque.").toHaveCount(0);
  await expect(cel.page.getByText(/Aberta há \d+ horas/)).toHaveCount(0);
  await expect(cel.page.getByRole("region", { name: "Aplicações abertas" })).toContainText(dataAbertura);
  await conferirCarga(cel.page, campo.ids.codigo_2);
  await expect(cel.page.getByRole("button", { name: /^Somar à aplicação aberta/ })).toContainText(`Aberta em ${dataAbertura}`);
});
