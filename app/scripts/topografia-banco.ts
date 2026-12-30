// Conexão real do comando de topografia: Postgres direto (dono do banco), agindo EM NOME de um administrador do cliente.
//
// Como: cada chamada (ou o conjunto de gravações de `transacao`, para vários eixos de uma vez) roda numa transação em que (1) `request.jwt.claims` recebe só {role, aud, sub} do administrador
// informado (`set_config(..., true)`, vale só até o fim da transação) e (2) o papel muda para `authenticated`
// (`set local role`). É o mesmo mecanismo que a suíte `db/tests/rls_isolation_test.sql` e a Data API usam. As funções
// `cadastro_topografia_*` ficam como estão: `auth.uid()` devolve o administrador, `is_tenant_admin()` e as conferências de
// eixo/cliente/concessão da `fn_topografia_contexto` valem de verdade, e a linha de `auditoria` sai com o administrador
// como autor. Se o usuário informado não for administrador do cliente do eixo, o banco responde 42501.
import postgres, { type Sql } from "postgres";
import type { Banco, Gravador, LinhaConferencia, ParametrosConferir, ParametrosGravar, RetornoGravar } from "./topografia-comando";

type Tx = Parameters<Parameters<Sql["begin"]>[1]>[0];

async function gravarEm(tx: Tx, p: ParametrosGravar): Promise<RetornoGravar> {
  const linhas = await tx`select public.cadastro_topografia_gravar(
             ${p.projetoId}::uuid, ${p.eixoId}::uuid, ${tx.json(p.pontos as never)}::jsonb,
             ${p.fuso}::integer, ${p.hemisferio}::text, ${p.justificativa}::text,
             ${p.fonteRef}::text, ${p.datumVertical}::text, ${p.dtLevantamento}::date, ${p.limiteM}::numeric) as r`;
  return linhas[0].r as RetornoGravar;
}

export function bancoEmNomeDoAdministrador(sql: Sql, adminId: string): Banco {
  const claims = JSON.stringify({ role: "authenticated", aud: "authenticated", sub: adminId });
  const comoAdmin = <T>(f: (tx: Tx) => Promise<T>): Promise<T> =>
    sql.begin(async (tx) => {
      await tx`select set_config('request.jwt.claims', ${claims}, true)`;
      await tx.unsafe("set local role authenticated");
      return f(tx);
    }) as Promise<T>;

  return {
    async conferir(p: ParametrosConferir): Promise<LinhaConferencia[]> {
      const linhas = await comoAdmin((tx) =>
        tx`select * from public.cadastro_topografia_conferir(
             ${p.projetoId}::uuid, ${p.eixoId}::uuid, ${tx.json(p.pontos as never)}::jsonb,
             ${p.fuso}::integer, ${p.hemisferio}::text, ${p.limiteM}::numeric)`,
      );
      const n = (x: unknown) => (x === null || x === undefined ? null : Number(x));
      return linhas.map((l) => ({
        indice: Number(l.indice),
        kmConc: n(l.km_conc),
        kmSnv: n(l.km_snv),
        trechoSnv: (l.trecho_snv as string | null) ?? null,
        distanciaM: n(l.distancia_m),
        aceito: Boolean(l.aceito),
        motivo: (l.motivo as string | null) ?? null,
        jaExiste: Boolean(l.ja_existe),
      }));
    },
    gravar: (p: ParametrosGravar): Promise<RetornoGravar> => comoAdmin((tx) => gravarEm(tx, p)),
    // Todos os `gravar` de `f` usam a MESMA transação (e a mesma identidade do administrador): se `f` lançar, o `sql.begin` desfaz tudo.
    transacao: <T>(f: (g: Gravador) => Promise<T>): Promise<T> => comoAdmin((tx) => f({ gravar: (p) => gravarEm(tx, p) })),
  };
}

export async function abrirBancoPostgres(url: string, adminId: string): Promise<{ banco: Banco; fechar(): Promise<void> }> {
  // `prepare: false`: compatível com pooler em modo transação. Uma conexão só; o lote vai num parâmetro jsonb.
  // `statement_timeout` próprio (15 min): conferir e gravar um eixo inteiro passa do limite curto que a URL ou o papel do banco possam trazer.
  const sql = postgres(url, { max: 1, prepare: false, onnotice: () => {}, connection: { statement_timeout: 900_000 } });
  return { banco: bancoEmNomeDoAdministrador(sql, adminId), fechar: () => sql.end({ timeout: 5 }) };
}
