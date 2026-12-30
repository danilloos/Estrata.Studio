import { describe, it, expect, vi } from "vitest";
import { PodeEscreverProvider } from "@/lib/hooks/usePodeEscrever";
import { render, screen, fireEvent } from "@testing-library/react";
import { FormPanel } from "../FormPanel";

describe("FormPanel", () => {
describe("modo uncontrolled", () => {
it("default fechado (data-open=false, body ausente)", () => {
const { container } = render(
<FormPanel title="Nova NF-e">corpo</FormPanel>
);
const panel = container.querySelector("[data-form-panel]") as HTMLElement;
expect(panel.getAttribute("data-open")).toBe("false");
expect(container.querySelector("[data-form-panel-body]")).toBeNull();
});

it("defaultOpen=true renderiza body na abertura", () => {
const { container } = render(
<FormPanel title="X" defaultOpen>
<span>conteúdo exposto</span>
</FormPanel>
);
expect(container.querySelector("[data-form-panel-body]")).not.toBeNull();
expect(screen.getByText("conteúdo exposto")).toBeInTheDocument();
});

it("clique no header alterna estado (fechado → aberto)", () => {
const { container } = render(
<FormPanel title="Nova NF-e">corpo</FormPanel>
);
const trigger = screen.getByRole("button", { expanded: false });
fireEvent.click(trigger);
const panel = container.querySelector("[data-form-panel]") as HTMLElement;
expect(panel.getAttribute("data-open")).toBe("true");
expect(container.querySelector("[data-form-panel-body]")).not.toBeNull();
});

it("segundo clique fecha de volta", () => {
render(<FormPanel title="X">corpo</FormPanel>);
const trigger = screen.getByRole("button", { expanded: false });
fireEvent.click(trigger);
fireEvent.click(trigger);
expect(screen.queryByText("corpo")).not.toBeInTheDocument();
});
});

describe("modo controlado", () => {
it("respeita prop `open` sem alterar estado interno", () => {
const onChange = vi.fn();
const { container, rerender } = render(
<FormPanel title="X" open={false} onOpenChange={onChange}>
corpo
</FormPanel>
);
expect(container.querySelector("[data-form-panel-body]")).toBeNull();
// Tentativa de clique chama onChange mas NÃO abre (caller deve mudar open)
fireEvent.click(screen.getByRole("button"));
expect(onChange).toHaveBeenCalledWith(true);
// Continua fechado até o caller mudar
expect(container.querySelector("[data-form-panel-body]")).toBeNull();
rerender(
<FormPanel title="X" open={true} onOpenChange={onChange}>
corpo
</FormPanel>
);
expect(container.querySelector("[data-form-panel-body]")).not.toBeNull();
});
});

describe("camada flutuante", () => {
it("corpo é um dialog sobreposto, não seção no fluxo", () => {
const { container } = render(
<FormPanel title="Nova NF-e" defaultOpen>
corpo
</FormPanel>
);
const body = container.querySelector("[data-form-panel-body]") as HTMLElement;
expect(body.getAttribute("role")).toBe("dialog");
expect(body.className).toMatch(/fixed/);
expect(container.querySelector("[data-form-panel-overlay]")).not.toBeNull();
});

it("centraliza e desloca na MESMA propriedade `translate` (Tailwind 4: classe e inline colidem)", () => {
const { container } = render(
<FormPanel title="Nova NF-e" defaultOpen>
corpo
</FormPanel>
);
const body = container.querySelector("[data-form-panel-body]") as HTMLElement;
// No v4 `-translate-x-1/2` gera `translate:`; o inline `translate:` o anularia.
expect(body.className).not.toMatch(/-translate-[xy]-1\/2/);
expect(body.style.translate).toBe("calc(-50% + 0px) calc(-50% + 0px)");
expect(body.className).toMatch(/left-1\/2/);
expect(body.className).toMatch(/top-1\/2/);
});

it("Escape fecha o cadastro", () => {
const { container } = render(<FormPanel title="X">corpo</FormPanel>);
fireEvent.click(screen.getByRole("button", { expanded: false }));
expect(container.querySelector("[data-form-panel-body]")).not.toBeNull();
fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
expect(container.querySelector("[data-form-panel-body]")).toBeNull();
});

it("botão de fechar dispara onOpenChange(false)", () => {
const onChange = vi.fn();
render(
<FormPanel title="X" defaultOpen onOpenChange={onChange}>
corpo
</FormPanel>
);
fireEvent.click(screen.getByLabelText("Fechar"));
expect(onChange).toHaveBeenCalledWith(false);
});
});

describe("acessibilidade", () => {
it("trigger tem aria-expanded refletindo estado", () => {
render(<FormPanel title="Nova NF-e">corpo</FormPanel>);
const trigger = screen.getByRole("button", { expanded: false });
expect(trigger.getAttribute("aria-expanded")).toBe("false");
fireEvent.click(trigger);
expect(trigger.getAttribute("aria-expanded")).toBe("true");
});

it("dialog é rotulado pelo título do cadastro", () => {
render(
<FormPanel title="Nova NF-e" defaultOpen>
corpo
</FormPanel>
);
const dialog = screen.getByRole("dialog");
const labelledby = dialog.getAttribute("aria-labelledby");
expect(labelledby).toBeTruthy();
expect(document.getElementById(labelledby!)?.textContent).toContain(
"Nova NF-e"
);
});

it("trigger se anuncia como abridor de dialog", () => {
// Contrato de dialog (aria-haspopup + aria-expanded) no lugar do
// aria-controls→region do acordeão antigo: o corpo agora é uma camada
// flutuante, não uma seção controlada dentro do fluxo.
render(<FormPanel title="Nova NF-e">corpo</FormPanel>);
const trigger = screen.getByRole("button", { expanded: false });
expect(trigger.getAttribute("aria-haspopup")).toBe("dialog");
});
});

describe("conteúdo", () => {
// T-165 f2: título e subtítulo vivem no CORPO flutuante. Fechado só existe
// a pílula — por isso os dois casos abaixo abrem o painel.
it("renderiza título com classe semântica", () => {
render(
<FormPanel title="Nova NF-e" ctaLabel="+ NF-e" defaultOpen>
corpo
</FormPanel>
);
const title = screen.getByText("Nova NF-e");
expect(title.className).toMatch(/font-bold/);
expect(title.className).toMatch(/text-forest-ink/);
});

it("renderiza subtítulo quando fornecido", () => {
render(
<FormPanel title="X" subtitle="Campos obrigatórios" defaultOpen>
corpo
</FormPanel>
);
expect(screen.getByText("Campos obrigatórios")).toBeInTheDocument();
});

// T-165 f2: `actions` e o chevron saíram junto com o card — o gatilho virou
// pílula. Os dois testes que os cobriam foram substituídos pelos de baixo,
// que afirmam sobre o contrato novo.

it("gatilho é pílula preenchida (btn-fill), padrão das telas de rota /novo", () => {
render(<FormPanel title="X">corpo</FormPanel>);
const trigger = screen.getByRole("button", { expanded: false });
expect(trigger.className).toMatch(/btn-fill/);
});

it("ctaLabel manda no texto da pílula; title segue sendo o do dialog", () => {
render(
<FormPanel title="Cadastrar nova NF-e" ctaLabel="+ Nova NF-e">
corpo
</FormPanel>
);
const trigger = screen.getByRole("button", { expanded: false });
// O "+ " virou o ícone Novo (svg); o nome acessível continua "+ Nova NF-e".
expect(trigger).toHaveTextContent("Nova NF-e");
expect(trigger).toHaveAccessibleName("+ Nova NF-e");

fireEvent.click(trigger);
expect(screen.getByRole("dialog")).toHaveTextContent("Cadastrar nova NF-e");
});
});

describe("estrutura visual (tokens)", () => {
// T-165 f2: os tokens de card migraram do wrapper (que virou só o gatilho
// inline) para o CORPO flutuante, que é quem de fato é uma superfície.
it("corpo flutuante usa bg-paper + rounded-card + elev-lattice", () => {
const { container } = render(
<FormPanel title="X" defaultOpen>
corpo
</FormPanel>
);
const body = container.querySelector("[data-form-panel-body]") as HTMLElement;
expect(body.className).toMatch(/bg-paper/);
expect(body.className).toMatch(/rounded-card/);
expect(body.className).toMatch(/elev-lattice/);
});

it("corpo é redimensionável e não colapsa (T-165)", () => {
const { container } = render(
<FormPanel title="X" defaultOpen>
corpo
</FormPanel>
);
const body = container.querySelector("[data-form-panel-body]") as HTMLElement;
expect(body.className).toMatch(/resize/);
expect(body.className).toMatch(/min-w-/);
expect(body.className).toMatch(/min-h-/);
});

it("cabeçalho do corpo é a alça de arraste", () => {
const { container } = render(
<FormPanel title="X" defaultOpen>
corpo
</FormPanel>
);
expect(container.querySelector("[data-form-panel-alca]")).not.toBeNull();
});
});

describe("ctaVariant", () => {
it("padrão é a pílula cheia; outline para ação secundária ao lado de outra cheia", () => {
const { rerender } = render(<FormPanel title="X" ctaLabel="Editar">corpo</FormPanel>);
expect(screen.getByRole("button", { name: "Editar" }).className).toMatch(/btn-fill/);
rerender(<FormPanel title="X" ctaLabel="Editar" ctaVariant="outline">corpo</FormPanel>);
const b = screen.getByRole("button", { name: "Editar" });
expect(b.className).toMatch(/btn-outline/);
expect(b.className).not.toMatch(/btn-fill/);
});
});
});

