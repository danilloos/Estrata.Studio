import { describe, expect, it } from "vitest";
import { scriptDeConfiguracao } from "../navegador";

describe("scriptDeConfiguracao — o que o servidor entrega ao navegador em tempo de execução", () => {
  it("leva a chave do mapa, o DSN de erros e os estilos de mapa da instalação", () => {
    const js = scriptDeConfiguracao({
      sentryDsn: "https://chave@erros.exemplo.com.br/1",
      maptilerKey: "chave-mapa",
      mapaEstiloUrl: "https://mapas.exemplo.com.br/estilo.json",
      mapaEstiloHibridoUrl: "https://mapas.exemplo.com.br/hibrido.json",
    });
    expect(js).toContain('window.__SENTRY_DSN__="https://chave@erros.exemplo.com.br/1";');
    expect(js).toContain('window.__MAPTILER_KEY__="chave-mapa";');
    expect(js).toContain('window.__MAPA_ESTILO_URL__="https://mapas.exemplo.com.br/estilo.json";');
    expect(js).toContain('window.__MAPA_ESTILO_HIBRIDO_URL__="https://mapas.exemplo.com.br/hibrido.json";');
  });

  it("sem estilo configurado entrega texto vazio (o mapa cai na chave do provedor ou no aviso)", () => {
    const js = scriptDeConfiguracao({ sentryDsn: "", maptilerKey: "" });
    expect(js).toContain('window.__MAPA_ESTILO_URL__="";');
    expect(js).toContain('window.__MAPA_ESTILO_HIBRIDO_URL__="";');
  });

  it("não deixa um valor fechar a tag de script", () => {
    const js = scriptDeConfiguracao({ sentryDsn: "", maptilerKey: "", mapaEstiloUrl: "</script><script>alert(1)</script>" });
    expect(js).not.toContain("</script>");
  });
});
