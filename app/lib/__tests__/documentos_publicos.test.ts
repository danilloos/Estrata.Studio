/**
 * Documentos públicos: o que um estranho precisa para instalar, configurar, atualizar, fazer backup e contribuir
 * existe, os links relativos apontam para arquivos que existem, nenhum documento cita arquivo privado do titular e
 * `docs/configuracao.md` bate com o que o código lê do ambiente.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { describe, it, expect } from "vitest";

const RAIZ = join(__dirname, "../../..");
const ler = (rel: string) => readFileSync(join(RAIZ, rel), "utf8");

const OBRIGATORIOS = [
  "README.md",
  "CONTRIBUTING.md",
  "SECURITY.md",
  "CODE_OF_CONDUCT.md",
  "CHANGELOG.md",
  "docs/instalacao.md",
  "docs/configuracao.md",
  "docs/atualizacao.md",
  "docs/backup.md",
];

function documentos(): string[] {
  const raiz = readdirSync(RAIZ).filter((n) => n.endsWith(".md"));
  const docs = readdirSync(join(RAIZ, "docs"))
    .filter((n) => n.endsWith(".md"))
    .map((n) => `docs/${n}`);
  return [...raiz, ...docs, "deploy/servidor-proprio/README.md", "app/README.md", "db/tests/README.md"].filter((r) =>
    existsSync(join(RAIZ, r)),
  );
}

/** Texto sem blocos de código cercados (os links e os caminhos de exemplo dentro deles não contam). */
function semBlocos(txt: string): string {
  return txt.replace(/```[\s\S]*?```/g, "");
}

