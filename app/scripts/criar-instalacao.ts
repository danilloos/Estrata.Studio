/**
 * Cria a PRIMEIRA empresa, a primeira concessão e o primeiro administrador de uma instalação nova.
 * Roda com a conexão do dono do banco (`DATABASE_URL_ADMIN`), depois de `db/tools/migrate.sh` e de o
 * serviço de login ter criado o esquema `neon_auth`. Não envia e-mail: imprime um link de uso único
 * para o administrador definir a senha. A lógica está em `lib/instalacao/primeira.ts`; aqui só há
 * leitura de argumentos e texto de saída.
 *
 *   NODE_ENV=production NEXT_PUBLIC_APP_URL=https://app.exemplo.com.br DATABASE_URL_ADMIN="postgresql://…" \
 *   npm run instalacao:criar -- --empresa "Concessionária Exemplo" --slug concessionaria-exemplo \
 *     --concessao "Concessão Exemplo" --admin-nome "Ana Exemplo" --admin-email ana@exemplo.com.br [--dry-run]
 *
 * Poder de plataforma só é concedido quando a instalação ainda não tem administrador da plataforma ativo.
 *
 * Opções: --dry-run (só confere e mostra), --forcar (cria outra empresa mesmo com administrador da
 * plataforma já existente; o administrador criado NÃO ganha poder de plataforma), --novo-link (emite outro link para conta que ainda não definiu a senha).
 */
import { adminSql } from "@/lib/supabase-admin";
import { criarPrimeiraInstalacao, validarArgumentos, type Plano } from "@/lib/instalacao/primeira";

const FLAGS = new Set(["dry-run", "forcar", "novo-link"]);

function lerArgumentos(argv: string[]): Record<string, string | boolean> {
  const out: Record<string, string | boolean> = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) continue;
    const nome = a.slice(2);
    if (FLAGS.has(nome)) out[nome] = true;
    else if (argv[i + 1] !== undefined && !argv[i + 1].startsWith("--")) out[nome] = argv[++i];
  }
  return out;
}

const ROTULO: Record<string, string> = {
  criar: "criar",
  existe: "já existe",
  promover: "promover a administrador",
  corrigir: "corrigir o papel para administrador",
  nenhuma: "não conceder (já existe um)",
};

function descrever(p: Plano): string[] {
  return [
    `  empresa .................. ${ROTULO[p.tenant]}`,
    `  concessão ................ ${ROTULO[p.projeto]}`,
    `  login do administrador ... ${ROTULO[p.login]}`,
    `  usuário do aplicativo .... ${p.login === "criar" ? "criar (administrador da empresa)" : ROTULO[p.appUser]}`,
    `  vínculo com a concessão .. ${ROTULO[p.membership]}`,
    `  administrador da plataforma ${ROTULO[p.plataforma]}`,
  ];
}

async function main(): Promise<number> {
  const lido = validarArgumentos(lerArgumentos(process.argv.slice(2)));
  if (!lido.ok) {
    console.error("Argumentos inválidos:");
    for (const e of lido.erros) console.error(`  - ${e}`);
    console.error(
      'Uso: npm run instalacao:criar -- --empresa "<nome>" --slug <slug> --concessao "<nome>" --admin-nome "<nome>" --admin-email <email> [--dry-run] [--forcar] [--novo-link]',
    );
    return 2;
  }
  if (!process.env.DATABASE_URL_ADMIN && !process.env.NEON_DATABASE_URL) {
    console.error("DATABASE_URL_ADMIN não está definida. Informe a conexão do DONO do banco (a mesma do aplicativo).");
    return 2;
  }

  const sql = adminSql();
  try {
    const r = await criarPrimeiraInstalacao(sql, lido.dados, lido.opcoes);
    if (!r.ok) {
      console.error("Não foi possível continuar:");
      for (const e of r.erros) console.error(`  - ${e}`);
      return 1;
    }
    console.log(r.dryRun ? "Simulação (--dry-run): nada foi gravado. O que seria feito:" : "Resultado:");
    for (const l of descrever(r.plano)) console.log(l);
    if (r.plano.plataforma === "nenhuma") {
      console.log(
        `Esta instalação já tem administrador da plataforma. O usuário criado administra só a empresa ${lido.dados.empresa}.`,
      );
    }
    if (r.enderecoLocal) {
      console.log("Aviso: o endereço da instalação é o de desenvolvimento (http://localhost:3000). Em produção defina NEXT_PUBLIC_APP_URL e NODE_ENV=production.");
    }
    if (!r.dryRun) {
      console.log("Identificadores:");
      if (r.ids.tenant) console.log(`  empresa:   ${r.ids.tenant}`);
      if (r.ids.projeto) console.log(`  concessão: ${r.ids.projeto}`);
      if (r.ids.usuario) console.log(`  usuário:   ${r.ids.usuario}`);
      if (r.plano.semMudanca) console.log("Nada a fazer: esta instalação já está como pedido (nada foi alterado).");
      if (r.link) {
        console.log("Link de uso único para o administrador definir a senha (vale 24 horas; só aparece agora):");
        console.log(`  ${r.link}`);
      } else if (r.plano.link === "ja-ativo") {
        console.log("O administrador já definiu a senha: nenhum link novo.");
      } else if (r.plano.link === "pendente-sem-link") {
        console.log("O administrador ainda não definiu a senha. Para emitir outro link, repita com --novo-link.");
      }
    } else if (r.plano.link === "emitir") {
      console.log("  link de senha ............ seria emitido (vale 24 horas)");
    }
    console.log("Lembrete: configure também o operador da instalação (variáveis INSTALACAO_*, docs/configuracao.md, seção 5). Sem elas, o aceite dos Termos fica recusado e o administrador não consegue definir a senha.");
    return 0;
  } finally {
    await sql.end({ timeout: 5 });
  }
}

main().then(
  (codigo) => process.exit(codigo),
  (err: Error) => {
    console.error(`Falha inesperada: ${err.message}`);
    process.exit(1);
  },
);
