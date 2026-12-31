import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { CAMPO_OP_SCHEMA } from "@/lib/campo/protocolo";
import { isPermanentErrorCode } from "@/lib/offline/envelope";
import { VERSAO } from "../versao";

const lerJson = (p: string) => JSON.parse(readFileSync(path.resolve(__dirname, p), "utf8"));
const lerGradle = () => readFileSync(path.resolve(__dirname, "../../android/app/build.gradle"), "utf8");

describe("contrato com o site", () => {
  it("valida um exemplo de testemunho_concluir", () => {
    const r = CAMPO_OP_SCHEMA.safeParse({
      kind: "testemunho_concluir",
      sondagemId: "00000000-0000-0000-0000-000000000002",
      extraidoEm: "2026-12-25T10:00:00.000Z",
    });
    expect(r.success).toBe(true);
  });

  it("recusa operação sem id de registro", () => {
    expect(CAMPO_OP_SCHEMA.safeParse({ kind: "testemunho_concluir", extraidoEm: "2026-12-25T10:00:00.000Z" }).success).toBe(false);
  });

  it("usa o envelope de resposta do site", () => {
    expect(isPermanentErrorCode("validation")).toBe(true);
    expect(isPermanentErrorCode("server_error")).toBe(false);
  });
});

describe("versões", () => {
  it("o zod de movel/package.json é o mesmo de app/package.json", () => {
    const movel = lerJson("../../package.json").dependencies.zod;
    const app = lerJson("../../../app/package.json").dependencies.zod;
    expect(movel).toBe(app);
  });

  it("a versão da tela é a do package.json e a do Android", () => {
    expect(lerJson("../../package.json").version).toBe(VERSAO);
    expect(lerGradle()).toContain(`versionName "${VERSAO}"`);
  });
});

describe("identificação do aplicativo", () => {
  it("o pacote do Android é o do aplicativo de campo", () => {
    const gradle = lerGradle();
    expect(gradle).toContain('namespace "br.eng.vdcstudio.pavitrack.campo"');
    expect(gradle).toContain('applicationId "br.eng.vdcstudio.pavitrack.campo"');
  });

  it("o nome na tela do aparelho é PaviTrack.Studio Campo e o componente registrado é o da atividade principal", () => {
    const nomes = readFileSync(path.resolve(__dirname, "../../android/app/src/main/res/values/strings.xml"), "utf8");
    expect(nomes).toContain('<string name="app_name">PaviTrack.Studio Campo</string>');
    const app = lerJson("../../app.json");
    expect(app.displayName).toBe("PaviTrack.Studio Campo");
    const atividade = readFileSync(
      path.resolve(__dirname, "../../android/app/src/main/java/br/eng/vdcstudio/pavitrack/campo/MainActivity.kt"),
      "utf8",
    );
    expect(atividade).toContain(`getMainComponentName(): String = "${app.name}"`);
  });
});

describe("permissões do Android", () => {
  it("o manifesto principal pede só a internet, a localização e o Bluetooth de aparelho pareado: a foto é tirada pela câmera do próprio celular", () => {
    const manifesto = readFileSync(path.resolve(__dirname, "../../android/app/src/main/AndroidManifest.xml"), "utf8");
    expect([...manifesto.matchAll(/uses-permission[^>]*android:name="([^"]+)"/g)].map((p) => p[1])).toEqual([
      "android.permission.INTERNET",
      "android.permission.ACCESS_COARSE_LOCATION",
      "android.permission.ACCESS_FINE_LOCATION",
      "android.permission.BLUETOOTH",
      "android.permission.BLUETOOTH_CONNECT",
    ]);
  });
});
