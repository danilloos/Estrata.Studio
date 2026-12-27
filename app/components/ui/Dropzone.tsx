"use client";

import { useId, useRef, useState, type ChangeEvent, type DragEvent } from "react";
import clsx from "clsx";
import { ExcluirIcon } from "@/components/icons/acao";
import { CLASSE_ESPERA, esperaProps, useHidratado } from "@/lib/hooks/useHidratado";

/**
 * Dropzone (T-06)
 * Fonte canônica: `DESIGN.md` (componentes)
 * (NF-e — "Anexo PDF (dropzone tracejada)").
 *
 * Área tracejada para upload de arquivos. Estados:
 * - default: borda dashed lichen, fundo input-bg
 * - drag-over: borda brand-medium, fundo hover-row
 * - hover (mouse over sem arrastar): borda lichen / hover-row
 * - com arquivo selecionado: mostra nome + tamanho + botão remover
 *
 * Não integra com Storage/Supabase — apenas captura File[] via callback.
 * T-11 (NF-e Storage bucket) conectará o callback ao upload real.
 *
 * Acessível: <label> wraps input type=file (escondido) + área visual.
 * Teclado: focar a label + Enter/Space abre o seletor nativo.
 */
export interface DropzoneProps {
/**
* Aceita tipos MIME ou extensões (repasse para <input accept>).
* Default: "application/pdf".
*/
accept?: string;
/** Permite múltiplos arquivos. Default: false. */
multiple?: boolean;
/** Label abaixo do ícone. Default: "Arraste arquivos aqui ou clique". */
label?: string;
/** Hint de formato. Default: aceita primeira opção de `accept`. */
hint?: string;
/** Recebe File[] quando usuário solta/seleciona. */
onFiles?: (files: File[]) => void;
className?: string;
}

export function Dropzone({
accept = "application/pdf",
multiple = false,
label = "Arraste arquivos aqui ou clique para selecionar",
hint,
className,
onFiles,
}: DropzoneProps) {
const pronto = useHidratado();
const id = useId();
const inputRef = useRef<HTMLInputElement>(null);
const [isDragging, setIsDragging] = useState(false);
const [selected, setSelected] = useState<File[]>([]);

function emitFiles(next: File[]) {
setSelected(next);
onFiles?.(next);
}

function handleInput(e: ChangeEvent<HTMLInputElement>) {
const list = e.target.files;
if (!list || list.length === 0) return;
const next = multiple ? Array.from(list) : [list[0]];
emitFiles(next);
}

function handleDrop(e: DragEvent<HTMLLabelElement>) {
e.preventDefault();
setIsDragging(false);
const dropped = Array.from(e.dataTransfer.files);
if (dropped.length === 0) return;
const next = multiple ? dropped : [dropped[0]];
emitFiles(next);
}

function handleDragOver(e: DragEvent<HTMLLabelElement>) {
e.preventDefault();
if (!isDragging) setIsDragging(true);
}

function handleDragLeave(e: DragEvent<HTMLLabelElement>) {
e.preventDefault();
setIsDragging(false);
}

function remover(e: React.MouseEvent) {
e.stopPropagation();
e.preventDefault();
emitFiles([]);
if (inputRef.current) inputRef.current.value = "";
}

const hintFinal =
hint ??
(accept ? `Aceita: ${accept}` : null);

return (
<div className={className} data-dropzone>
<label
htmlFor={id}
onDrop={handleDrop}
onDragOver={handleDragOver}
onDragLeave={handleDragLeave}
className={clsx(
"block cursor-pointer",
CLASSE_ESPERA,
"rounded-md border-2 border-dashed",
"p-6 text-center",
"transition-colors duration-150",
isDragging
? "border-accent-500 bg-hover-row"
: "border-lichen bg-paper hover:bg-hover-row"
)}
data-dragging={isDragging ? "true" : "false"}
{...esperaProps(pronto)}
>
<input
id={id}
ref={inputRef}
type="file"
accept={accept}
multiple={multiple}
onChange={handleInput}
// Antes de a tela carregar ninguém recebe o `onChange`: o arquivo escolhido se perderia em silêncio.
disabled={!pronto}
className="sr-only"
/>
{selected.length > 0 ? (
<div className="space-y-1" data-dropzone-files>
{selected.map((f) => (
<div
key={f.name}
className="inline-flex items-center gap-2 bg-white border border-subtle rounded-md px-2.5 py-1.5 elev-lattice"
>
<span aria-hidden="true" className="text-accent-700 text-sm">
📄
</span>
<span className="text-app-body text-forest-ink font-semibold">
{f.name}
</span>
<span className="text-app-label text-lichen">
{(f.size / 1024).toFixed(0)} KB
</span>
<button
type="button"
onClick={remover}
aria-label={`Remover ${f.name}`}
className="inline-flex items-center text-lichen hover:text-status-block-dot text-xs px-1"
>
<ExcluirIcon width={16} height={16} />
</button>
</div>
))}
</div>
) : (
<div className="space-y-1.5">
<div
aria-hidden="true"
className="inline-flex items-center justify-center w-10 h-10 rounded-full bg-hover-card-alt text-accent-700 text-lg"
>
⬆
</div>
<p className="text-app-body text-forest-ink font-semibold">
{label}
</p>
{hintFinal && (
<p className="text-app-label text-lichen">{hintFinal}</p>
)}
</div>
)}
</label>
</div>
);
}
