/**
 * Definição MAIS RECENTE de uma restrição CHECK: lê `0001_base.sql` e as migrations seguintes em ordem e
 * devolve a última linha que define `CONSTRAINT <nome> CHECK`. Migration nova que troque a lista passa a ser
 * a lida sem mudar o teste (modelo: `ver_relatorios_paridade_sql.test.ts`). A linha da restrição precisa
 * caber numa linha só, como no `pg_dump` da base.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { MIGRATIONS_DIR, literais } from "./base_sql";

export function linhaMaisRecenteDaRestricao(nome: string, dir: string = MIGRATIONS_DIR): { arquivo: string; linha: string } {
  const arquivos = readdirSync(dir).filter((f) => /^\d{4}_.*\.sql$/.test(f)).sort().reverse();
  const padrao = new RegExp(`constraint\\s+${nome}\\s+check`, "i");
  for (const arquivo of arquivos) {
    const linhas = readFileSync(join(dir, arquivo), "utf8").split("\n");
    for (let i = linhas.length - 1; i >= 0; i--) {
      if (padrao.test(linhas[i])) return { arquivo, linha: linhas[i].trim() };
    }
  }
  throw new Error(`Restrição ${nome} não encontrada nas migrations`);
}

/** Os valores literais da última definição da restrição `nome`. */
export function literaisMaisRecentesDaRestricao(nome: string, dir?: string): string[] {
  return literais(linhaMaisRecenteDaRestricao(nome, dir).linha);
}
