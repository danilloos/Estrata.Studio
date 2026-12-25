"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { avisarSeSessaoExpirada } from "@/lib/session-timeout";
import { criarCaminhaoAction, enviarFotoCaminhaoAction } from "@/lib/caminhao/actions";
import { ANGULOS_FOTO, ANGULO_LABEL, FOTO_MAX_BYTES, type AnguloFoto } from "@/lib/caminhao/status";
import { reduzirFoto } from "@/lib/caminhao/reduzirFoto";
import { inputCls } from "@/components/ui/inputCls";
import { FotoCaminhaoInput } from "./FotoCaminhaoInput";
import { EnviarArquivoIcon, SalvarIcon } from "@/components/icons/acao";

/**
 * Cadastro de caminhão do cliente (T-250 fatia 2, DECISÃO-68): placa,
 * empreiteira dona (só as habilitadas e vigentes, DECISÃO-75; o fiscal não
 * cadastra empreiteira), capacidade em t e m³ e as 3 fotos
 * obrigatórias pela câmera. Reaproveitável: a saída da fatia 4 monta este
 * painel e recebe o id em `onSaved`.
 *
 * Fluxo: cria o caminhão (`criar_caminhao`) e envia UMA foto por chamada
 * (3 fotos de câmera juntas passam do limite de 10 MB da Server Action). Se
 * uma foto falha, o caminhão já existe: a nova tentativa envia só o que falta.
 *
 * Com `caminhao` informado o painel só completa as fotos dos ângulos
 * que faltam.
 */
export interface CaminhaoFormPanelProps {
  empreiteiras: { id: string; nome: string }[];
  /** Completar fotos de um caminhão já cadastrado. */
  caminhao?: { id: string; placa: string; angulosFaltando: readonly string[] };
  /** Depois de tudo salvo. Sem ele, volta para `/caminhoes` (fecha o painel). */
  onSaved?: (caminhaoId: string) => void;
  /** Placa digitada na saída sem cadastro (T-250 fatia 4a): o cadastro abre já com ela. */
  placaInicial?: string;
}

const ROTULO = "block font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide mb-1.5";
const CAMPO = "min-h-[56px]";

