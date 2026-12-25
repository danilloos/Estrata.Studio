"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { SalvarIcon, TentarDeNovoIcon } from "@/components/icons/acao";
import { useRouter } from "next/navigation";
import { FormPanel } from "@/components/ui/FormPanel";
import { inputCls } from "@/components/ui/inputCls";
import { CaminhaoFormPanel } from "@/components/caminhao/CaminhaoFormPanel";
import { MotoristaCampo } from "@/components/caminhao/MotoristaCampo";
import { CameraCaminhao, type FotoCapturada } from "@/components/carga/CameraCaminhao";
import { estamparFoto } from "@/components/carga/estamparFoto";
import { registrarSaidaAction } from "@/lib/carga/actions";
import { useAvisoGps } from "@/components/legal/AvisoGpsFiscal";
import { leituraRecente, lerLocalizacao, MSG_GPS, type LeituraGps } from "@/lib/carga/gps";
import { LOCALIZACAO_PRECISAO_MAX_M } from "@/lib/carga/status";
import { linhasEstampa } from "@/lib/domain/carga/estampa";
import { reduzirFoto } from "@/lib/caminhao/reduzirFoto";
import { FOTO_MAX_BYTES, resumoFotos } from "@/lib/caminhao/status";
import { formatarPlaca, normalizarPlaca, placaValida } from "@/lib/domain/placa";
import { formatDate } from "@/lib/domain/format";
import { parseNumeroPtBr } from "@/lib/form/parse-form-value";
import { kmDentroDoTrecho, rodoviasDosTrechos } from "@/lib/domain/carga/destino";
import { TRECHO_FAIXAS, TRECHO_FAIXA_LABEL, TRECHO_SENTIDOS, TRECHO_SENTIDO_LABEL, rotuloFaixa } from "@/lib/trecho/status";
import type { CaminhaoListRow, MotoristaAtual } from "@/lib/caminhao/schema";
import type { FaixaTemperatura, ObraDestino, TermometroOpcao } from "@/lib/carga/queries";
import { TicketOffline } from "@/components/carga/TicketOffline";
import { montarSaidaOffline } from "@/lib/carga/offline";
import { getCorrectedNowIso } from "@/lib/offline/clock";
import { copiaDesatualizada } from "@/lib/offline/copia";
import { buildSaidaOp, uuid } from "@/lib/offline/queue";
import { enqueueOfflineOp, isNetworkError, isOffline } from "@/lib/offline/submit";
import { useOnline } from "@/lib/offline/useOnline";
import { gerarCodigoCarga } from "@/lib/domain/carga/codigo";
import type { SaidaCreatePayload } from "@/lib/offline/protocol";
import { urlTicketCarga } from "@/lib/domain/carga/ticket";
import { APP_URL } from "@/lib/app-url";
import { formatarTelefone } from "@/lib/domain/telefone";
import type { SaidaRow } from "@/lib/carga/schema";
import { AvisoRascunho } from "@/components/rascunho/RascunhoUi";
import { CAMPOS_SAIDA, sanearSaida } from "@/lib/rascunho/formularios";
import { useRascunho } from "@/lib/rascunho/useRascunho";

/**
 * Registro da saída de carga (T-250 fatia 4a, DECISÃO-78/79). Celular primeiro, alvo ≥ 44 px.
 * A última saída do lote sugere destino e termômetro. Placa sem cadastro abre o cadastro do
 * caminhão aqui mesmo (3 fotos) e volta com a placa. Foto da leitura do termômetro pela câmera.
 * Avisos que pedem justificativa (peso acima da capacidade, empreiteira não habilitada) e o
 * de km fora do trecho aparecem antes de gravar; o banco confere tudo de novo.
 *
 * 4b (DECISÃO-74/81): pede a localização ao abrir e lê o GPS de novo na hora de gravar; sem GPS,
 * "Libere a localização" + "Tentar de novo", e o fiscal pode seguir (grava com o selo). Foto do
 * caminhão pela câmera ao vivo; a estampa é desenhada ao gravar, com os dados finais da saída.
 */
