import { randomUUID } from "node:crypto";
import type { Sql } from "postgres";
import { z } from "@/lib/zod";
import { criarTenantSchema, projetoFormSchema } from "@/lib/admin/schema";
import { linhaNovoTenant } from "@/lib/admin/tenant/linha";
import { linhaNovoProjeto } from "@/lib/admin/projeto/linha";
import { montarLinkConvite } from "@/lib/admin/usuario/convite";
import { CONVITE_TTL_HORAS, inserirIdentidade, inserirTokenSenha } from "@/lib/neon/usuarios";
import { urlDaAplicacao } from "@/lib/app-url";

/**
 * Primeira empresa, primeira concessão e primeiro administrador de uma instalação
 * nova (comando `npm run instalacao:criar`, `scripts/criar-instalacao.ts`).
 *
 * Roda com a conexão do DONO do banco (`DATABASE_URL_ADMIN`), numa só transação,
 * e é idempotente. A decisão (`planejar`) é pura; a leitura do estado e a escrita
 * ficam em `criarPrimeiraInstalacao`. As regras de cada passo vêm do produto:
 * os insert de empresa e concessão de `linhaNovoTenant`/`linhaNovoProjeto`, a conta
 * de login de `inserirIdentidade`, o token e o link de senha de `inserirTokenSenha`
 * e `montarLinkConvite` (o mesmo caminho do convite).
 *
 * Auditoria: a conexão do dono não tem `auth.uid()`, então as linhas de auditoria
 * ficam com autor nulo, igual a qualquer escrita de `createAdminClient()`.
 */

export type DadosInstalacao = {
  empresa: string;
  slug: string;
  concessao: string;
  adminNome: string;
  adminEmail: string;
};
export type Opcoes = { dryRun: boolean; forcar: boolean; novoLink: boolean };

type Bruto = Record<string, string | boolean | undefined>;

const OBRIGATORIOS: [campo: string, rotulo: string][] = [
  ["empresa", "--empresa"],
  ["slug", "--slug"],
  ["concessao", "--concessao"],
  ["admin-nome", "--admin-nome"],
  ["admin-email", "--admin-email"],
];

function texto(v: string | boolean | undefined): string {
  return typeof v === "string" ? v.trim() : "";
}

export function validarArgumentos(
  bruto: Bruto,
): { ok: true; dados: DadosInstalacao; opcoes: Opcoes } | { ok: false; erros: string[] } {
  const erros: string[] = [];
  for (const [campo, rotulo] of OBRIGATORIOS) {
    if (!texto(bruto[campo])) erros.push(`${rotulo} é obrigatório.`);
  }
  if (erros.length) return { ok: false, erros };

  const dados: DadosInstalacao = {
    empresa: texto(bruto.empresa),
    slug: texto(bruto.slug),
    concessao: texto(bruto.concessao),
    adminNome: texto(bruto["admin-nome"]),
    adminEmail: texto(bruto["admin-email"]).toLowerCase(),
  };

  const tenant = criarTenantSchema.safeParse({ nome: dados.empresa, slug: dados.slug, cnpj: "" });
  if (!tenant.success) {
    for (const i of tenant.error.issues) {
      erros.push(`${i.path[0] === "slug" ? "--slug" : "--empresa"}: ${i.message}.`);
    }
  }
  const projeto = projetoFormSchema.safeParse({ nome: dados.concessao, codigo: "", status: "ativo" });
  if (!projeto.success) erros.push(`--concessao: ${projeto.error.issues[0].message}.`);
  if (dados.adminNome.length < 2) erros.push("--admin-nome: mínimo de 2 caracteres.");
  if (!z.string().email().safeParse(dados.adminEmail).success) erros.push("--admin-email: e-mail inválido.");
  if (erros.length) return { ok: false, erros };

  return {
    ok: true,
    dados,
    opcoes: { dryRun: bruto["dry-run"] === true, forcar: bruto.forcar === true, novoLink: bruto["novo-link"] === true },
  };
}

// ---------------------------------------------------------------------------
// Decisão pura
// ---------------------------------------------------------------------------

export type Estado = {
  tenant: { id: string; nome: string } | null;
  projeto: { id: string } | null;
  authUser: { id: string; senhaDefinida: boolean } | null;
  appUser: { tenantId: string; isTenantAdmin: boolean } | null;
  membership: { role: string } | null;
  /** Administradores da plataforma ATIVOS: conta não cancelada e com login não bloqueado. */
  plataformaAdmins: number;
  ehPlataformaAdmin: boolean;
};

export type Plano = {
  recusas: string[];
  tenant: "criar" | "existe";
  projeto: "criar" | "existe";
  login: "criar" | "existe";
  appUser: "criar" | "existe" | "promover";
  membership: "criar" | "existe" | "corrigir";
  /** `nenhuma` = a instalação já tem administrador da plataforma: este usuário administra só a empresa. */
  plataforma: "criar" | "existe" | "nenhuma";
  link: "emitir" | "ja-ativo" | "pendente-sem-link";
  /** Nenhuma linha nova nem alterada (o link emitido por `--novo-link` não conta). */
  semMudanca: boolean;
};

