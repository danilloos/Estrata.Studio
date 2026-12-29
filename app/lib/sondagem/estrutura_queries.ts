import "server-only";
import { lerPaginado } from "@/lib/db/paginar";
import { chaveRodovia } from "@/lib/domain/sondagem/cota";
import { gruposNoIntervalo, selecionarPontos, type PontoLeve } from "@/lib/domain/sondagem/faixa_estrutura";
import { montarEstruturas, type CamadaEstrutura, type GrupoEstrutura } from "@/lib/domain/sondagem/janela_estrutura";
import { logger } from "@/lib/logger";
import { createServerClient } from "@/lib/supabase-server";

/**
 * Estrutura do pavimento num intervalo do perfil da rodovia: janelas e testemunhos com km, pelo client RLS. Lê todos os pontos da
 * concessão (sem camadas) e só depois as camadas dos que contam no intervalo. Falha de leitura devolve `ok: false`.
 */
export interface EstruturaDoPerfil {
  grupos: GrupoEstrutura[];
  /** Código do furo por id. */
  codigos: Record<string, string>;
  /** Códigos no intervalo sem camada, ou com camada sem função: não entram na faixa. */
  semFuncao: string[];
  /** Códigos no intervalo com a rodovia sem o estado: o km se repete entre estados, então não entram. */
  semEstado: string[];
}
export type LeituraEstrutura = { ok: true; dados: EstruturaDoPerfil } | { ok: false };

const LOTE = 100;
type Linha = Record<string, unknown>;
type Ponto = PontoLeve & { codigo: string };
const texto = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
/** Metros para cm, sem o resto da conta em ponto flutuante. */
const cm = (de: unknown, ate: unknown) => Math.round((Number(ate) - Number(de)) * 10000) / 100;

export async function carregarEstruturaPerfil(projetoId: string, eixo: { rodovia: string; uf: string }, de: number, ate: number): Promise<LeituraEstrutura> {
  const supabase = await createServerClient();
  const leitura = await lerPaginado<Linha>(
    () =>
      supabase
        .from("sondagem")
        .select("id, codigo, tipo, status, rodovia, km, lado, pav_pista, pav_tipo_pista, pav_faixa, pav_sentido, criado_em")
        .eq("projeto_id", projetoId)
        .in("tipo", ["pavimento", "testemunho"])
        .not("km", "is", null)
        .not("rodovia", "is", null),
    ["id"]
  );
  if (!leitura.ok) {
    logger.warn({ err: leitura.error }, "[sondagem.carregarEstruturaPerfil] sondagem");
    return { ok: false };
  }

  // O eixo pode trazer o estado no nome ("BR-000/UF", como na malha) ou só na coluna.
  const semUf = chaveRodovia(eixo.rodovia.split("/")[0]);
  const comUf = chaveRodovia(`${semUf}/${eixo.uf}`);
  const noIntervalo = (km: number) => km >= de && km <= ate;
  const semEstado = leitura.rows.filter((l) => chaveRodovia(String(l.rodovia)) === semUf && noIntervalo(Number(l.km))).map((l) => String(l.codigo)).sort();
  const pontos: Ponto[] = leitura.rows
    .filter((l) => chaveRodovia(String(l.rodovia)) === comUf)
    .map((l) => ({
      id: String(l.id),
      codigo: String(l.codigo),
      origem: l.tipo === "testemunho" ? "testemunho" : "janela",
      projetoId,
      rodovia: comUf,
      km: Number(l.km),
      via: texto(l.pav_pista),
      faixa: texto(l.pav_faixa),
      lado: texto(l.lado),
      tipoPista: texto(l.pav_tipo_pista),
      sentido: texto(l.pav_sentido),
      conferida: l.status === "conferida",
      // Não é `atualizado_em`: ele muda a cada tentativa de gravar camada, e corrigir uma janela antiga não a torna a mais nova.
      recenciaEm: String(l.criado_em),
    }));

  // Vizinha sem camada aproveitável não serve de ponta da transição: procura mais longe, dobrando o alcance a cada volta.
  const camadas = new Map<string, CamadaEstrutura[] | null>();
  const validos = () => pontos.filter((p) => camadas.get(p.id) !== null);
  for (let vizinhos = 1; selecionarPontos(validos(), de, ate).some((p) => !camadas.has(p.id)); vizinhos *= 2) {
    const ids = selecionarPontos(validos(), de, ate, vizinhos).map((p) => p.id).filter((id) => !camadas.has(id));
    for (let i = 0; i < ids.length; i += LOTE) {
      const lote = ids.slice(i, i + LOTE);
      const r = await lerPaginado<Linha>(
        () => supabase.from("sondagem_camada").select("id, sondagem_id, prof_de_m, prof_ate_m, funcao_pavimento, material_pavimento, material_pavimento_cod").in("sondagem_id", lote),
        ["sondagem_id", "prof_de_m", "id"]
      );
      if (!r.ok) {
        logger.warn({ err: r.error }, "[sondagem.carregarEstruturaPerfil] sondagem_camada");
        return { ok: false };
      }
      for (const id of lote) {
        const linhas = r.rows.filter((l) => l.sondagem_id === id);
        const completa = linhas.length > 0 && linhas.every((l) => texto(l.funcao_pavimento));
        camadas.set(
          id,
          completa
            ? linhas.map((l) => ({
                funcao: String(l.funcao_pavimento),
                materialCod: texto(l.material_pavimento_cod),
                materialTexto: texto(l.material_pavimento),
                espessuraCm: cm(l.prof_de_m, l.prof_ate_m),
              }))
            : null
        );
      }
    }
  }

  const usados = selecionarPontos(validos(), de, ate);
  const grupos = gruposNoIntervalo(montarEstruturas(usados.map((p) => ({ ...p, camadas: camadas.get(p.id) ?? [] }))), de, ate);
  return {
    ok: true,
    dados: {
      grupos,
      codigos: Object.fromEntries(usados.map((p) => [p.id, p.codigo])),
      semFuncao: pontos.filter((p) => camadas.get(p.id) === null && noIntervalo(p.km)).map((p) => p.codigo).sort(),
      semEstado,
    },
  };
}
