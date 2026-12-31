/**
 * Registros feitos em campo: ficam cifrados no aparelho e sobem na ordem quando há sinal. Nada sai daqui sem ter chegado
 * ao servidor: recusa definitiva só devolve o registro para correção.
 */
import { z } from "zod";
import { isPermanentErrorCode, type SyncErrorCode } from "@/lib/offline/envelope";
import type { Api, Envio, Falha } from "./api";
import { fotosGuardadas, type FormRegistro } from "./foto";
import type { Cofre } from "./sessao";

const RegistroSchema = z.object({
  /** O mesmo `sondagemId` ou `fichaId` das operações: é a chave que impede o registro repetido no servidor. */
  id: z.string(),
  usuarioId: z.string(),
  usuarioNome: z.string().default(""),
  criadoEm: z.string(),
  /** O que a pessoa digitou: reabre a tela no mesmo ponto. */
  form: z.custom<FormRegistro>((v) => typeof v === "object" && v !== null && "tipo" in v),
  /** Na ordem de subida; vazio enquanto a pessoa preenche. Conferidas ao salvar; aqui só o bastante para enviar, para um aplicativo novo ler o que o antigo guardou. */
  ops: z.array(z.custom<Envio>((v) => typeof v === "object" && v !== null && "kind" in v && ("sondagemId" in v || "fichaId" in v))),
  enviadas: z.number(),
  /** Um envio começou e não se sabe se chegou: o conteúdo não pode mais mudar, porque o servidor pode já ter gravado. */
  semResposta: z.boolean(),
  /** Motivo da recusa definitiva. */
  recusa: z.string().nullable(),
  codigo: z.string().nullable(),
  avisos: z.array(z.string()),
  enviadoEm: z.string().nullable(),
});
export type Registro = z.infer<typeof RegistroSchema>;

/** Tempo que o enviado fica na lista, para a pessoa ver o código definitivo da peça. */
const DIAS_ENVIADO = 7;

export function situacaoDe(r: Registro): "rascunho" | "espera" | "enviado" | "recusado" {
  if (r.ops.length === 0) return "rascunho";
  if (r.enviadas === r.ops.length) return "enviado";
  return r.recusa ? "recusado" : "espera";
}

/** A situação, como a pessoa lê na lista e no arquivo. */
export function frase(r: Registro): string {
  switch (situacaoDe(r)) {
    case "rascunho":
      return "Rascunho. Falta salvar para enviar.";
    case "enviado":
      return r.form.tipo === "ficha" ? "Enviado. Para corrigir, use o site." : "Enviado";
    case "recusado":
      return `O sistema não aceitou: ${r.recusa}`;
    default:
      if (r.enviadas > 0) return `Dados enviados. Falta enviar ${r.form.tipo === "janela" ? "a foto" : "a foto ou a extração"}.`;
      return r.semResposta ? "Enviado sem confirmação. O aplicativo confere sozinho quando houver sinal." : "Guardado neste celular";
  }
}

export const podeEditar = (r: Registro) => r.enviadas === 0 && !r.semResposta;

/** Hora do registro nunca à frente da hora do servidor: relógio de celular adiantado faria o servidor recusar. */
function semFuturo(op: Envio, limite: Date): Envio {
  const teto = (iso: string) => (Date.parse(iso) > limite.getTime() ? limite.toISOString() : iso);
  if (op.kind === "foto") return op;
  if (op.kind === "testemunho_concluir") return { ...op, extraidoEm: teto(op.extraidoEm), ...(op.tapadoEm ? { tapadoEm: teto(op.tapadoEm) } : {}) };
  return { ...op, registradoEm: teto(op.registradoEm) };
}