const mesmoNome = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

export function planejar(dados: DadosInstalacao, e: Estado, o: Opcoes): Plano {
  const recusas: string[] = [];

  if (e.tenant && !mesmoNome(e.tenant.nome, dados.empresa)) {
    recusas.push(
      `O slug "${dados.slug}" já pertence à empresa "${e.tenant.nome}". Escolha outro slug ou use o mesmo nome de empresa.`,
    );
  }
  if (!e.tenant && e.plataformaAdmins > 0 && !o.forcar) {
    recusas.push(
      "Esta instalação já tem administrador da plataforma. Crie novas empresas por /admin/clientes; para criar outra por este comando, repita com --forcar (o administrador criado administra só a empresa, sem poder de plataforma).",
    );
  }
  if (e.authUser && !e.appUser) {
    recusas.push(
      `O e-mail ${dados.adminEmail} tem conta de login, mas não tem usuário do aplicativo. Estado inconsistente: corrija à mão antes de repetir.`,
    );
  }
  if (e.authUser && e.appUser && (!e.tenant || e.appUser.tenantId !== e.tenant.id)) {
    recusas.push(`O e-mail ${dados.adminEmail} já pertence a outra empresa desta instalação.`);
  }

  const login = e.authUser ? "existe" : "criar";
  const appUser: Plano["appUser"] = !e.authUser ? "criar" : e.appUser?.isTenantAdmin ? "existe" : "promover";
  const membership: Plano["membership"] = !e.membership ? "criar" : e.membership.role === "admin" ? "existe" : "corrigir";
  // Poder de plataforma só na primeira instalação (nenhum administrador ativo). `--forcar` não muda isso.
  const plataforma: Plano["plataforma"] = e.ehPlataformaAdmin ? "existe" : e.plataformaAdmins > 0 ? "nenhuma" : "criar";

  let link: Plano["link"];
  if (login === "criar") link = "emitir";
  else if (e.authUser!.senhaDefinida) link = "ja-ativo";
  else link = o.novoLink ? "emitir" : "pendente-sem-link";

  const plano: Plano = {
    recusas,
    tenant: e.tenant ? "existe" : "criar",
    projeto: e.projeto ? "existe" : "criar",
    login,
    appUser,
    membership,
    plataforma,
    link,
    semMudanca: false,
  };
  plano.semMudanca =
    plano.tenant === "existe" &&
    plano.projeto === "existe" &&
    login === "existe" &&
    appUser === "existe" &&
    membership === "existe" &&
    plataforma !== "criar";
  return plano;
}

// ---------------------------------------------------------------------------
// Leitura e escrita
// ---------------------------------------------------------------------------

type Linhas = Record<string, any>[];

/** Pré-condições: devolve uma frase por problema (lista vazia = pode seguir). */
export async function verificarPrecondicoes(sql: Sql): Promise<string[]> {
  const erros: string[] = [];
  const [base] = (await sql`
    select to_regclass('public.tenant') as tenant,
           to_regclass('public.platform_admin') as platform_admin,
           to_regclass('supabase_migrations.schema_migrations') as registro`) as Linhas;
  if (!base?.tenant || !base?.platform_admin || !base?.registro) {
    erros.push("O esquema do banco não está aplicado. Rode antes: db/tools/migrate.sh \"$DATABASE_URL_ADMIN\".");
  }
  const [auth] = (await sql`
    select to_regclass('neon_auth."user"') as usuario, to_regclass('neon_auth.account') as conta,
           to_regclass('neon_auth.session') as sessao, to_regclass('neon_auth.verification') as verificacao`) as Linhas;
  if (!auth?.usuario || !auth?.conta || !auth?.sessao || !auth?.verificacao) {
    erros.push(
      "As tabelas do login (esquema neon_auth) não existem: suba o serviço de login antes e repita. Este comando não as cria.",
    );
  }
  return erros;
}

/** Endereço público da instalação (o mesmo acessor do convite); erro de configuração vira frase. */
export function verificarEndereco(): { ok: true; url: string } | { ok: false; erro: string } {
  try {
    return { ok: true, url: urlDaAplicacao() };
  } catch (err) {
    return { ok: false, erro: (err as Error).message };
  }
}