describe("FormPanel — leitor (T-214 D2)", () => {
  it("leitor nao ve o gatilho de cadastro", () => {
    const { container } = render(
      <PodeEscreverProvider podeEscrever={false}>
        <FormPanel title="Nova ficha" ctaLabel="+ Nova ficha">corpo</FormPanel>
      </PodeEscreverProvider>
    );
    expect(container.querySelector("[data-form-panel]")).toBeNull();
    expect(screen.queryByText("+ Nova ficha")).toBeNull();
  });

  it("quem escreve ve o gatilho", () => {
    render(
      <PodeEscreverProvider podeEscrever={true}>
        <FormPanel title="Nova ficha" ctaLabel="+ Nova ficha">corpo</FormPanel>
      </PodeEscreverProvider>
    );
    expect(screen.getByRole("button", { name: "+ Nova ficha" })).toBeInTheDocument();
  });

  it("somenteEscrita=false mantem o painel para o leitor", () => {
    render(
      <PodeEscreverProvider podeEscrever={false}>
        <FormPanel title="Minha senha" ctaLabel="Trocar" somenteEscrita={false}>corpo</FormPanel>
      </PodeEscreverProvider>
    );
    expect(screen.getByText("Trocar")).toBeInTheDocument();
  });
});

describe("FormPanel — altura limitada à janela (1366x900)", () => {
  function corpo() {
    const { container } = render(
      <FormPanel title="Novo equipamento" defaultOpen>
        <form>
          <input aria-label="campo" />
        </form>
      </FormPanel>
    );
    return container.querySelector("[data-form-panel-body]") as HTMLElement;
  }

  it("o painel nunca passa da janela e não rola por inteiro", () => {
    const cls = corpo().className;
    expect(cls).toMatch(/max-h-\[calc\(100dvh-/);
    expect(cls).toContain("flex-col");
    expect(cls).toContain("overflow-hidden");
    expect(cls).not.toContain("overflow-auto");
  });

  it("título fora da área rolável; filhos dentro dela", () => {
    const c = corpo();
    const rolagem = c.querySelector("[data-form-panel-corpo]") as HTMLElement;
    expect(rolagem).not.toBeNull();
    expect(rolagem.className).toContain("overflow-y-auto");
    expect(rolagem.className).toContain("min-h-0");
    expect(rolagem.querySelector("input")).not.toBeNull();
    const alca = c.querySelector("[data-form-panel-alca]") as HTMLElement;
    expect(rolagem.contains(alca)).toBe(false);
    expect(alca.className).toContain("shrink-0");
  });
});
