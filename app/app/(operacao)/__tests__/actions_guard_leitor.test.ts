/**
 * T-214 D2 — guarda: toda server action de ESCRITA em `app/(operacao)` checa
 * `podeEscrever()` antes de gravar (SEC-5 item 4: botão e action usam a mesma
 * função de permissão). O banco (migration 0112) já nega o leitor; o guard dá
 * a mensagem clara `SO_CONSULTA` em vez do erro do Postgres.
 *
 * A varredura é estática: cada `export async function` de um arquivo
 * `"use server"` precisa conter `podeEscrever(` (direto ou por helper local do
 * mesmo arquivo que o contenha) — ou estar na allowlist de LEITURA abaixo.
 */
import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

const RAIZ = path.resolve(__dirname, "..");

/** Actions que só leem/validam (não gravam). Cada entrada precisa de justificativa. */
const LEITURA: Record<string, Record<string, string>> = {
  "campo/actions.ts": {
    consultarTicketAction: "consulta lote pelo ticket do QR",
  },
  "fichas/nova/actions.ts": {
    consultarEquipamentoAction: "busca equipamento por código/QR",
  },
  "nfe/actions.ts": {
    validateUpload: "valida assinatura/tamanho do PDF, sem gravar",
  },
  "nc/actions.ts": {
    ocorrenciasNcAction: "lê as ocorrências (comentários e cargas) da NC para o painel (DECISÃO-82)",
    conversaNcAction: "lê os comentários e os anexos da NC para o painel",
    linhaDoTempoNcAction: "lê a linha do tempo da NC para o painel",
  },
  "minhas-tarefas/actions.ts": {
    carregarDetalheTarefaAction: "carrega detalhe do card para o modal",
  },
  "sondagens/importar_actions.ts": {
    analisarImportacaoAction: "só analisa a planilha; a gravação é confirmarImportacaoAction",
  },
};

/**
 * Action → função de permissão EQUIVALENTE, decidida pelo dono, que vale no lugar de `podeEscrever()` (que barraria
 * quem o dono quis liberar). Lista fechada, uma entrada por action, sempre com o motivo. A guarda confere que a action
 * existe, que a função existe em `lib/auth.ts` e que a action a chama; nada de regex frouxo.
 * Prova da equivalência (leitor recusado, papéis liberados): `aplicacoes/__tests__/actions_registrar.test.ts`
 * (action) e `lib/__tests__/auth_pode_gerir_aplicacao.test.ts` (função) e os casos C1001 a C1003 da suíte de acesso do banco.
 */
