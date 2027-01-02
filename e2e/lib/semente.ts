import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import { promisify } from "node:util";
import type { Browser, Page } from "@playwright/test";
import { expect } from "@playwright/test";
import { PROJETO_DOCKER, unico } from "./ambiente";
import { clicarAte, entrarNaPagina, irPara, novoContexto, paginaInterativa, type Sessao } from "./sessao";
import { comoAna, convidarEAtivar, criarClienteComAdmin, criarObraEEntrar, entrarNaObra, type Cliente } from "./usuarios";

const execFileP = promisify(execFile);
const SQL_CAMPO = new URL("../semente/campo.sql", import.meta.url);

export type Pessoa = { nome: string; email: string };

export type Campo = {
  admin: Cliente & Sessao & { projeto: string };
  obra: string;
  contrato: string;
  apontador: Pessoa;
  apontador2?: Pessoa;
  gestor?: Pessoa;
  operador?: Pessoa;
  laboratorio?: Pessoa;
  fiscal?: Pessoa;
  /** Ids e códigos que a semente SQL devolveu (lote_a, lote_b, aplicacao, codigo_1, peso_da_carga_1, ...). */
  ids: Record<string, string>;
};

export type OpcoesCampo = {
  /** Saídas de carga a emitir (lotes alternados A, B, A, B...). */
  cargas: number;
  /** Quantas das primeiras cargas o apontador 1 já descarregou, todas na mesma aplicação aberta. */
  previas: number;
  apontador2?: boolean;
  gestor?: boolean;
  /** Pessoa com o papel Operador (quem faz ensaio de laboratório). */
  operador?: boolean;
  /** Pessoa com o papel Laboratório (recebe amostra e preenche ficha, sem validar). */
  laboratorio?: boolean;
  /** Pessoa com o papel Fiscal da usina. */
  fiscal?: boolean;
};

/** Roda o SQL da semente no banco descartável da pilha, pela conexão do dono do banco (dentro do contêiner do banco). */
async function rodarSemente(vars: Record<string, string>): Promise<Record<string, string>> {
  const args = ["exec", "-i", `${PROJETO_DOCKER}_db`, "psql", "-U", "postgres", "-d", process.env.E2E_BANCO ?? "estrata", "-At", "-v", "ON_ERROR_STOP=1"];
  for (const [k, v] of Object.entries(vars)) args.push("-v", `${k}=${v}`);
  const proc = execFileP("docker", args, { maxBuffer: 10_000_000 });
  proc.child.stdin?.end(readFileSync(SQL_CAMPO));
  try {
    const { stdout } = await proc;
    const linha = stdout.split("\n").find((l) => l.trim().startsWith("{"));
    if (!linha) throw new Error(`a semente não devolveu os ids. Saída: ${stdout.slice(0, 500)}`);
    return JSON.parse(linha) as Record<string, string>;
  } catch (e) {
    const err = e as { stderr?: string; message: string };
    throw new Error(`Não consegui semear os dados de campo na pilha ${PROJETO_DOCKER}: ${err.stderr ?? err.message}`);
  }
}

/** Consulta de leitura no banco descartável (só para conferir o que a tela gravou); devolve o 1º valor de cada linha. */
export async function consultarBanco(consulta: string): Promise<string[]> {
  const args = ["exec", "-i", `${PROJETO_DOCKER}_db`, "psql", "-U", "postgres", "-d", process.env.E2E_BANCO ?? "estrata", "-At", "-v", "ON_ERROR_STOP=1", "-c", consulta];
  const { stdout } = await execFileP("docker", args, { maxBuffer: 10_000_000 });
  return stdout.split("\n").filter((l) => l !== "");
}

/**
 * Cliente novo, obra com contrato e o mínimo de campo, tudo fictício: pela tela (cliente, administrador, obra, pessoas por papel,
 * que ativam a conta) e pelo banco da pilha (cadastro de apoio e movimento, pelas funções do próprio banco).
 * Cada chamada cria um cliente e uma obra novos, então os casos não dependem uns dos outros.
 */
