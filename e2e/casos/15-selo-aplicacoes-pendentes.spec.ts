import { expect, test } from "@playwright/test";
import { consultarBanco, entrarNoCelular, semearCampo } from "../lib/semente";

// Selo "Aplicação" no menu lateral (0204): cadastros manuais pendentes da obra aberta, só para quem decide (gestor e administrador).
// O cadastro pendente nasce direto no banco da pilha (é o que a fila offline do apontador gera depois da trava); os dados nascem
// dentro do caso. A tela é larga (1280) para o menu lateral ficar fixo.

test("O gestor vê o selo com 1 depois de um cadastro manual pendente; ao decidir, o selo some", async ({ browser }) => {
  const campo = await semearCampo(browser, { cargas: 1, previas: 0, gestor: true });
  await consultarBanco(
    `insert into aplicacao_pendente (id, tenant_id, obra_id, payload, criado_por)
     select gen_random_uuid(), o.tenant_id, o.id,
            jsonb_build_object('obra_id', o.id, 'trecho', jsonb_build_object('rodovia', 'BR-999', 'km_inicial', 400, 'km_final', 401),
                               'aplicacao', jsonb_build_object('data_aplicacao', to_char(now() at time zone 'America/Sao_Paulo', 'YYYY-MM-DD'))),
            u.id
       from obra o, app_user u where o.id = '${campo.ids.obra}' and lower(u.email) = lower('${campo.apontador.email}')`,
  );

  // Quem só aponta não decide: nenhum selo.
  const campoApontador = await entrarNoCelular(browser, campo.apontador, campo, "/home", { largura: 1280 });
  await expect(campoApontador.page.getByTestId("nav-badge-aplicacoes"), "O apontador não devia ver o selo de pendentes.").toHaveCount(0);
  await campoApontador.ctx.close();

  const gestor = await entrarNoCelular(browser, campo.gestor!, campo, "/aplicacoes", { largura: 1280 });
  const selo = gestor.page.getByTestId("nav-badge-aplicacoes");
  await expect(selo, "Esperava o selo com 1 no item Aplicação.").toHaveText("1");
  await expect(selo).toHaveAttribute("aria-label", "1 aplicação pendente de decisão");

  const painel = gestor.page.getByTestId("pendentes-gestor");
  await painel.getByLabel("Justificativa").fill("Cadastro duplicado de teste");
  await painel.getByRole("button", { name: "Descartar cadastro" }).click();
  await expect(gestor.page.getByTestId("pendentes-gestor"), "Decidido, o cadastro devia sair da lista.").toHaveCount(0);
  await expect(gestor.page.getByTestId("nav-badge-aplicacoes"), "Decidido, o selo devia sumir do menu.").toHaveCount(0);
});
