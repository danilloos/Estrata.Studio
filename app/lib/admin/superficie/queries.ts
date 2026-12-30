import "server-only";
import { createServerClient } from "@/lib/supabase-server";
import { logger } from "@/lib/logger";
import type { SuperficieEstado, SuperficieFase, SuperficieTipo } from "@/lib/cadastro/superficie/schema";
import {
  LIMITE_PADRAO,
  fusoDoSrid,
  type ArquivoLinha,
  type ClienteUso,
  type PainelSuperficies,
  type SuperficieLinha,
} from "./schema";

/**
 * Leitura da tela `/admin/superficies` (com o cliente de dados do usuário: RLS ligada).
 * O administrador do cliente lê também a superfície anulada e os arquivos dela (migration 0222), por isso o uso do teto é
 * exato. Os blocos e ladrilhos da anulada seguem escondidos, e `superficie_resumo` não lê anulada: o espaço dos blocos dela fica fora.
 * Falha de leitura LANÇA: a página mostra o erro em palavras, em vez de uma lista vazia que pareceria "nada carregado".
 */

interface LinhaSuperficie {
  id: string;
  tipo: SuperficieTipo;
  nome: string;
  versao: number;
  estado: SuperficieEstado;
  srid: number;
  datum_vertical: string;
  dt_levantamento: string | null;
  anulada_em: string | null;
  anulada_por: string | null;
  anulada_motivo: string | null;
}

interface LinhaArquivo {
  id: string;
  superficie_id: string;
  nome: string;
  dt_levantamento: string | null;
  fase: SuperficieFase;
  pontos_esperados: number | string;
  pontos_gravados: number | string;
  blocos_gravados: number;
  criado_por: string;
  criado_em: string;
  objeto_conferido_em: string | null;
}

const COLUNAS_SUPERFICIE = "id, tipo, nome, versao, estado, srid, datum_vertical, dt_levantamento, anulada_em, anulada_por, anulada_motivo";
const COLUNAS_ARQUIVO =
  "id, superficie_id, nome, dt_levantamento, fase, pontos_esperados, pontos_gravados, blocos_gravados, criado_por, criado_em, objeto_conferido_em";

function falhou(onde: string, err: unknown): never {
  logger.warn({ err }, `[admin.superficie.${onde}]`);
  throw new Error(`Falha ao ler ${onde}.`);
}

/** Painel de uma concessão. `tenantId` nulo (sem cliente efetivo) cai no teto padrão. */
export async function lerPainelSuperficies(projetoId: string, tenantId: string | null): Promise<PainelSuperficies> {
  const supabase = await createServerClient();

  const [sup, arqProjeto, arqCliente, limite] = await Promise.all([
    supabase.from("superficie").select(COLUNAS_SUPERFICIE).eq("projeto_id", projetoId).order("criado_em", { ascending: false }),
    supabase.from("superficie_arquivo").select(COLUNAS_ARQUIVO).eq("projeto_id", projetoId).order("criado_em", { ascending: true }),
    // Todo arquivo que a RLS entrega ao cliente, de qualquer concessão dele: é a base do uso do teto.
    supabase.from("superficie_arquivo").select("pontos_esperados, pontos_gravados"),
    tenantId
      ? supabase.from("superficie_limite").select("max_pontos_arquivo, max_pontos_cliente").eq("tenant_id", tenantId).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ]);
  if (sup.error) falhou("as superfícies", sup.error);
  if (arqProjeto.error) falhou("os arquivos", arqProjeto.error);
  if (arqCliente.error) falhou("os pontos do cliente", arqCliente.error);
  if (limite.error) falhou("o teto de pontos", limite.error);

  const superficies = (sup.data ?? []) as unknown as LinhaSuperficie[];
  const arquivos = (arqProjeto.data ?? []) as unknown as LinhaArquivo[];

  const ids = [...new Set([...arquivos.map((a) => a.criado_por), ...superficies.map((s) => s.anulada_por).filter((id): id is string => Boolean(id))])];
  const nomes = new Map<string, string>();
  if (ids.length > 0) {
    const { data, error } = await supabase.from("app_user").select("id, nome").in("id", ids);
    if (error) falhou("quem abriu os arquivos e quem anulou", error);
    for (const u of (data ?? []) as { id: string; nome: string | null }[]) if (u.nome) nomes.set(u.id, u.nome);
  }

  const resumos = await Promise.all(
    superficies.map(async (s) => {
      // `superficie_resumo` recusa a anulada (42501): ela não entra no espaço dos blocos.
      if (s.anulada_em !== null) return 0;
      const { data, error } = await supabase.rpc("superficie_resumo", { p_superficie: s.id });
      if (error) falhou("o resumo da superfície", error);
      const r = (data ?? {}) as { bytes_blocos?: number | string; bytes_blocos_em_carga?: number | string };
      return Number(r.bytes_blocos ?? 0) + Number(r.bytes_blocos_em_carga ?? 0);
    }),
  );

  const linhas: SuperficieLinha[] = superficies.map((s, i) => {
    const seus: ArquivoLinha[] = arquivos
      .filter((a) => a.superficie_id === s.id)
      .map((a) => ({
        id: a.id,
        nome: a.nome,
        dtLevantamento: a.dt_levantamento,
        fase: a.fase,
        pontosEsperados: Number(a.pontos_esperados),
        pontosGravados: Number(a.pontos_gravados),
        blocosGravados: a.blocos_gravados,
        abertoPor: nomes.get(a.criado_por) ?? null,
        criadoEm: a.criado_em,
        objetoConferidoEm: a.objeto_conferido_em,
      }));
    return {
      id: s.id,
      tipo: s.tipo,
      nome: s.nome,
      versao: s.versao,
      estado: s.estado,
      anulada: s.anulada_em !== null,
      anuladaEm: s.anulada_em ?? null,
      anuladaPor: (s.anulada_por && nomes.get(s.anulada_por)) || null,
      anuladaMotivo: s.anulada_motivo ?? null,
      fuso: fusoDoSrid(s.srid),
      datumVertical: s.datum_vertical,
      dtLevantamento: s.dt_levantamento,
      arquivosCompletos: seus.filter((a) => a.fase === "completo").length,
      arquivosEmCarga: seus.filter((a) => a.fase !== "completo").length,
      pontosGravados: seus.reduce((t, a) => t + a.pontosGravados, 0),
      bytesBlocos: resumos[i],
      arquivos: seus,
    };
  });

  const doCliente = (arqCliente.data ?? []) as unknown as { pontos_esperados: number | string; pontos_gravados: number | string }[];
  const lim = limite.data as { max_pontos_arquivo: number | string; max_pontos_cliente: number | string } | null;
  const cliente: ClienteUso = {
    pontosEsperados: doCliente.reduce((t, a) => t + Number(a.pontos_esperados), 0),
    pontosGravados: doCliente.reduce((t, a) => t + Number(a.pontos_gravados), 0),
    tetoArquivo: lim ? Number(lim.max_pontos_arquivo) : LIMITE_PADRAO.pontosArquivo,
    tetoCliente: lim ? Number(lim.max_pontos_cliente) : LIMITE_PADRAO.pontosCliente,
    padrao: lim === null,
  };

  return { superficies: linhas, cliente };
}
