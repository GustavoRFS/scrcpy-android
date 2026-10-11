# Scrcpy Android

Aplicativo Android em Expo/React Native para parear outro aparelho pela Depuração sem fio, mostrar o vídeo do scrcpy e encaminhar toques e gestos multi-touch.

## Requisitos

- Aparelho controlador com Android 7 ou superior.
- Aparelho alvo com Android 11 ou superior e Depuração sem fio habilitada.
- Os dois aparelhos na mesma rede local Wi-Fi.
- Node.js e Android SDK instalados para gerar o build de desenvolvimento.

O app usa Expo SDK 57, React Native 0.86 e um módulo Kotlin local. Ele precisa de um build de desenvolvimento próprio; Expo Go não inclui essa ponte nativa.

## Preparar e executar

```sh
npm install
./node_modules/.bin/expo prebuild --platform android
./node_modules/.bin/expo run:android
```

Depois de instalar o build no controlador, inicie o Metro em modo development client:

```sh
npm start
```

## Build de preview e atualizações OTA

O projeto está vinculado ao EAS Update. Gere o APK de preview com:

```sh
npx eas-cli@latest build --platform android --profile preview
```

O perfil `preview` gera APK para distribuição interna e usa o canal `preview`. Para publicar alterações JavaScript e assets compatíveis com o código nativo instalado:

```sh
npx eas-cli@latest update --channel preview --message "Descrição da alteração" --environment preview
```

Atualizações OTA não incluem mudanças Kotlin ou outras alterações nativas; essas mudanças exigem outro build. O runtime segue a versão do app (`appVersion`), então incremente `expo.version` quando publicar um novo runtime nativo.

O projeto usa Continuous Native Generation. A pasta `android/` é gerada pelo `prebuild` e fica fora do controle de versão.

## Parear e conectar

No aparelho alvo:

1. Abra **Opções do desenvolvedor → Depuração sem fio** e mantenha o recurso ativo.
2. Na tela principal, anote o endereço IP e a **porta de conexão ADB**.
3. Abra **Parear dispositivo com código** e anote a **porta de pareamento** e o código temporário de seis dígitos.
4. No Scrcpy Android, informe IP, porta de pareamento, código e porta ADB. As duas portas são diferentes.

O código é apagado da tela após o pareamento e nunca é armazenado pelo app. A identidade ADB fica no armazenamento privado do controlador. Depois de conectar, o app inicia o servidor scrcpy 5.0.1 no alvo. Toques, arrastos e gestos multi-touch dentro da imagem são enviados pelo módulo Kotlin.

Se a porta ADB estiver errada, edite esse campo e tente novamente sem repetir o pareamento. Para renovar o código, use **Parear novamente**.

## Escopo do MVP

- Vídeo H.264 decodificado por `MediaCodec` em uma `SurfaceView` nativa.
- Resolução máxima solicitada: 1920 pixels; taxa de bits de vídeo: 8 Mbit/s; limite solicitado: 60 fps.
- Eventos de toque permanecem no caminho nativo; quadros de vídeo não passam pelo JavaScript.
- Uma conexão/sessão ativa por vez.
- A sessão é encerrada ao desconectar, sair da tela de espelhamento ou enviar o app ao segundo plano.

Áudio, teclado, área de transferência, gravação, descoberta automática e streaming em segundo plano não fazem parte desta versão.

## Dependências e avisos

- [scrcpy](https://github.com/Genymobile/scrcpy), servidor v5.0.1, distribuído sob Apache License 2.0. O artefato e seu SHA-256 verificado acompanham o aviso em `modules/scrcpy-bridge/android/src/main/assets/scrcpy-server.NOTICE`; a licença está em `LICENSE-scrcpy.txt` no mesmo diretório.
- [Kadb](https://github.com/flyfishxu/Kadb), versão 1.3.0, usado para ADB sem fio sob Apache License 2.0; uma cópia da licença está em `modules/scrcpy-bridge/android/src/main/assets/LICENSE-kadb.txt`.

O cliente de protocolo acompanha a versão fixada do servidor. Ao atualizar o artefato scrcpy, atualize e valide também os protocolos de vídeo e controle.
