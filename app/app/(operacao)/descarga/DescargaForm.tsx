"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { inputCls } from "@/components/ui/inputCls";
import { CameraCaminhao, type FotoCapturada, type TextosCamera } from "@/components/carga/CameraCaminhao";
import { estamparFoto } from "@/components/carga/estamparFoto";
import { consultarCargaAction, registrarDescargaAction } from "@/lib/descarga/actions";
import { DESCARGA_OFFLINE_SCHEMA, type AplicacaoAberta, type CargaParaDescarga, type RegistrarDescargaDados, type TrechoOpcao, type UltimoUsoAplicacao } from "@/lib/descarga/schema";
import { DESCARGA_LOCALIZACAO_LABEL, DESCARGA_STATUS_LABEL, DESCARGA_CONFERENCIA_MOTIVO_LABEL, isDescargaConferenciaMotivo } from "@/lib/descarga/status";
import { useAvisoGps } from "@/components/legal/AvisoGpsFiscal";
import { leituraRecente, lerLocalizacao, MSG_GPS, type LeituraGps } from "@/lib/carga/gps";
import type { TermometroOpcao } from "@/lib/carga/queries";
import type { LogoEstampa } from "@/lib/domain/carga/estampa";
import { dataHoraDaDescarga, horaDescargaNoFuturo, linhasEstampaDescarga, situacaoTemperatura } from "@/lib/domain/carga/descarga";
import { kmDentroDoTrecho } from "@/lib/domain/carga/destino";
import { avisosSobreposicao, candidatasPorFaixa, faixasEmComum, unirFaixas } from "@/lib/domain/carga/faixas_aplicacao";
import { CLASSE_ESPERA, esperaProps, useHidratado } from "@/lib/hooks/useHidratado";
import { formatDate, formatDecimal, hojeLocal } from "@/lib/domain/format";
import { periodosCandidatos, rotuloPeriodo, type PeriodoOpcao } from "@/lib/trecho/aplicacao/schema";
import { parseNumeroPtBr } from "@/lib/form/parse-form-value";
import { reduzirFoto } from "@/lib/caminhao/reduzirFoto";
import { FOTO_MAX_BYTES } from "@/lib/caminhao/status";
import { MOTIVOS_APLICACAO, MOTIVO_APLICACAO_LABEL, TRECHO_FAIXAS, TRECHO_FAIXA_LABEL, rotuloFaixa } from "@/lib/trecho/status";
import { buildDescargaOp, uuid } from "@/lib/offline/queue";
import { enqueueOfflineOp, isNetworkError, isOffline } from "@/lib/offline/submit";
import { useOnline } from "@/lib/offline/useOnline";
import { AvisoRascunho, ConfirmarDescarte, IndicadorRascunho } from "@/components/rascunho/RascunhoUi";
import { CAMPOS_DESCARGA, sanearDescarga } from "@/lib/rascunho/formularios";
import { useRascunho } from "@/lib/rascunho/useRascunho";
import { LerCodigoCarga } from "./LerCodigoCarga";
import { NovoIcon } from "@/components/icons/acao";

/**
 * Registro da descarga pelo apontador (T-250 fatia 6, DECISÃO-90). Lê o código (QR ou digitado), confere a
 * carga no servidor (bloqueia retida/cancelada/já descarregada; avisa outra obra), pede hora, km/faixa reais
 * (sugeridos do ticket), temperatura na chegada + termômetro + foto da leitura, foto da descarga pela câmera
 * ao vivo com estampa, GPS e a aplicação do dia (aberta ou nova). Sem internet: a carga não é conferida no
 * celular; a descarga vai para a fila e o servidor confere ao sincronizar (conflito vira pendência).
 * Sem `<form>`: os botões são `type="button"` e os dados vão como JSON (o mesmo objeto da fila).
 */

const ROTULO = "block font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide mb-1.5";
const CAMPO = "min-h-[48px]";
const BOTAO = "min-h-[56px] px-4 rounded-md font-semibold text-app-body";
const FOCO = "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-forest-ink";
const NOVA = "nova";

/** Aplicação que o botão "Somar" oferece: a que o apontador abriu (do servidor ou deste celular). */
type Candidata = { id: string; trecho: string; trechoId: string; camada: string | null; faixas: string[]; data?: string };
/** Fatia 3: "Faixa 1 e Faixa 2" (lista vazia = aplicação antiga, nada a mostrar). */
const textoFaixas = (faixas: readonly string[]) => faixas.map((f) => rotuloFaixa(f)).join(" e ");
const textoSomar = (c: Candidata) => `Somar à aplicação aberta (trecho ${c.trecho}${c.camada ? `, camada ${c.camada}` : ""})`;
/** Fatia 4: a aplicação aberta em outro dia mostra a data da abertura (a de hoje não repete). */
const dataDaAbertura = (data: string | undefined, hoje: string) => (data && data !== hoje ? formatDate(data) : null);

const TEXTOS_CAMERA: TextosCamera = {
  rotulo: "Foto da descarga *",
  rotuloDeNovo: "Tirar de novo a foto da descarga",
  titulo: "Foto da descarga",
  instrucao: "Enquadre o caminhão descarregando na pista.",
  idSistema: "descarga-foto-sistema",
};

