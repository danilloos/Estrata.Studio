# PaviTrack.Studio Campo (aplicativo de campo, Android)

Aplicativo de campo do PaviTrack.Studio. Hoje a pessoa entra com o usuário do site, guarda os dados do turno e registra, sem sinal, a janela de pavimento e o testemunho, com fotos, e quatro fichas de ensaio. React Native puro (sem Expo) com TypeScript. Só Android, por arquivo instalável (sem loja). Não há pasta `ios/`.

Esta pasta tem `package.json` e `package-lock.json` próprios. Bibliotecas só em `movel/node_modules`. O código puro compartilhado com o site vem de `app/lib` pelo apelido `@/lib/*`. A lista do que o aplicativo pode importar e a guarda que a vigia estão em `app/lib/campo/__tests__/pureza_movel.test.ts`.

O nome do aplicativo na tela é "PaviTrack.Studio Campo" e o pacote do Android é `br.eng.vdcstudio.pavitrack.campo`. O aplicativo pede a internet e a localização, esta só quando a pessoa toca em Ler a posição.

## O que fica no aparelho

O token de sessão e os dados do turno ficam num valor só, cifrado com uma chave do Android Keystore (`CofreModule.kt`, `src/sessao.ts`). A senha nunca é guardada. Sair apaga esse valor.

Depois de 12 horas sem resposta do servidor, a sessão vence no aparelho (`venceu`, em `src/sessao.ts`). A pessoa entra com a senha para criar registro e enviar. O registro aberto e os rascunhos podem ser terminados antes disso. Com sinal, o aplicativo fala com o servidor pelo menos uma vez por hora enquanto está aberto. O relógio do celular atrasado mais de 12 horas também vence a sessão.

Com dados guardados, o aplicativo pede o bloqueio do próprio celular (digital, rosto ou PIN) ao abrir e ao voltar depois de 5 minutos fora (`src/bloqueio.tsx`). Celular sem bloqueio de tela é recusado.

Os registros ficam em outro valor cifrado (`src/fila.ts`), separados por pessoa. Sair não apaga o que falta enviar. O envio acontece só com o aplicativo aberto: a cada minuto e ao voltar para a tela. O registro enviado sai da lista depois de 7 dias.

Quem perdeu o acesso ao sistema salva num `.zip` o que falta enviar (`src/arquivo.ts`, `src/exportar.ts`): `registros.txt` para ler, `registros.json` com os dados completos e a pasta `fotos`. O arquivo leva os registros de todas as pessoas que usaram o celular. A pessoa escolhe onde salvar, e o arquivo sai da proteção do aplicativo. O site não importa esse arquivo.

A foto é tirada pela câmera do próprio celular, por isso o aplicativo não pede a permissão de câmera (`FotoModule.kt`, `src/foto.ts`). A original fica na pasta privada do aplicativo. A estampa é desenhada ao salvar, para levar o km e a posição já corrigidos. Quando o servidor recebe o registro inteiro, as duas são apagadas do aparelho. Alguns fabricantes podem guardar uma cópia na galeria; isso depende da câmera deles. A logo da concessão é baixada ao preparar o turno. Sem ela, a estampa leva o nome da concessão.

A janela é uma página só (`src/telaJanela.tsx`). O testemunho tem cinco passos (`src/telaTestemunho.tsx`). O que os dois têm em comum fica em `src/registro.ts` e `src/formulario.tsx`. O código da etiqueta reservada é lido do QR ou digitado. A leitura usa uma foto tirada pela câmera do celular, sem sinal, e a foto é apagada em seguida (`lerQr`, em `FotoModule.kt`, com a biblioteca ZXing). Só vale o QR da etiqueta de testemunho (`codigoDoQr`, em `src/testemunho.ts`). Foto muito de lado ou fora de foco não é lida.

A etiqueta do testemunho sai na impressora térmica portátil de 58 mm por Bluetooth, sem sinal (`src/telaEtiqueta.tsx`, `src/etiqueta.ts`). A pessoa pareia a impressora nos ajustes do Android; o aplicativo só lista o que já está pareado, por isso não pede a permissão de procurar aparelhos. O desenho é o da etiqueta do site, de 60 × 40 mm, a 8 pontos por milímetro (`DesenhoEtiqueta.kt`). Ela sai deitada, como imagem, nos comandos ESC/POS (`EscPos.kt`). Impressora que não entende ESC/POS não serve.