export function criarFila(cofre: Cofre, api: Pick<Api, "enviar">, agora: () => Date = () => new Date()) {
  /** `null` até ler o cofre: sem saber o que há nele, nada é gravado por cima. */
  let registros: Registro[] | null = null;
  let vez: Promise<unknown> = Promise.resolve();
  let rodada: Promise<Falha | null> | null = null;

  /** Uma gravação por vez, e a memória só muda depois que o aparelho gravou. */
  function mudar(fazer: (atual: Registro[]) => Registro[]): Promise<void> {
    const feita = vez.then(async () => {
      if (!registros) throw new Error("Registros do aparelho não lidos");
      const novos = fazer(registros);
      await cofre.gravar(JSON.stringify(novos));
      registros = novos;
    });
    vez = feita.catch(() => undefined);
    return feita;
  }
  const trocar = (id: string, campos: Partial<Registro>) => mudar((rs) => rs.map((r) => (r.id === id ? { ...r, ...campos } : r)));
  const achar = (id: string) => registros?.find((r) => r.id === id);

  /** `null`: subiu ou foi recusado de vez. Falha: o registro continua esperando. */
  async function subirUm(id: string, token: string, hora: () => Date): Promise<Falha | null> {
    for (let r = achar(id); r && situacaoDe(r) === "espera"; r = achar(id)) {
      await trocar(id, { semResposta: true });
      // Lido depois da trava: uma correção salva no mesmo instante já está aqui.
      const op = achar(id)!.ops[r.enviadas]!;
      const resposta = await api.enviar(semFuturo(op, hora()), token);
      if (resposta.ok) {
        const enviadas = r.enviadas + 1;
        await trocar(id, {
          enviadas,
          semResposta: false,
          codigo: resposta.codigo ?? r.codigo,
          avisos: [...r.avisos, ...resposta.avisos],
          enviadoEm: enviadas === r.ops.length ? agora().toISOString() : null,
        });
      } else if (isPermanentErrorCode(resposta.codigo as SyncErrorCode)) {
        await trocar(id, { semResposta: false, recusa: resposta.erro });
        return null;
      } else {
        return resposta;
      }
    }
    return null;
  }

  async function subirTodos(token: string, usuarioId: string, hora: () => Date): Promise<Falha | null> {
    let falha: Falha | null = null;
    for (const { id } of (registros ?? []).filter((r) => r.usuarioId === usuarioId)) {
      const f = await subirUm(id, token, hora);
      // Sem sinal, sem sessão ou sem aceite: os próximos falhariam igual.
      if (f && ["rede", "unauthorized", "aceite"].includes(f.codigo)) return f;
      falha ??= f;
    }
    return falha;
  }

  return {
    /** Falha se o cofre não puder ser lido. Os registros continuam lá, e nada é gravado por cima. */
    async abrir(): Promise<void> {
      const lidos = z.array(RegistroSchema).parse(JSON.parse((await cofre.ler()) ?? "[]"));
      const corte = agora().getTime() - DIAS_ENVIADO * 86_400_000;
      registros = lidos.filter((r) => !r.enviadoEm || Date.parse(r.enviadoEm) > corte);
    },
    lista: (usuarioId: string): Registro[] => (registros ?? []).filter((r) => r.usuarioId === usuarioId),
    /** O que ainda não chegou inteiro ao servidor, de todas as pessoas que usaram este celular. */
    naoEnviados: (): Registro[] => (registros ?? []).filter((r) => situacaoDe(r) !== "enviado"),
    /** Fotos que o aparelho ainda precisa guardar, de todas as pessoas. `null` até ler o cofre: aí nenhuma pode ser apagada. */
    fotosEmUso: (): string[] | null =>
      registros && registros.filter((r) => situacaoDe(r) !== "enviado").flatMap((r) => fotosGuardadas(r.form).map((f) => f.id)),
    /** Sem `ops`, é rascunho e não sobe. Registro novo entra no fim; o que ainda pode mudar fica no lugar dele. */
    guardar: (usuarioId: string, form: FormRegistro, ops: Envio[] = [], usuarioNome = "") =>
      mudar((rs) => {
        const { id } = form;
        const antes = rs.find((r) => r.id === id);
        if (antes && !podeEditar(antes)) throw new Error("Registro já em envio");
        const novo: Registro = {
          id,
          usuarioId,
          usuarioNome,
          criadoEm: antes?.criadoEm ?? agora().toISOString(),
          form,
          ops,
          enviadas: 0,
          semResposta: false,
          recusa: null,
          codigo: null,
          avisos: [],
          enviadoEm: null,
        };
        return antes ? rs.map((r) => (r === antes ? novo : r)) : [...rs, novo];
      }),
    /** Só a pessoa apaga, e só o que ainda pode ser corrigido. */
    apagar: (id: string) =>
      mudar((rs) => {
        if (!rs.some((r) => r.id === id && podeEditar(r))) throw new Error("Registro já em envio");
        return rs.filter((r) => r.id !== id);
      }),
    tentarDeNovo: (id: string) => trocar(id, { recusa: null }),
    /** Uma rodada por vez. `hora` é a do servidor. Devolve a falha que deixou registro esperando, se houve. */
    enviar(token: string, usuarioId: string, hora: () => Date): Promise<Falha | null> {
      rodada ??= subirTodos(token, usuarioId, hora).finally(() => {
        rodada = null;
      });
      return rodada;
    },
  };
}
export type Fila = ReturnType<typeof criarFila>;
