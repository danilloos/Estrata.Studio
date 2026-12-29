import { expect, test, type Page } from "@playwright/test";
import { consultarBanco, fotoPequena, semearCampo } from "../lib/semente";
import { clicarAte, entrar, irPara, paginaInterativa } from "../lib/sessao";

// Recebimento de testemunhos no laboratório (0245): sem laboratório a pessoa não vê envio; o administrador a liga; ela vê só o envio
// do laboratório dela, confere pelo QR e à mão, com foto na peça danificada, marca a que não chegou, recebe depois e corrige; o gestor
// é avisado, decide sobre a danificada e não cancela mais. Dados fictícios: BR-999/BA, Laboratório Exemplo.

/** Nenhuma tela rola para o lado, do celular ao computador. Termina em 1280. */
const cabeNaTela = async (page: Page, tela: string) => {
  for (const width of [375, 768, 1024, 1440, 1280]) {
    await page.setViewportSize({ width, height: 860 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${tela} rola para o lado em ${width} px.`).toBe(true);
  }
};

test("Do envio despachado à conferência: ligar ao laboratório, QR, foto, falta, correção e decisão", async ({ browser }) => {
  const campo = await semearCampo(browser, { cargas: 1, previas: 0, gestor: true, laboratorio: true });
  const obra = campo.ids.obra;
  const lab: Record<string, string> = {};
  for (const nome of ["Laboratório Exemplo", "Laboratório Vizinho"]) {
    [lab[nome]] = await consultarBanco(`insert into laboratorio (tenant_id, nome, municipio, uf) select tenant_id, '${nome}', 'Cidade Exemplo', 'BA' from obra where id = '${obra}' returning id`);
  }
  // Quatro testemunhos extraídos: três no envio do Laboratório Exemplo, um no do vizinho.
  const envio: Record<string, string> = {};
  for (const [codigo, nome] of [["G-0001", "Laboratório Exemplo"], ["G-0002", "Laboratório Vizinho"]]) {
    [envio[codigo]] = await consultarBanco(`insert into testemunho_remessa (tenant_id, projeto_id, codigo, data_envio, transportado_por, laboratorio_id)
      select tenant_id, projeto_id, '${codigo}', current_date - 1, 'Fulano de Tal', '${lab[nome]}' from obra where id = '${obra}' returning id`);
  }
  for (let n = 1; n <= 4; n++) {
    const [id] = await consultarBanco(
      `insert into sondagem (tenant_id, projeto_id, codigo, tipo, prof_final_m, geom, rodovia, km, pav_sentido, pav_faixa)
       select tenant_id, projeto_id, 'x', 'testemunho', 0.2, ST_SetSRID(ST_MakePoint(-39.0, -9.5), 4326), 'BR-999/BA', 41${n}, 'crescente', 'faixa_1' from obra where id = '${obra}' returning id`,
    );
    await consultarBanco(`insert into sondagem_camada (tenant_id, projeto_id, sondagem_id, prof_de_m, prof_ate_m, descricao)
      select tenant_id, projeto_id, id, d, d + 0.1, 'Camada' from sondagem, (values (0.0), (0.1)) v(d) where id = '${id}'`);
    await consultarBanco(`insert into sondagem_anexo (tenant_id, projeto_id, sondagem_id, tipo, storage_key, nome_arquivo, mime, tamanho_bytes)
      select tenant_id, projeto_id, id, 'foto_pista_testemunho', 'e2e/' || id, 'pista.jpg', 'image/jpeg', 10 from sondagem where id = '${id}'`);
    await consultarBanco(`insert into testemunho_dado (tenant_id, projeto_id, sondagem_id) select tenant_id, projeto_id, id from sondagem where id = '${id}'`);
    await consultarBanco(`update testemunho_dado set extraido_em = now() - interval '3 days' where sondagem_id = '${id}'`);
    await consultarBanco(`insert into testemunho_remessa_item (tenant_id, projeto_id, remessa_id, sondagem_id, sufixo, caixa)
      select tenant_id, projeto_id, '${envio[n < 4 ? "G-0001" : "G-0002"]}', sondagem_id, sufixo, 'Caixa ${n < 3 ? 1 : 2}' from sondagem_camada where sondagem_id = '${id}'`);
  }

  // Sem laboratório: nenhum envio, e a tela diz o que falta.
  const { page: l, ctx } = await entrar(browser, campo.laboratorio!.email);
  await irPara(l, "/recebimento");
  await expect(l.getByText("Seu usuário ainda não tem laboratório")).toBeVisible();
  await expect(l.getByRole("link", { name: /Envio G-/ })).toHaveCount(0);

  // O administrador liga a pessoa ao laboratório.
  const a = campo.admin.page;
  const [idLab] = await consultarBanco(`select id from app_user where email = '${campo.laboratorio!.email}'`);
  await irPara(a, `/admin/usuarios/${idLab}`);
  await paginaInterativa(a);
  await expect(a.getByText("Sem laboratório, a pessoa não vê nenhum envio de testemunhos.")).toBeVisible();
  const salvar = a.getByRole("button", { name: /^Salvar laboratório em/ });
  await clicarAte(
    async () => void (await a.getByLabel(/^Laboratório em/).selectOption({ label: "Laboratório Exemplo" })),
    () => expect(salvar).toBeVisible({ timeout: 5_000 }),
  );
  await cabeNaTela(a, "Usuário");
  await salvar.click();
  await expect(a.getByText("Sem laboratório, a pessoa não vê nenhum envio de testemunhos.")).toHaveCount(0);

  // Agora vê o envio do laboratório dela, e só ele, pelo menu.
  await irPara(l, "/fichas");
  await paginaInterativa(l);
  await clicarAte(
    () => l.getByRole("link", { name: "Recebimento de testemunhos" }).first().click(),
    () => expect(l).toHaveURL(/\/recebimento$/, { timeout: 15_000 }),
  );
  await expect(l.getByRole("link", { name: "Envio G-0001" })).toBeVisible();
  await expect(l.getByRole("link", { name: "Envio G-0002" }), "Envio de outro laboratório não aparece.").toHaveCount(0);
  await cabeNaTela(l, "Lista de envios");
  await irPara(l, `/recebimento/${envio["G-0002"]}`);
  await expect(l.getByRole("heading", { name: /Conferir envio/ }), "Envio de outro laboratório não abre pelo endereço.").toHaveCount(0);

  // Leitor de QR do navegador simulado (o Chromium do roteiro não tem): devolve o código guardado na página.
  await ctx.addInitScript(() => {
    const w = window as unknown as { BarcodeDetector: unknown };
    w.BarcodeDetector = class {
      detect = async () => [{ rawValue: localStorage.getItem("e2e-qr") ?? "" }];
    };
    Object.defineProperty(navigator, "mediaDevices", {
      value: {
        getUserMedia: async () => {
          const c = document.createElement("canvas");
          setInterval(() => c.getContext("2d")!.fillRect(0, 0, 9, 9), 100);
          return c.captureStream(10);
        },
      },
    });
  });
  // O QR da guia leva ao endereço do escritório; quem é só laboratório cai na conferência.
  await irPara(l, `/sondagens/testemunho/envios/${envio["G-0001"]}`);
  await expect(l).toHaveURL(new RegExp(`/recebimento/${envio["G-0001"]}$`));
  await expect(l.getByText("0 de 3 testemunhos conferidos")).toBeVisible();
  await expect(l.getByText("Nenhuma obra escolhida"), "A moldura é a do laboratório, não a do escritório.").toHaveCount(0);
  await paginaInterativa(l);
  const dialogo = l.getByRole("dialog", { name: /^Testemunho/ });
  const lerQr = async (codigo: string) => {
    await l.evaluate((c) => localStorage.setItem("e2e-qr", c), codigo);
    await l.getByRole("button", { name: "Ler QR da peça" }).click();
  };
  await lerQr("CPA-0004");
  await expect(l.getByText("O código CPA-0004 não está neste envio.", { exact: false })).toBeVisible();
  await lerQr("CPA-0001");
  await expect(dialogo).toContainText("CPA-0001");
  await expect(dialogo.getByLabel("Não chegou"), "A peça lida está na mão.").toHaveCount(0);
  await dialogo.getByLabel("Íntegra").check();
  await dialogo.getByRole("button", { name: "Registrar" }).click();
  await expect(l.getByText("1 de 3 testemunhos conferidos")).toBeVisible();
  await expect(l.getByText("Conferida pelo QR", { exact: false })).toBeVisible();

  // Danificada, à mão: sem foto não registra.
  await l.getByRole("button", { name: "Conferir CPA-0002" }).click();
  await dialogo.getByLabel("Trincada").check();
  await dialogo.getByRole("button", { name: "Registrar" }).click();
  await expect(dialogo.getByRole("alert")).toContainText("Tire a foto da peça.");
  await cabeNaTela(l, "Conferência da peça");
  await dialogo.getByLabel("Foto da peça").setInputFiles(await fotoPequena(l, "peca.jpg"));
  await dialogo.getByLabel("Observação (opcional)").fill("Trinca na camada A");
  await dialogo.getByRole("button", { name: "Registrar" }).click();
  await expect(l.getByText("2 de 3 testemunhos conferidos")).toBeVisible();
  await expect(l.getByText("Conferida à mão", { exact: false })).toBeVisible();
  const foto = await l.getByRole("link", { name: "Ver foto" }).getAttribute("href");
  expect((await l.request.get(foto!)).status(), "A foto da peça devia abrir para o laboratório.").toBe(200);

  await l.getByRole("button", { name: "Conferir CPA-0003" }).click();
  await dialogo.getByLabel("Não chegou").check();
  await dialogo.getByRole("button", { name: "Registrar" }).click();
  await expect(l.getByText("2 de 3 testemunhos conferidos. Não chegaram: 1")).toBeVisible();
  await cabeNaTela(l, "Conferência do envio");
  await irPara(l, "/recebimento");
  await expect(l.getByRole("region", { name: "Falta chegar testemunho" })).toContainText("G-0001");
  await cabeNaTela(l, "Lista com falta");
  await irPara(l, `/recebimento/${envio["G-0001"]}`);
  await paginaInterativa(l);

  // Gestor: aviso na página inicial, sem cancelar, com retirada só da que faltou; decide sobre a trincada.
  const { page: g } = await entrar(browser, campo.gestor!.email);
  await g.setViewportSize({ width: 1280, height: 860 });
  await irPara(g, "/obras");
  await paginaInterativa(g);
  await clicarAte(
    () => g.getByLabel(`Entrar na obra ${campo.obra}`).first().click(),
    () => expect(g).not.toHaveURL(/\/obras/, { timeout: 15_000 }),
  );
  await irPara(g, "/home");
  await expect(g.getByRole("link", { name: /2 testemunhos chegaram danificados ou não chegaram/ })).toBeVisible();
  await cabeNaTela(g, "Página inicial");
  await irPara(g, "/sondagens/testemunho/envios");
  await expect(g.getByTestId("tabela-envios")).toContainText("2 avisos");
  await irPara(g, `/sondagens/testemunho/envios/${envio["G-0001"]}`);
  await paginaInterativa(g);
  await expect(g.getByRole("button", { name: "Cancelar envio" })).toHaveCount(0);
  await expect(g.getByRole("button", { name: /^Retirar/ })).toHaveCount(1);
  await expect(g.getByRole("button", { name: "Retirar CPA-0003 do envio" })).toBeVisible();
  await cabeNaTela(g, "Detalhe do envio");
  await g.getByRole("button", { name: "Decidir sobre CPA-0002" }).click();
  const decisao = g.getByRole("dialog", { name: "Decidir sobre CPA-0002" });
  await decisao.getByLabel("Ensaiar assim mesmo").check();
  await decisao.getByLabel("Motivo da decisão").fill("Dá para ensaiar o topo");
  await decisao.getByRole("button", { name: "Confirmar decisão" }).click();
  await expect(g.getByText("Decisão do gestor: Ensaiar assim mesmo")).toBeVisible();
  await expect(g.getByRole("button", { name: "Dar ciência de CPA-0003" })).toBeVisible();
  await irPara(g, "/home");
  await expect(g.getByRole("link", { name: /1 testemunho chegou danificado ou não chegou/ })).toBeVisible();

  // A que faltou chega depois; e o erro na primeira se corrige com motivo, guardando o registro anterior.
  await l.getByRole("button", { name: "Receber CPA-0003" }).click();
  await dialogo.getByLabel("Íntegra").check();
  await dialogo.getByRole("button", { name: "Registrar" }).click();
  await expect(l.getByText("3 de 3 testemunhos conferidos", { exact: true })).toBeVisible();
  await l.getByRole("button", { name: "Corrigir CPA-0002" }).click();
  await dialogo.getByLabel("Íntegra").check();
  await dialogo.getByRole("button", { name: "Registrar" }).click();
  await expect(dialogo.getByRole("alert")).toContainText("Escreva o motivo da correção.");
  await dialogo.getByLabel("Motivo da correção").fill("Era risco de serra");
  await dialogo.getByRole("button", { name: "Registrar" }).click();
  await expect(l.getByText("Motivo da correção: Era risco de serra")).toBeVisible();
  await expect(l.getByText("Ver o registro anterior")).toHaveCount(2);
  await irPara(g, "/home");
  await expect(g.getByRole("link", { name: /danificad/ })).toHaveCount(0);
});