export interface DescargaFormProps {
  obraId: string;
  trechos: TrechoOpcao[];
  aplicacoes: AplicacaoAberta[];
  termometros: TermometroOpcao[];
  marca: { logo: LogoEstampa; concessao: string };
  /** T-272 F8: períodos de medição da obra (para escolher quando o mês tem 2 ou mais). */
  periodos?: PeriodoOpcao[];
  /** Fatia 2: quem registra; "aplicação aberta dele" = a que ele mesmo abriu (`criado_por`). */
  usuarioId?: string;
  /** Fatia 2: trecho, motivo e espessura da última aplicação que ele abriu (sugestão ao abrir outra). */
  ultimoUso?: UltimoUsoAplicacao | null;
}

type Resultado = { texto: string; ok: boolean };

function Erro({ msg }: { msg?: string }) {
  return msg ? <p className="text-app-label text-status-block-text mt-1">{msg}</p> : null;
}

function horaAgora(): string {
  return new Date().toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
}

/** Motivo do bloqueio da carga (DECISÃO-90): retida, cancelada ou já descarregada. */
function bloqueio(c: CargaParaDescarga): string | null {
  if (c.status === "retida") return "Carga retida na usina: não vale para descarga. Não descarregue.";
  if (c.status === "cancelada") return "Carga cancelada pela usina: este código não vale. Não descarregue.";
  if (c.jaDescarregada) return "Carga já descarregada: cada carga tem uma descarga só.";
  return null;
}

function textoResultado(r: { status: keyof typeof DESCARGA_STATUS_LABEL; localizacao: keyof typeof DESCARGA_LOCALIZACAO_LABEL | null; conferencia: string[] }): string {
  const partes = [`Descarga registrada: ${DESCARGA_STATUS_LABEL[r.status]}.`];
  if (r.status === "recusada_pista") partes.push("Temperatura fora da faixa: carga recusada na pista, NC aberta. Informe o retorno à usina com foto.");
  if (r.localizacao && r.localizacao !== "conforme") partes.push(DESCARGA_LOCALIZACAO_LABEL[r.localizacao] + ".");
  if (r.conferencia.length > 0) {
    partes.push(`Pendência de conferência: ${r.conferencia.map((m) => (isDescargaConferenciaMotivo(m) ? DESCARGA_CONFERENCIA_MOTIVO_LABEL[m] : m)).join("; ")}.`);
  }
  return partes.join(" ");
}