export async function semearCampo(browser: Browser, opcoes: OpcoesCampo): Promise<Campo> {
  const ana = await comoAna(browser);
  const admin = await criarClienteComAdmin(browser, ana.page, "cmp");
  await ana.ctx.close();
  const obra = `Obra ${unico("o")}`;
  const contrato = `CT-${unico("c").toUpperCase()}`;
  await criarObraEEntrar(admin.page, obra, unico("O").toUpperCase().slice(0, 10), contrato);

  const pessoa = async (rotulo: string, papel: string): Promise<Pessoa> => {
    const r = await convidarEAtivar(browser, admin.page, { rotulo, papel });
    return { nome: r.nome, email: r.email };
  };
  const apontador = await pessoa("apont", "Apontador");
  const apontador2 = opcoes.apontador2 ? await pessoa("apontb", "Apontador") : undefined;
  const gestor = opcoes.gestor ? await pessoa("gest", "Gestor") : undefined;
  const operador = opcoes.operador ? await pessoa("oper", "Operador") : undefined;
  const laboratorio = opcoes.laboratorio ? await pessoa("lab", "Laboratório") : undefined;
  const fiscal = opcoes.fiscal ? await pessoa("fisc", "Fiscal da usina") : undefined;

  const ids = await rodarSemente({
    admin_email: admin.adminEmail,
    obra_nome: obra,
    ap1_email: apontador.email,
    ap2_email: apontador2?.email ?? "",
    cargas: String(opcoes.cargas),
    previas: String(opcoes.previas),
    usina_codigo: Math.random().toString(36).slice(2, 8).toUpperCase().padEnd(6, "X"),
  });
  return { admin, obra, contrato, apontador, apontador2, gestor, operador, laboratorio, fiscal, ids };
}

/** Deixa a obra pronta para o laudo ser assinado: laboratório ligado a ela e um responsável marcado, a pessoa do laboratório ou, sem ela, o operador (o cadastro pela tela é o caso 37). */
export async function prepararAssinatura(campo: Campo, laboratorio?: string): Promise<void> {
  const obra = campo.ids.obra;
  const email = (campo.laboratorio ?? campo.operador)!.email;
  const lab =
    laboratorio ??
    (await consultarBanco(`insert into laboratorio (tenant_id, nome, municipio, uf) select tenant_id, 'Laboratório Exemplo', 'Cidade Exemplo', 'BA' from obra where id = '${obra}' returning id`))[0];
  await consultarBanco(`begin;
    insert into obra_laboratorio (tenant_id, obra_id, laboratorio_id, ativa) select tenant_id, id, '${lab}', true from obra where id = '${obra}';
    update projeto_membership set laboratorio_id = '${lab}' where role = 'laboratorio' and user_id = (select id from app_user where email = '${email}');
    insert into laboratorio_responsavel (tenant_id, laboratorio_id, user_id) select tenant_id, '${lab}', id from app_user where email = '${email}'; commit;`);
}

/** O responsável assina o laudo pela ficha. */
export async function assinarFicha(page: Page, ficha: string): Promise<void> {
  await irPara(page, `/fichas/${ficha}`);
  await paginaInterativa(page);
  await clicarAte(
    () => page.getByTestId("ficha-assinar").click(),
    () => expect(page.getByTestId("ficha-assinatura-quem")).toBeVisible({ timeout: 20_000 }),
  );
}

