import "server-only";

import type { Sql } from "postgres";

/**
 * Construtor de consultas no formato do PostgREST (`from().select().eq()…`)
 * executado por conexão Postgres DIRETA — SPECS §Migracao-Neon §1, fase M2.
 *
 * Existe porque o Data API do Neon não tem `service_role`: o JWT do Neon Auth
 * sai sempre com `role=authenticated` (medido no M0). As operações
 * privilegiadas do app (área `/admin`, importações) continuam com a mesma
 * API que tinham no `createAdminClient()` do Supabase, mas rodam como o dono
 * do banco, sem RLS.
 *
 * Cobre só o subconjunto que esses caminhos usam: colunas simples (sem embed
 * de relação), filtros `eq/neq/in/is`, `order`, `limit`, `count` com `head`,
 * `insert/update/delete/upsert` com `select()` de retorno, `single/
 * maybeSingle` e `rpc`. Qualquer coisa fora disso lança erro explícito —
 * nunca uma consulta errada em silêncio.
 */

export type DbError = { message: string; code?: string; details?: string | null };
export type DbResult<T> = { data: T; error: DbError | null; count?: number | null };

/**
 * T-246: coluna `geometry` pela conexão direta. O postgres.js manda objeto JS como
 * '[object Object]' (só coluna json/jsonb o recebe certo); o PostGIS lê GeoJSON em
 * texto com SRID 4326. O PostgREST (Data API) fazia essa conversão sozinho.
 * ponytail: por chamada, não no construtor — ele não sabe o tipo da coluna, e
 * stringificar todo objeto gravaria jsonb como string JSON.
 */
export function geometriaParam(geo: unknown): string | null {
  return geo == null ? null : JSON.stringify(geo);
}

const IDENT = /^[a-z_][a-z0-9_]*$/;

function ident(nome: string): string {
  if (!IDENT.test(nome)) {
    throw new Error(`[sql-builder] identificador não suportado: "${nome}"`);
  }
  return nome;
}

function parseCols(cols: string): string[] | "*" {
  const limpo = cols.trim();
  if (limpo === "*" || limpo === "") return "*";
  return limpo.split(",").map((c) => ident(c.trim()));
}

type Op = "select" | "insert" | "update" | "delete" | "upsert";
type Filtro =
  | { tipo: "eq" | "neq"; col: string; valor: unknown }
  | { tipo: "in"; col: string; valores: unknown[] }
  | { tipo: "is"; col: string; valor: null | boolean };

function toDbError(err: unknown): DbError {
  const e = err as { message?: string; code?: string; detail?: string };
  return { message: e?.message ?? String(err), code: e?.code, details: e?.detail ?? null };
}

export class QueryBuilder<T = unknown> implements PromiseLike<DbResult<T>> {
  private op: Op = "select";
  private cols: string[] | "*" = "*";
  private returning: string[] | "*" | null = null;
  private filtros: Filtro[] = [];
  private ordens: { col: string; asc: boolean }[] = [];
  private lim: number | null = null;
  private linhas: Record<string, unknown>[] = [];
  private patch: Record<string, unknown> = {};
  private onConflict: string[] = [];
  private modo: "many" | "single" | "maybe" = "many";
  private contar = false;
  private head = false;

  constructor(private readonly sql: Sql, private readonly tabela: string) {
    ident(tabela);
  }

  select(cols = "*", opts?: { count?: "exact"; head?: boolean }): this {
    const parsed = parseCols(cols);
    if (this.op === "select") this.cols = parsed;
    else this.returning = parsed;
    this.contar = opts?.count === "exact";
    this.head = opts?.head === true;
    return this;
  }

  insert(rows: Record<string, unknown> | Record<string, unknown>[]): this {
    this.op = "insert";
    this.linhas = Array.isArray(rows) ? rows : [rows];
    return this;
  }

  upsert(
    rows: Record<string, unknown> | Record<string, unknown>[],
    opts?: { onConflict?: string }
  ): this {
    this.op = "upsert";
    this.linhas = Array.isArray(rows) ? rows : [rows];
    this.onConflict = (opts?.onConflict ?? "id").split(",").map((c) => ident(c.trim()));
    return this;
  }

  update(patch: Record<string, unknown>): this {
    this.op = "update";
    this.patch = patch;
    return this;
  }

  delete(): this {
    this.op = "delete";
    return this;
  }

  eq(col: string, valor: unknown): this {
    this.filtros.push({ tipo: "eq", col: ident(col), valor });
    return this;
  }

  neq(col: string, valor: unknown): this {
    this.filtros.push({ tipo: "neq", col: ident(col), valor });
    return this;
  }

  in(col: string, valores: readonly unknown[]): this {
    this.filtros.push({ tipo: "in", col: ident(col), valores: [...valores] });
    return this;
  }

  is(col: string, valor: null | boolean): this {
    this.filtros.push({ tipo: "is", col: ident(col), valor });
    return this;
  }

  order(col: string, opts?: { ascending?: boolean }): this {
    this.ordens.push({ col: ident(col), asc: opts?.ascending !== false });
    return this;
  }

  limit(n: number): this {
    this.lim = n;
    return this;
  }

  single(): this {
    this.modo = "single";
    return this;
  }

  maybeSingle(): this {
    this.modo = "maybe";
    return this;
  }