export function CaminhaoFormPanel({ empreiteiras, caminhao, onSaved, placaInicial }: CaminhaoFormPanelProps) {
  const router = useRouter();
  const modoFotos = !!caminhao;
  const angulos: readonly AnguloFoto[] = modoFotos
    ? ANGULOS_FOTO.filter((a) => caminhao.angulosFaltando.includes(a))
    : ANGULOS_FOTO;

  const [empreiteiraId, setEmpreiteiraId] = useState("");
  const [fotos, setFotos] = useState<Partial<Record<AnguloFoto, File | null>>>({});
  const [caminhaoId, setCaminhaoId] = useState<string | null>(caminhao?.id ?? null);
  const [enviadas, setEnviadas] = useState<AnguloFoto[]>([]);
  const [erro, setErro] = useState<string | null>(null);
  const [erros, setErros] = useState<Record<string, string>>({});
  const [pending, setPending] = useState(false);

  // DECISÃO-75: só as empreiteiras habilitadas (vigentes) chegam aqui; o fiscal não cadastra empreiteira.
  const semEmpreiteira = !modoFotos && empreiteiras.length === 0;

  async function salvar(form: HTMLFormElement) {
    // Campo obrigatório vazio mostra a mensagem junto do campo, ao lado do aviso das fotos.
    const vazios: Record<string, string> = {};
    if (!modoFotos && !caminhaoId) {
      const dados = new FormData(form);
      for (const nome of ["placa", "empreiteira_id", "motorista_nome", "motorista_whatsapp", "capacidade_t", "capacidade_m3"]) {
        if (!String(dados.get(nome) ?? "").trim()) {
          vazios[nome] = nome === "empreiteira_id" ? "Escolha uma das opções." : "Preencha este campo.";
        }
      }
    }
    setErros(vazios);
    const faltam = angulos.filter((a) => !fotos[a] && !enviadas.includes(a));
    if (faltam.length > 0) {
      setErro(`Faltam as fotos: ${faltam.map((a) => ANGULO_LABEL[a].toLowerCase()).join(", ")}.`);
      return;
    }
    if (Object.keys(vazios).length > 0) {
      setErro("Preencha os campos marcados.");
      return;
    }
    setPending(true);
    setErro(null);
    setErros({});
    try {
      // Fotos conferidas (e reduzidas) ANTES de criar o caminhão: foto ruim
      // não deixa caminhão pela metade.
      const prontas: Partial<Record<AnguloFoto, File>> = {};
      for (const a of angulos) {
        const original = fotos[a];
        if (!original || enviadas.includes(a)) continue;
        const rotulo = ANGULO_LABEL[a].toLowerCase();
        // Tipo vazio (alguns celulares) vai ao servidor, que decide pelo conteúdo.
        if (original.type && !original.type.startsWith("image/")) {
          setErro(`Foto ${rotulo}: o arquivo não é uma imagem.`);
          return;
        }
        const foto = await reduzirFoto(original);
        if (foto.size > FOTO_MAX_BYTES) {
          setErro(`Foto ${rotulo} acima de 8 MB — tire de novo com resolução menor.`);
          return;
        }
        prontas[a] = foto;
      }

      let id = caminhaoId;
      if (!id) {
        const r = await criarCaminhaoAction(null, new FormData(form));
        if (!r?.ok) {
          setErro(r && !r.ok ? (r.error ?? "Falha ao salvar o caminhão.") : "Falha ao salvar o caminhão.");
          if (r && !r.ok && r.fieldErrors) setErros(r.fieldErrors);
          return;
        }
        id = r.id;
        setCaminhaoId(id);
      }
      const subiu = [...enviadas];
      for (const a of angulos) {
        if (subiu.includes(a)) continue;
        const fd = new FormData();
        fd.set("caminhao_id", id);
        fd.set("angulo", a);
        fd.set("foto", prontas[a] as File);
        const r = await enviarFotoCaminhaoAction(null, fd);
        if (!r?.ok) {
          setEnviadas(subiu);
          setErro(`Foto ${ANGULO_LABEL[a].toLowerCase()}: ${r && !r.ok ? (r.error ?? "falha no envio.") : "falha no envio."}`);
          return;
        }
        subiu.push(a);
      }
      setEnviadas(subiu);
      if (onSaved) onSaved(id);
      else router.push("/caminhoes");
      router.refresh();
    } catch (err) {
      if (!avisarSeSessaoExpirada(err)) setErro("Falha de rede. Confira a conexão e tente de novo.");
    } finally {
      setPending(false);
    }
  }

  const rotuloBotao = modoFotos || caminhaoId ? "Enviar fotos" : "Salvar caminhão";

  return (
    <div className="space-y-5 max-w-2xl" data-testid="caminhao-form">
      {modoFotos && <p className="text-app-body text-lichen">Completar as fotos do caminhão {caminhao.placa}.</p>}

      <form
        className="space-y-5"
        onSubmit={(e) => {
          e.preventDefault();
          void salvar(e.currentTarget);
        }}
      >
        {!modoFotos && (
          <>
            <div>
              <label htmlFor="caminhao-placa" className={ROTULO}>Placa *</label>
              <input
                id="caminhao-placa"
                name="placa"
                autoCapitalize="characters"
                autoComplete="off"
                maxLength={8}
                placeholder="ABC1D23"
                defaultValue={placaInicial}
                disabled={!!caminhaoId}
                className={`${inputCls(!!erros.placa)} ${CAMPO}`}
              />
              {erros.placa && <p className="text-app-label text-status-block-text mt-1">{erros.placa}</p>}
            </div>

            <div>
              <label htmlFor="caminhao-empreiteira" className={ROTULO}>Empreiteira *</label>
              <select
                id="caminhao-empreiteira"
                name="empreiteira_id"
                value={empreiteiraId}
                onChange={(e) => setEmpreiteiraId(e.target.value)}
                disabled={!!caminhaoId}
                className={`${inputCls(!!erros.empreiteira_id)} ${CAMPO}`}
              >
                <option value="">Selecione…</option>
                {empreiteiras.map((e) => (
                  <option key={e.id} value={e.id}>{e.nome}</option>
                ))}
              </select>
              {semEmpreiteira && (
                <p className="text-app-body text-status-warn-text mt-2">
                  Nenhuma empreiteira habilitada nesta obra. Peça ao administrador do cliente para habilitar.
                </p>
              )}
              {erros.empreiteira_id && <p className="text-app-label text-status-block-text mt-1">{erros.empreiteira_id}</p>}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="caminhao-motorista" className={ROTULO}>Motorista *</label>
                <input
                  id="caminhao-motorista"
                  name="motorista_nome"
                  autoComplete="off"
                  maxLength={120}
                  disabled={!!caminhaoId}
                  className={`${inputCls(!!erros.motorista_nome)} ${CAMPO}`}
                />
                {erros.motorista_nome && <p className="text-app-label text-status-block-text mt-1">{erros.motorista_nome}</p>}
              </div>
              <div>
                <label htmlFor="caminhao-whatsapp" className={ROTULO}>WhatsApp do motorista *</label>
                <input
                  id="caminhao-whatsapp"
                  name="motorista_whatsapp"
                  type="tel"
                  inputMode="tel"
                  autoComplete="off"
                  placeholder="(71) 99999-8888"
                  disabled={!!caminhaoId}
                  className={`${inputCls(!!erros.motorista_whatsapp)} ${CAMPO}`}
                />
                {erros.motorista_whatsapp && <p className="text-app-label text-status-block-text mt-1">{erros.motorista_whatsapp}</p>}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="caminhao-cap-t" className={ROTULO}>Capacidade (t) *</label>
                <input
                  id="caminhao-cap-t"
                  name="capacidade_t"
                  inputMode="decimal"
                  placeholder="ex.: 30"
                  disabled={!!caminhaoId}
                  className={`${inputCls(!!erros.capacidade_t)} ${CAMPO}`}
                />
                {erros.capacidade_t && <p className="text-app-label text-status-block-text mt-1">{erros.capacidade_t}</p>}
              </div>
              <div>
                <label htmlFor="caminhao-cap-m3" className={ROTULO}>Capacidade (m³) *</label>
                <input
                  id="caminhao-cap-m3"
                  name="capacidade_m3"
                  inputMode="decimal"
                  placeholder="ex.: 18"
                  disabled={!!caminhaoId}
                  className={`${inputCls(!!erros.capacidade_m3)} ${CAMPO}`}
                />
                {erros.capacidade_m3 && <p className="text-app-label text-status-block-text mt-1">{erros.capacidade_m3}</p>}
              </div>
            </div>
          </>
        )}

        <div className="space-y-3">
          <p className={ROTULO}>Fotos do caminhão (as 3 são obrigatórias)</p>
          {angulos.map((a) => (
            <FotoCaminhaoInput
              key={a}
              angulo={a}
              file={fotos[a] ?? null}
              disabled={pending || enviadas.includes(a)}
              onChange={(f) => setFotos((atual) => ({ ...atual, [a]: f }))}
            />
          ))}
        </div>

        {erro && <p role="alert" className="text-app-body text-status-block-text">{erro}</p>}

        <button
          type="submit"
          disabled={pending || semEmpreiteira}
          className="w-full min-h-[56px] bg-forest-ink text-paper rounded-md font-semibold text-app-body disabled:opacity-50 inline-flex items-center justify-center gap-2"
        >
          {modoFotos || caminhaoId ? <EnviarArquivoIcon width={20} height={20} /> : <SalvarIcon width={20} height={20} />}
          {pending ? "Enviando…" : rotuloBotao}
        </button>
      </form>
    </div>
  );
}