export interface SaidaFormProps {
  usinaId: string;
  loteId: string;
  /** Usina e traço do lote: entram na estampa da foto do caminhão. */
  usinaNome: string;
  traco: string;
  obras: ObraDestino[];
  termometros: TermometroOpcao[];
  caminhoes: CaminhaoListRow[];
  /** `obra:empreiteira` vigentes hoje. */
  habilitacoes: string[];
  ultima: SaidaRow | null;
  podeCadastrarCaminhao: boolean;
  verMotorista: boolean;
  empreiteiras: { id: string; nome: string }[];
  /** Fatia 5 (DECISÃO-83): código do lote, faixas de temperatura por obra e hora em que a página foi gerada. */
  loteCodigo: string;
  faixas: FaixaTemperatura[];
  geradoEm: string;
}

const ROTULO = "block font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide mb-1.5";
const CAMPO = "min-h-[48px]";
/** Corpo da action até 10 MB: as 2 fotos juntas ficam abaixo disto. */
const FOTOS_MAX_BYTES = 9.5 * 1024 * 1024;
/** 5b: de quanto em quanto tempo a tela confere se a cópia local passou de 24 h. */
const COPIA_CONFERE_MS = 60_000;

function rotuloDe<T extends string>(mapa: Readonly<Record<T, string>>, v: FormDataEntryValue | null): string {
  const s = String(v ?? "");
  return (mapa as Record<string, string>)[s] ?? s;
}

function AvisoGps({ gps, lendo, onTentar, onSemLocalizacao, pending }: {
  gps: LeituraGps | null;
  lendo: boolean;
  onTentar: () => void;
  onSemLocalizacao: () => void;
  pending: boolean;
}) {
  if (lendo || !gps) return <p className="text-app-label text-lichen" data-testid="saida-gps">Lendo a localização do celular…</p>;
  if (gps.ok) {
    const imprecisa = gps.precisaoM > LOCALIZACAO_PRECISAO_MAX_M;
    return (
      <p className={imprecisa ? "text-app-body text-status-warn-text" : "text-app-label text-lichen"} data-testid="saida-gps">
        Localização: ±{Math.round(gps.precisaoM)} m{imprecisa ? " (localização imprecisa: o ticket sai com aviso)" : ""}
      </p>
    );
  }
  return (
    <div role="alert" className="rounded-md bg-status-warn-bg text-status-warn-text p-3 space-y-2" data-testid="saida-gps">
      <p className="text-app-body font-semibold">{MSG_GPS[gps.motivo]}</p>
      <p className="text-app-label">Sem localização, o ticket sai com o selo &quot;sem localização&quot; e abre NC.</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={onTentar} disabled={pending}
          className="inline-flex items-center gap-2 px-4 min-h-[48px] rounded-md bg-forest-ink text-paper font-semibold disabled:opacity-50">
          <TentarDeNovoIcon width={20} height={20} />
          Tentar de novo
        </button>
        <button type="button" onClick={onSemLocalizacao} disabled={pending}
          className="px-4 min-h-[48px] rounded-md border border-status-warn-text font-semibold disabled:opacity-50">
          Registrar sem localização
        </button>
      </div>
    </div>
  );
}

/**
 * Motorista sem internet (DECISÃO-83): a troca fica no celular e vai com a saída (o servidor grava no
 * caminhão; inválida vira pendência). Sem `<form>`: está fora do formulário da saída.
 */
