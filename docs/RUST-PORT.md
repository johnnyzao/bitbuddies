# Servidor Rust do BitBuddies

A [nota de proveniência](PROVENIENCIA.md) documenta a base usada e os avisos que acompanham a distribuição.

## Arranque

O projeto está separado em `bitbuddies-backend/` (Cargo e Rust), `bitbuddies-frontend/` (TypeScript e Vite) e `shared/` (contratos e código partilhado). O `Cargo.toml` da raiz coordena o workspace Rust. O `package.json` da raiz coordena o build do frontend, os testes TypeScript e as ferramentas herdadas.

O backend, os hooks de comando, o statusline, os instaladores de integração, o Docker Compose, a bridge do host e a configuração HTTPS/mDNS usam o binário Rust. O Node é usado no build e nos testes do frontend e nas ferramentas de desenvolvimento. Os mods de acompanhamento e mensagens correm no ambiente de plugins do Claude Code.

```sh
npm ci
npm run build:client
cargo run --locked
```

No Windows com a toolchain `x86_64-pc-windows-gnu`, usa o `dlltool.exe` e o `as.exe` da mesma distribuição GNU Binutils, com as DLLs dessa distribuição no `PATH`. Confirma a configuração com `dlltool --version`, `as --version` e `cargo test --locked --workspace`. Se já compilaste dependências com outra ferramenta de ligação, testa num `CARGO_TARGET_DIR` novo para regenerar as bibliotecas de importação.


Se a instalação portátil de Rust e GNU Binutils estiver em `.runtime/rust-toolchain`, ativa-a na consola PowerShell a partir da raiz do projeto antes de executar os comandos Docker.

```powershell
$bitBuddiesRust = Join-Path (Get-Location) '.runtime/rust-toolchain'
$env:CARGO_HOME = Join-Path $bitBuddiesRust 'cargo'
$env:RUSTUP_HOME = Join-Path $bitBuddiesRust 'rustup'
$env:Path = "$(Join-Path $env:CARGO_HOME 'bin');$(Join-Path $bitBuddiesRust 'mingw64/bin');$env:Path"
cargo --version
```

Abra `http://127.0.0.1:4747/`. O executável Rust usa o cliente compilado em `bitbuddies-frontend/dist`. `BITBUDDIES_CLIENT_DIR` aceita um caminho alternativo. A aplicação guarda o estado em `~/.bitbuddies-backend`. `BITBUDDIES_DATA_DIR` permite selecionar, por exemplo, uma cópia dos dados da versão 1.0.3.

Para desenvolver, execute `cargo run --locked` numa consola e `npm run dev` noutra. O Vite encaminha `/api` para o Rust. Use o mesmo `BITBUDDIES_PORT` nas duas consolas para escolher outra porta do backend.

O servidor lê os perfis locais em modo de leitura. Use `BITBUDDIES_CLAUDE_DIRS` e `BITBUDDIES_CODEX_DIRS` para escolher pastas explícitas. `BITBUDDIES_DEMO=1` ativa a demonstração do servidor e `?mock=1` abre a demonstração do cliente. Aponte a configuração dos hooks para a porta que pretende testar.

O escritório lê as sessões e o histórico do Codex mesmo sem instalar os hooks. Para conferir o destino dos eventos e dos pedidos de permissão, use `npm run codex:status`. A porta em `~/.bitbuddies/codex-hook.json` é a que o hook usa quando os servidores Node e Rust estão em execução em paralelo.

O terminal de consulta acompanha os transcripts locais. Para abrir um Claude Code com terminal interativo, configure `BITBUDDIES_PTY=1`. Para iniciar uma sessão pelo escritório, use Novo chat no Centro de chats. O servidor procura `claude.exe` no Windows e `claude` nos demais sistemas. `BITBUDDIES_CLAUDE_BIN` seleciona um caminho absoluto. A entrega direta ao Codex usa `BITBUDDIES_CODEX_BIN` ou `codex` no PATH. O ditado local requer Whisper, um modelo multilíngue e FFmpeg. Os nomes de configuração do projeto original continuam disponíveis para estes caminhos.

O build, o arranque e os testes usam apenas o código deste repositório.

## Hooks de comando e statusline em Rust

### A minha equipa

Em **Definições → A minha equipa**, o dono do escritório pode guardar um modelo e, quando o motor oferece essa opção, um nível de esforço para cada função. A configuração vive no estado do escritório (`team.json` no diretório de dados). Não altera sessões já abertas nem os ficheiros globais dos motores. **Importar do Codex** propõe as escolhas dos quatro papéis reconhecidos no perfil que o executor usa. Só o modelo e o esforço são lidos e só guardar aplica a proposta.

Nas novas sessões geridas pelo Centro de chats, o BitBuddies passa os papéis ao motor que foi escolhido. O Codex valida os modelos e níveis anunciados, o Claude Code recebe os papéis na sessão nativa, e o Antigravity recebe um diretório adicional temporário com os perfis Flash/Pro. O Antigravity não oferece esforço por papel. Uma bridge antiga não pode ignorar silenciosamente uma equipa selecionada. Sem papéis configurados para o motor, o seu arranque normal mantém-se.

