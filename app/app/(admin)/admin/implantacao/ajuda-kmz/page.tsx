import Link from "next/link";
import { CAMPOS_OBRIGATORIOS, CAMPOS_RECONHECIDOS } from "@/lib/domain/malha/campos";

/**
 * `/admin/implantacao/ajuda-kmz` — como montar o KMZ de marcos (T-169 f3).
 * Spec §T-169-Malha §2.3. A lista de campos vem do catálogo, então a ajuda
 * não desatualiza quando o padrão mudar.
 */
export default function AjudaKmzPage() {
  return (
    <article className="max-w-3xl">
      <Link href="/admin/implantacao?etapa=malha" className="text-app-label underline text-lichen">
        ← Voltar à implantação
      </Link>
      <div className="pill-category inline-block mt-4">Ajuda</div>
      <h1 className="mt-2.5 font-display text-app-h1 text-forest-ink">Como montar o KMZ da malha</h1>

      <div className="mt-4 space-y-4 text-app-body text-forest-ink">
        <p>
          O KMZ descreve o sistema rodoviário completo da concessão: <strong>um ponto por marco
          quilométrico, a cada 100 m</strong>, com os dados do marco anexados ao ponto. É o mesmo
          formato que o Google Earth e o QGIS exportam.
        </p>

        <h2 className="font-display text-app-h2">Passo a passo</h2>
        <ol className="list-decimal pl-5 space-y-1.5">
          <li>
            Comece pelo{" "}
            <a href="/modelos/modelo-malha.kml" download className="underline">
              modelo .kml
            </a>{" "}
            — ele já traz todos os campos que o sistema reconhece.
          </li>
          <li>Crie um <strong>ponto</strong> (não linha, não polígono) em cada marco.</li>
          <li>
            Preencha os dados de cada ponto como <em>dados estendidos</em> (no QGIS, atributos da
            camada; no Google Earth Pro, os campos do marcador) usando exatamente os nomes da tabela
            abaixo.
          </li>
          <li>Organizar em uma pasta por rodovia/UF é recomendado, mas não obrigatório.</li>
          <li>Exporte como <strong>.kmz</strong> (ou .kml) e importe na etapa Malha.</li>
        </ol>

        <h2 className="font-display text-app-h2">Campos obrigatórios</h2>
        <ul className="list-disc pl-5 space-y-1.5">
          <li>
            <strong>Rodovia</strong> — com a UF: <code>BR-116/BA</code>. O km recomeça na divisa de
            estado, por isso a UF faz parte da identidade da rodovia.
          </li>
          <li><strong>UF</strong> — 2 letras, igual à do campo Rodovia.</li>
          <li>
            <strong>Km</strong> — km de concessão: <code>83,900</code>, <code>83.900</code> ou{" "}
            <code>83+900</code>. Se faltar, o sistema usa o nome do ponto.
          </li>
          <li>
            <strong>Km coincidente</strong> — só quando o mesmo asfalto tem duas numerações de
            concessão (leito coincidente). Nesse caso a Rodovia é escrita <code>BR-116+BR-324/BA</code>:
            o <strong>Km</strong> é da primeira rodovia e o <strong>Km coincidente</strong>, da segunda.
          </li>
        </ul>

        <h2 className="font-display text-app-h2">Campos reconhecidos (opcionais)</h2>
        <p>Viram colunas próprias no sistema e na planilha de exportação:</p>
        <p className="font-mono text-app-cell text-lichen">
          {CAMPOS_RECONHECIDOS.map((c) => c.rotulo).join(" · ")}
        </p>
        <p>
          Qualquer outro campo é guardado exatamente como veio e devolvido na planilha — nada se
          perde. Use <code>—</code> ou deixe vazio quando não houver valor.
        </p>

        <h2 className="font-display text-app-h2">O que o sistema confere</h2>
        <p>
          Antes de gravar, você vê a malha no mapa e um relatório linha a linha. <strong>Erros</strong>{" "}
          deixam o marco de fora (campo obrigatório ausente, km ilegível, UF diferente da rodovia,
          ponto sem coordenada, marco repetido). <strong>Avisos</strong> não impedem a gravação (salto
          de numeração, marcos a menos de 90 m, marco a mais de 500 m do anterior).
        </p>
        <p>
          Importar de novo só <strong>cria e atualiza</strong> marcos: os que já estão cadastrados e
          não vierem no arquivo são mantidos.
        </p>

        <p className="text-app-label text-mist">
          Campos obrigatórios no catálogo: {CAMPOS_OBRIGATORIOS.map((c) => c.rotulo).join(", ")}.
        </p>
      </div>
    </article>
  );
}
