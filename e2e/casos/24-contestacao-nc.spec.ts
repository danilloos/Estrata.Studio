import { expect, test } from "@playwright/test";
import { textoDoEmail } from "../lib/correio";
import { consultarBanco, entrarNoCelular, semearCampo, semearNcs } from "../lib/semente";
import { clicarAte, irPara, paginaInterativa } from "../lib/sessao";
import { convidarEAtivar } from "../lib/usuarios";

// Contestação de não conformidade e pedido de reabertura: quem só acompanha a obra escreve, o gestor responde.
// Dados fictícios.

test("Quem acompanha a obra contesta e pede reabertura; o gestor responde e a NC nova nasce ligada à antiga", async ({ browser }) => {
  test.setTimeout(420_000);
  const campo = await semearCampo(browser, { cargas: 0, previas: 0, gestor: true });
  const leitor = await convidarEAtivar(browser, campo.admin.page, { rotulo: "fisc", papel: "Visualizador" });
  const ids = await semearNcs(campo, [
    { titulo: "Trinca na camada de base", etapa: "disposicao", prioridade: "alta", idadeEmDias: 5, responsavel: campo.gestor },
    { titulo: "Grau de compactação baixo", etapa: "encerrada", prioridade: "alta", idadeEmDias: 20, responsavel: campo.gestor },
  ]);
  const aberta = ids["Trinca na camada de base"];
  const encerrada = ids["Grau de compactação baixo"];
  const etapa = async (id: string) => (await consultarBanco(`select etapa_nc from tarefa where id = '${id}'`))[0];
  const decisao = async (id: string) => (await consultarBanco(`select decisao from nc_contestacao where tarefa_id = '${id}'`))[0];

  // No celular, quem acompanha contesta a NC em andamento.
  const { page: fiscal } = await entrarNoCelular(browser, leitor, campo, `/nc?nc=${aberta}`, { largura: 390 });
  const escrever = async (texto: string) => {
    await clicarAte(
      () => fiscal.getByTestId("nc-btn-contestar").click(),
      () => expect(fiscal.getByTestId("nc-contestacao-texto")).toBeVisible({ timeout: 5_000 }),
    );
    await fiscal.getByTestId("nc-contestacao-texto").fill(texto);
    await fiscal.getByTestId("nc-btn-enviar-contestacao").click();
    await expect(fiscal.getByTestId("nc-contestacao")).toContainText("Responder até", { timeout: 45_000 });
  };
  await escrever("A disposição não cobre o trecho todo.");
  await expect(fiscal.getByTestId("nc-btn-contestar"), "Um pedido sem resposta de cada vez.").toHaveCount(0);
  expect(await fiscal.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "O painel não devia rolar para o lado no celular.").toBe(true);

  // E pede a reabertura da NC encerrada.
  await irPara(fiscal, `/nc?nc=${encerrada}`);
  await paginaInterativa(fiscal);
  await expect(fiscal.getByTestId("nc-btn-contestar")).toHaveText("Pedir reabertura");
  await escrever("O defeito voltou depois da chuva.");

  // Cada pedido chega ao gestor por e-mail, com o texto e o prazo para responder.
  for (const texto of ["A disposição não cobre o trecho todo.", "O defeito voltou depois da chuva."]) {
    expect(await textoDoEmail(campo.gestor!.email, texto)).toMatch(/\d{2}\/\d{2}\/\d{4}/);
  }

  // O gestor vê o aviso no cartão, responde a contestação e a etapa não muda.
  const { page: gestor } = await entrarNoCelular(browser, campo.gestor!, campo, "/nc", { largura: 1280 });
  await expect(gestor.getByTestId(`nc-card-${aberta}`)).toContainText("Contestação sem resposta");
  await irPara(gestor, `/nc?nc=${aberta}`);
  await paginaInterativa(gestor);
  await gestor.getByLabel("Resposta", { exact: true }).fill("O trecho todo está na ficha do reparo.");
  await gestor.getByTestId("nc-btn-recusar-contestacao").click();
  await expect.poll(() => decisao(aberta), { message: "Esperava a resposta gravada.", timeout: 45_000 }).toBe("recusada");
  await expect(gestor.getByTestId("nc-contestacao")).toContainText("Recusada por");
  expect(await etapa(aberta)).toBe("disposicao");

  // Aceito o pedido de reabertura, nasce outra NC. A antiga continua encerrada.
  await irPara(gestor, `/nc?nc=${encerrada}`);
  await paginaInterativa(gestor);
  await gestor.getByLabel("Resposta", { exact: true }).fill("Procede. O trecho será refeito.");
  await gestor.getByTestId("nc-btn-aceitar-contestacao").click();
  await expect.poll(() => decisao(encerrada), { message: "Esperava o pedido aceito.", timeout: 45_000 }).toBe("aceita");
  const [nova] = await consultarBanco(`select nc_nova_id::text from nc_contestacao where tarefa_id = '${encerrada}'`);
  expect(nova).toBeTruthy();
  expect(await etapa(encerrada)).toBe("encerrada");
  expect(await etapa(nova)).toBe("aberta");

  // Os indicadores contam a volta e as duas respostas no prazo.
  await irPara(gestor, "/qualidade");
  await expect(gestor.locator('[data-label="Encerradas que voltaram"]')).toContainText("1 de 1");
  await expect(gestor.locator('[data-label="Contestações respondidas no prazo"]')).toContainText("2 de 2");

  // Quem pediu lê a resposta e segue a ligação; a NC nova conta de onde veio.
  await irPara(fiscal, `/nc?nc=${encerrada}`);
  await paginaInterativa(fiscal);
  const secao = fiscal.getByTestId("nc-contestacao");
  await expect(secao).toContainText("Procede. O trecho será refeito.");
  await expect(fiscal.getByTestId("nc-linha-do-tempo")).toContainText("Outra NC foi aberta depois desta");
  await secao.locator(`a[href="/nc?nc=${nova}"]`).click();
  await fiscal.waitForURL(new RegExp(nova));
  await expect(fiscal.getByTestId("nc-linha-do-tempo").locator(`a[href="/nc?nc=${encerrada}"]`)).toBeVisible({ timeout: 45_000 });
});