**Automático** pede ao motor que delegue trabalho independente. **Só a pedido** pede que espere por uma instrução explícita. São políticas do agente, não garantias de cumprimento. A atividade observada continua nos estados do Circuito de bits. Não há um modo obrigatório enquanto o escritório não puder confirmar a delegação real antes de prosseguir.

### Antigravity CLI

Instala o [Antigravity CLI](https://antigravity.google/docs/getting-started?tab=cli) e autentica-te no `agy` com a conta Google. Ao arrancar o BitBuddies localmente, a ponte do host ou `docker up`/`docker start`, o comando `statusLine` em `~/.gemini/antigravity-cli/settings.json` é instalado e mantido automaticamente quando o `agy` está presente no host (também podes correr manualmente `bitbuddies-backend antigravity install` com um binário do host ou `BITBUDDIES_INTEGRATION_BIN`). Se o `agy` já estiver aberto no primeiro arranque do BitBuddies, reinicia-o ou corre `/statusline on` uma vez (e `/usage` para uma leitura imediata). O instalador mantém a barra original da CLI e nunca substitui um comando de barra personalizado de terceiros.

A integração acompanha as sessões interativas, o modelo e as janelas de quota Gemini disponibilizadas pela CLI. O BitBuddies lê a transcrição local escrita pela CLI para o mesmo ID, sem a copiar, e guarda a porta ativa em `~/.bitbuddies/antigravity-hook.json` para o hook global em `~/.gemini/config/hooks.json`. Nas conversas externas ativas, as mensagens de texto enviadas durante um turno no terminal entram pelo hook (`PreInvocation`/`Stop`); quando a sessão externa está parada no prompt ou recebe imagens, o BitBuddies retoma a mesma conversa por `agy acp` (`session/resume`), preservando o histórico local do `brain`. O assistente Docker monta a pasta de transcrições em modo de leitura, separada das credenciais e da pasta de utilização. Não recolhe o e-mail nem as credenciais e não envia as transcrições para o World.

Se a quota deixar de atualizar, confirma que o comando BitBuddies na [barra de estado do Antigravity](https://antigravity.google/docs/cli/commands/statusline/) está ativo (`/statusline on`), abre uma nova sessão interativa e corre [`/usage`](https://antigravity.google/docs/cli/commands/usage) para pedir uma leitura ao Google. O Antigravity mostra a percentagem restante e o BitBuddies mostra a percentagem usada. Em Docker, usa o arranque documentado em vez de executar apenas o Compose base, que não monta os dados de utilização do host em `/usage`.

Para acompanhar também o fecho de uma janela externa, usa `bitbuddies-backend antigravity launch <caminho-do-agy>` no perfil de terminal. Quando abres a CLI diretamente, a presença expira após 15 minutos sem uma atualização.

No Centro de chats, o **Antigravity** arranca em segundo plano por `agy acp` na pasta do projeto, tanto fora do Docker como através da ponte `--workspace` no host. O motor escreve a presença e a transcrição na pasta de utilização do Antigravity, abre a conversa no terminal do escritório, aceita mensagens seguintes e abre cada sessão no modo `auto` do Antigravity (edições e comandos seguros avançam sem pedir; ações irreversíveis continuam a pedir) e encaminha os pedidos `session/request_permission` para o Boletim. Aí podes permitir uma vez, permitir sempre quando o Antigravity oferece essa opção (a regra fica guardada pelo próprio Antigravity) ou recusar. Sem resposta em 90 segundos o pedido é recusado, e o chat avisa quando uma recusa ou um prazo expirado pode terminar o turno sem resposta. Sem atividade durante 30 minutos o processo `agy acp` fecha e reabre na mensagem seguinte com `session/load`; ao fim de 12 horas fechado a sessão é esquecida. As sessões ACP ainda não recebem anexos nem fecham pelo botão «parar», e perdem-se se a ponte do host reiniciar. Se necessário, define `BITBUDDIES_ANTIGRAVITY_BIN` no host com o caminho absoluto para o executável. Os terminais Antigravity já abertos pela ponte continuam acessíveis na ficha do agente; o BitBuddies não assume nem encerra terminais externos.

Para reduzir também os pedidos de permissão nas sessões `agy` abertas fora do BitBuddies, recomendamos definir o modo por omissão em `~/.gemini/antigravity-cli/settings.json`, por exemplo `"agentMode": "auto"`, ou arrancar a CLI com `agy --mode auto`. Os modos disponíveis são `default`, `accept-edits`, `auto` e `plan`. O BitBuddies não altera esta definição por ti.

Compile com `cargo build --locked` ou execute os comandos abaixo através de Cargo. Os atalhos npm também iniciam o binário Rust. Os instaladores registam o caminho do executável que os invocou. Para selecionar outro caminho estável, defina `BITBUDDIES_INTEGRATION_BIN`.

- Na pasta do projeto BitBuddies, `npm run codex:install` migra os hooks do Codex. Confirme os novos comandos em `/hooks` no Codex, pois a confiança está associada ao comando instalado. No Windows, cada entrada traz também `commandWindows`, porque o Codex não consegue lançar um comando que comece por aspas.
- `bitbuddies-backend hooks install` migra o hook de permissões direto do Claude Code no `settings.json`.
- `bitbuddies-backend mod install` instala ou atualiza o marketplace e os plugins do Claude Code. O plugin de permissões invoca o binário Rust. A instalação remove o hook direto e o tap de quotas quando os plugins correspondentes assumem essas funções.
- O [guia de distribuição dos plugins](CLAUDE-CODE-PLUGINS.md) descreve a instalação por Git, a migração de um catálogo local e a validação isolada.
- `npm run usage:install` migra o tap do statusline do Claude Code e preserva o comando anterior. Use-o para contas que recolhem quotas com o statusline. O mod `bitbuddies` tem a sua própria captura dentro do Claude Code.

Os comandos de instalação aceitam `--dry-run` e fazem cópias de segurança antes de reescrever os ficheiros dos perfis. Use `uninstall` para restaurar o statusline original ou retirar os hooks do BitBuddies. Se mover o binário, execute novamente os instaladores.

## Integrações opcionais

Usa as variáveis `BITBUDDIES_*`, os hooks `bitbuddies-*` e as pastas de dados do BitBuddies. Para reutilizar uma cache ou certificados de outra instalação, configura explicitamente as pastas em `BITBUDDIES_USAGE_DIR` ou `BITBUDDIES_REMOTE_TLS_DIR`.

O menu do perfil e o computador na Sala de Planeamento abrem o mesmo separador do Centro de chats. «Novo chat» usa `BITBUDDIES_PROJECTS_DIR` quando definido e, por omissão, a pasta `Projects` do utilizador quando disponível. As preferências e o Diário de bordo vivem em `bitbuddies-office/` dentro de `BITBUDDIES_DATA_DIR`. `BITBUDDIES_STATE_DIR` pode indicar uma pasta independente. Os perfis Codex e Claude Code seguem a configuração do servidor, com os overrides `BITBUDDIES_CODEX_HOME`, `BITBUDDIES_CODEX_HOMES`, `BITBUDDIES_CLAUDE_HOME` e `BITBUDDIES_CLAUDE_HOMES` disponíveis para os registos do escritório local.

No Centro de chats, «Novo chat» permite escolher o projeto e o motor. O seletor junto à escrita usa os modelos e níveis de esforço anunciados pelo motor. Com o **Codex**, enviar o primeiro pedido inicia o Codex nessa pasta e cria a transcrição habitual. Com o **Claude Code**, o pedido segue por `/api/spawn` e o servidor corre `claude --bg` na pasta do projeto. Com o **Antigravity**, o pedido segue por `/api/antigravity/sessions` e o motor ACP arranca `agy acp` na pasta do projeto. A sessão aparece no escritório e a conversa abre no Centro de chats. As mensagens seguem pelo canal do respetivo motor e as permissões aparecem no Boletim. No Docker, a ponte deteta os três motores e a pasta de projetos no host, e atende também as filas de arranque do Claude Code e do Antigravity. As pastas de trabalho ficam no host.

Se o Claude Code ainda não confiar na pasta, o Centro de chats mantém o rascunho. Abre o Claude Code nesse projeto e responde ao pedido de confiança antes de tentar novamente no BitBuddies. O BitBuddies não altera essa decisão por ti.

No Claude Code, uma imagem anexada num novo chat ou numa conversa em segundo plano do Centro de chats entra no campo de mensagem do próprio terminal Claude Code. A ponte confirma o identificador da sessão e os anexos antes de enviar. Não escreve por cima de um rascunho nem responde a um pedido de permissão. Em sessões interativas exteriores ligadas pelo plugin `bitbuddies-messages`, as imagens são gravadas numa pasta privada no host e entregues à mesma conversa para leitura com `Read`, e a escolha de modelo ou esforço aplica `/model` e `/effort` antes de submeter o pedido.

Para sessões Codex abertas na raiz `Projects`, o BitBuddies usa alterações a ficheiros para inferir a sala. Com alterações em vários projetos, a sessão fica na sala da raiz e apresenta os projetos detetados. Os caminhos do transcript e a pasta de trabalho do Codex conservam os seus valores.

Para transferir uma instalação do BitBuddies anterior, copiar `activity-journal.json` e, se existir, `hidden-projects.json` do antigo `.runtime/app` para a pasta de estado do Prédio antigo antes da primeira abertura. Conservar uma cópia e confirmar os eventos e as escolhas ao abrir. Os endpoints do Prédio antigo exigem uma ligação de loopback.

No escritório local, abre o Diário de bordo e carrega em «Replay da sessão». Escolhe a sessão e usa os botões ou a barra para percorrer os eventos disponíveis. A reprodução avança um evento de cada vez e mostra a respetiva data e hora. O replay combina o arquivo de até 500 eventos com a atividade recente, respeita a visibilidade dos projetos e destaca intervenções confirmadas quando o arquivo as identifica. As sessões mais antigas só aparecem enquanto tiverem eventos disponíveis.

A leitura reconhece perguntas em mensagens do Codex com `AgentMessage.questions`, comandos locais do Claude Code em `system/local_command` e recusas em `tool_result` com texto simples ou blocos de texto. O Diário regista o tipo de ação e a hora. O conteúdo das perguntas, dos comandos e dos resultados fica nos registos do fornecedor.

- `npm run docker:up` prepara as montagens de leitura, inicia o BitBuddies no contentor `bitbuddies` e mostra o endereço local. A porta publicada é `4747` por omissão e pode ser escolhida em `BITBUDDIES_PORT` no `.env`. No Docker Desktop, veja a coluna **Port(s)** do contentor `bitbuddies`. No terminal, `docker port bitbuddies 4747/tcp` mostra o endereço e a porta do host. Use `npm run docker:down` para parar o serviço, `npm run docker:logs` para acompanhar o registo e `cargo run --locked -- docker config` para gerar e validar a configuração.
- Ao migrar de um contentor anterior do BitBuddies, confirme o nome do volume montado em `/data` e defina `BITBUDDIES_DOCKER_DATA_VOLUME` no `.env` antes do primeiro arranque com o novo nome. Pare o contentor anterior para libertar a porta. O Compose monta esse volume existente como externo.
- `BITBUDDIES_DOCKER_CI_VOLUME` monta um volume externo em modo de leitura para a credencial do GitHub Actions. O auxiliar Docker gera a montagem em `/run/bitbuddies-ci`.
- Para ligar a bridge no host manualmente, use `npm run codex:bridge -- --port 4747` com a porta publicada. A bridge entrega mensagens ao Codex, inicia agentes, lê ficheiros de entregas e usa o Whisper e o FFmpeg quando estão instalados.
- O contentor pode ser iniciado e parado no Docker Desktop. Volta a arrancar quando o Docker reinicia, exceto se tiver sido parado manualmente (`unless-stopped`). No Windows, `npm run docker:up` instala também o assistente nativo do BitBuddies para a conta atual. Se o contentor já tiver sido criado, pode instalar o assistente sem o reconstruir com `npm run docker:autostart`.
- `npm run docker:up` constrói primeiro a imagem sem interromper o escritório. Antes de trocar o contentor, pausa a admissão de pedidos do Dot e espera até 90 segundos pelos que já foram aceites e pelas respetivas respostas em disco. Se o prazo acabar, a atualização é adiada e o escritório volta a aceitar pedidos. Para um reinício planeado, use `cargo run --locked -- docker restart`, com a mesma proteção. O Docker Desktop e comandos Docker diretos não passam por esta espera.
- O assistente arranca ao iniciar sessão no Windows e fica à escuta do Docker, sem consola nem script PowerShell em execução. Não arranca o Docker nem o contentor por si. Quando o contentor do BitBuddies começa a funcionar, o assistente liga a ponte local em segundo plano, incluindo arranques pelo botão Start no Docker Desktop. A porta tem de estar publicada em `127.0.0.1`. A ponte termina quando o contentor para. Para remover o arranque automático, use `npm run docker:autostart:off`. O comando `npm run docker:start` continua a funcionar sem o assistente.
- Liga primeiro a tua conta Circuit no escritório local. Sem ela, o escritório local continua a funcionar, mas o login remoto não abre o escritório. `bitbuddies-backend remote setup` configura o HTTPS com `BITBUDDIES_REMOTE_ENABLED=1`. O endereço de entrada é `https://<escritório>:4748/circuit/login/`, ou o endereço HTTPS que tiveres configurado. A pasta `BITBUDDIES_REMOTE_TLS_DIR` contém `server.crt`, `server.key` e, opcionalmente, `ca.crt`. A configuração antiga de utilizador e palavra-passe só mantém o listener ativo durante a migração. Já não autentica, e o novo setup remove os campos antigos.
- `BITBUDDIES_REMOTE_ALLOW` aceita `permissions` (por omissão), `terminal`, `messages`, `spawn`, `none` (só consulta) e `full`. O `full` é exclusivo e dá ao dono do escritório, noutra máquina, acesso a terminais, Codex, Antigravity, ações sobre agentes e Circuit. As rotas do host ficam fechadas e a conta só se pode ligar, trocar ou desligar localmente. Cada alteração com `full` fica em `remote-audit.jsonl`, sem o conteúdo do pedido. Como o `full` permite abrir uma shell, limita o listener à tua rede ou ao Tailscale.
- Para usar o escritório em Docker sem publicar portas de previews no computador, define `BITBUDDIES_DOCKER_PUBLISH_PREVIEWS=0` no `.env` antes de gerar a configuração Docker. A alteração das portas aplica-se ao recriar o contentor. O painel local deixa de poder abrir as previews por essas portas. Remove a opção para voltar a publicar a gama habitual.
- Para mostrar no escritório um servidor de desenvolvimento, o agente corre no host `bitbuddies-backend preview open --port 5173 [--label Vite] [--project NOME] [--session ID] [--office PORTA]`. A preview abre numa porta própria do escritório (por omissão 4800–4849, ajustável com `BITBUDDIES_PREVIEW_PORTS=4800-4849`), no mesmo nome e com o mesmo certificado do acesso remoto. A porta aceita HTTPS e HTTP. Só os servidores registados ficam acessíveis. O escritório entrega um link de uso único (`POST /api/previews/{id}/link`), válido durante um minuto, que se troca por um cookie dessa porta com 12 horas. Sem sessão, a porta reencaminha para o escritório. O proxy retira os cookies do escritório, apresenta-se ao servidor como `localhost` e mantém os WebSockets da atualização a quente. `bitbuddies-backend preview close ID` fecha a preview. Sem `--session`, o comando usa `CLAUDE_CODE_SESSION_ID` ou `CODEX_THREAD_ID`, se existirem no ambiente do agente. `--office` indica a porta do escritório quando não é a de `BITBUDDIES_PORT`. Registar outra vez a mesma porta mantém a preview e passa-a para a última sessão. `GET /api/previews` indica o estado de cada uma: `starting` nos primeiros 90 segundos até o servidor responder, `ready` ou `offline`. Para o painel do Centro de chats, o proxy autoriza a página a abrir numa moldura apenas no escritório que pediu o link e acrescenta ao HTML o script `/__bitbuddies/frame.js`, que comunica a rota ao painel e aceita recuar, avançar e recarregar. No Docker, a ponte do host (`docker start`) leva cada ligação ao `localhost` do host, em IPv4 ou IPv6, e o `docker up` publica a gama de portas: no endereço do listener remoto, se estiver configurado, ou no `BITBUDDIES_BIND`. O Docker publica o listener remoto com HTTPS e usa `BITBUDDIES_REMOTE_BIND` para escolher a interface do host. Fora do Docker, o modo HTTP explícito exige um listener de loopback.
- Os agentes aprendem este comando ao abrir a sessão. No evento `SessionStart`, o hook pergunta ao escritório se está ligado (`/api/health`) e devolve a instrução com o caminho do próprio executável e a porta do escritório. O Claude Code recebe-a pelo plugin `bitbuddies-permissions`, o Codex pelo hook de `codex install` e o Antigravity pela entrada `bitbuddies` de `~/.gemini/config/hooks.json`. Com o escritório desligado, ou num subagente do Antigravity, o hook não acrescenta nada. No Codex, este hook deixou de ser assíncrono, porque a sessão espera pela resposta, e precisa de nova aprovação em `/hooks`.
- A **Sala de Revisão** mostra os mesmos servidores registados no seletor da TV, enquanto o registo existir. Para entregas HTML sem servidor, basta citar a página de um projeto conhecido. O BitBuddies conserva os caminhos relativos dentro do projeto e serve os estilos `.scss` e `.sass` referenciados como CSS compilado, sem escrever no projeto. Os imports do Sass ficam no projeto conhecido. Recursos externos, pedidos dinâmicos e configurações de compilação próprias de um framework continuam a cargo do seu build ou servidor.
- Para uma app com `scripts.build` no `package.json`, o agente recebe no arranque da sessão a instrução para preparar a entrega com `preview open --build`, sem pedir ao utilizador que execute nada. O comando corre `npm run build` na pasta da app com as dependências já instaladas e publica o resultado na TV. `dist` é a pasta de saída por omissão. Para outra pasta, o agente indica-a com `--dir`. Abrir a entrega mostra a cópia publicada e nunca executa o script de build.
- `bitbuddies-backend remote setup` prepara o acesso HTTPS com o OpenSSL disponível no host. Reinicie o servidor depois de alterar a configuração. Em macOS e Linux, o comando instala o serviço Rust que anuncia o nome `.local`. Esse serviço usa `dns-sd` ou `avahi-publish`, respetivamente. `remote setup --no-service` configura apenas HTTPS, e `remote setup --off` remove a configuração remota e preserva a CA local.

- Para publicar uma pasta estática, corre `bitbuddies-backend preview open --dir .runtime/previews/exemplo --label "Exemplo"` no projeto. A pasta precisa de um `index.html`. São publicados os ficheiros visíveis e os respetivos caminhos relativos, sem seguir ligações simbólicas. Os estilos Sass referenciados dentro da cópia são publicados como CSS, sem copiar os parciais. A cópia é temporária e não precisa de servidor nem da pasta original depois de publicada. Voltar a correr o comando na mesma sessão atualiza a página aberta. O limite é de 512 ficheiros e 16 MiB por preview. Os ficheiros não são copiados para o Circuit.
- No acesso HTTPS, o link temporário e o cookie da preview dependem da sessão autenticada que pediu o link. Um perfil de navegador diferente não pode usar a abertura que outro pediu. Terminar sessão no escritório revoga o acesso a novos pedidos na página.

### Ensaio a partir de outro computador

Para o piloto privado que exige só um browser, usa o [gateway HTTPS em 443](ACESSO-DONO-BROWSER.md). O ensaio direto abaixo continua disponível para LAN e diagnóstico do listener.

1. No segundo computador, confia na CA local do escritório e abre o listener HTTPS na LAN ou na rede privada já configurada. Usa uma sessão de acesso `full`. Confirma conversas, terminais, arranque e fecho de agentes e entrada no Circuit.
2. Na mesma sessão, abre uma preview de desenvolvimento e outra publicada com `--dir`, no painel e num separador. Na primeira, verifica a atualização a quente. Na segunda, verifica um recurso relativo e republica a pasta. Confirma que um link para uma porta não registada não navega e que uma janela privada volta ao login ao tentar abrir um link de outra sessão.
3. Para testar por SSH com as mesmas proteções, encaminha o **listener HTTPS** e as portas do intervalo de previews, uma por uma, com `-L`. Por exemplo, para um ensaio com uma só porta e um listener que aceita ligações pelo loopback do host:

   ```sh
   ssh -N -o ExitOnForwardFailure=yes -L 4748:127.0.0.1:4748 -L 4800:127.0.0.1:4800 utilizador@host
   ```

   Abre `https://127.0.0.1:4748` nesse computador, com a CA local já de confiança. Se o listener estiver ligado apenas a outro endereço, usa esse endereço no lado de destino de cada `-L`. Para testar as duas previews em simultâneo, encaminha as duas portas que o escritório lhes atribuiu. Um túnel direto para a porta HTTP local do escritório dá acesso local, sem distinguir o portátil do próprio host.
- O BitBuddies Circuit usa a sua própria conta e o seu próprio serviço.
- A consulta de atualizações fica desativada até ser configurado um repositório de distribuição. Use `BITBUDDIES_UPDATE_REPO=dono/repositorio` para indicar esse repositório ou `BITBUDDIES_UPDATE_CHECK=0` para desligar a consulta.
- Para o canal interno do BitBuddies, o repositório de distribuição é `johnnyzao/bitbuddies`. Defina `BITBUDDIES_UPDATE_TOKEN_FILE` com o caminho de um ficheiro fora do repositório, legível pelo servidor, com um token GitHub limitado a esse repositório e à permissão `Contents: read`. O comando `npm run docker:up` monta o ficheiro só para leitura. As notas abrem no GitHub com a conta do utilizador.
- Depois de um agente fazer push para o GitHub, o servidor acompanha as execuções do GitHub Actions desse commit através da API pública. Uma falha deixa a sala do projeto vermelha e regista o check no Diário de bordo, com a ligação para a execução. Um sucesso posterior limpa o alerta. Execuções canceladas ou substituídas por um push mais recente não disparam o alarme. Use `BITBUDDIES_CI_WATCH=0` para desligar o acompanhamento. Os repositórios privados precisam de `BITBUDDIES_GITHUB_TOKEN_FILE`, um ficheiro com um token limitado à permissão `Actions: read`. Esta variável só é lida quando o servidor corre fora do Docker.
- A primeira release no GitHub Releases privado fica para quando o [roadmap](../ROADMAP.md) estiver completo. Nessa altura, ative a consulta com a credencial de leitura e confirme, numa instalação com uma versão anterior, que o aviso aparece uma vez por versão e abre as notas.

## Estado da paridade

| Fluxo | Implementação e verificação |
| --- | --- |
| Interface, mapas, câmara, temas, línguas, animação e interações sociais locais | Cliente original. Escritório Rust aberto no Chrome com demonstração e Canvas. |
| Sessões locais, salas, feed, quotas, histórico e terminal de consulta | A comparação funcional usa os mesmos transcripts, perfis e amostras de quota nos dois servidores. Cobre statusline, cache, janelas do Codex, scripts compostos, MCP, Bash e Monitor. |
| Demonstração | `?mock=1` executa a simulação do browser. A demonstração do servidor Rust tem um ciclo determinístico com pedidos, delegação, saída e reabertura de sessões, shells em primeiro e segundo planos, alterações de quota e seis eventos GitHub. Os dois servidores apresentam agentes reais e simulados em simultâneo e mantêm as estatísticas separadas. |
| Nomes, aparência e estado do escritório | A leitura de aliases e personagens do formato Node, a validação do editor, a reposição e a persistência após reinício são exercitadas no mesmo cenário HTTP nos dois servidores. |
| Pedidos de intervenção | Registo, decisão explícita, espera, proteção de origem e recusa de nova decisão testados. Um transcript controlado do Claude Code cobre a decisão tardia do navegador. Os testes Codex cobrem pedidos de subagentes e desempate pelo perfil. No Windows, em Rust e Node, uma sessão ativa do Codex 0.172.0 recebeu a aprovação do Chrome pelo hook e executou o comando de teste. O Claude Code 2.1.322 recebeu a aprovação do Chrome pelo plugin e escreveu o ficheiro de teste com um gateway de modelo local. |
| Mensagens | Fila e entrega ordenada por bridge Codex testadas. No Windows, o servidor Rust entregou uma mensagem através do `codex queue` instalado a um thread real num perfil isolado. O CLI do Claude Code validou os três plugins e passou os 34 testes dos plugins de mensagens e acompanhamento. Em Rust e Node, uma mensagem do Chrome chegou ao CLI real pelo plugin, foi confirmada como entregue e entrou num turno com o gateway de modelo local. |
| Terminal interativo | No Windows, Rust e Node recusaram com HTTP 409 o encerramento e a retoma quando o registo deixou de corresponder ao processo real do Claude Code. Com o registo válido, ambos encerraram o processo e retomaram o mesmo histórico em ConPTY com novo input. Em ambas as ações, os modos de entrada da consola PowerShell partilhada foram repostos. Em Linux, o Rust usa descritores de PID e verifica o instante exato de criação do processo quando o registo inclui `procStart`. O Claude Code 2.1.322 confirmou a recusa de ambas as ações com HTTP 409 ao alterar apenas esse campo. Com o registo válido, o encerramento terminou o processo e a retoma abriu o mesmo histórico em PTY e recebeu novo input. A retoma externa em macOS continua por implementar. |
| Replay e Meu dia | A comparação cobre índices e gravações históricas, gzip em ficheiros pequenos, retenção de sete dias, deltas ao vivo e totais num fuso IANA. Os testes Rust exercitam a redução da frequência de gravação, o limite de tamanho e os marcadores de fim. |
| Novo agente, anexos e ditado | Ditado WebM/Opus gravado pelo Chrome com áudio sintético e inserido no campo de texto. A API do contentor Rust encaminhou uma gravação AAC/MP4 para a bridge no Windows. Whisper.cpp, `ggml-base.bin` e FFmpeg devolveram a mesma transcrição que o Node 1.0.3. O pedido de arranque do contentor chegou ao executável de teste no host. A abertura pelo Claude Code e pela aplicação Claude fica para um ensaio com os clientes reais. |
| Entregas e ficheiros | Os mesmos cenários nos dois servidores cobrem turnos concluídos, títulos, resumos, edições e respostas entregues pelo Codex em code mode. Os testes Rust cobrem a leitura de anexos, ficheiros ainda inexistentes, ligações codificadas, ficheiros protegidos e capturas. O Rust também lista ligações válidas com caminhos Windows. |
| Atualizações e Docker com serviços no host | Build via `npm run docker:up` e contentor saudável em Docker Desktop com WSL 2. Chrome abriu o escritório pela porta de loopback. O utilizador Linux 1000 leu os perfis de ensaio do Claude Code e Codex nas montagens só de leitura, sem acesso aos ficheiros de credenciais. A bridge Rust recebeu mensagens e pedidos de arranque com executáveis de teste, transcreveu áudio e leu entregas de projetos do Windows. Ficheiros protegidos e caminhos fora do projeto ficaram excluídos. O World esteve desligado. |
| Telemóvel com HTTPS, utilizadores remotos e permissões por capacidade | Cadeia TLS, redirecionamento HTTP, login, permissões por capacidade, logout e revogação de cookie verificados localmente. O formulário, o Canvas e o logout pelo menu foram exercitados no Chrome com perfil Pixel 7. A CA de teste foi instalada no emulador Android. Numa VM Linux, o supervisor Rust selecionou o IPv4, entregou os argumentos a um publicador mDNS de teste e encerrou-o ao receber SIGTERM. Falta a validação num dispositivo Android e na rede local. |


A validação Linux decorreu em Alpine 3.24 com kernel 6.18, num perfil isolado. Pela API local do Rust, o Claude Code recebeu uma aprovação e executou a escrita, recebeu uma mensagem do escritório e confirmou a entrega. A inferência usou um gateway de teste local.

O critério de conclusão é percorrer esta matriz com o binário Rust e o cliente compilado usando as mesmas operações e formatos de dados do servidor de referência. A disponibilidade de cada função conta pela resposta observada no browser, no fornecedor ou no sistema de ficheiros, conforme o fluxo.

As verificações do histórico cobrem 135 sessões encerradas na janela recente, a abertura direta de uma sessão mais antiga, o primeiro pedido no histórico do Codex, o último no Claude Code e o histórico completo do agente. O terminal de consulta preserva o diff e assinala o corte após 120 linhas de saída. Quando a janela de 500 entradas avança, o fluxo envia apenas as novas entradas.

A consulta de atualizações Rust respeita o prazo da cache ao reiniciar, envia `If-None-Match` quando conhece o `ETag` e conserva a release em cache quando recebe HTTP 304. Uma falha agenda uma nova tentativa dentro de uma hora.

## Teste funcional do servidor Rust

O script cria perfis Claude Code e Codex sintéticos, lança o executável Rust numa porta local e verifica os cenários sem acesso ao World ou à API de atualizações. Compile o cliente e o servidor antes de o executar.

```sh
npm run build:client
cargo build --locked
npm run test:rust-smoke
```

Passe o caminho de outro executável Rust após `--` se necessário.

### Resultados históricos da comparação inicial

| Cenário | Node 1.0.3 | Rust |
| --- | --- | --- |
| Claude Code associa o statusline à pasta do perfil, identifica a origem mod e omite janelas expiradas | Passou | Passou |
| Codex lê o plano, classifica janelas pela duração e ignora limites de modelos individuais | Passou | Passou |
| Replay lê JSONL histórico, serve gzip e retém o dia atual mais os seis dias anteriores | Passou | Passou |
| Meu dia lê totais, esperas e 24 horas do histórico no fuso Asia/Tokyo | Passou | Passou |
| Personalização lê o alias migrado, valida o nome, altera e repõe a aparência | Passou | Passou |
| GitHub reconhece PR, push e release em scripts compostos e MCP, e ignora uma release em rascunho | Passou | Passou |
| GitHub reconhece CI num comando do Codex encapsulado em Bash e ignora checks pendentes | Passou | Passou |
| Bash e Monitor aparecem em segundo plano com os IDs das tarefas | Passou | Passou |
| O fim por ID remove os dois processos, gera uma atividade para o Bash e acende o alarme de CI | Passou | Passou |
| Um CI verde resolve o alarme e inicia a festa | Passou | Passou |
| O replay grava ao vivo a mudança de nome da sala e de aparência do agente | Passou | Passou |
| Claude Code recorre à cache quando o statusline desaparece e o Codex publica o estado sem quota | Passou | Passou |
| Meu dia conta ao vivo prompts, conclusão de tarefas, tokens sem duplicações e custo | Passou | Passou |
| A demonstração convive com sessões reais e oferece um histórico de estatísticas separado | Passou | Passou |
| O reinício preserva o alias e o personagem escolhidos pelo utilizador | Passou | Passou |

No Chrome, o escritório Rust ligou-se ao fluxo de eventos, apresentou os indicadores de quota, abriu o painel Meu dia, reproduziu uma gravação e regressou ao modo ao vivo. Os testes Rust percorrem também um ciclo completo da demonstração com relógio controlado. A comparação de GitHub, quotas e shells usou registos sintéticos.

## Verificação local

```sh
cargo fmt --check
cargo check --locked --workspace
cargo test --locked
npm run build:client
npm run typecheck
```

Os testes TypeScript cobrem o cliente e os contratos partilhados. O teste funcional do servidor usa o binário Rust local.

O listener Rust usa loopback. Os pedidos API verificam Host e origem. Os terminais interativos exigem ativação explícita. As rotas de sessão usam o índice local de perfis, e as permissões continuam sujeitas à decisão explícita da pessoa.

## Central de Projetos

Abre **Central de Projetos** no menu do escritório ou do Centro de chats, ou visita `/?view=projects`. O acesso é reservado ao dono. As pastas disponíveis vêm do mesmo catálogo do Novo chat. A ponte identifica o endereço GitHub de `origin` e envia apenas o par dono/repositório. Podes ajustar a associação nas definições do projeto.

Para usar o GitHub CLI no PC do escritório, define `BITBUDDIES_PROJECT_HUB_GH=1` no `.env` local e atualiza o escritório e a ponte. Esta opção dá ao dono do escritório, inclusive no acesso remoto, a leitura dos repositórios autorizados na conta ativa do GitHub CLI. A ponte envia os resultados das consultas ao escritório. A credencial fica no PC. Desliga esta opção se não quiseres partilhar esse acesso com o escritório.

Por omissão, a Central usa a credencial já configurada em `BITBUDDIES_GITHUB_TOKEN_FILE` ou o volume `BITBUDDIES_DOCKER_CI_VOLUME` em Docker. Mostra até 500 repositórios acessíveis. GitHub Actions, conteúdos, issues e pull requests dependem das permissões de leitura da credencial. A falta de acesso pode produzir resultados parciais. O servidor guarda respostas em memória durante um minuto em caso de sucesso e 20 segundos em caso de erro ou dados parciais.

A organização, os favoritos, as capas e as tarefas do quadro ficam guardados no navegador. Mover cartões não modifica pastas, issues ou repositórios. Um projeto novo cria uma ficha na Central. Para delegar, associa a pasta local, escolhe a tarefa e o motor, revê o texto no Centro de chats e envia. As opções disponíveis seguem as capacidades do escritório.
