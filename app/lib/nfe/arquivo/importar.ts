import "server-only";
import { detectarMimeArquivo } from "@/lib/anexo/tipo";
import { partesDaChave } from "@/lib/domain/nfe/chave";
import { compararNotas } from "@/lib/domain/nfe/comparar";
import { conferirDestinatario, type ConferenciaDestinatario } from "@/lib/domain/nfe/destinatario";
import { formatCnpj } from "@/lib/domain/format";
import { listarCnpjAceitos } from "@/lib/cnpj_aceito/queries";
import { lerPedidosEmAberto } from "@/lib/ligante_conta/queries";
import { logger } from "@/lib/logger";
import { createServerClient } from "@/lib/supabase-server";
import { resolveTenantId } from "@/lib/tenant";
import {
  acharFornecedoresPorCnpj,
  buscarNotaRepetida,
  enviarOriginalNfe,
  gravarNotaArquivo,
  idsDaObra,
  idsLegiveis,
  registrarAnexoOriginal,
  removerOriginalNfe,
  type TabelaReferencia,
} from "../queries";
import {
  GRAVAR_ARQUIVO_NFE_SCHEMA,
  MSG_COMPLETAR_RECUSADO,
  MSG_CONFIRMAR_DESTINATARIO,
  MSG_DESTINATARIO_SEM_CNPJ,
  MSG_JA_LANCADA_POR_ARQUIVO,
  MSG_LISTA_CNPJ_VAZIA,
  MSG_NOTA_JA_LANCADA,
  msgDestinatarioFora,
  msgEmitenteSemCadastro,
  msgFornecedorNaoHomologado,
  msgSemPedidoEmAberto,
  type AnaliseArquivoNfe,
  type GravarArquivoNfeResultado,
  type GravarArquivoNfeValues,
  type LinhaArquivoNfe,
} from "../schema";
import { lerNoWorker } from "./leitura_worker";

/**
 * Nota fiscal de ligante por arquivo, em duas fases e sem estado no servidor (modelo: `lib/pavimento/monitoracao/importar.ts`).
 *   1. `analisarArquivoNfe`: lê o arquivo, acha a nota repetida, o fornecedor homologado, os pedidos em aberto e confere o destinatário;
 *      devolve a linha da lista, com o hash e a frase que impede gravar, se houver. Não grava.
 *   2. `gravarArquivoNfe`: o navegador reenvia o MESMO arquivo com o hash. O arquivo é lido de novo aqui; nada da linha vale além do
 *      hash e do que a pessoa escolheu ou digitou. Confere de novo o destinatário e o pedido, sobe o original, chama a função do
 *      banco (tudo ou nada; ela liga a nota ao pedido) e, se ela falhar, remove o arquivo enviado.
 * Usina, ligante e fornecedor da nota vêm do pedido, no banco. O fornecedor nunca é criado aqui: só o administrador cadastra e homologa.
 * A função do banco não confere se tanque e local são do cliente: esta camada só passa ids que a própria pessoa consegue ler.
 */

const SEM_CONSULTA = "Não foi possível consultar o banco. Nada foi alterado; tente de novo.";
const SEM_SESSAO = "Não foi possível confirmar sua sessão. Atualize a página; se continuar, saia e entre novamente.";

const AVISO_SO_IMAGEM = "Este PDF não tem texto que dê para ler. Preencha os campos à mão; o arquivo fica guardado como original.";
const AVISO_HOMOLOGACAO = "Nota emitida em ambiente de homologação (teste da Receita, sem valor fiscal). Confira se é a nota certa.";
const AVISO_SEM_PROTOCOLO_XML = "O arquivo não traz o protocolo de autorização da Receita: não dá para confirmar que a nota foi autorizada.";
const AVISO_SEM_PROTOCOLO_PDF = "Do PDF não dá para saber se a nota foi autorizada pela Receita. Confira pela chave de acesso no portal da NF-e.";

const MSG_SEM_CNPJ_EMITENTE = "Não deu para ler o CNPJ do emitente. Lance a nota à mão.";
const MSG_PEDIDO_FORA = "Escolha um pedido em aberto deste fornecedor.";

