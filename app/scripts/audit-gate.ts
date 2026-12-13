// T-224 F1 — gate do `npm audit` no CI (item 20 do checklist de cibersegurança).
//
// `npm audit` não tem lista de exceção nativa. Este gate lê o JSON do audit,
// reprova alto/crítico e deixa passar só o que consta em `audit-excecoes.json`
// com prazo e motivo. Exceção vencida reprova de novo: o débito não some em
// silêncio. Roda direto no Node 24 (remove tipos sozinho): sem build, sem deps.
//
// Uso (CI): npm audit --omit=dev --json | node scripts/audit-gate.ts
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export interface Excecao {
  pacote: string;
  ghsa: string;
  /** Último dia em que a exceção vale (AAAA-MM-DD, UTC, inclusive). */
  ate: string;
  motivo: string;
}

interface Advisory {
  source?: number;
  name?: string;
  severity: string;
  url: string;
}

export interface AuditJson {
  vulnerabilities: Record<
    string,
    { name: string; severity: string; via: Array<Advisory | string> }
  >;
}

export interface Resultado {
  ok: boolean;
  bloqueios: string[];
  excecoesUsadas: string[];
  excecoesSemUso: string[];
}

const SEVERIDADES_BLOQUEANTES = new Set(["high", "critical"]);
const GHSA_RE = /GHSA-[a-z0-9]{4}-[a-z0-9]{4}-[a-z0-9]{4}/i;

function ghsaDe(url: string): string {
  return url.match(GHSA_RE)?.[0] ?? url;
}

export function avaliarAudit(audit: AuditJson, excecoes: Excecao[], hoje: Date): Resultado {
  const bloqueios: string[] = [];
  const usadas = new Set<string>();
  const vistos = new Set<string>();

  for (const vuln of Object.values(audit.vulnerabilities)) {
    for (const via of vuln.via) {
      // `via` string = dependência transitiva; o advisory aparece no pacote de origem.
      if (typeof via === "string" || !SEVERIDADES_BLOQUEANTES.has(via.severity)) continue;
      const ghsa = ghsaDe(via.url);
      if (vistos.has(ghsa)) continue;
      vistos.add(ghsa);

      const exc = excecoes.find((e) => e.ghsa.toLowerCase() === ghsa.toLowerCase());
      if (!exc) {
        bloqueios.push(`${vuln.name}: ${ghsa} (${via.severity}) sem exceção`);
      } else if (new Date(`${exc.ate}T23:59:59Z`) < hoje) {
        bloqueios.push(`${vuln.name}: ${ghsa} (${via.severity}) exceção vencida em ${exc.ate}`);
      } else {
        usadas.add(ghsa);
      }
    }
  }

  const excecoesSemUso = excecoes
    .map((e) => e.ghsa)
    .filter((g) => !usadas.has(g) && !bloqueios.some((b) => b.includes(g)));

  return { ok: bloqueios.length === 0, bloqueios, excecoesUsadas: [...usadas], excecoesSemUso };
}

function main(): number {
  const audit = JSON.parse(readFileSync(0, "utf8")) as AuditJson;
  const arquivo = fileURLToPath(new URL("../audit-excecoes.json", import.meta.url));
  const excecoes = JSON.parse(readFileSync(arquivo, "utf8")) as Excecao[];
  const r = avaliarAudit(audit, excecoes, new Date());

  for (const g of r.excecoesUsadas) console.log(`exceção em uso: ${g}`);
  for (const g of r.excecoesSemUso) console.log(`aviso: exceção sem uso, pode sair: ${g}`);
  for (const b of r.bloqueios) console.error(`BLOQUEIO: ${b}`);
  return r.ok ? 0 : 1;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  process.exit(main());
}
