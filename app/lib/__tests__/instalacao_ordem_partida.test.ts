/**
 * Instalação em servidor próprio: o primeiro `docker compose up` falhava no `migrar` com "connection refused"
 * ao `db`; o segundo funcionava (visto 3 vezes).
 *
 * Causa: a imagem postgis sobe primeiro um Postgres TEMPORÁRIO só no socket Unix (listen_addresses vazio) para
 * criar o banco e rodar os scripts de inicialização, desliga-o e só então sobe o servidor definitivo, com TCP.
 * `pg_isready` sem `-h` consulta o socket Unix, então ficava "saudável" durante a fase temporária; o `migrar`
 * partia, conectava por TCP em `db:5432` na brecha entre os dois servidores e levava "connection refused".
 * Com `-h 127.0.0.1` o teste só passa quando o servidor definitivo aceita TCP. O `migrar.sh` ainda espera com
 * tentativas, para cobrir qualquer outra brecha.
 */
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const PASTA = path.join(process.cwd(), "..", "deploy", "servidor-proprio");
const compose = fs.readFileSync(path.join(PASTA, "docker-compose.yml"), "utf8");
const migrar = fs.readFileSync(path.join(PASTA, "scripts", "migrar.sh"), "utf8");

function bloco(servico: string): string {
  const m = compose.match(new RegExp(`\\n  ${servico}:\\n([\\s\\S]*?)(?=\\n  [a-z_]+:\\n|\\n# |\\nvolumes:|$)`));
  expect(m, `serviço ${servico} no compose`).not.toBeNull();
  return m![1];
}

describe("ordem de partida do servidor próprio", () => {
  it("migrar só parte com o banco saudável", () => {
    expect(bloco("migrar")).toMatch(/db:\s*\{\s*condition:\s*service_healthy\s*\}/);
  });

  it("o healthcheck do banco testa por TCP, na base certa", () => {
    const hc = bloco("db").match(/healthcheck:[\s\S]*?test:\s*(\[.*\])/);
    expect(hc).not.toBeNull();
    expect(hc![1]).toMatch(/pg_isready[^\]]*-h 127\.0\.0\.1/);
    expect(hc![1]).toMatch(/-d \$\{POSTGRES_DB:-estrata\}/);
  });

  it("migrar.sh espera o banco aceitar conexão antes de migrar", () => {
    const espera = migrar.indexOf("pg_isready");
    expect(espera).toBeGreaterThan(-1);
    expect(espera).toBeLessThan(migrar.indexOf("db/tools/migrate.sh"));
  });
});