const EQUIVALENTE: Record<string, Record<string, { funcao: string; motivo: string }>> = {
  "fornecedores/actions.ts": {
    alterarHomologacaoLiganteAction: { funcao: "podeAdministrarCliente", motivo: "mais estrita que podeEscrever: só o administrador do cliente homologa fornecedor de ligante (0275)" },
  },
  "equipamentos/actions.ts": {
    createEquipamentoAction: { funcao: "podeGerirEquipamento", motivo: "mais estrita que podeEscrever: mesma função da política equipamento_write" },
    updateEquipamentoAction: { funcao: "podeGerirEquipamento", motivo: "mais estrita que podeEscrever: mesma função da política equipamento_write" },
  },
  "laboratorios/actions.ts": {
    createLaboratorioAction: { funcao: "podeGerirLaboratorio", motivo: "mais estrita que podeEscrever: mesma função da política laboratorio_write" },
    updateLaboratorioAction: { funcao: "podeGerirLaboratorio", motivo: "mais estrita que podeEscrever: mesma função da política laboratorio_write" },
    toggleObraLaboratorioAction: { funcao: "podeHabilitarLaboratorio", motivo: "espelha a política ol_manage: administrador do cliente ou gestor da obra" },
  },
  "jazidas/actions.ts": {
    criarJazidaAction: { funcao: "podeGerirJazida", motivo: "espelha a política jazida_write: administrador do cliente" },
    salvarJazidaAction: { funcao: "podeGerirJazida", motivo: "espelha a política jazida_write: administrador do cliente" },
  },
  "jazidas/ciclo_actions.ts": {
    liberarEtapaAction: { funcao: "podeGerirJazida", motivo: "espelha a política jazida_etapa_write na liberação: administrador do cliente" },
    criarAnaliseAction: { funcao: "podeGerirJazida", motivo: "espelha a política jazida_analise_write: administrador do cliente" },
  },
  "aplicacoes/actions.ts": {
    createAplicacaoAction: {
      funcao: "podeGerirAplicacao",
      motivo:
        "decisão do dono (0204): cadastro manual só do gestor e do administrador; apontador, fiscal, operador e leitor não. `podeEscrever` deixaria o operador passar",
    },
    anexarFotoAction: {
      funcao: "podeAnexarFotoAplicacao",
      motivo:
        "decisão do dono (0189): apontador e fiscal da usina anexam foto só nas aplicações que registraram; a função inclui quem escreve na obra e nega o leitor",
    },
  },
  // 0231 (DECISÃO-365): a reserva é por concessão (não pela obra ativa) e a anulação é só do gestor e do administrador.
  "sondagens/testemunho/etiquetas/actions.ts": {
    reservarCodigosAction: {
      funcao: "podeEscreverConcessao",
      motivo: "0231: reserva de código é por concessão (operador, gestor, administrador); a função nega o leitor, o laboratório, o fiscal e o apontador",
    },
    anularCodigoAction: {
      funcao: "podeAnularCodigoTestemunho",
      motivo: "0231: anular código reservado é só do gestor e do administrador; `podeEscrever` deixaria o operador passar",
    },
  },
  // 0232 (DECISÃO-383/384): reabrir testemunho extraído por engano é só do gestor e do administrador, com motivo.
  // 0244: despachar é por concessão; mudar o que já foi despachado é só do gestor e do administrador.
  "sondagens/testemunho/envios/actions.ts": {
    despacharEnvioAction: {
      funcao: "podeEscreverConcessao",
      motivo: "0244: o envio é por concessão (operador, gestor, administrador); a função nega o leitor, o laboratório, o fiscal e o apontador",
    },
    retirarDoEnvioAction: {
      funcao: "podeCancelarRemessa",
      motivo: "0244: retirar peça de envio despachado é só do gestor e do administrador; `podeEscrever` deixaria o operador passar",
    },
    cancelarEnvioAction: {
      funcao: "podeCancelarRemessa",
      motivo: "0244: cancelar envio é só do gestor e do administrador; `podeEscrever` deixaria o operador passar",
    },
  },
  // 0245: o laboratório recebe, mas não escreve na obra; a ciência do aviso é do gestor. Prova: C1532 a C1537 da suíte de acesso.
  // 0254: amostra colhida. Quem registra e despacha é também o campo; quem recebe é também o laboratório.
  "amostras/actions.ts": {
    registrarAmostraAction: {
      funcao: "podeRegistrarAmostra",
      motivo: "0254 (DECISÃO-475): apontador, fiscal da usina e laboratório também registram; a função inclui quem escreve na obra e nega o leitor",
    },
    corrigirAmostraAction: {
      funcao: "podeRegistrarAmostra",
      motivo: "0254: quem registrou corrige antes do envio; o banco confere a autoria",
    },
    despacharAmostrasAction: {
      funcao: "podeRegistrarAmostra",
      motivo: "0254: o campo despacha o que colheu; o banco nega o laboratório e o leitor",
    },
    cancelarAmostraAction: {
      funcao: "podeCancelarRemessa",
      motivo: "0254: cancelar amostra é só do gestor e do administrador; `podeEscrever` deixaria o operador passar",
    },
    cancelarEnvioAmostraAction: {
      funcao: "podeCancelarRemessa",
      motivo: "0254: cancelar envio é só do gestor e do administrador; `podeEscrever` deixaria o operador passar",
    },
    decidirAmostraAction: {
      funcao: "podeCancelarRemessa",
      motivo: "0254 (DECISÃO-475): decidir sobre amostra com problema é só do gestor e do administrador",
    },
    receberAmostraAction: {
      funcao: "podeReceberRemessa",
      motivo: "0254: o laboratório registra a chegada; a função inclui quem escreve na concessão e nega o leitor",
    },
    abrirFichaDaAmostraAction: {
      funcao: "podePreencherFicha",
      motivo: "0254: o laboratório abre a ficha da amostra, como em /fichas; a função nega o leitor",
    },
  },
  "recebimento/actions.ts": {
    registrarRecebimentoAction: {
      funcao: "podeReceberRemessa",
      motivo: "0245: o laboratório confere as peças do envio; a função inclui quem escreve na concessão e nega o leitor",
    },
    darCienciaAction: {
      funcao: "podeCancelarRemessa",
      motivo: "0245: dar ciência do aviso é só do gestor e do administrador; `podeEscrever` deixaria o operador passar",
    },
    decidirPecaAction: {
      funcao: "podeCancelarRemessa",
      motivo: "0246: decidir sobre a peça danificada é só do gestor e do administrador; `podeEscrever` deixaria o operador passar",
    },
  },
  // 0249: a conta de ligante é por usina. Gerir é do gestor e do administrador; marcar a caminho inclui o operador; receber inclui o fiscal da usina.
  // Prova: `ligantes/__tests__/actions.test.ts`, `lib/__tests__/auth_ligante.test.ts` e a suíte de acesso do banco.
  "ligantes/actions.ts": {
    criarPedidoAction: { funcao: "podeGerirLigante", motivo: "0249: pedir ligante é só do gestor e do administrador; `podeEscrever` deixaria o operador passar" },
    abrirContaAction: { funcao: "podeGerirLigante", motivo: "0255: abrir a conta sem pedido é só do gestor e do administrador, como o pedido" },
    marcarACaminhoAction: { funcao: "podeMarcarLigante", motivo: "0249: marcar caminhão a caminho é do gestor e do operador, não do fiscal; função própria da usina" },
    confirmarChegadaAction: { funcao: "podeReceberLigante", motivo: "0249: o fiscal da usina confirma a chegada, mas não escreve na obra; `podeEscrever` o barraria" },
    corrigirChegadaAction: { funcao: "podeGerirLigante", motivo: "0249: corrigir ou anular chegada é só do gestor e do administrador, com motivo" },
    encerrarPedidoAction: { funcao: "podeGerirLigante", motivo: "0249: encerrar pedido é só do gestor e do administrador, com motivo" },
    cancelarEntregaAction: { funcao: "podeGerirLigante", motivo: "0249: cancelar entrega é só do gestor e do administrador, com motivo" },
    definirMinimoAction: { funcao: "podeGerirLigante", motivo: "0249: o mínimo da conta é só do gestor e do administrador" },
    registrarMedicaoAction: { funcao: "podeReceberLigante", motivo: "0250: o fiscal da usina mede o tanque, mas não escreve na obra; a primeira medição o banco só aceita da gestão" },
    calcularMedicaoAction: { funcao: "podeReceberLigante", motivo: "0253: prévia das toneladas, não grava; é de quem mede, inclusive o fiscal da usina" },
    registrarSaidaDiretaAction: { funcao: "podeReceberLigante", motivo: "0250: o fiscal da usina registra a saída direta, mas não escreve na obra" },
    anularSaidaDiretaAction: { funcao: "podeGerirLigante", motivo: "0250: anular saída direta é só do gestor e do administrador, com motivo" },
    decidirMedicaoAction: { funcao: "podeGerirLigante", motivo: "0251: decidir a diferença da medição é só do gestor e do administrador, com motivo" },
    anularMedicaoAction: { funcao: "podeGerirLigante", motivo: "0251: anular medição é só do gestor e do administrador, com motivo" },
  },
  "sondagens/testemunho_actions.ts": {
    reabrirTestemunhoAction: {
      funcao: "podeReabrirTestemunho",
      motivo: "0232: reabrir testemunho extraído é só do gestor e do administrador; `podeEscreverSondagem` deixaria o operador passar",
    },
  },
  // 0242 (decisão do dono): contestar é justamente de quem só acompanha a obra. A função nega quem escreve nela.
  // Prova: `nc/__tests__/actions_contestacao.test.ts` e os casos C1513 a C1518 da suíte de acesso do banco.
  "nc/actions.ts": {
    contestarNcAction: {
      funcao: "podeContestarNc",
      motivo: "0242: o leitor contesta a NC ou pede a reabertura por escrito, sem mudar a etapa; `podeEscrever` barraria quem o dono liberou",
    },
  },
  // 0227 (DECISÃO-371): o laboratório preenche a ficha, mas não escreve na obra. `podePreencherFicha` inclui quem
  // escreve e nega o leitor; `podeEscrever` barraria o laboratório. O banco guarda igual (política da 0227).
  "fichas/actions.ts": {
    assinarFichaAction: { funcao: "podePreencherFicha", motivo: "0259: o laboratorista responsável assina o laudo; o banco confere quem é; leitor segue negado" },
    ligarEquipamentoFichaAction: { funcao: "podePreencherFicha", motivo: "0227: laboratório liga equipamento na ficha em preenchimento; leitor segue negado" },
    soltarEquipamentoFichaAction: { funcao: "podePreencherFicha", motivo: "0227: laboratório solta equipamento na ficha em preenchimento; leitor segue negado" },
  },
  "fichas/nova/actions.ts": {
    abrirFichaLaboratorioAction: { funcao: "podePreencherFicha", motivo: "0227: laboratório abre ficha escolhendo a obra pelo nome; leitor segue negado" },
  },
  "fichas/[id]/grade/actions.ts": {
    updateFichaLoteAction: { funcao: "podePreencherFicha", motivo: "0227: laboratório liga a ficha ao lote do material; leitor segue negado" },
    updateFichaTracoAction: { funcao: "podePreencherFicha", motivo: "0247: laboratório escolhe a mistura na ficha que abriu; leitor segue negado" },
    updateFichaAmostraAction: { funcao: "podePreencherFicha", motivo: "0254: laboratório liga a amostra na ficha que abriu; leitor segue negado" },
    updateFichaBodyAction: { funcao: "podePreencherFicha", motivo: "0227: laboratório preenche a ficha (rascunho, em coleta, em ensaio); leitor segue negado" },
  },
};