/** Frase que recusa a nota pelo destinatário; `null` = a nota pode seguir (razão social diferente só pede a confirmação). */
function recusaDoDestinatario(d: ConferenciaDestinatario): string | null {
  if (d.situacao === "lista_vazia") return MSG_LISTA_CNPJ_VAZIA;
  if (d.situacao === "sem_cnpj") return MSG_DESTINATARIO_SEM_CNPJ;
  if (d.situacao === "fora_da_lista") return msgDestinatarioFora(d.cnpj ? formatCnpj(d.cnpj) : "");
  return null;
}

export async function analisarArquivoNfe(obraId: string, bytes: Buffer, nome: string): Promise<AnaliseArquivoNfe> {
  const lida = await lerNoWorker(bytes, nome);
  if (!lida.ok) return { ok: false, error: lida.erro };
  const { nota } = lida;
  const cnpj = nota.emitente.emitente_cnpj;

  let repetida: LinhaArquivoNfe["repetida"] = null;
  let fornecedores: Awaited<ReturnType<typeof acharFornecedoresPorCnpj>> = [];
  let destinatario: ConferenciaDestinatario | null = null;
  let pedidos: LinhaArquivoNfe["pedidos"] = [];
  try {
    const achada = await buscarNotaRepetida(obraId, {
      chave: nota.cabecalho.chave_acesso || null,
      numero: nota.cabecalho.numero || null,
      cnpj,
    });
    if (achada) {
      repetida = {
        id: achada.nota.id,
        numero: achada.nota.numero,
        criterio: achada.criterio,
        naObraAtiva: achada.nota.obra_id === obraId,
        origem: achada.nota.origem ?? "manual",
        diferencas: compararNotas(nota, achada.nota),
      };
    }
    fornecedores = await acharFornecedoresPorCnpj(cnpj);
    // PDF só de imagem não foi lido: sem destinatário para conferir e sem emitente para achar pedido (a pessoa escolhe na tela).
    if (!lida.soImagem) {
      const aceitos = await listarCnpjAceitos();
      if (!aceitos) return { ok: false, error: SEM_CONSULTA };
      destinatario = conferirDestinatario(nota.destinatario, aceitos);
      if (!repetida) {
        const lidos = await lerPedidosEmAberto(
          obraId,
          fornecedores.filter((f) => f.homologado).map((f) => f.id)
        );
        if (!lidos.ok) return { ok: false, error: lidos.error };
        pedidos = lidos.pedidos;
      }
    }
  } catch (e) {
    logger.warn({ err: e, obraId }, "[nfe.importar] analisar");
    return { ok: false, error: SEM_CONSULTA };
  }

  const homologado = fornecedores.find((f) => f.homologado);
  const fornecedor = homologado ?? fornecedores[0] ?? null;
  // A primeira frase que vale: destinatário, depois emitente, depois fornecedor, depois pedido. Nota repetida só confere o destinatário.
  let bloqueio: string | null = destinatario ? recusaDoDestinatario(destinatario) : null;
  if (!bloqueio && !lida.soImagem && !repetida) {
    if (!cnpj) bloqueio = MSG_SEM_CNPJ_EMITENTE;
    else if (!fornecedor) bloqueio = msgEmitenteSemCadastro(formatCnpj(cnpj));
    else if (!homologado) bloqueio = msgFornecedorNaoHomologado(fornecedor.nome);
    else if (pedidos.length === 0) bloqueio = msgSemPedidoEmAberto(homologado.nome);
  }

  const avisos: string[] = [];
  if (lida.soImagem) avisos.push(AVISO_SO_IMAGEM);
  if (nota.cabecalho.homologacao) avisos.push(AVISO_HOMOLOGACAO);
  if (!lida.soImagem && !nota.cabecalho.autorizada) avisos.push(lida.tipo === "xml" ? AVISO_SEM_PROTOCOLO_XML : AVISO_SEM_PROTOCOLO_PDF);

  return {
    ok: true,
    arquivo: nome,
    tipo: lida.tipo,
    hash: lida.hash,
    soImagem: lida.soImagem,
    nota,
    camposNaoLidos: nota.camposNaoLidos,
    avisos,
    fornecedor,
    pedidos,
    destinatario,
    bloqueio,
    repetida,
  };
}