describe("documentos públicos", () => {
  it.each(OBRIGATORIOS)("%s existe", (rel) => {
    expect(existsSync(join(RAIZ, rel))).toBe(true);
  });

  it("todo link relativo dos documentos aponta para um arquivo que existe", () => {
    const quebrados: string[] = [];
    for (const rel of documentos()) {
      const dir = dirname(join(RAIZ, rel));
      for (const m of semBlocos(ler(rel)).matchAll(/\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) {
        const alvo = m[1].replace(/^<|>$/g, "");
        if (/^(?:[a-z][a-z0-9+.-]*:|#)/i.test(alvo)) continue;
        const caminho = alvo.split("#")[0];
        if (!caminho) continue;
        if (!existsSync(resolve(dir, decodeURI(caminho)))) quebrados.push(`${rel}: ${alvo}`);
      }
    }
    expect(quebrados).toEqual([]);
  });

  it("todo caminho do repositório citado entre crases existe", () => {
    const PREFIXOS = /^(?:docs|app|db|deploy|auth|\.github)\/[A-Za-z0-9_./@()\[\]-]+$/;
    // A especificação do cadastro rodoviário descreve código que ainda não existe; os arquivos `.env*` são gerados
    // pela instalação e ignorados pelo git.
    const SEM_CONFERENCIA = new Set(["docs/cadastro-rodoviario.md"]);
    const GERADO = /(?:^|\/)\.env(?:\.local)?$/;
    const ausentes: string[] = [];
    for (const rel of documentos()) {
      if (SEM_CONFERENCIA.has(rel)) continue;
      for (const m of semBlocos(ler(rel)).matchAll(/`([^`\n]+)`/g)) {
        const c = m[1];
        if (!PREFIXOS.test(c) || /[*<$]/.test(c) || GERADO.test(c)) continue;
        if (!existsSync(join(RAIZ, c))) ausentes.push(`${rel}: ${c}`);
      }
    }
    expect(ausentes).toEqual([]);
  });

  it("nenhum documento cita arquivo ou pasta privada do titular", () => {
    const PRIVADOS: Array<[string, RegExp]> = [
      ["arquivo de passagem de turno", /\bHandoff(?:\.md)?\b/],
      ["arquivo de especificação privado", /\bSPECS-[A-Za-z]/],
      ["instruções privadas do agente", /\bCLAUDE(?:\.local)?\.md\b/],
      ["pasta de agentes", /(?:^|[\s`(])\.claude\//],
      ["pasta de rascunho de agentes", /(?:^|[\s`(])\.superpowers\//],
    ];
    const achados: string[] = [];
    for (const rel of documentos()) {
      ler(rel)
        .split("\n")
        .forEach((linha, i) => {
          for (const [nome, re] of PRIVADOS) if (re.test(linha)) achados.push(`${rel}:${i + 1} (${nome})`);
        });
    }
    expect(achados).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// docs/configuracao.md x código
// ---------------------------------------------------------------------------------------------------------------

const IGNORADOS = new Set(["node_modules", ".next", ".git", "__tests__", "coverage", "test-results"]);

function arquivosDe(dir: string, aceita: (nome: string) => boolean, acc: string[] = []): string[] {
  for (const nome of readdirSync(dir)) {
    if (IGNORADOS.has(nome)) continue;
    const p = join(dir, nome);
    if (statSync(p).isDirectory()) arquivosDe(p, aceita, acc);
    else if (aceita(nome)) acc.push(p);
  }
  return acc;
}

const EH_CODIGO = (n: string) => /\.(?:tsx?|mjs|js)$/.test(n) && !/\.(?:test|spec)\./.test(n) && !n.endsWith(".d.ts");

/** Variáveis do ambiente que o código lê. */
function variaveisLidas(): Map<string, string> {
  const achadas = new Map<string, string>();
  const arquivos = [...arquivosDe(join(RAIZ, "app"), EH_CODIGO), ...arquivosDe(join(RAIZ, "auth/src"), EH_CODIGO)];
  for (const arq of arquivos) {
    const txt = readFileSync(arq, "utf8");
    for (const m of txt.matchAll(/\b(?:process\.env|env|e)\.([A-Z][A-Z0-9_]{2,})\b/g)) {
      if (!achadas.has(m[1])) achadas.set(m[1], relative(RAIZ, arq).split(sep).join("/"));
    }
    // Leitura por nome entre aspas (lib/instalacao/servicos.ts: `primeiro(env, "NEON_AUTH_BASE_URL", ...)`).
    if (/lib\/instalacao\//.test(arq.split(sep).join("/"))) {
      for (const m of txt.matchAll(/"((?:INSTALACAO|NEON|AUTH)_[A-Z0-9_]+|DATA_API_URL)"/g)) {
        if (!achadas.has(m[1])) achadas.set(m[1], relative(RAIZ, arq).split(sep).join("/"));
      }
    }
  }
  return achadas;
}

/** Variáveis de ambiente do próprio sistema ou do framework: não precisam de linha na referência. */
const DO_FRAMEWORK = new Set(["NODE_ENV", "NEXT_RUNTIME", "NEXT_PHASE", "NEXT_PUBLIC_BUILD_NUMBER"]);

/** Texto onde um nome documentado tem de aparecer: código, compose, exemplos de ambiente e scripts. */
function corpoDeConfiguracao(): string {
  const extras = [
    "render.yaml",
    "docker-compose.yml",
    "docker-compose.server.yml",
    "app/.env.example",
    "app/Dockerfile",
    "app/Dockerfile.prod",
    "auth/Dockerfile",
    "deploy/servidor-proprio/docker-compose.yml",
    "deploy/servidor-proprio/.env.exemplo",
    "deploy/servidor-proprio/Dockerfile.ferramentas",
    "deploy/servidor-proprio/Caddyfile",
  ];
  const scripts = [
    ...arquivosDe(join(RAIZ, "deploy/servidor-proprio/scripts"), () => true),
    ...arquivosDe(join(RAIZ, "db/tools"), () => true),
    ...arquivosDe(join(RAIZ, "db/tests"), (n) => n.endsWith(".sh")),
    // Fluxos do GitHub Actions: os segredos da cópia diária (COPIA_*) existem de verdade só lá e em db/tools.
    ...(existsSync(join(RAIZ, ".github/workflows")) ? arquivosDe(join(RAIZ, ".github/workflows"), (n) => n.endsWith(".yml")) : []),
  ].map((p) => relative(RAIZ, p));
  const codigo = [...arquivosDe(join(RAIZ, "app"), EH_CODIGO), ...arquivosDe(join(RAIZ, "auth/src"), EH_CODIGO)].map((p) =>
    relative(RAIZ, p),
  );
  return [...extras, ...scripts, ...codigo]
    .filter((r) => existsSync(join(RAIZ, r)))
    .map((r) => ler(r))
    .join("\n");
}

describe("docs/configuracao.md", () => {
  const doc = existsSync(join(RAIZ, "docs/configuracao.md")) ? ler("docs/configuracao.md") : "";

  it("cada variável lida pelo aplicativo e pelo login está documentada", () => {
    const faltam = [...variaveisLidas()]
      .filter(([nome]) => !DO_FRAMEWORK.has(nome))
      .filter(([nome]) => !new RegExp(`\`${nome}\``).test(doc))
      .map(([nome, onde]) => `${nome} (lida em ${onde})`);
    expect(faltam).toEqual([]);
  });

  it("cada nome em código de docs/configuracao.md existe no código, no compose ou nos exemplos", () => {
    const corpo = corpoDeConfiguracao();
    const nomes = new Set<string>();
    for (const m of semBlocos(doc).matchAll(/`([A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+)`/g)) nomes.add(m[1]);
    expect(nomes.size).toBeGreaterThan(40);
    const inventados = [...nomes].filter((n) => !corpo.includes(n));
    expect(inventados).toEqual([]);
  });
});