function listarActions(dir: string): string[] {
  const achados: string[] = [];
  for (const nome of readdirSync(dir)) {
    if (nome === "__tests__" || nome === "node_modules") continue;
    const cheio = path.join(dir, nome);
    if (statSync(cheio).isDirectory()) achados.push(...listarActions(cheio));
    else if (/(^|_)actions\.ts$/.test(nome)) achados.push(cheio);
  }
  return achados;
}

interface Funcao {
  nome: string;
  exportada: boolean;
  corpo: string;
}

function funcoesDe(fonte: string): Funcao[] {
  const re = /^(export\s+)?async function (\w+)\s*[<(]/gm;
  const marcas: { nome: string; exportada: boolean; ini: number }[] = [];
  for (let m = re.exec(fonte); m; m = re.exec(fonte)) {
    marcas.push({ nome: m[2], exportada: Boolean(m[1]), ini: m.index });
  }
  return marcas.map((m, i) => ({
    nome: m.nome,
    exportada: m.exportada,
    corpo: fonte.slice(m.ini, marcas[i + 1]?.ini ?? fonte.length),
  }));
}

/** Actions usadas por mais de uma rota moram em `lib/<módulo>/actions.ts` e seguem a mesma regra. */
const COMPARTILHADAS = [path.resolve(RAIZ, "../../lib/tarefa/actions.ts")];

const arquivos = [...listarActions(RAIZ), ...COMPARTILHADAS]
  .map((f) => ({ rel: path.relative(RAIZ, f).split(path.sep).join("/"), fonte: readFileSync(f, "utf8") }))
  .filter((a) => /^\s*["']use server["'];?/m.test(a.fonte));

describe("server actions de escrita checam podeEscrever()", () => {
  it("encontra os arquivos de actions (a varredura não está vazia)", () => {
    expect(arquivos.length).toBeGreaterThanOrEqual(30);
  });

  it("a allowlist só lista funções que existem", () => {
    for (const [rel, fns] of Object.entries(LEITURA)) {
      const arq = arquivos.find((a) => a.rel === rel);
      expect(arq, `${rel} não existe`).toBeDefined();
      const nomes = funcoesDe(arq!.fonte).filter((f) => f.exportada).map((f) => f.nome);
      for (const fn of Object.keys(fns)) expect(nomes, `${rel}: ${fn}`).toContain(fn);
    }
  });

  it("a lista de equivalentes só cita action e função que existem, e a action chama a função", () => {
    const auth = readFileSync(path.resolve(RAIZ, "../../lib/auth.ts"), "utf8");
    for (const [rel, fns] of Object.entries(EQUIVALENTE)) {
      const arq = arquivos.find((a) => a.rel === rel);
      expect(arq, `${rel} não existe`).toBeDefined();
      const funcoes = funcoesDe(arq!.fonte);
      for (const [nome, { funcao, motivo }] of Object.entries(fns)) {
        expect(motivo.length, `${rel}: ${nome} sem motivo`).toBeGreaterThan(10);
        const f = funcoes.find((x) => x.exportada && x.nome === nome);
        expect(f, `${rel}: ${nome} não é action exportada`).toBeDefined();
        expect(auth, `lib/auth.ts não exporta ${funcao}`).toMatch(new RegExp(`export (async )?function ${funcao}\\(`));
        expect(f!.corpo, `${rel}: ${nome} não chama ${funcao}`).toContain(`${funcao}(`);
      }
    }
  });

  for (const { rel, fonte } of arquivos) {
    const funcoes = funcoesDe(fonte);
    const helpersGuardados = funcoes
      .filter((f) => !f.exportada && (f.corpo.includes("podeEscrever(") || f.corpo.includes("podeEscreverSondagem(")))
      .map((f) => f.nome);
    for (const f of funcoes.filter((x) => x.exportada)) {
      if (LEITURA[rel]?.[f.nome]) continue;
      const equivalente = EQUIVALENTE[rel]?.[f.nome];
      it(`${rel} › ${f.nome} checa podeEscrever${equivalente ? ` (ou a equivalente ${equivalente.funcao})` : ""}`, () => {
        // T-250: a usina exige mais que `podeEscrever` (admin do cliente ou gestor da obra):
        // `podeGerirUsina` é a função compartilhada mais estrita, vale no lugar dela.
        // T-281 J2: as actions de furo julgam pela concessão do furo (`podeEscreverSondagem`), não pela obra ativa.
        const direto =
          f.corpo.includes("podeEscrever(") || f.corpo.includes("podeGerirUsina(") || f.corpo.includes("podeEscreverSondagem(");
        const viaHelper = helpersGuardados.some((h) => new RegExp(`\\b${h}\\(`).test(f.corpo));
        const viaEquivalente = Boolean(equivalente && f.corpo.includes(`${equivalente.funcao}(`));
        expect(direto || viaHelper || viaEquivalente).toBe(true);
      });
    }
  }
});
