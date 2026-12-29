import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { consultarBanco, semearCampo } from "../lib/semente";
import { irPara, paginaInterativa } from "../lib/sessao";

// Janela de pavimento pela planilha: a planilha nova grava local, tamanho, defeitos, material e estados; a antiga, sem essas colunas,
// atualiza o resto sem apagar nada; e a antiga com o intervalo de uma camada mudado é recusada com o motivo. Dados fictícios.
const SEMENTE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../semente");

test("Planilha grava a janela, e a planilha antiga não apaga o que ela não traz", async ({ browser }) => {
  const campo = await semearCampo(browser, { cargas: 1, previas: 0 });
  const page = campo.admin.page;
  await page.setViewportSize({ width: 1280, height: 860 });

  const importar = async (arquivo: string) => {
    await irPara(page, "/sondagens/importar");
    await paginaInterativa(page);
    await page.locator("input[type=file]").setInputFiles(path.join(SEMENTE, arquivo));
    await expect(page.getByText("Relatório da análise")).toBeVisible();
    await page.getByRole("button", { name: "Gravar 1 furo" }).click();
    await expect(page.getByTestId("sondagens-import-final")).toBeVisible();
  };
  const janela = () =>
    consultarBanco(`select pav_pista, pav_tipo_pista, pav_faixa, pav_sentido, lado, janela_comprimento_cm::float, janela_largura_cm::float, array_to_string(janela_defeitos, ',')
      from sondagem where codigo = 'JP-90' and projeto_id = (select projeto_id from obra where id = '${campo.ids.obra}')`);
  const camadas = () =>
    consultarBanco(`select c.descricao, c.material_pavimento, c.material_pavimento_cod, c.tipo_camada_outro, array_to_string(c.estados_pavimento, ','), array_to_string(c.estados_visuais, ',')
      from sondagem_camada c join sondagem s on s.id = c.sondagem_id
      where s.codigo = 'JP-90' and s.projeto_id = (select projeto_id from obra where id = '${campo.ids.obra}') order by c.prof_de_m`);

  await importar("janela-nova.xlsx");
  const local = ["principal|dupla|faixa_1|crescente|LD|60|50|J,P"];
  expect(await janela()).toEqual(local);
  const estados = ["trincada_toda_espessura|", "umida_ou_saturada,contaminada_por_finos|contaminada_por_finos"];
  expect(await camadas()).toEqual([`Capa||concreto_asfaltico||${estados[0]}`, `Escória|Escória|outro|granular|${estados[1]}`, "Argila|||||"]);

  await importar("janela-antiga.xlsx");
  await expect(page.getByTestId("sondagens-import-falhas")).toHaveCount(0);
  expect(await janela()).toEqual(local);
  const revistas = [`Capa revista||concreto_asfaltico||${estados[0]}`, `Escória revista|Escória|outro|granular|${estados[1]}`, "Argila revista|||||"];
  expect(await camadas()).toEqual(revistas);

  await importar("janela-antiga-intervalo.xlsx");
  await expect(page.getByTestId("sondagens-import-falhas")).toContainText("tem material ou estado gravado");
  expect(await camadas()).toEqual(revistas);
});