  private where() {
    const sql = this.sql;
    if (this.filtros.length === 0) return sql``;
    const partes = this.filtros.map((f) => {
      if (f.tipo === "eq") return sql`${sql(f.col)} = ${f.valor as never}`;
      if (f.tipo === "neq") return sql`${sql(f.col)} <> ${f.valor as never}`;
      if (f.tipo === "in") {
        if (f.valores.length === 0) return sql`false`;
        return sql`${sql(f.col)} in ${sql(f.valores as never[])}`;
      }
      if (f.valor === null) return sql`${sql(f.col)} is null`;
      return f.valor ? sql`${sql(f.col)} is true` : sql`${sql(f.col)} is false`;
    });
    let w = sql`where ${partes[0]}`;
    for (const p of partes.slice(1)) w = sql`${w} and ${p}`;
    return w;
  }

  private colunas(cols: string[] | "*") {
    return cols === "*" ? this.sql`*` : this.sql(cols);
  }

  private async executar(): Promise<DbResult<T>> {
    const sql = this.sql;
    const t = sql(this.tabela);
    let rows: Record<string, unknown>[] = [];
    let count: number | null = null;

    if (this.op === "select") {
      if (this.contar) {
        const [{ n }] = await sql`select count(*)::int as n from ${t} ${this.where()}`;
        count = n as number;
        if (this.head) return { data: null as T, error: null, count };
      }
      let q = sql`select ${this.colunas(this.cols)} from ${t} ${this.where()}`;
      if (this.ordens.length) {
        const ords = this.ordens.map((o) => (o.asc ? sql`${sql(o.col)} asc` : sql`${sql(o.col)} desc`));
        let ob = sql`order by ${ords[0]}`;
        for (const o of ords.slice(1)) ob = sql`${ob}, ${o}`;
        q = sql`${q} ${ob}`;
      }
      if (this.lim !== null) q = sql`${q} limit ${this.lim}`;
      rows = await q;
    } else {
      const ret = this.returning ? sql`returning ${this.colunas(this.returning)}` : sql``;
      if (this.op === "insert" || this.op === "upsert") {
        if (this.linhas.length === 0) return { data: [] as T, error: null };
        const keys = [...new Set(this.linhas.flatMap((l) => Object.keys(l)))].map(ident);
        const normal = this.linhas.map((l) =>
          Object.fromEntries(keys.map((k) => [k, l[k] === undefined ? null : l[k]]))
        );
        if (this.op === "insert") {
          rows = await sql`insert into ${t} ${(sql as any)(normal, keys)} ${ret}`;
        } else {
          const set = keys.filter((k) => !this.onConflict.includes(k));
          const upd = set.length
            ? sql`do update set ${set
                .map((k) => sql`${sql(k)} = excluded.${sql(k)}`)
                .reduce((a, b) => sql`${a}, ${b}`)}`
            : sql`do nothing`;
          rows = await sql`insert into ${t} ${(sql as any)(normal, keys)} on conflict (${sql(this.onConflict)}) ${upd} ${ret}`;
        }
      } else if (this.op === "update") {
        const keys = Object.keys(this.patch).filter((k) => this.patch[k] !== undefined).map(ident);
        if (this.filtros.length === 0) throw new Error("[sql-builder] update sem filtro recusado");
        rows = await sql`update ${t} set ${sql(this.patch as never, keys)} ${this.where()} ${ret}`;
      } else {
        if (this.filtros.length === 0) throw new Error("[sql-builder] delete sem filtro recusado");
        rows = await sql`delete from ${t} ${this.where()} ${ret}`;
      }
      if (!this.returning) return { data: null as T, error: null, count };
    }

    const plain = rows.map((r) => ({ ...r }));
    if (this.modo === "many") return { data: plain as T, error: null, count };
    if (plain.length > 1) {
      return { data: null as T, error: { message: "mais de uma linha retornada", code: "PGRST116" } };
    }
    if (plain.length === 0 && this.modo === "single") {
      return { data: null as T, error: { message: "nenhuma linha retornada", code: "PGRST116" } };
    }
    return { data: (plain[0] ?? null) as T, error: null, count };
  }

  then<R1 = DbResult<T>, R2 = never>(
    ok?: ((v: DbResult<T>) => R1 | PromiseLike<R1>) | null,
    fail?: ((e: unknown) => R2 | PromiseLike<R2>) | null
  ): Promise<R1 | R2> {
    return this.executar()
      .catch((err) => ({ data: null as T, error: toDbError(err) }))
      .then(ok, fail);
  }
}

/** `rpc` posicional por nome de argumento — mesma assinatura do PostgREST. */
export async function rpcDireto<T = unknown>(
  sql: Sql,
  fn: string,
  args: Record<string, unknown> = {}
): Promise<DbResult<T>> {
  try {
    const nomes = Object.keys(args).map(ident);
    const params = nomes.map((n) => sql`${sql(n)} => ${args[n] as never}`);
    const lista = params.length ? params.reduce((a, b) => sql`${a}, ${b}`) : sql``;
    const rows = await sql`select * from ${sql(ident(fn))}(${lista})`;
    const plain = rows.map((r) => ({ ...r }));
    // Função escalar volta numa coluna com o nome da função.
    if (plain.length === 1 && Object.keys(plain[0]).length === 1 && fn in plain[0]) {
      return { data: plain[0][fn] as T, error: null };
    }
    return { data: plain as T, error: null };
  } catch (err) {
    return { data: null as T, error: toDbError(err) };
  }
}
