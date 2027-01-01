/**
 * Leitura do arquivo-base do banco (`db/migrations/0001_base.sql`) pelos testes de paridade TypeScript × SQL.
 * O arquivo é gerado por `pg_dump`: cada restrição CHECK ocupa uma linha só e cada função começa em
 * `CREATE FUNCTION public.<nome>(`. Migration nova (0002+) que redefine uma lista exige apontar o teste para ela.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

export const MIGRATIONS_DIR = join(__dirname, "../../../db/migrations");
export const BASE_SQL_ARQUIVO = join(MIGRATIONS_DIR, "0001_base.sql");

let cache: string | null = null;

export function baseSql(): string {
  if (cache === null) cache = readFileSync(BASE_SQL_ARQUIVO, "utf8");
  return cache;
}

/** Valores `'a'` de um trecho de SQL, na ordem em que aparecem. */
export function literais(trecho: string): string[] {
  return [...trecho.matchAll(/'([^']*)'/g)].map((m) => m[1]);
}

/** Papéis em uso citados num trecho de SQL. 'owner' continua no enum e nas funções antigas, mas a 0262 não deixa ninguém tê-lo. */
export function papeisEmUso(trecho: string): string[] {
  return literais(trecho).filter((p) => p !== "owner");
}

/** A linha que define a restrição `nome` (CHECK, dentro do CREATE TABLE ou em ALTER TABLE ... ADD CONSTRAINT). */
export function linhaDaRestricao(nome: string, sql: string = baseSql()): string {
  const linha = sql.split("\n").find((l) => l.includes(`CONSTRAINT ${nome} CHECK`));
  if (!linha) throw new Error(`Restrição ${nome} não encontrada no arquivo-base`);
  return linha.trim();
}

/** Os valores literais da restrição CHECK `nome` (lista `IN`/`= ANY (ARRAY[...])`). */
export function literaisDaRestricao(nome: string, sql: string = baseSql()): string[] {
  return literais(linhaDaRestricao(nome, sql));
}

/** O texto da função `public.<nome>` (da linha CREATE FUNCTION até o `$$` que fecha o corpo). */
export function corpoDaFuncao(nome: string, sql: string = baseSql()): string {
  const i = sql.indexOf(`CREATE FUNCTION public.${nome}(`);
  if (i < 0) throw new Error(`Função ${nome} não encontrada no arquivo-base`);
  const abre = sql.indexOf("$$", i);
  const fecha = abre < 0 ? -1 : sql.indexOf("$$", abre + 2);
  return sql.slice(i, fecha < 0 ? undefined : fecha + 2);
}

/** O texto da tabela `public.<nome>` (do CREATE TABLE ao `);`). */
export function textoDaTabela(nome: string, sql: string = baseSql()): string {
  const i = sql.indexOf(`CREATE TABLE public.${nome} (`);
  if (i < 0) throw new Error(`Tabela ${nome} não encontrada no arquivo-base`);
  const fim = sql.indexOf("\n);", i);
  return sql.slice(i, fim < 0 ? undefined : fim + 3);
}