As fichas de ensaio são quatro: frasco de areia (FE04), densímetro não nuclear (FE33), execução do asfalto na pista (FE21) e textura (FE38). As telas ficam em `src/telaFicha.tsx` e as regras em `src/ficha.ts`. O cálculo e os limites são os do site, lidos do catálogo em `app/lib/domain/ficha_catalogo`; o servidor refaz a conta quando a ficha chega. A ficha entra no site como rascunho. Depois do envio, a correção é só no site. O frasco de areia pode ir sem a umidade. As fichas ainda não levam foto.

O endereço do site fica em `src/instalacao.ts`.

## Regra: pacote de terceiro só dentro de contêiner

Instalar biblioteca e rodar qualquer programa que veio de pacote (`npm`, Metro, Gradle) acontece só dentro de um contêiner. Monte no contêiner apenas esta pasta (`movel/`) e, só para leitura, `app/lib` e `app/package.json`. Nunca monte a pasta pessoal.

Os comandos abaixo partem da raiz do repositório e usam Docker.

```
RAIZ="$(pwd)"
NODE="docker run --rm -u $(id -u):$(id -g) -e HOME=/tmp/h \
  -v $RAIZ/movel:/w/movel -v $RAIZ/app/lib:/w/app/lib:ro -v $RAIZ/app/package.json:/w/app/package.json:ro \
  -w /w/movel node:24-bookworm-slim"
```

## Tipos, testes e pacote do JavaScript

```
$NODE npm ci
$NODE npm run tipos
$NODE npm test
$NODE npm run empacotar
```

`npm run empacotar` gera o JavaScript do Android em `movel/dist/` (sem servidor; é o que o GitHub confere). Essa pasta não vai para o repositório.

## Compilar o APK de teste

O APK de teste leva o JavaScript dentro dele e é assinado com a chave de depuração que o Android cria sozinho na máquina que compila. Serve só para ver o aplicativo abrir. Não serve para distribuir.

1. Prepare a imagem do SDK do Android (uma vez; ocupa cerca de 3 GB, mais o que o Gradle baixa):

```
docker build -t pavitrack-campo-android:teste - < movel/Dockerfile.android
docker volume create pavitrack-campo-cache
docker run --rm -v pavitrack-campo-cache:/cache alpine sh -c 'mkdir -p /cache/home /cache/gradle && chmod -R 777 /cache'
```

2. Rode `npm ci` (acima) e compile:

```
docker run --rm -u $(id -u):$(id -g) -e HOME=/cache/home -e GRADLE_USER_HOME=/cache/gradle \
  -v pavitrack-campo-cache:/cache \
  -v $RAIZ/movel:/w/movel -v $RAIZ/app/lib:/w/app/lib:ro \
  -w /w/movel/android pavitrack-campo-android:teste \
  ./gradlew assembleRelease --no-daemon -PreactNativeArchitectures=arm64-v8a
```

O volume `pavitrack-campo-cache` guarda o cache do Gradle e a chave de depuração. Ele fica fora do repositório. A primeira compilação baixa bastante coisa e demora; as seguintes são mais rápidas.

3. O APK sai em `movel/android/app/build/outputs/apk/release/app-release.apk` (pasta fora do repositório).

`arm64-v8a` serve para quase todo celular atual. Para emulador de computador, use `x86_64`.

## Instalar no celular

1. No aparelho, ligue a depuração por USB (Opções do desenvolvedor) e conecte o cabo.
2. No computador, com o `adb` do Android instalado: `adb install -r movel/android/app/build/outputs/apk/release/app-release.apk`.
3. Sem `adb`: copie o APK para o aparelho, abra o arquivo e permita "instalar apps desconhecidos" para o aplicativo de arquivos.
4. Abra "PaviTrack.Studio Campo". A tela de entrada mostra o nome e a versão.

## Servidor de desenvolvimento (opcional)

Para ver mudanças de código na hora, compile a variante de depuração (`./gradlew assembleDebug`), instale e rode `npm start` (o Metro) numa máquina que o celular alcance. A variante de depuração aceita tráfego sem criptografia só para isso. O APK de teste (release) não aceita.

## Chave de assinatura

A chave de assinatura do arquivo instalável NUNCA entra no repositório (nem `.jks`, nem `.keystore`, nem senha). Ela fica guardada no servidor, fora do repositório. O instalável de verdade é este mesmo APK, alinhado e assinado de novo com `zipalign` e `apksigner`, num contêiner sem rede. Trocar a chave obriga a desinstalar o aplicativo, e isso apaga os registros que faltam enviar. O projeto não traz nenhuma chave: o APK de teste usa a chave de depuração criada na máquina de quem compila.