async function lerEstado(tx: Sql, dados: DadosInstalacao): Promise<Estado> {
  const [tenant] = (await tx`select id::text as id, nome from public.tenant where slug = ${dados.slug}`) as Linhas;
  const [projeto] = tenant
    ? ((await tx`select id::text as id from public.projeto
                  where tenant_id = ${tenant.id} and lower(nome) = lower(${dados.concessao}) and excluido_em is null
                  limit 1`) as Linhas)
    : [];
  const [auth] = (await tx`
    select u.id::text as id,
           exists (select 1 from neon_auth.account a where a."userId" = u.id and a.password is not null) as senha
      from neon_auth."user" u where lower(u.email) = lower(${dados.adminEmail}) limit 1`) as Linhas;
  const [app] = auth
    ? ((await tx`select tenant_id::text as tenant_id, is_tenant_admin from public.app_user where id = ${auth.id}`) as Linhas)
    : [];
  const [membro] =
    auth && projeto
      ? ((await tx`select role::text as role from public.projeto_membership
                    where user_id = ${auth.id} and projeto_id = ${projeto.id}`) as Linhas)
      : [];
  const [{ n }] = (await tx`select count(*)::int as n
                              from public.platform_admin pa
                              join public.app_user u on u.id = pa.id
                              join neon_auth."user" a on a.id = pa.id
                             where u.cancelada_em is null and a.banned is not true`) as Linhas;
  const [pa] = auth ? ((await tx`select 1 as x from public.platform_admin where id = ${auth.id}`) as Linhas) : [];
  return {
    tenant: tenant ? { id: tenant.id, nome: tenant.nome } : null,
    projeto: projeto ? { id: projeto.id } : null,
    authUser: auth ? { id: auth.id, senhaDefinida: Boolean(auth.senha) } : null,
    appUser: app ? { tenantId: app.tenant_id, isTenantAdmin: Boolean(app.is_tenant_admin) } : null,
    membership: membro ? { role: membro.role } : null,
    plataformaAdmins: n,
    ehPlataformaAdmin: Boolean(pa),
  };
}

export type Resultado =
  | {
      ok: true;
      dryRun: boolean;
      plano: Plano;
      ids: { tenant?: string; projeto?: string; usuario?: string };
      /** Link de uso único para definir a senha. É credencial: o chamador só imprime, nunca grava. */
      link?: string;
      enderecoLocal: boolean;
    }
  | { ok: false; erros: string[] };

export async function criarPrimeiraInstalacao(
  sql: Sql,
  dados: DadosInstalacao,
  opcoes: Opcoes,
): Promise<Resultado> {
  const erros = await verificarPrecondicoes(sql);
  const endereco = verificarEndereco();
  if (!endereco.ok) erros.push(endereco.erro);
  if (erros.length || !endereco.ok) return { ok: false, erros };
  const enderecoLocal = /^https?:\/\/localhost(:\d+)?$/.test(endereco.url);

  const tenantValores = criarTenantSchema.parse({ nome: dados.empresa, slug: dados.slug, cnpj: "" });
  const projetoValores = projetoFormSchema.parse({ nome: dados.concessao, codigo: "", status: "ativo" });

  const corpo = async (tx: Sql): Promise<Resultado & { token?: string }> => {
    if (!opcoes.dryRun) await tx`select pg_advisory_xact_lock(hashtext('estrata:criar-instalacao'))`;
    const estado = await lerEstado(tx, dados);
    const plano = planejar(dados, estado, opcoes);
    const ids: { tenant?: string; projeto?: string; usuario?: string } = {
      tenant: estado.tenant?.id,
      projeto: estado.projeto?.id,
      usuario: estado.authUser?.id,
    };
    if (plano.recusas.length) return { ok: false, erros: plano.recusas };
    if (opcoes.dryRun) {
      return { ok: true, dryRun: true, plano, ids, enderecoLocal };
    }

    if (plano.tenant === "criar") {
      const [t] = (await tx`insert into public.tenant ${tx(linhaNovoTenant(tenantValores))} returning id::text as id`) as Linhas;
      ids.tenant = t.id;
    }
    if (plano.projeto === "criar") {
      const [p] = (await tx`insert into public.projeto ${tx(linhaNovoProjeto(ids.tenant!, projetoValores))} returning id::text as id`) as Linhas;
      ids.projeto = p.id;
    }
    if (plano.login === "criar") {
      ids.usuario = randomUUID();
      await inserirIdentidade(tx, {
        id: ids.usuario,
        email: dados.adminEmail,
        nome: dados.adminNome,
        tenantId: ids.tenant!,
        isTenantAdmin: true,
      });
    } else if (plano.appUser === "promover") {
      await tx`update public.app_user set is_tenant_admin = true where id = ${ids.usuario!}`;
    }
    if (plano.membership === "criar") {
      await tx`insert into public.projeto_membership (user_id, projeto_id, role)
               values (${ids.usuario!}, ${ids.projeto!}, 'admin')`;
    } else if (plano.membership === "corrigir") {
      await tx`update public.projeto_membership set role = 'admin' where user_id = ${ids.usuario!} and projeto_id = ${ids.projeto!}`;
    }
    if (plano.plataforma === "criar") {
      // `platform_admin_conceder` exige um Master já logado; o primeiro entra direto, como dono do banco.
      await tx`insert into public.platform_admin (id) values (${ids.usuario!}) on conflict (id) do nothing`;
    }
    let token: string | undefined;
    if (plano.link === "emitir") token = await inserirTokenSenha(tx, ids.usuario!, CONVITE_TTL_HORAS);
    return { ok: true, dryRun: false, plano, ids, enderecoLocal, token };
  };

  const saida = await (opcoes.dryRun
    ? sql.begin("read only", (tx) => corpo(tx as unknown as Sql))
    : sql.begin((tx) => corpo(tx as unknown as Sql)));
  const { token, ...resto } = saida as Resultado & { token?: string };
  if (!resto.ok) return resto;
  return token ? { ...resto, link: montarLinkConvite(token) } : resto;
}