function MotoristaOffline({ motorista, trocando, podeTrocar, onTrocar, onUsar, onCancelar }: {
  motorista: { nome: string; whatsapp: string } | null;
  trocando: boolean;
  podeTrocar: boolean;
  onTrocar: () => void;
  onUsar: (m: { nome: string; whatsapp: string }) => void;
  onCancelar: () => void;
}) {
  const [nome, setNome] = useState("");
  const [whats, setWhats] = useState("");
  if (!trocando) {
    return (
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <p className="text-app-body">
          Motorista: {motorista ? `${motorista.nome} (${formatarTelefone(motorista.whatsapp)})` : "não informado"}
        </p>
        {podeTrocar && (
          <button type="button" onClick={onTrocar} className="px-4 min-h-[44px] rounded-md border border-subtle font-semibold">
            Trocar motorista
          </button>
        )}
      </div>
    );
  }
  return (
    <div className="space-y-2 rounded-md border border-subtle p-3">
      <p className="text-app-label text-lichen">Sem internet: a troca vai com a saída e vale para o caminhão.</p>
      <label htmlFor="saida-mot-nome" className={ROTULO}>Nome do motorista *</label>
      <input id="saida-mot-nome" value={nome} onChange={(e) => setNome(e.target.value)} maxLength={120} className={`${inputCls(false)} ${CAMPO}`} />
      <label htmlFor="saida-mot-whats" className={ROTULO}>WhatsApp do motorista *</label>
      <input id="saida-mot-whats" value={whats} onChange={(e) => setWhats(e.target.value)} inputMode="tel" maxLength={30} className={`${inputCls(false)} ${CAMPO}`} />
      <div className="flex gap-2">
        <button type="button" disabled={!nome.trim() || !whats.trim()} onClick={() => onUsar({ nome: nome.trim(), whatsapp: whats.trim() })}
          className="px-4 min-h-[44px] bg-forest-ink text-paper rounded-md font-semibold disabled:opacity-50">
          Usar este motorista
        </button>
        <button type="button" onClick={onCancelar} className="px-4 min-h-[44px] rounded-md border border-subtle">Voltar</button>
      </div>
    </div>
  );
}

/** Campos de texto e escolha que o formulário guarda no DOM (os controlados vêm do estado). */
function coletarNaoControlados(form: HTMLFormElement): Record<string, string> {
  const v: Record<string, string> = {};
  for (const [k, x] of new FormData(form).entries()) {
    if (typeof x === "string" && ["sentido", "faixa", "ticket_balanca", "temperatura_c", "termometro_id", "justificativa_empreiteira", "justificativa_peso"].includes(k)) v[k] = x;
  }
  return v;
}

function Erro({ msg }: { msg?: string }) {
  return msg ? <p className="text-app-label text-status-block-text mt-1">{msg}</p> : null;
}