const NAO_ACHADO: Record<TabelaReferencia, string> = {
  tanque_ligante: "Tanque não encontrado. Atualize a página e escolha de novo.",
  local_entrega: "Local de entrega não encontrado. Atualize a página e escolha de novo.",
};

/** Tira o que é vazio: a função do banco só recebe o que a nota tem. */
function limpar(o: object): Record<string, unknown> {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== undefined && v !== ""));
}

export interface EntradaGravacao {
  obraId: string;
  userId: string;
  bytes: Buffer;
  nome: string;
  valores: GravarArquivoNfeValues;
}

export async function gravarArquivoNfe(e: EntradaGravacao): Promise<GravarArquivoNfeResultado> {
  const parsed = GRAVAR_ARQUIVO_NFE_SCHEMA.safeParse(e.valores);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Verifique os campos." };
  const v = parsed.data;

  const lida = await lerNoWorker(e.bytes, e.nome);
  if (!lida.ok) return { ok: false, error: lida.erro };
  if (lida.hash !== v.hash) return { ok: false, error: "O arquivo mudou depois da conferência. Confira de novo." };
  const mime = detectarMimeArquivo(e.bytes.subarray(0, 16), e.nome, true);
  if (!mime) return { ok: false, error: "O arquivo não é PDF nem XML. Envie o XML da nota ou o PDF do DANFE." };

  // O arquivo vale; onde ele não trouxe o campo, vale o que a pessoa digitou e, por último, o que a chave de acesso já diz.
  const c = lida.nota.cabecalho;
  const emitente = lida.nota.emitente;
  const chave = c.chave_acesso || v.chave_acesso || null;
  const daChave = chave ? partesDaChave(chave) : null;
  const numero = c.numero || v.numero || daChave?.numero || null;
  const dataNf = c.data_nf || v.data_nf || null;
  const serie = c.serie || v.serie || daChave?.serie || null;
  const modelo = c.modelo || daChave?.modelo || null;
  const cnpj = emitente.emitente_cnpj || v.emitente_cnpj || daChave?.cnpj || null;
  const nomeEmitente = emitente.emitente_nome || v.emitente_nome || null;

  if (v.acao === "criar") {
    if (!numero) return { ok: false, error: "Informe o número da nota." };
    if (!dataNf) return { ok: false, error: "Informe a data da nota (AAAA-MM-DD)." };
  }

  let enviado: string | null = null;
  let gravado = false;
  try {
    // Destinatário: conferido de novo aqui, com a lista de agora. PDF só de imagem não foi lido, não há o que conferir.
    if (!lida.soImagem) {
      const aceitos = await listarCnpjAceitos();
      if (!aceitos) return { ok: false, error: SEM_CONSULTA };
      const destinatario = conferirDestinatario(lida.nota.destinatario, aceitos);
      const recusa = recusaDoDestinatario(destinatario);
      if (recusa) return { ok: false, error: recusa };
      if (destinatario.situacao === "nome_diferente" && !v.destinatario_confirmado) return { ok: false, error: MSG_CONFIRMAR_DESTINATARIO };
    }

    // Só id que a pessoa lê: a função do banco não confere se é do cliente.
    const referencias: [TabelaReferencia, string | undefined][] = [
      ["tanque_ligante", v.tanque_id],
      ["local_entrega", v.local_entrega_id],
    ];
    for (const [tabela, id] of referencias) {
      if (id && !(await idsLegiveis(tabela, [id])).has(id)) return { ok: false, error: NAO_ACHADO[tabela] };
    }

    // A nota que o arquivo repete é achada de novo aqui. Criar não pode ter repetida; completar só vale para ela.
    const achada = await buscarNotaRepetida(e.obraId, { chave, numero, cnpj });
    if (v.acao === "criar" && achada) return { ok: false, error: MSG_NOTA_JA_LANCADA };
    if (v.acao === "completar" && (!achada || achada.nota.id !== v.nota_id)) return { ok: false, error: MSG_COMPLETAR_RECUSADO };
    if (v.acao === "completar" && achada && (achada.nota.origem === "xml" || achada.nota.origem === "pdf")) {
      return { ok: false, error: MSG_JA_LANCADA_POR_ARQUIVO };
    }
    const obraDaNota = achada && v.acao === "completar" ? achada.nota.obra_id : e.obraId;

    // Tanque e local têm de ser da obra da nota (a RLS só garante o cliente).
    const daObra: ["tanque_ligante" | "local_entrega", string | undefined][] = [
      ["tanque_ligante", v.tanque_id],
      ["local_entrega", v.local_entrega_id],
    ];
    for (const [tabela, id] of daObra) {
      if (id && !(await idsDaObra(tabela, [id], obraDaNota)).has(id)) return { ok: false, error: NAO_ACHADO[tabela] };
    }

    // Fornecedor só pelo CNPJ do emitente e só o homologado; nunca é criado aqui.
    const homologados = !lida.soImagem || v.acao === "completar" ? (await acharFornecedoresPorCnpj(cnpj)).filter((f) => f.homologado) : [];

    // Criar: o pedido tem de estar entre os em aberto do fornecedor do emitente (PDF só de imagem: de qualquer fornecedor homologado).
    // O banco confere de novo; aqui a frase sai antes de subir o arquivo.
    if (v.acao === "criar") {
      const lidos = lida.soImagem ? await lerPedidosEmAberto(obraDaNota) : await lerPedidosEmAberto(obraDaNota, homologados.map((f) => f.id));
      if (!lidos.ok) return { ok: false, error: lidos.error };
      if (!lidos.pedidos.some((p) => p.id === v.pedido_id)) return { ok: false, error: MSG_PEDIDO_FORA };
    }

    const supabase = await createServerClient();
    const tenantId = await resolveTenantId(supabase, e.userId);
    if (!tenantId) return { ok: false, error: SEM_SESSAO };

    // Completar: a nota ganha o fornecedor homologado do CNPJ, se ainda não tem (ao criar, o fornecedor vem do pedido).
    const fornecedorId = v.acao === "completar" && !achada?.nota.fornecedor_id ? (homologados[0]?.id ?? null) : null;

    const subiu = await enviarOriginalNfe({ tenantId, obraId: obraDaNota, bytes: e.bytes, nome: e.nome, mime });
    if ("error" in subiu) return { ok: false, error: subiu.error };
    enviado = subiu.path;

    const notaPayload = limpar({
      numero,
      data_nf: dataNf,
      data_chegada: v.data_chegada,
      quantidade_t: v.quantidade_t,
      valor_unitario: v.valor_unitario,
      observacao: v.observacao,
      fornecedor_id: fornecedorId,
      tanque_id: v.tanque_id,
      local_entrega_id: v.local_entrega_id,
      chave_acesso: chave,
      serie,
      modelo,
      emitente_cnpj: cnpj,
      emitente_nome: nomeEmitente,
      destinatario_cnpj: lida.nota.destinatario.destinatario_cnpj,
      destinatario_nome: lida.nota.destinatario.destinatario_nome,
      data_emissao: c.data_emissao,
      natureza_operacao: c.natureza_operacao,
      ...lida.nota.totais,
      ...lida.nota.transporte,
      origem: lida.tipo,
      arquivo_sha256: lida.hash,
    });
    const p = {
      acao: v.acao,
      ...(v.acao === "criar" ? { obra_id: e.obraId, pedido_id: v.pedido_id } : { nota_id: v.nota_id }),
      nota: notaPayload,
      itens: lida.nota.itens.map((i) => limpar(i)),
    };

    const gravou = await gravarNotaArquivo(p, v.acao);
    if (!gravou.ok) {
      await removerOriginalNfe(subiu.path);
      return gravou;
    }
    gravado = true;

    const avisos: string[] = [];
    const anexou = await registrarAnexoOriginal({
      tenantId,
      obraId: obraDaNota,
      notaId: gravou.id,
      userId: e.userId,
      path: subiu.path,
      nome: e.nome,
      mime,
      tamanho: e.bytes.length,
    });
    if (!anexou) {
      await removerOriginalNfe(subiu.path);
      avisos.push("A nota foi gravada, mas o arquivo original não foi guardado. Anexe o arquivo de novo pelo detalhe da nota.");
    }
    return { ok: true, notaId: gravou.id, acao: v.acao, avisos };
  } catch (err) {
    logger.warn({ err, obraId: e.obraId }, "[nfe.importar] gravar");
    if (enviado && !gravado) await removerOriginalNfe(enviado);
    return { ok: false, error: SEM_CONSULTA };
  }
}