/** Não conformidades fictícias em etapas diferentes, com responsável e prazo, direto no banco descartável. Devolve título → id. */
export async function semearNcs(
  campo: Campo,
  ncs: { titulo: string; etapa: string; prioridade: string; prazoEmDias?: number; idadeEmDias: number; responsavel?: Pessoa; origem?: string; disposicao?: string }[],
): Promise<Record<string, string>> {
  const ids: Record<string, string> = {};
  for (const n of ncs) {
    const [id] = await consultarBanco(`insert into tarefa (tenant_id, obra_id, titulo, prioridade, origem_tipo, criado_em, data_fim_planejada)
      select tenant_id, id, '${n.titulo}', '${n.prioridade}', 'nc', now() - interval '${n.idadeEmDias} days', ${n.prazoEmDias === undefined ? "null" : `(now() at time zone 'America/Bahia')::date + (${n.prazoEmDias})`}
      from obra where id = '${campo.ids.obra}' returning id`);
    // A semente põe a NC direto na etapa; o caminho de verdade, com as regras de cada passo, é o que o caso percorre na tela.
    await consultarBanco(`begin; select fn_nc_numerar('${id}'); set local session_replication_role = replica;
      update tarefa set etapa_nc = '${n.etapa}', status = case '${n.etapa}' when 'aberta' then 'aberta' when 'encerrada' then 'concluida' else 'em_andamento' end where id = '${id}';
      update tarefa_nc set origem_nc = '${n.origem ?? "inspecao_campo"}', disposicao = ${n.disposicao ? `'${n.disposicao}'` : "null"} where tarefa_id = '${id}';
      insert into tarefa_atribuicao (tenant_id, tarefa_id, user_id) select tenant_id, '${id}', id from app_user where email = '${n.responsavel?.email ?? ""}'; commit;`);
    ids[n.titulo] = id;
  }
  return ids;
}

/**
 * Um ligante (cadastro global) e um fornecedor do cliente, fictícios, para a conta de ligante da usina da semente. Devolve os nomes que a tela
 * mostra. O fornecedor nasce homologado (a semente é do dono do banco); com `cnpj` (14 dígitos) ele é achado pelo emitente da nota.
 */
export async function semearLigante(campo: Campo, opcoes: { cnpj?: string } = {}): Promise<{ ligante: string; fornecedor: string }> {
  const ligante = `Emulsão ${unico("l")}`;
  const fornecedor = `Fornecedor ${unico("f")}`;
  await consultarBanco(`insert into public.ligante (codigo, nome, categoria) values ('E2E-${unico("c").toUpperCase()}', '${ligante}', 'emulsao_convencional')`);
  await consultarBanco(`insert into public.fornecedor (tenant_id, nome, cnpj) select tenant_id, '${fornecedor}', ${opcoes.cnpj ? `'${opcoes.cnpj}'` : "null"} from obra where id = '${campo.ids.obra}'`);
  return { ligante, fornecedor };
}

/**
 * Pedido de ligante da obra da semente, pelo dono do banco: cria a conta da usina da semente se faltar e o pedido, com número = maior do
 * cliente + 1. Só para preparar o caso; o caminho da tela (gestor, "Novo pedido") é o caso 32.
 */
export async function semearPedidoLigante(
  campo: Campo,
  v: { ligante: string; fornecedor: string; toneladas: number },
): Promise<{ pedidoId: string; numero: number }> {
  await consultarBanco(`insert into public.ligante_conta (tenant_id, usina_id, ligante_id)
    select o.tenant_id, '${campo.ids.usina}', l.id from public.obra o, public.ligante l where o.id = '${campo.ids.obra}' and l.nome = '${v.ligante}'
    on conflict (usina_id, ligante_id) do nothing`);
  const [linha] = await consultarBanco(`insert into public.ligante_pedido (numero, tenant_id, conta_id, obra_id, fornecedor_id, quantidade_t)
    select (select coalesce(max(p.numero), 0) + 1 from public.ligante_pedido p where p.tenant_id = o.tenant_id), o.tenant_id, c.id, o.id, f.id, ${v.toneladas}
    from public.obra o
    join public.ligante l on l.nome = '${v.ligante}'
    join public.ligante_conta c on c.usina_id = '${campo.ids.usina}' and c.ligante_id = l.id
    join public.fornecedor f on f.tenant_id = o.tenant_id and f.nome = '${v.fornecedor}'
    where o.id = '${campo.ids.obra}' returning id || '|' || numero`);
  if (!linha) throw new Error(`Não consegui semear o pedido de ${v.toneladas} t do fornecedor ${v.fornecedor}.`);
  const [pedidoId, numero] = linha.split("|");
  return { pedidoId, numero: Number(numero) };
}