export function SaidaForm(props: SaidaFormProps) {
  const { usinaId, loteId, obras, termometros, caminhoes, habilitacoes, ultima } = props;
  const router = useRouter();
  const { avisoGps, antesDoGps } = useAvisoGps();
  const termoSugerido = termometros.some((t) => t.id === ultima?.termometroId) ? ultima!.termometroId : "";
  const [placa, setPlaca] = useState("");
  const [obraId, setObraId] = useState(ultima?.obraId ?? (obras.length === 1 ? obras[0].id : ""));
  const [rodovia, setRodovia] = useState(ultima?.rodovia ?? "");
  const [km, setKm] = useState(ultima ? String(ultima.km).replace(".", ",") : "");
  const [peso, setPeso] = useState("");
  const [foto, setFoto] = useState<File | null>(null);
  const [cadastro, setCadastro] = useState(false);
  const [motoristas, setMotoristas] = useState<Record<string, MotoristaAtual>>({});
  const [erro, setErro] = useState<string | null>(null);
  const [erros, setErros] = useState<Record<string, string>>({});
  const [pending, setPending] = useState(false);
  const [fotoCaminhao, setFotoCaminhao] = useState<FotoCapturada | null>(null);
  const [gps, setGps] = useState<LeituraGps | null>(null);
  const [lendoGps, setLendoGps] = useState(false);
  const formRef = useRef<HTMLFormElement | null>(null);
  // Fatia 5 (DECISÃO-83): sem internet, a saída vai para a fila e o ticket sai do celular.
  const online = useOnline();
  const [velha, setVelha] = useState(false);
  const [ticketOffline, setTicketOffline] = useState<{ opId: string; payload: SaidaCreatePayload } | null>(null);
  const [motoristaOff, setMotoristaOff] = useState<{ nome: string; whatsapp: string } | null>(null);
  const [trocandoOff, setTrocandoOff] = useState(false);
  // Rascunho automático (só no aparelho): campos controlados vêm do estado, os demais do formulário a cada mudança.
  // Nunca entram foto, localização, motorista, chave de envio nem código. Gravar com sucesso (ou na fila) apaga.
  const [naoControlados, setNaoControlados] = useState<Record<string, unknown>>({});
  const [inicial, setInicial] = useState<Record<string, string>>({});
  const [chaveForm, setChaveForm] = useState(0);
  const rascunho = useRascunho({
    form: "saida", alvo: null, ativo: true, campos: CAMPOS_SAIDA,
    valores: { ...naoControlados, placa, obra_id: obraId, rodovia, km, peso_t: peso },
  });
  function continuarRascunho() {
    const g = rascunho.continuar();
    if (!g) return;
    const v = sanearSaida(g, { obras: obras.map((o) => o.id), termometros: termometros.map((t) => t.id) });
    const { placa: p, obra_id: ob, rodovia: ro, km: k, peso_t: pe, ...resto } = v as Record<string, string>;
    if (p !== undefined) setPlaca(p);
    if (ob !== undefined) setObraId(ob);
    if (ro !== undefined) setRodovia(ro);
    if (k !== undefined) setKm(k);
    if (pe !== undefined) setPeso(pe);
    setNaoControlados(resto);
    setInicial(resto);
    setChaveForm((n) => n + 1);
  }
  // 5b: a cópia pode passar de 24 h com a tela aberta: confere a cada minuto e ao voltar o foco
  // (e de novo na hora de salvar, em salvarOffline).
  useEffect(() => {
    const conferir = () => setVelha(copiaDesatualizada(props.geradoEm, Date.now()));
    conferir();
    const intervalo = window.setInterval(conferir, COPIA_CONFERE_MS);
    window.addEventListener("focus", conferir);
    document.addEventListener("visibilitychange", conferir);
    return () => {
      window.clearInterval(intervalo);
      window.removeEventListener("focus", conferir);
      document.removeEventListener("visibilitychange", conferir);
    };
  }, [props.geradoEm]);

  async function lerGps(): Promise<LeituraGps> {
    setLendoGps(true);
    // T-259: aviso de localização uma vez por aparelho, antes da 1ª leitura.
    await antesDoGps();
    const g = await lerLocalizacao();
    setGps(g);
    setLendoGps(false);
    return g;
  }
  // Pede a permissão de localização logo ao abrir (DECISÃO-81), antes de gravar.
  useEffect(() => {
    void lerGps();
    // Só ao montar: as próximas leituras são por "Tentar de novo" e na hora de gravar.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const placaNorm = normalizarPlaca(placa);
  const caminhao = caminhoes.find((c) => c.placa === placaNorm);
  const motorista = caminhao ? (motoristas[caminhao.id] ?? caminhao.motorista) : null;
  const obra = obras.find((o) => o.id === obraId);
  const rodovias = useMemo(() => rodoviasDosTrechos(obra?.trechos ?? []), [obra]);
  const kmNum = parseNumeroPtBr(km);
  const kmFora = !!obra && rodovia !== "" && kmNum !== null && !kmDentroDoTrecho(obra.trechos, rodovia, kmNum);
  const pesoNum = parseNumeroPtBr(peso);
  const acimaCapacidade = !!caminhao && pesoNum !== null && pesoNum > caminhao.capacidade_t;
  const naoHabilitada = !!caminhao && !!obraId && !habilitacoes.includes(`${obraId}:${caminhao.empreiteira_id}`);
  const incompleto = !!caminhao && !resumoFotos(caminhao.angulos).completo;

  /** Sem internet (ou a rede caiu no envio): monta a saída no celular, guarda na fila e mostra o ticket. */
  async function salvarOffline(
    fd: FormData,
    fotos: SaidaCreatePayload["fotos"],
    local: Extract<LeituraGps, { ok: true }> | null,
    chave: { saidaId: string; codigo: string }
  ): Promise<void> {
    if (!caminhao) return;
    const campos: Record<string, string> = {};
    for (const [k, v] of fd.entries()) if (typeof v === "string") campos[k] = v;
    const m = montarSaidaOffline({
      campos, agoraIso: getCorrectedNowIso(), gps: local, motorista: motoristaOff, chave,
      copiaDesatualizada: copiaDesatualizada(props.geradoEm, Date.now()),
      faixa: props.faixas.find((f) => f.obraId === obraId) ?? null,
      contexto: { placa: caminhao.placa, lote: props.loteCodigo, usina: props.usinaNome, traco: props.traco, obra: obra?.nome ?? "—" },
    });
    if (!m.ok) {
      setErros(m.fieldErrors);
      return setErro("Verifique os campos.");
    }
    const op = buildSaidaOp({
      dados: m.dados, usinaId, fotos, ticket: m.ticket,
      motoristaWhatsapp: motoristaOff?.whatsapp ?? motorista?.whatsapp ?? null,
    });
    if (!(await enqueueOfflineOp(op))) {
      return setErro("Sem internet e sem espaço no celular para guardar a saída. Nada foi gravado.");
    }
    rascunho.apagar();
    setTicketOffline({ opId: op.id, payload: op.payload as SaidaCreatePayload });
  }

  function novaSaida() {
    setTicketOffline(null);
    setFoto(null);
    setFotoCaminhao(null);
    setPeso("");
    setPlaca("");
    setMotoristaOff(null);
    formRef.current?.reset();
  }

  async function salvar(form: HTMLFormElement | null, semLocalizacao = false) {
    if (!form) return;
    setErro(null);
    setErros({});
    if (!caminhao) return setErro("Escolha um caminhão cadastrado pela placa.");
    if (incompleto) return setErro("O caminhão precisa das 3 fotos. Complete em Caminhões.");
    if (props.verMotorista && !motorista && !motoristaOff) return setErro("Informe o motorista do caminhão.");
    if (!foto) return setErros({ foto_termometro: "Tire a foto da leitura do termômetro." });
    if (!fotoCaminhao) return setErros({ foto_caminhao: "Tire a foto do caminhão (câmera do app)." });
    setPending(true);
    try {
      // DECISÃO-84: vale a leitura da abertura se tiver até 2 min; senão lê de novo. Falhou e o fiscal
      // ainda não escolheu seguir sem localização: para aqui.
      const g = semLocalizacao ? null : (leituraRecente(gps, Date.now()) ?? (await lerGps()));
      if (g && !g.ok) return;
      const local = g?.ok ? g : null;
      const fd = new FormData(form);
      const estampada = await estamparFoto(
        fotoCaminhao.file,
        linhasEstampa({
          capturadaEm: fotoCaminhao.capturadaEm,
          placa: caminhao.placa,
          usina: props.usinaNome,
          traco: props.traco,
          pesoT: parseNumeroPtBr(String(fd.get("peso_t") ?? "")),
          destino: {
            rodovia,
            km: kmNum,
            sentido: rotuloDe(TRECHO_SENTIDO_LABEL, fd.get("sentido")),
            faixa: rotuloFaixa(String(fd.get("faixa") ?? "")),
          },
          localizacao: local ? { lat: local.lat, lng: local.lng } : null,
        }),
        obra?.logo ?? { tipo: "texto", texto: obra?.concessao ?? props.usinaNome },
        obra?.concessao ?? props.usinaNome
      );
      const reduzida = await reduzirFoto(foto);
      if (reduzida.size > FOTO_MAX_BYTES) return setErro("Foto acima de 8 MB — tire de novo com resolução menor.");
      if (reduzida.size + estampada.size > FOTOS_MAX_BYTES) {
        return setErro("Fotos grandes demais para enviar juntas. Tire de novo a foto do caminhão.");
      }
      fd.set("lote_id", loteId);
      fd.set("caminhao_id", caminhao.id);
      fd.set("foto_termometro", reduzida);
      fd.set("foto_caminhao", estampada);
      if (local) {
        fd.set("gps_lat", String(local.lat));
        fd.set("gps_lng", String(local.lng));
        fd.set("gps_precisao_m", String(local.precisaoM));
        if (local.lidoEm != null) fd.set("gps_lido_em", new Date(local.lidoEm).toISOString());
      }
      // T-260 (DECISÃO-87 D14): só a estampada; a original sem estampa não sai do aparelho.
      const fotos = { termometro: reduzida, caminhao: estampada };
      // 5b: chave idempotente e código gerados aqui, iguais no envio online e na fila.
      const chave = { saidaId: uuid(), codigo: gerarCodigoCarga() };
      if (isOffline()) return await salvarOffline(fd, fotos, local, chave);
      fd.set("saida_id", chave.saidaId);
      fd.set("codigo", chave.codigo);
      if (motoristaOff) {
        fd.set("motorista_nome", motoristaOff.nome);
        fd.set("motorista_whatsapp", motoristaOff.whatsapp);
      }
      let r: Awaited<ReturnType<typeof registrarSaidaAction>>;
      try {
        r = await registrarSaidaAction(null, fd);
      } catch (e) {
        // A rede caiu no envio: a saída vai para a fila com a MESMA chave e o MESMO código. Se o servidor
        // chegou a gravar, a fila recebe a mesma saída de volta (replay), sem duplicar.
        if (isNetworkError(e)) return await salvarOffline(fd, fotos, local, chave);
        throw e;
      }
      if (!r?.ok) {
        setErro(r && !r.ok ? (r.error ?? "Falha ao registrar a saída.") : "Falha ao registrar a saída.");
        if (r && !r.ok && r.fieldErrors) setErros(r.fieldErrors);
        return;
      }
      setMotoristaOff(null);
      rascunho.apagar();
      router.push(`/saidas?usina=${usinaId}&lote=${loteId}&ticket=${r.id}`);
    } catch {
      // Rede ou estampa (canvas indisponível): nada foi gravado.
      setErro("Falha ao preparar ou enviar a saída (rede ou foto do caminhão). Nada foi gravado; tente de novo.");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="space-y-4" data-testid="saida-form">
      {avisoGps}
      {rascunho.aviso && <AvisoRascunho salvoEm={rascunho.aviso.salvoEm} aoContinuar={continuarRascunho} aoDescartar={rascunho.descartarAviso} />}
      {/* Placa, cadastro do caminhão e motorista FORA do <form> da saída: os formulários deles
          (inclusive pelo portal do painel) não podem disparar o registro da saída (4a-c).
          O caminhão vai no FormData pelo id; a placa digitada não é enviada. */}
        <div>
          <label htmlFor="saida-placa" className={ROTULO}>Placa *</label>
          <input id="saida-placa" value={placa} onChange={(e) => setPlaca(e.target.value)} list="saida-placas"
            autoCapitalize="characters" autoComplete="off" maxLength={8} placeholder="ABC1D23"
            className={`${inputCls(!caminhao && placa !== "")} ${CAMPO} font-mono text-lg`} />
          <datalist id="saida-placas">
            {caminhoes.map((c) => <option key={c.id} value={formatarPlaca(c.placa)} />)}
          </datalist>
          {caminhao && (
            <p className="text-app-body text-forest-ink mt-1">{caminhao.empreiteira_nome} · {caminhao.capacidade_t} t</p>
          )}
          {!caminhao && placaValida(placaNorm) && (
            <div className="mt-2 space-y-2" data-testid="saida-placa-sem-cadastro">
              <p className="text-app-body text-status-warn-text">Placa sem cadastro neste cliente.</p>
              {!online && (
                <p role="alert" className="text-app-body text-status-block-text">
                  Caminhão novo exige internet (3 fotos e cadastro no servidor). Conecte-se para cadastrar.
                </p>
              )}
              {online && props.podeCadastrarCaminhao && (
                <FormPanel title="Cadastrar caminhão" ctaLabel="Cadastrar caminhão" open={cadastro}
                  onOpenChange={setCadastro} somenteEscrita={false} storageKey="saida-cadastro-caminhao">
                  <CaminhaoFormPanel empreiteiras={props.empreiteiras} placaInicial={placaNorm}
                    onSaved={() => { setCadastro(false); router.refresh(); }} />
                </FormPanel>
              )}
            </div>
          )}
          {incompleto && <p className="text-app-body text-status-warn-text mt-1">Caminhão sem as 3 fotos: complete em Caminhões.</p>}
        </div>

        {caminhao && props.verMotorista && online && (
          <MotoristaCampo key={caminhao.id} caminhaoId={caminhao.id} motorista={motorista}
            podeTrocar={props.podeCadastrarCaminhao}
            onTrocado={(m) => { setMotoristaOff(null); setMotoristas((a) => ({ ...a, [caminhao.id]: m })); }} />
        )}
        {caminhao && props.verMotorista && online && motoristaOff && (
          <p className="text-app-body text-status-warn-text" data-testid="saida-motorista-pendente">
            Troca pendente: {motoristaOff.nome} ({formatarTelefone(motoristaOff.whatsapp)}) — vai com esta saída.
          </p>
        )}
        {caminhao && props.verMotorista && !online && (
          <MotoristaOffline motorista={motoristaOff ?? motorista} trocando={trocandoOff} podeTrocar={props.podeCadastrarCaminhao}
            onTrocar={() => setTrocandoOff(true)}
            onUsar={(m) => { setMotoristaOff(m); setTrocandoOff(false); }}
            onCancelar={() => setTrocandoOff(false)} />
        )}

        {!online && (
          <p role="status" className="rounded-md bg-status-warn-bg text-status-warn-text p-3 text-app-body" data-testid="saida-sem-internet">
            Sem internet: a saída fica no celular (com as fotos) e sobe quando houver sinal.
          </p>
        )}
        {velha && (
          <p role="alert" className="rounded-md bg-status-warn-bg text-status-warn-text p-3 text-app-body font-semibold" data-testid="saida-copia-velha">
            Dados desatualizados (cópia de {new Date(props.geradoEm).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })}).
            A saída grava com pendência de conferência.
          </p>
        )}
        {ticketOffline && (
          <TicketOffline opId={ticketOffline.opId} payload={ticketOffline.payload} onFechar={novaSaida}
            url={urlTicketCarga(APP_URL, ticketOffline.payload.ticket.codigo, ticketOffline.payload.ticket.rodovia, ticketOffline.payload.ticket.km)} />
        )}

      <form key={chaveForm} ref={formRef} className="space-y-4" onChange={(e) => setNaoControlados(coletarNaoControlados(e.currentTarget))} onSubmit={(e) => { e.preventDefault(); void salvar(e.currentTarget); }}>
        <div>
          <label htmlFor="saida-obra" className={ROTULO}>Obra de destino *</label>
          <select id="saida-obra" name="obra_id" value={obraId} onChange={(e) => { setObraId(e.target.value); setRodovia(""); }}
            className={`${inputCls(!!erros.obra_id)} ${CAMPO}`}>
            <option value="">Selecione…</option>
            {obras.map((o) => <option key={o.id} value={o.id}>{o.nome}</option>)}
          </select>
          <Erro msg={erros.obra_id} />
          {naoHabilitada && (
            <div className="mt-2">
              <p className="text-app-body text-status-warn-text">Empreiteira do caminhão sem habilitação vigente nesta obra.</p>
              <label htmlFor="saida-just-emp" className={ROTULO}>Justificativa *</label>
              <textarea id="saida-just-emp" name="justificativa_empreiteira" defaultValue={inicial.justificativa_empreiteira} required rows={2} className={inputCls(false)} />
            </div>
          )}
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="saida-rodovia" className={ROTULO}>Rodovia *</label>
            {rodovias.length > 0 ? (
              <select id="saida-rodovia" name="rodovia" value={rodovia} onChange={(e) => setRodovia(e.target.value)}
                className={`${inputCls(!!erros.rodovia)} ${CAMPO}`}>
                <option value="">Selecione…</option>
                {rodovias.map((r) => <option key={r} value={r}>{r}</option>)}
              </select>
            ) : (
              <input id="saida-rodovia" name="rodovia" value={rodovia} onChange={(e) => setRodovia(e.target.value)}
                autoCapitalize="characters" className={`${inputCls(!!erros.rodovia)} ${CAMPO}`} />
            )}
            <Erro msg={erros.rodovia} />
          </div>
          <div>
            <label htmlFor="saida-km" className={ROTULO}>Km de destino *</label>
            <input id="saida-km" name="km" value={km} onChange={(e) => setKm(e.target.value)} inputMode="decimal"
              placeholder="412,300" className={`${inputCls(!!erros.km)} ${CAMPO} font-mono`} />
            <Erro msg={erros.km} />
          </div>
        </div>
        {kmFora && <p className="text-app-body text-status-warn-text">Km fora dos trechos da obra (grava com aviso).</p>}

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="saida-sentido" className={ROTULO}>Sentido *</label>
            <select id="saida-sentido" name="sentido" defaultValue={inicial.sentido ?? ultima?.sentido ?? ""} className={`${inputCls(!!erros.sentido)} ${CAMPO}`}>
              <option value="">Selecione…</option>
              {TRECHO_SENTIDOS.map((s) => <option key={s} value={s}>{TRECHO_SENTIDO_LABEL[s]}</option>)}
            </select>
            <Erro msg={erros.sentido} />
          </div>
          <div>
            <label htmlFor="saida-faixa" className={ROTULO}>Faixa *</label>
            <select id="saida-faixa" name="faixa" defaultValue={inicial.faixa ?? ultima?.faixa ?? ""} className={`${inputCls(!!erros.faixa)} ${CAMPO}`}>
              <option value="">Selecione…</option>
              {TRECHO_FAIXAS.map((f) => <option key={f} value={f}>{TRECHO_FAIXA_LABEL[f]}</option>)}
            </select>
            <Erro msg={erros.faixa} />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="saida-peso" className={ROTULO}>Peso (t) *</label>
            <input id="saida-peso" name="peso_t" value={peso} onChange={(e) => setPeso(e.target.value)} inputMode="decimal"
              className={`${inputCls(!!erros.peso_t)} ${CAMPO} font-mono`} />
            <Erro msg={erros.peso_t} />
          </div>
          <div>
            <label htmlFor="saida-ticket" className={ROTULO}>Ticket da balança / nota *</label>
            <input id="saida-ticket" name="ticket_balanca" defaultValue={inicial.ticket_balanca} autoComplete="off" maxLength={60}
              className={`${inputCls(!!erros.ticket_balanca)} ${CAMPO}`} />
            <Erro msg={erros.ticket_balanca} />
          </div>
        </div>
        {acimaCapacidade && (
          <div>
            <p className="text-app-body text-status-warn-text">Peso acima da capacidade do caminhão ({caminhao?.capacidade_t} t).</p>
            <label htmlFor="saida-just-peso" className={ROTULO}>Justificativa *</label>
            <textarea id="saida-just-peso" name="justificativa_peso" defaultValue={inicial.justificativa_peso} required rows={2} className={inputCls(false)} />
          </div>
        )}

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="saida-temp" className={ROTULO}>Temperatura (°C) *</label>
            <input id="saida-temp" name="temperatura_c" defaultValue={inicial.temperatura_c} inputMode="decimal" className={`${inputCls(!!erros.temperatura_c)} ${CAMPO} font-mono`} />
            <Erro msg={erros.temperatura_c} />
          </div>
          <div>
            <label htmlFor="saida-termometro" className={ROTULO}>Termômetro *</label>
            <select id="saida-termometro" name="termometro_id" defaultValue={inicial.termometro_id ?? termoSugerido} className={`${inputCls(!!erros.termometro_id)} ${CAMPO}`}>
              <option value="">Selecione…</option>
              {termometros.map((t) => (
                <option key={t.id} value={t.id}>{t.codigo} · {t.descricao} (até {formatDate(t.validade)})</option>
              ))}
            </select>
            <Erro msg={erros.termometro_id} />
          </div>
        </div>
        {termometros.length === 0 && (
          <p className="text-app-body text-status-block-text">Nenhum termômetro com calibração vigente (Equipamentos, tipo Termômetro): a saída não grava sem termômetro calibrado.</p>
        )}

        <div>
          <label htmlFor="saida-foto" className="flex items-center justify-center min-h-[56px] px-4 border border-dashed border-subtle rounded-md text-app-body font-semibold text-forest-ink cursor-pointer">
            {foto ? "Trocar foto da leitura do termômetro" : "Foto da leitura do termômetro *"}
          </label>
          <input id="saida-foto" data-testid="saida-foto" type="file" accept="image/*" capture="environment" className="sr-only"
            onChange={(e) => setFoto(e.target.files?.[0] ?? null)} />
          {foto && <p className="text-app-label text-lichen mt-1">{foto.name}</p>}
          <Erro msg={erros.foto_termometro} />
        </div>

        <CameraCaminhao foto={fotoCaminhao} onCapturada={setFotoCaminhao} erro={erros.foto_caminhao} />

        <AvisoGps gps={gps} lendo={lendoGps} pending={pending} onTentar={() => void lerGps()}
          onSemLocalizacao={() => void salvar(formRef.current, true)} />
        <Erro msg={erros.gps} />

        {erro && <p role="alert" className="text-app-body text-status-block-text">{erro}</p>}
        <button type="submit" disabled={pending}
          className="w-full min-h-[56px] inline-flex items-center justify-center gap-2 bg-forest-ink text-paper rounded-md font-semibold text-app-body disabled:opacity-50">
          <SalvarIcon width={20} height={20} />
          {pending ? "Gravando…" : "Registrar saída e emitir ticket"}
        </button>
      </form>
    </div>
  );
}
