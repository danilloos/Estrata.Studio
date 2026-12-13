import { describe, it, expect, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { useState } from "react";
import { TextoLegal, parseTextoLegal } from "../TextoLegal";
import { AceiteTermos } from "../AceiteTermos";
import { useAvisoGps } from "../AvisoGpsFiscal";
import { AVISO_GPS_CHAVE } from "@/lib/lgpd/termos";

describe("TextoLegal", () => {
  it("renderiza título com âncora, lista, tabela e negrito", () => {
    const fonte = "## Seção {#sec}\n\nTexto **forte**.\n\n- a\n- b\n\n| X | Y |\n|---|---|\n| 1 | 2 |\n";
    const { container } = render(<TextoLegal fonte={fonte} />);
    expect(container.querySelector("h2#sec")).toHaveTextContent("Seção");
    expect(container.querySelector("strong")).toHaveTextContent("forte");
    expect(container.querySelectorAll("li")).toHaveLength(2);
    expect(container.querySelectorAll("td")).toHaveLength(2);
  });

  it("HTML no texto vira texto, nunca elemento", () => {
    const { container } = render(<TextoLegal fonte={"<script>alert(1)</script>"} />);
    expect(container.querySelector("script")).toBeNull();
    expect(parseTextoLegal("a\nb")).toEqual([{ tipo: "p", texto: "a b" }]);
  });
});

describe("AceiteTermos", () => {
  function Caixa() {
    const [v, setV] = useState({ politica: false, maior18: false });
    return <AceiteTermos valor={v} onChange={setV} cliente={{ nome: "Acme Rodovias", slug: "acme" }} />;
  }

  it("duas caixas independentes, com link para a política do cliente (T-269)", () => {
    render(<Caixa />);
    const politica = screen.getByLabelText(/li e aceito a política de privacidade de acme rodovias/i) as HTMLInputElement;
    const maior = screen.getByLabelText(/declaro ter 18 anos ou mais/i) as HTMLInputElement;
    fireEvent.click(politica);
    expect(politica.checked).toBe(true);
    expect(maior.checked).toBe(false);
    expect(screen.getByRole("link", { name: "Política de Privacidade" })).toHaveAttribute("href", "/privacidade/acme");
  });

  it("sem cliente resolvido, o texto é genérico e o link leva à nota da VDC", () => {
    render(<AceiteTermos valor={{ politica: false, maior18: false }} onChange={() => {}} />);
    expect(screen.getByLabelText(/da empresa que me convidou/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Política de Privacidade" })).toHaveAttribute("href", "/privacidade");
  });
});

describe("useAvisoGps", () => {
  let leituras = 0;
  function Tela() {
    const { avisoGps, antesDoGps } = useAvisoGps();
    return (
      <div>
        {avisoGps}
        <button onClick={() => void antesDoGps().then(() => { leituras += 1; })}>ler</button>
      </div>
    );
  }

  beforeEach(() => {
    leituras = 0;
    window.localStorage.removeItem(AVISO_GPS_CHAVE);
  });

  it("1ª vez no aparelho: mostra o aviso e só libera a leitura depois do 'Entendi'; depois não mostra mais", async () => {
    render(<Tela />);
    fireEvent.click(screen.getByText("ler"));
    expect(await screen.findByText(/localização e fotos na saída de carga/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /política de privacidade da sua empresa/i })).toHaveAttribute("href", "/aceite/politica");
    expect(leituras).toBe(0);

    fireEvent.click(screen.getByRole("button", { name: "Entendi" }));
    await waitFor(() => expect(leituras).toBe(1));
    expect(window.localStorage.getItem(AVISO_GPS_CHAVE)).toBe("1");

    fireEvent.click(screen.getByText("ler"));
    await waitFor(() => expect(leituras).toBe(2));
    expect(screen.queryByText(/localização e fotos na saída de carga/i)).not.toBeInTheDocument();
  });

  it("na descarga o texto fala da descarga e do km, não da usina (passe T259v D3)", async () => {
    function TelaDescarga() {
      const { avisoGps, antesDoGps } = useAvisoGps("descarga");
      return (
        <div>
          {avisoGps}
          <button onClick={() => void antesDoGps()}>ler</button>
        </div>
      );
    }
    render(<TelaDescarga />);
    fireEvent.click(screen.getByText("ler"));
    expect(await screen.findByText(/localização e fotos na descarga/i)).toBeInTheDocument();
    expect(screen.getByText(/longe do km informado/i)).toBeInTheDocument();
    expect(screen.queryByText(/usina/i)).not.toBeInTheDocument();
  });

  it.each([
    ["campo", /localização e fotos na aplicação em campo/i, /fotografe a pista/i, /preenche a latitude e a longitude do trecho/i],
    ["jazida", /localização e fotos na jazida/i, /ponto de coleta/i, /registra o ponto da jazida/i],
  ] as const)("contexto %s tem título, frase das fotos e frase própria, sem regra de 'longe' inventada (T-268)", async (ctx, titulo, fotos, frase) => {
    function TelaCtx() {
      const { avisoGps, antesDoGps } = useAvisoGps(ctx);
      return (
        <div>
          {avisoGps}
          <button onClick={() => void antesDoGps()}>ler</button>
        </div>
      );
    }
    render(<TelaCtx />);
    fireEvent.click(screen.getByText("ler"));
    expect(await screen.findByText(titulo)).toBeInTheDocument();
    expect(screen.getByText(fotos)).toBeInTheDocument();
    expect(screen.getByText(frase)).toBeInTheDocument();
    expect(screen.queryByText(/não conformidade|usina|carga/i)).not.toBeInTheDocument();
  });

  it("localStorage indisponível não quebra: o aviso aparece e a leitura segue", async () => {
    const orig = Storage.prototype.getItem;
    Storage.prototype.getItem = () => { throw new Error("bloqueado"); };
    try {
      render(<Tela />);
      fireEvent.click(screen.getByText("ler"));
      fireEvent.click(await screen.findByRole("button", { name: "Entendi" }));
      await waitFor(() => expect(leituras).toBe(1));
    } finally {
      Storage.prototype.getItem = orig;
    }
  });
});