/** CNPJ aceito como destinatário da nota fiscal do cliente da semente (troca a razão social se o CNPJ já estiver na lista). */
export async function semearCnpjAceito(campo: Campo, cnpj: string, razaoSocial: string): Promise<void> {
  await consultarBanco(`insert into public.tenant_cnpj_aceito (tenant_id, cnpj, razao_social)
    select tenant_id, '${cnpj}', '${razaoSocial}' from public.obra where id = '${campo.ids.obra}'
    on conflict (tenant_id, cnpj) do update set razao_social = excluded.razao_social`);
}

/** Tira a homologação de ligante de um fornecedor pelo dono do banco (só para preparar caso; pela tela é o administrador do cliente). */
export async function desmarcarHomologacao(fornecedor: string): Promise<void> {
  await consultarBanco(`update public.fornecedor set homologado_ligante = false where nome = '${fornecedor}'`);
}

export const LARGURA_CELULAR = 360;

/**
 * Celular da pessoa: contexto novo com GPS fixo em cima do trecho semeado, câmera do sistema (sem getUserMedia, então a foto
 * entra por arquivo, de forma estável), aviso de localização já visto. Entra, escolhe a obra e abre a tela pedida.
 */
export async function entrarNoCelular(
  browser: Browser,
  pessoa: Pessoa,
  campo: Pick<Campo, "obra">,
  caminho: string,
  opcoes: { largura?: number } = {},
): Promise<Sessao> {
  const ctx = await novoContexto(browser, {
    geolocation: { latitude: -12.00045, longitude: -38.0, accuracy: 5 },
    permissions: ["geolocation"],
    viewport: { width: opcoes.largura ?? LARGURA_CELULAR, height: 740 },
  });
  await ctx.addInitScript(() => {
    try {
      window.localStorage.setItem("pavicycle_aviso_gps_v1", "1");
    } catch {
      /* sem armazenamento */
    }
    Object.defineProperty(navigator.mediaDevices, "getUserMedia", { value: undefined, configurable: true });
  });
  const page = await ctx.newPage();
  // Diagnóstico: se a página cair ou fechar no meio do caso, o registro do GitHub diz quando e em que endereço.
  page.on("crash", () => console.log(`DIAG página caiu (crash) em ${page.url()}`));
  page.on("close", () => console.log(`DIAG página fechada em ${page.url()}`));
  // E, se a tela quebrar no navegador, qual foi o erro: o servidor não o vê.
  page.on("pageerror", (e) => console.log(`DIAG erro na página em ${page.url()}: ${e.stack ?? e.message}`));
  page.on("console", (m) => {
    // O certificado de teste barra o service worker em toda página: não é defeito.
    if (m.type() === "error" && !m.text().includes("SSL certificate error")) console.log(`DIAG console em ${page.url()}: ${m.text().slice(0, 2000)}`);
  });
  await entrarNaPagina(page, pessoa.email);
  await entrarNaObra(page, campo.obra);
  await irPara(page, caminho);
  await paginaInterativa(page);
  return { ctx, page };
}

/** Foto pequena fictícia (JPEG 96x72 desenhado no próprio navegador, sem arquivo de dados no repositório). */
export async function fotoPequena(page: Page, nome = "foto-exemplo.jpg"): Promise<{ name: string; mimeType: string; buffer: Buffer }> {
  const base64 = await page.evaluate(() => {
    const c = document.createElement("canvas");
    c.width = 96;
    c.height = 72;
    const g = c.getContext("2d")!;
    g.fillStyle = "#8a8f98";
    g.fillRect(0, 0, 96, 72);
    g.fillStyle = "#2b2f36";
    g.fillRect(12, 20, 72, 32);
    return c.toDataURL("image/jpeg", 0.8).split(",")[1];
  });
  return { name: nome, mimeType: "image/jpeg", buffer: Buffer.from(base64, "base64") };
}

export type { Page };