export function DescargaForm({ obraId, trechos, aplicacoes, termometros, marca, periodos = [], usuarioId, ultimoUso = null }: DescargaFormProps) {
  const router = useRouter();
  const online = useOnline();
  const [codigo, setCodigo] = useState<string | null>(null);
  const [carga, setCarga] = useState<CargaParaDescarga | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [erros, setErros] = useState<Record<string, string>>({});
  const [pending, setPending] = useState(false);
  const gravando = useRef(false);
  const [resultado, setResultado] = useState<Resultado | null>(null);
  const [gps, setGps] = useState<LeituraGps | null>(null);
  const [hora, setHora] = useState(horaAgora);
  // 6c: hora não editada = o instante de gravar (data e hora do mesmo momento).
  const [horaEditada, setHoraEditada] = useState(false);
  // 6c (DECISÃO-92): código válido sem carga no servidor (ainda) → a descarga vai pendente pela fila.
  const [aguardandoCarga, setAguardandoCarga] = useState<string | null>(null);
  const [rodovia, setRodovia] = useState(trechos[0]?.rodovia ?? "");
  const [km, setKm] = useState("");
  const [faixa, setFaixa] = useState<string>(TRECHO_FAIXAS[0]);
  const [temp, setTemp] = useState("");
  const [termometro, setTermometro] = useState("");
  const [fotoTermometro, setFotoTermometro] = useState<File | null>(null);
  const [fotoDescarga, setFotoDescarga] = useState<FotoCapturada | null>(null);
  // Fatia 2: com aplicação aberta dele, o apontador toca em "Somar" (nada vem marcado em silêncio); sem nenhuma, já abre uma nova.
  const [aplicacao, setAplicacao] = useState(() => (usuarioId && aplicacoes.some((a) => a.criadoPor === usuarioId) ? "" : NOVA));
  const [nova, setNova] = useState(() => {
    const trechoUso = ultimoUso && trechos.some((t) => t.id === ultimoUso.trechoId) ? ultimoUso.trechoId : "";
    return {
      trecho_id: trechoUso || (trechos.length === 1 ? trechos[0].id : ""),
      motivo: ultimoUso?.motivo ?? "",
      espessura_mm: ultimoUso ? String(ultimoUso.espessuraMm).replace(".", ",") : "",
    };
  });
  // Fatia 3: faixas marcadas na aplicação nova, além da faixa desta descarga (que sempre entra).
  const [faixasNova, setFaixasNova] = useState<string[]>([]);
  const pronto = useHidratado();
  const [periodoNova, setPeriodoNova] = useState("");
  const [locais, setLocais] = useState<{ id: string; nova: NonNullable<RegistrarDescargaDados["aplicacao_nova"]>; rotulo: string; trecho: string }[]>([]);
  const [justObra, setJustObra] = useState("");
  const [justKm, setJustKm] = useState("");

  // T-259: aviso de localização uma vez por aparelho, antes da 1ª leitura.
  const { avisoGps, antesDoGps } = useAvisoGps("descarga");
  const lerGps = () => antesDoGps().then(() => lerLocalizacao());
  useEffect(() => {
    void lerGps().then(setGps);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const rodovias = useMemo(() => [...new Set([...trechos.map((t) => t.rodovia), ...(carga ? [carga.rodovia] : [])])], [trechos, carga]);
  const kmNum = parseNumeroPtBr(km);
  const kmFora = rodovia !== "" && kmNum !== null && !kmDentroDoTrecho(trechos.map((t) => ({ ...t, kmFinal: t.kmFinal ?? t.kmInicial })), rodovia, kmNum);
  const tempNum = parseNumeroPtBr(temp);
  const situacao = situacaoTemperatura(tempNum, carga?.faixaChegada ?? null);
  const motivoBloqueio = carga ? bloqueio(carga) : null;

  async function onCodigo(c: string) {
    setErro(null);
    setResultado(null);
    setCarga(null);
    setAguardandoCarga(null);
    setCodigo(c);
    if (!online) return;
    const r = await consultarCargaAction(c, obraId);
    if (!r.ok) {
      if (r.naoEncontrada) return setAguardandoCarga(r.error);
      setCodigo(null);
      return setErro(r.error);
    }
    setCarga(r.carga);
    setRodovia(r.carga.rodovia);
    setKm(formatDecimal(r.carga.km, 3));
    setFaixa(r.carga.faixa);
  }

  // T-272 F8: mês com 2+ períodos não cancelados = o apontador escolhe; com 0 ou 1 o banco decide sozinho.
  const candidatosPeriodo = useMemo(() => periodosCandidatos(periodos, hojeLocal()), [periodos]);

  // Fatia 2: as abertas dele, a mais recente primeiro. A aberta neste celular sem internet (`locais`) vale igual:
  // a descarga leva os dados de criação, a 1ª que chegar ao servidor cria. A lista do servidor pode estar velha;
  // se a aplicação já fechou, o servidor devolve a descarga como pendência (`aplicacao_invalida`), como sempre.
  // Fatia 3: só entra como candidata a aberta cuja lista de faixas contém a faixa da descarga (antiga, sem lista, vale sempre).
  const abertasDele: Candidata[] = [
    ...[...locais].reverse().filter((l) => !aplicacoes.some((a) => a.id === l.id)).map((l) => ({
      id: l.id, trecho: l.trecho, trechoId: l.nova.trecho_id, camada: null, faixas: l.nova.faixas ?? [],
    })),
    ...(usuarioId ? aplicacoes.filter((a) => a.criadoPor === usuarioId) : []).reverse().map((a) => ({
      id: a.id, trecho: a.trecho, trechoId: a.trechoId, camada: a.camada ?? null, faixas: a.faixas ?? [], data: a.data,
    })),
  ];
  const candidatas = candidatasPorFaixa(abertasDele, faixa);
  // Sem candidata na faixa: o toque em "Somar" não existe, então a aplicação nova é o único caminho (já aberta na tela).
  const modo = aplicacao === "" && candidatas.length === 0 ? NOVA : aplicacao;
  const precisaPeriodo = modo === NOVA && candidatosPeriodo.length >= 2;
  const faixasDaNova = unirFaixas(faixasNova, faixa);
  // Fatia 3: aviso (só aviso) quando OUTRO apontador tem aberta no mesmo trecho com faixa em comum com esta aplicação.
  const escolhidaSomar = abertasDele.find((c) => c.id === modo);
  const refSobreposicao = modo === NOVA ? { trechoId: nova.trecho_id, faixas: faixasDaNova } : escolhidaSomar ? { trechoId: escolhidaSomar.trechoId, faixas: escolhidaSomar.faixas.length > 0 ? escolhidaSomar.faixas : [faixa] } : null;
  const sobrepostas = refSobreposicao && refSobreposicao.trechoId ? avisosSobreposicao(aplicacoes, { usuarioId, ...refSobreposicao }) : [];

  /** Trocou a faixa da descarga: a aplicação "Somar" escolhida que deixou de conter a faixa sai da escolha (nada fica marcado em silêncio). */
  function trocarFaixa(novaFaixa: string) {
    setFaixa(novaFaixa);
    setAplicacao((atual) => (atual && atual !== NOVA && abertasDele.some((c) => c.id === atual) && !candidatasPorFaixa(abertasDele, novaFaixa).some((c) => c.id === atual) ? "" : atual));
  }

  // Rascunho automático (só no aparelho; ≠ fila offline): o alvo é a carga lida. Só entram texto, número, hora e
  // escolhas; fotos e localização ficam de fora. Liga quando os campos aparecem (já com o sugerido do ticket).
  const formularioVisivel = !!codigo && !motivoBloqueio && (!!carga || !online || !!aguardandoCarga);
  const [confirmando, setConfirmando] = useState(false);
  const rascunho = useRascunho({
    form: "descarga",
    alvo: codigo,
    ativo: true,
    habilitado: formularioVisivel,
    valores: {
      ...(horaEditada ? { hora } : {}),
      rodovia, km, faixa, temperatura_c: temp, termometro_id: termometro, aplicacao_id: aplicacao, nova,
      periodo_medicao_id: periodoNova, justificativa_obra: justObra, justificativa_km: justKm,
    },
    campos: CAMPOS_DESCARGA,
  });

  function continuarRascunho() {
    const g = rascunho.continuar();
    if (!g) return;
    const s = sanearDescarga(g, {
      rodovias,
      termometros: termometros.map((t) => t.id),
      aplicacoes: aplicacoes.map((a) => a.id),
      trechos: trechos.map((t) => t.id),
      periodos: candidatosPeriodo.map((p) => p.id),
    }) as Record<string, string | undefined> & { nova?: Partial<typeof nova> };
    if (s.hora) {
      setHora(s.hora);
      setHoraEditada(true);
    }
    if (s.rodovia !== undefined) setRodovia(s.rodovia);
    if (s.km !== undefined) setKm(s.km);
    if (s.faixa !== undefined) setFaixa(s.faixa);
    if (s.temperatura_c !== undefined) setTemp(s.temperatura_c);
    if (s.termometro_id !== undefined) setTermometro(s.termometro_id);
    if (s.aplicacao_id !== undefined) setAplicacao(s.aplicacao_id);
    if (s.nova) setNova((n) => ({ ...n, ...s.nova }));
    if (s.periodo_medicao_id !== undefined) setPeriodoNova(s.periodo_medicao_id);
    if (s.justificativa_obra !== undefined) setJustObra(s.justificativa_obra);
    if (s.justificativa_km !== undefined) setJustKm(s.justificativa_km);
  }

  function aplicacaoEscolhida(): { id: string; nova: RegistrarDescargaDados["aplicacao_nova"] } | null {
    if (modo === NOVA) {
      const dadosNova = { ...nova, faixas: faixasDaNova };
      return { id: uuid(), nova: precisaPeriodo && periodoNova ? { ...dadosNova, periodo_medicao_id: periodoNova } : dadosNova };
    }
    // A que já veio do servidor vale como existente; a criada só neste celular leva os dados de criação.
    if (aplicacoes.some((a) => a.id === aplicacao)) return { id: aplicacao, nova: null };
    const local = locais.find((l) => l.id === aplicacao);
    if (local) return { id: local.id, nova: local.nova };
    return aplicacao ? { id: aplicacao, nova: null } : null;
  }

  function validarAntes(): string | null {
    if (!codigo) return "Leia ou digite o código da carga.";
    if (!fotoTermometro) return "Tire a foto da leitura do termômetro.";
    if (!fotoDescarga) return "Tire a foto da descarga (câmera do app).";
    if (!aplicacaoEscolhida()) {
      return candidatas.length > 0
        ? "Toque em \"Somar à aplicação aberta\" ou em \"Outra aplicação\"."
        : "Escolha a aplicação do dia ou crie uma.";
    }
    if (precisaPeriodo && !periodoNova) return "Escolha o período de medição da nova aplicação.";
    return null;
  }

  async function salvar(semLocalizacao = false) {
    setErro(null);
    setErros({});
    const falta = validarAntes();
    if (falta) return setErro(falta);
    // Hora à frente do relógio (folga de 5 min): recusa no aparelho, antes de gravar ou enfileirar (vale sem internet).
    if (horaEditada && horaDescargaNoFuturo(hora, new Date())) {
      setErros({ data_hora: "A hora da descarga está no futuro. Corrija a hora." });
      document.getElementById("descarga-hora")?.focus();
      return;
    }
    // Trava de toque duplo que não espera o próximo desenho da tela (o `pending` só vale depois dele).
    if (gravando.current) return;
    gravando.current = true;
    setPending(true);
    try {
      const g = semLocalizacao ? null : (leituraRecente(gps, Date.now()) ?? (await lerGps().then((x) => (setGps(x), x))));
      if (g && !g.ok) return;
      const local = g?.ok ? g : null;
      const ap = aplicacaoEscolhida()!;
      const dataHora = dataHoraDaDescarga(horaEditada ? hora : null, new Date());
      if (!dataHora) return setErro("Hora da descarga inválida.");
      const dados: RegistrarDescargaDados = {
        descarga_id: uuid(), obra_id: obraId, codigo: codigo!, rodovia, km, faixa, temperatura_c: temp, termometro_id: termometro,
        aplicacao_id: ap.id, aplicacao_nova: ap.nova, justificativa_obra: carga?.outraObra ? justObra : "",
        justificativa_km: kmFora ? justKm : "", data_hora: dataHora,
      };
      const estampada = await estamparFoto(
        fotoDescarga!.file,
        linhasEstampaDescarga({
          capturadaEm: fotoDescarga!.capturadaEm, placa: carga?.placa ?? "", codigo: codigo!, usina: carga?.usina ?? "—",
          traco: carga?.traco ?? "—", pesoT: carga?.pesoT ?? null,
          descarga: { rodovia, km: kmNum, faixa: rotuloFaixa(faixa) },
          temperaturaC: tempNum, localizacao: local ? { lat: local.lat, lng: local.lng } : null,
        }),
        marca.logo,
        marca.concessao
      );
      const termo = await reduzirFoto(fotoTermometro!);
      if (termo.size > FOTO_MAX_BYTES) return setErro("Foto acima de 8 MB — tire de novo com resolução menor.");
      const gpsDados = local ? { lat: local.lat, lng: local.lng, precisaoM: local.precisaoM, ...(local.lidoEm != null ? { lidoEm: new Date(local.lidoEm).toISOString() } : {}) } : null;
      // 6c: só depois de gravar (online ou na fila): a próxima descarga já vem nesta aplicação, sem duplicar.
      const lembrarNova = () => {
        if (ap.nova) {
          const novaAp = ap.nova;
          const trechoRotulo = trechos.find((t) => t.id === novaAp.trecho_id)?.rotulo ?? "trecho";
          setLocais((l) => (l.some((x) => x.id === ap.id) ? l : [...l, { id: ap.id, nova: novaAp, rotulo: `Nova de hoje (${trechoRotulo})`, trecho: trechoRotulo }]));
        }
        setAplicacao(ap.id);
      };
      const fotos = { termometro: termo, descarga: estampada };
      // Sem internet, ou carga ainda não sincronizada pela usina (DECISÃO-92): fila do celular.
      if (isOffline() || aguardandoCarga) {
        if (await salvarOffline(dados, gpsDados, fotos)) lembrarNova();
        return;
      }
      const fd = new FormData();
      fd.set("dados", JSON.stringify(dados));
      if (gpsDados) fd.set("gps", JSON.stringify(gpsDados));
      fd.set("foto_termometro", termo);
      fd.set("foto_descarga", estampada);
      let r: Awaited<ReturnType<typeof registrarDescargaAction>>;
      try {
        r = await registrarDescargaAction(null, fd);
      } catch (e) {
        // A rede caiu no envio: vai para a fila com a MESMA chave (o servidor devolve a já gravada, sem duplicar).
        if (isNetworkError(e)) {
          if (await salvarOffline(dados, gpsDados, fotos)) lembrarNova();
          return;
        }
        throw e;
      }
      if (!r?.ok) {
        setErros(r?.fieldErrors ?? {});
        return setErro(r?.error ?? "Falha ao registrar a descarga.");
      }
      lembrarNova();
      rascunho.apagar();
      setResultado({ ok: r.status === "registrada", texto: textoResultado(r) });
      router.refresh();
    } finally {
      gravando.current = false;
      setPending(false);
    }
  }

  /** Guarda na fila do celular; devolve se guardou (6c: só então a aplicação nova é lembrada). */
  async function salvarOffline(dados: RegistrarDescargaDados, g: unknown, fotos: { termometro: Blob; descarga: Blob }): Promise<boolean> {
    const p = DESCARGA_OFFLINE_SCHEMA.safeParse({ ...dados, gps: g });
    if (!p.success) {
      setErros(Object.fromEntries(p.error.issues.map((i) => [String(i.path[0]), i.message])));
      setErro("Verifique os campos.");
      return false;
    }
    const op = buildDescargaOp({ dados: { ...dados, data_hora: dados.data_hora!, gps: g as never }, fotos, resumo: { placa: carga?.placa ?? null, obra: "" } });
    if (!(await enqueueOfflineOp(op))) {
      setErro("Sem internet e sem espaço no celular para guardar a descarga. Nada foi gravado.");
      return false;
    }
    // Enfileirada: a fila guarda a descarga; o rascunho (ainda não enviado nem enfileirado) sai.
    rascunho.apagar();
    setResultado({
      ok: true,
      texto: aguardandoCarga
        ? "Descarga guardada como pendente: sobe quando a carga chegar ao servidor (até 24 h; depois o gestor confere)."
        : "Descarga guardada no celular: sobe quando a internet voltar. O servidor confere a carga ao sincronizar.",
    });
    return true;
  }

  function novaDescarga() {
    setCodigo(null);
    setCarga(null);
    setResultado(null);
    setTemp("");
    setFotoTermometro(null);
    setFotoDescarga(null);
    setJustObra("");
    setJustKm("");
    setAguardandoCarga(null);
    setHoraEditada(false);
    setHora(horaAgora());
  }

  if (resultado) {
    return (
      <section className="space-y-3" aria-live="polite">
        <p data-testid="descarga-resultado"
          className={`rounded-md p-3 text-app-body font-semibold ${resultado.ok ? "bg-status-ok-bg text-status-ok-text" : "bg-status-block-bg text-status-block-text"}`}>
          {resultado.texto}
        </p>
        <button type="button" onClick={novaDescarga} className={`${BOTAO} w-full bg-forest-ink text-paper`}>Nova descarga</button>
      </section>
    );
  }

  // 6c: a criada neste celular some da lista local quando o servidor já a devolve (sem opção repetida).
  const opcoesAplicacao = [
    ...aplicacoes.map((a) => ({ id: a.id, rotulo: `${a.trecho} · ${formatDecimal(a.quantidadeT, 3)} t${dataDaAbertura(a.data, hojeLocal()) ? ` · aberta em ${dataDaAbertura(a.data, hojeLocal())}` : ""}` })),
    ...locais.filter((l) => !aplicacoes.some((a) => a.id === l.id)).map((l) => ({ id: l.id, rotulo: l.rotulo })),
  ];

  return (
    <div className="space-y-4" data-testid="descarga-form">
      {avisoGps}
      <LerCodigoCarga onCodigo={(c) => void onCodigo(c)} desabilitado={pending} />
      {erro && <p role="alert" className="text-app-body text-status-block-text">{erro}</p>}

      {codigo && aguardandoCarga && (
        <p className="rounded-md bg-status-warn-bg text-status-warn-text p-3 text-app-body">
          {aguardandoCarga} Registre normalmente: a descarga fica pendente até a carga {codigo} chegar.
        </p>
      )}
      {codigo && !carga && !online && (
        <p className="rounded-md bg-status-warn-bg text-status-warn-text p-3 text-app-body">
          Sem internet: a carga {codigo} não foi conferida. Registre; o servidor confere ao sincronizar (retida, cancelada ou já descarregada vira pendência).
        </p>
      )}

      {carga && (
        <section className="rounded-md border border-subtle bg-paper p-3 space-y-1 text-app-body" aria-label="Carga conferida">
          <p className="font-mono font-bold text-forest-ink text-xl">{carga.codigo} · {carga.placa}</p>
          <p>{carga.usina} · lote {carga.lote} · traço {carga.traco} · {formatDecimal(carga.pesoT, 3)} t</p>
          <p>Destino no ticket: {carga.obra} · {carga.rodovia} km {formatDecimal(carga.km, 3)}</p>
          <p className="text-lichen">Faixa na chegada: {formatDecimal(carga.faixaChegada.min, 1)}–{formatDecimal(carga.faixaChegada.max, 1)} °C</p>
          {motivoBloqueio && <p role="alert" className="rounded-md bg-status-block-bg text-status-block-text p-2 font-semibold">{motivoBloqueio}</p>}
          {!motivoBloqueio && carga.outraObra && (
            <p className="rounded-md bg-status-warn-bg text-status-warn-text p-2">Carga destinada a outra obra ({carga.obra}): justifique para registrar aqui.</p>
          )}
        </section>
      )}

      {codigo && !motivoBloqueio && (carga || !online || aguardandoCarga) && (
        <div className="space-y-3">
          {rascunho.aviso && <AvisoRascunho salvoEm={rascunho.aviso.salvoEm} aoContinuar={continuarRascunho} aoDescartar={rascunho.descartarAviso} />}
          <section aria-label="Aplicação desta descarga" className="space-y-2" data-testid="descarga-somar">
            {candidatas.length === 0 ? (
              <p className="rounded-md bg-status-warn-bg text-status-warn-text p-3 text-app-body font-semibold">
                {abertasDele.length > 0
                  ? `Nenhuma aplicação sua aberta na ${rotuloFaixa(faixa)}. Abra uma aplicação para esta descarga: confira o trecho e as faixas abaixo.`
                  : "Nenhuma aplicação aberta. Abra uma aplicação para esta descarga: confira o trecho abaixo."}
              </p>
            ) : (
              <>
                <button type="button" aria-pressed={aplicacao === candidatas[0].id} onClick={() => setAplicacao(candidatas[0].id)}
                  className={`min-h-[64px] w-full px-4 py-2 rounded-md font-semibold text-app-body text-left border-2 border-forest-ink ${FOCO} ${aplicacao === candidatas[0].id ? "bg-forest-ink text-paper" : "bg-paper text-forest-ink"}`}>
                  <span className="block">{textoSomar(candidatas[0])}</span>
                  {candidatas[0].faixas.length > 0 && <span className="block text-app-label">Faixas: {textoFaixas(candidatas[0].faixas)}</span>}
                  {dataDaAbertura(candidatas[0].data, hojeLocal()) && <span className="block text-app-label">Aberta em {dataDaAbertura(candidatas[0].data, hojeLocal())}</span>}
                  {aplicacao === candidatas[0].id && <span className="block text-app-label">Somando a esta aplicação</span>}
                </button>
                {candidatas.length > 1 && (
                  <ul aria-label="Outras aplicações abertas" className="space-y-2">
                    {candidatas.slice(1).map((c) => (
                      <li key={c.id}>
                        <button type="button" aria-pressed={aplicacao === c.id} onClick={() => setAplicacao(c.id)}
                          className={`${BOTAO} w-full text-left border-2 border-forest-ink ${FOCO} ${aplicacao === c.id ? "bg-forest-ink text-paper" : "bg-paper text-forest-ink"}`}>
                          <span className="block">{textoSomar(c)}</span>
                          {c.faixas.length > 0 && <span className="block text-app-label">Faixas: {textoFaixas(c.faixas)}</span>}
                          {dataDaAbertura(c.data, hojeLocal()) && <span className="block text-app-label">Aberta em {dataDaAbertura(c.data, hojeLocal())}</span>}
                          {aplicacao === c.id && <span className="block text-app-label">Somando a esta aplicação</span>}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                <button type="button" aria-pressed={modo === NOVA} onClick={() => setAplicacao(NOVA)}
                  className={`${BOTAO} w-full text-forest-ink ${FOCO} ${modo === NOVA ? "border-2 border-forest-ink font-bold" : "border border-subtle"}`}>
                  Outra aplicação
                </button>
              </>
            )}
          </section>
          {carga?.outraObra && (
            <div>
              <label htmlFor="descarga-just-obra" className={ROTULO}>Justificativa (carga de outra obra) *</label>
              <textarea id="descarga-just-obra" rows={2} value={justObra} onChange={(e) => setJustObra(e.target.value)} className={inputCls(!!erros.justificativa_obra)} />
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="descarga-hora" className={ROTULO}>Hora da descarga *</label>
              <input id="descarga-hora" type="time" value={hora} onChange={(e) => { setHora(e.target.value); setHoraEditada(true); }} className={`${inputCls(!!erros.data_hora)} ${CAMPO}`} />
              <Erro msg={erros.data_hora} />
            </div>
            <div>
              <label htmlFor="descarga-rodovia" className={ROTULO}>Rodovia *</label>
              <select id="descarga-rodovia" value={rodovia} onChange={(e) => setRodovia(e.target.value)} className={`${inputCls(!!erros.rodovia)} ${CAMPO}`}>
                <option value="">—</option>
                {rodovias.map((r) => <option key={r} value={r}>{r}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="descarga-km" className={ROTULO}>Km *</label>
              <input id="descarga-km" inputMode="decimal" value={km} onChange={(e) => setKm(e.target.value)} className={`${inputCls(!!erros.km)} ${CAMPO}`} />
              <Erro msg={erros.km} />
            </div>
            <div>
              <label htmlFor="descarga-faixa" className={ROTULO}>Faixa *</label>
              <select id="descarga-faixa" value={faixa} onChange={(e) => trocarFaixa(e.target.value)} className={`${inputCls(!!erros.faixa)} ${CAMPO}`}>
                {TRECHO_FAIXAS.map((f) => <option key={f} value={f}>{TRECHO_FAIXA_LABEL[f]}</option>)}
              </select>
            </div>
          </div>
          {kmFora && (
            <div>
              <p className="text-app-label text-status-warn-text">Km fora do trecho da obra.</p>
              <label htmlFor="descarga-just-km" className={ROTULO}>Justificativa (km fora do trecho) *</label>
              <textarea id="descarga-just-km" rows={2} value={justKm} onChange={(e) => setJustKm(e.target.value)} className={inputCls(!!erros.justificativa_km)} />
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="descarga-temp" className={ROTULO}>Temperatura na chegada (°C) *</label>
              <input id="descarga-temp" inputMode="decimal" value={temp} onChange={(e) => setTemp(e.target.value)} className={`${inputCls(!!erros.temperatura_c)} ${CAMPO}`} />
              <Erro msg={erros.temperatura_c} />
            </div>
            <div>
              <label htmlFor="descarga-termometro" className={ROTULO}>Termômetro *</label>
              <select id="descarga-termometro" value={termometro} onChange={(e) => setTermometro(e.target.value)} className={`${inputCls(!!erros.termometro_id)} ${CAMPO}`}>
                <option value="">—</option>
                {termometros.map((t) => <option key={t.id} value={t.id}>{t.codigo} · {t.descricao}</option>)}
              </select>
            </div>
          </div>
          {(situacao === "abaixo" || situacao === "acima") && (
            <p data-testid="descarga-aviso-temperatura" className="rounded-md bg-status-block-bg text-status-block-text p-2 font-semibold">
              Temperatura fora da faixa da chegada: a carga será recusada na pista (NC e retorno à usina).
            </p>
          )}
          {termometros.length === 0 && <p className="text-app-label text-status-block-text">Nenhum termômetro com calibração vigente cadastrado.</p>}
          <div>
            <label htmlFor="descarga-foto-termometro" className={`${BOTAO} flex items-center justify-center border border-dashed border-subtle text-forest-ink cursor-pointer`}>
              {fotoTermometro ? "Tirar de novo a foto do termômetro" : "Foto da leitura do termômetro *"}
            </label>
            <input id="descarga-foto-termometro" data-testid="descarga-foto-termometro" type="file" accept="image/*" capture="environment" className="sr-only"
              onChange={(e) => setFotoTermometro(e.target.files?.[0] ?? null)} />
            <Erro msg={erros.foto_termometro} />
          </div>
          <CameraCaminhao foto={fotoDescarga} onCapturada={setFotoDescarga} erro={erros.foto_descarga} textos={TEXTOS_CAMERA} />

          <div>
            <label htmlFor="descarga-aplicacao" className={ROTULO}>Aplicação do dia *</label>
            <select id="descarga-aplicacao" value={modo} onChange={(e) => setAplicacao(e.target.value)} className={`${inputCls(!!erros.aplicacao_id)} ${CAMPO}`}>
              <option value="">—</option>
              {opcoesAplicacao.map((a) => <option key={a.id} value={a.id}>{a.rotulo}</option>)}
              <option value={NOVA}>Nova aplicação</option>
            </select>
          </div>
          {sobrepostas.length > 0 && (
            <p role="status" data-testid="descarga-aviso-sobreposicao" className="rounded-md bg-status-warn-bg text-status-warn-text p-3 text-app-body font-semibold">
              Atenção: outro apontador tem aplicação aberta neste trecho na mesma faixa ({textoFaixas(faixasEmComum(sobrepostas, refSobreposicao?.faixas ?? []))}). Confira com ele para não aplicar duas vezes no mesmo lugar. Pode continuar.
            </p>
          )}
          {modo === NOVA && (
            <div className="grid grid-cols-2 gap-3 rounded-md border border-subtle p-3">
              <div className="col-span-2">
                <label htmlFor="descarga-ap-trecho" className={ROTULO}>Trecho da aplicação *</label>
                <select id="descarga-ap-trecho" value={nova.trecho_id} onChange={(e) => setNova({ ...nova, trecho_id: e.target.value })} className={`${inputCls(false)} ${CAMPO}`}>
                  <option value="">—</option>
                  {trechos.map((t) => <option key={t.id} value={t.id}>{t.rotulo}</option>)}
                </select>
              </div>
              <div>
                <label htmlFor="descarga-ap-motivo" className={ROTULO}>Motivo da aplicação *</label>
                <select id="descarga-ap-motivo" value={nova.motivo} onChange={(e) => setNova({ ...nova, motivo: e.target.value })} className={`${inputCls(false)} ${CAMPO}`}>
                  <option value="">—</option>
                  {MOTIVOS_APLICACAO.map((m) => <option key={m} value={m}>{MOTIVO_APLICACAO_LABEL[m]}</option>)}
                </select>
              </div>
              <div>
                <label htmlFor="descarga-ap-esp" className={ROTULO}>Espessura (mm) *</label>
                <input id="descarga-ap-esp" inputMode="decimal" value={nova.espessura_mm} onChange={(e) => setNova({ ...nova, espessura_mm: e.target.value })} className={`${inputCls(false)} ${CAMPO}`} />
              </div>
              {precisaPeriodo && (
                <div className="col-span-2">
                  <label htmlFor="descarga-ap-periodo" className={ROTULO}>Período de medição *</label>
                  <select id="descarga-ap-periodo" value={periodoNova} onChange={(e) => setPeriodoNova(e.target.value)} className={`${inputCls(false)} ${CAMPO}`}>
                    <option value="">— Escolha o período —</option>
                    {candidatosPeriodo.map((p) => <option key={p.id} value={p.id}>{rotuloPeriodo(p)}</option>)}
                  </select>
                  <p className="text-app-label text-lichen mt-1">Este mês tem mais de um período de medição. Escolha em qual esta aplicação será medida.</p>
                </div>
              )}
              <fieldset className="col-span-2" data-testid="descarga-ap-faixas">
                <legend className={ROTULO}>Faixas desta aplicação *</legend>
                <div className="flex flex-wrap gap-2">
                  {TRECHO_FAIXAS.map((f) => {
                    const daDescarga = f === faixa;
                    return (
                      <label key={f} {...esperaProps(pronto)}
                        className={`inline-flex min-h-[44px] min-w-[44px] items-center gap-2 rounded-md border border-subtle px-3 text-app-body ${CLASSE_ESPERA}`}>
                        <input type="checkbox" className="h-5 w-5" checked={daDescarga || faixasNova.includes(f)} disabled={daDescarga || !pronto}
                          onChange={(e) => setFaixasNova((l) => (e.target.checked ? [...l, f] : l.filter((x) => x !== f)))} />
                        {TRECHO_FAIXA_LABEL[f]}
                      </label>
                    );
                  })}
                </div>
                <p className="mt-1 text-app-label text-lichen">Marque todas as faixas por onde a máquina passa nesta aplicação (passada larga = uma aplicação). A faixa desta descarga já vem marcada.</p>
              </fieldset>
              <p className="col-span-2 text-app-label text-lichen">A quantidade é a soma das descargas; a área é informada ao fechar a aplicação.</p>
            </div>
          )}

          <p className="text-app-label text-lichen" data-testid="descarga-gps">
            {gps === null ? "Lendo a localização…" : gps.ok ? `Localização: ±${Math.round(gps.precisaoM)} m` : MSG_GPS[gps.motivo]}
          </p>
          {gps && !gps.ok && (
            <div className="flex gap-2">
              <button type="button" onClick={() => void lerGps().then(setGps)} className={`${BOTAO} flex-1 border border-subtle`}>Tentar de novo</button>
              <button type="button" disabled={pending} onClick={() => void salvar(true)} className={`${BOTAO} flex-1 border border-subtle`}>Registrar sem localização</button>
            </div>
          )}
          <IndicadorRascunho salvoEm={rascunho.salvoEm} />
          <button type="button" disabled={pending} onClick={() => void salvar()} className={`${BOTAO} w-full bg-forest-ink text-paper disabled:opacity-50 inline-flex items-center justify-center gap-2`}>
            <NovoIcon width={20} height={20} />
            Registrar descarga
          </button>
          <button type="button" disabled={pending} onClick={() => (rascunho.temAlgo() ? setConfirmando(true) : novaDescarga())} className={`${BOTAO} w-full border border-subtle text-forest-ink`}>
            Cancelar
          </button>
          <ConfirmarDescarte
            open={confirmando}
            onOpenChange={setConfirmando}
            aoDescartar={() => {
              rascunho.apagar();
              novaDescarga();
            }}
          />
        </div>
      )}
    </div>
  );
}
