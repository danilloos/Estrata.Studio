// Conexão real do comando da superfície: Postgres direto (dono do banco), agindo EM NOME de um administrador do cliente, como em
// `topografia-banco.ts`: cada chamada roda numa transação em que `request.jwt.claims` recebe só {role, aud, sub} do administrador
// (`set_config(..., true)`, vale até o fim da transação) e o papel muda para `authenticated` (`set local role`). Assim `auth.uid()`,
// `is_tenant_admin()` e a conferência de "quem abriu o arquivo" (migration 0216) valem de verdade, e a auditoria sai com o administrador.
// Só a medida de tamanho usa a conexão do dono, sem trocar de papel.
import postgres, { type Sql } from "postgres";
import type { BancoSuperficie, ItemBloco, ParametrosRegistrar, RetornoConcluir, RetornoLote, RetornoRegistrar } from "./superficie-comando";

type Tx = Parameters<Parameters<Sql["begin"]>[1]>[0];

export function bancoSuperficieEmNomeDoAdministrador(sql: Sql, adminId: string): BancoSuperficie {
  const claims = JSON.stringify({ role: "authenticated", aud: "authenticated", sub: adminId });
  const comoAdmin = <T>(f: (tx: Tx) => Promise<T>): Promise<T> =>
    sql.begin(async (tx) => {
      await tx`select set_config('request.jwt.claims', ${claims}, true)`;
      await tx.unsafe("set local role authenticated");
      return f(tx);
    }) as Promise<T>;

  return {
    async contexto(superficieId: string) {
      const [l] = await comoAdmin((tx) => tx`select tenant_id, srid, datum_vertical, tipo from public.superficie where id = ${superficieId}::uuid`);
      return l ? { tenantId: l.tenant_id as string, srid: Number(l.srid), datumVertical: l.datum_vertical as string, tipo: l.tipo as string } : null;
    },
    async registrar(p: ParametrosRegistrar): Promise<RetornoRegistrar> {
      const [l] = await comoAdmin(
        (tx) => tx`select public.superficie_arquivo_registrar(
             ${p.superficieId}::uuid, ${p.nome}::text, ${p.sha256Original}::text, ${p.tamanhoOriginal}::bigint, ${p.sha256Comprimido}::text, ${p.tamanhoComprimido}::bigint,
             ${p.chaveS3}::text, ${p.pontosEsperados}::bigint, ${p.fuso}::integer, ${p.hemisferio}::text, ${p.datumVertical}::text, ${p.dtLevantamento}::date, ${tx.json(p.resumo as never)}::jsonb) as r`,
      );
      const r = l.r as { arquivo_id: string; situacao: RetornoRegistrar["situacao"]; fase: string; lotes_blocos_ok: number };
      return { arquivoId: r.arquivo_id, situacao: r.situacao, fase: r.fase, lotesBlocosOk: Number(r.lotes_blocos_ok) };
    },
    async arquivoGuardado(arquivoId: string) {
      // Na mesma transação do administrador (RLS): o resumo e o tamanho do gzip que o banco guardou ao registrar o arquivo.
      const [l] = await comoAdmin(
        (tx) => tx`select encode(sha256_comprimido, 'hex') as sha, tamanho_comprimido as tamanho, to_char(dt_levantamento, 'YYYY-MM-DD') as dt, ladrilhos_gravados as ladrilhos from public.superficie_arquivo where id = ${arquivoId}::uuid`,
      );
      return l ? { sha256Comprimido: (l.sha as string | null) ?? null, tamanhoComprimido: l.tamanho === null ? null : Number(l.tamanho), dtLevantamento: (l.dt as string | null) ?? null, ladrilhosGravados: Number(l.ladrilhos) } : null;
    },
    async confirmarObjeto(arquivoId: string, tamanho: number, sha256Comprimido: string): Promise<void> {
      await comoAdmin((tx) => tx`select public.superficie_arquivo_objeto_confirmar(${arquivoId}::uuid, ${tamanho}::bigint, ${sha256Comprimido}::text) as r`);
    },
    async gravarLote(arquivoId: string, lote: number, itens: ItemBloco[]): Promise<RetornoLote> {
      const [l] = await comoAdmin((tx) => tx`select public.superficie_blocos_gravar(${arquivoId}::uuid, ${lote}::integer, ${tx.json(itens as never)}::jsonb) as r`);
      const r = l.r as { reenvio: boolean; lotes_blocos_ok: number };
      return { reenvio: r.reenvio, lotesBlocosOk: Number(r.lotes_blocos_ok) };
    },
    async concluir(arquivoId: string, resumo: Record<string, unknown>): Promise<RetornoConcluir> {
      const [l] = await comoAdmin((tx) => tx`select public.superficie_arquivo_concluir(${arquivoId}::uuid, ${tx.json(resumo as never)}::jsonb) as r`);
      const r = l.r as { fase: string; blocos_gravados: number; pontos_gravados: number; bytes_blocos: number };
      return { fase: r.fase, blocosGravados: Number(r.blocos_gravados), pontosGravados: Number(r.pontos_gravados), bytesBlocos: Number(r.bytes_blocos) };
    },
    async medirTamanho() {
      const [l] = await sql`select pg_total_relation_size('public.superficie_bloco') + pg_total_relation_size('public.superficie_ladrilho') as total,
                                   (select count(*) from public.superficie_ladrilho) as ladrilhos,
                                   pg_total_relation_size('public.superficie_ladrilho') as bytes_ladrilhos`;
      return { totalBytes: Number(l.total), ladrilhos: Number(l.ladrilhos), bytesLadrilhos: Number(l.bytes_ladrilhos) };
    },
    fechar: () => sql.end({ timeout: 5 }),
  };
}

export async function abrirBancoSuperficie(url: string, adminId: string): Promise<BancoSuperficie> {
  // `prepare: false`: compatível com pooler em modo transação. Uma conexão só; o lote vai num parâmetro jsonb.
  // `statement_timeout` de 15 min, como na topografia: um lote de 8 MiB com a conferência dos pontos pode passar do limite curto da URL ou do papel.
  const sql = postgres(url, { max: 1, prepare: false, onnotice: () => {}, connection: { statement_timeout: 900_000 } });
  return bancoSuperficieEmNomeDoAdministrador(sql, adminId);
}
