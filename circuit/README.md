# BitBuddies Circuit · Ensaio de duas instâncias

O [protocolo HTTP v1](../docs/CIRCUIT-PROTOCOL.md) define a compatibilidade das instalações, as rotas e os dados que atravessam a ligação.

O [bairro partilhado no browser](../docs/CIRCUIT-BAIRRO.md) funciona no portal web com Google e visitas de leitura. As ruas locais por convite e o acesso privado ao escritório continuam separados.

Para testar a simulação de crescimento completo (11 → 100 moradas) sem contas nem serviços, usa a [simulação do catálogo arquivada na identidade](../identity/circuit/catalogo-crescimento/README.md) (ou a [prévia R09 «Proposta UI»](../identity/circuit/r09-proposta-ui/README.md)).

Este ensaio corre no mesmo código do backend Rust do BitBuddies e serve a cena em `/circuit/`. O serviço central é separado. Das 100 moradas do catálogo modular (27 blocos de 3 e 4 lotes), 11 estão abertas de início (Núcleo + 2 blocos). A primeira atribuição num novo troço abre-o para todos. Quem já estiver na rua vê o encaixe, o pavimento e as fachadas a aparecer. Quem entrar depois vê o troço concluído. As moradas mantêm-se ao sair ou reiniciar. Só os prédios ocupados têm placas com nomes de jogador. A visita é só de leitura.

## Arrancar neste computador

```powershell
npm run build:client
cargo build --locked
node scripts/circuit-lab.mjs
```

O lançador copia o cliente e a cena para `.runtime/circuit-lab/client`. Inicia dois backends, cada um com os seus dados, e um serviço central.

- Instância A em [127.0.0.1:5911/circuit/](http://127.0.0.1:5911/circuit/).
- Instância B em [127.0.0.1:5912/circuit/](http://127.0.0.1:5912/circuit/).
- Serviço central em `127.0.0.1:5910`.

### Entrar com uma conta de ensaio

1. No escritório, usa o botão **Entrar no Circuit**, à direita dos três pontos. Sem uma sessão, abre o login em `/circuit/login/`. Se for a primeira vez, podes usar **Criar conta**. Usa um endereço fictício que termine em `.test`, por exemplo `jogador@circuit.test`. Com sessão ativa, usa **Menu de perfil → Voltar ao Circuit** para abrir diretamente a rua.
2. O código é entregue num ficheiro local em `.runtime/circuit-lab/mail/`. Para veres o último código num terminal, corre:

   ```powershell
   Get-ChildItem .runtime/circuit-lab/mail -Filter '*.json' | Sort-Object LastWriteTime -Descending | Select-Object -First 1 | Get-Content
   ```

3. Confirma o código e, na primeira entrada, escolhe um nome de jogador. Para testar dois avatares, cria uma conta diferente na segunda instância. Para testar a troca de computador, usa o mesmo e-mail na segunda instância. A morada é a mesma e a sessão anterior é terminada para evitar dois controlos sobre o mesmo avatar.

O serviço guarda as contas e os hashes das sessões em `accounts.json` e as moradas em `account-addresses.json`. Os códigos expiram ao fim de 10 minutos e as sessões ao fim de 30 dias. Fechar a página retira o avatar da rua após cerca de 2,5 s. Terminar sessão retira-o logo e devolve-te ao escritório sem conta. Também podes voltar ao escritório a partir do login ou do registo sem entrar no Circuit. A morada fica atribuída nos dois casos.

`Ctrl+C` no lançador para o ensaio. Se foi lançado em segundo plano, criar o ficheiro vazio `.runtime/circuit-lab/stop` também o para. Retira esse ficheiro antes de voltar a arrancar.

Para testar neste PC sem pedir um código, cria o ficheiro vazio `.runtime/circuit-lab/no-login` e reinicia o lançador, ou corre `node scripts/circuit-lab.mjs --legacy-credentials`. Este modo é só para ensaio em loopback e mantém os dados das contas intactos. Para voltar aos e-mails de ensaio, retira o ficheiro ou a opção e reinicia.

O botão **Entrar no Circuit** monta a rua na própria página do BitBuddies. A rota autónoma `/circuit/` continua disponível para ensaios e para os fluxos de conta. A vista integrada usa as rotas `/api/circuit/*` do mesmo backend que serve o escritório.

O escritório local funciona sem conta. Ao ligares a tua conta Circuit localmente, ela torna-se a única conta que pode iniciar sessão no acesso remoto desse escritório. Abre `/circuit/login/` no endereço HTTPS do escritório. Confirma o e-mail ou usa Google se estiver configurado para esse endereço. A entrada e a saída no outro dispositivo não alteram a sessão da rua no anfitrião. Se desligares a conta no anfitrião, os acessos remotos terminam.

Nas páginas de login, registo e retorno do Google, o botão **Voltar ao escritório** usa o Percurso 01 aprovado. A figura humana foi desenhada a partir da pessoa à esquerda da imagem facultada pelo utilizador, `WhatsApp Image 2026-11-23 at 22.56.30.jpeg`, com direção artística do GPT-6.2 Astra. A referência não é incluída no cliente. As poses mantêm o ângulo de três quartos à esquerda e assentam em y=31 na faixa de 64 × 36 px. O [selo de entrada](scene/assets/return-office-01.png) reutiliza o [ícone 01 oficial de 16 px](../identity/assets/brand/bitbuddies/icon-16.png). A animação corre ao passar o rato ou focar pelo teclado. A navegação para o escritório não depende do fim da caminhada.

Para configurar esse backend, usa `BITBUDDIES_CIRCUIT_URL` para o serviço central. A instalação de ensaio sem login pode carregar a sua credencial através de `BITBUDDIES_CIRCUIT_TOKEN_FILE` ou `BITBUDDIES_CIRCUIT_TOKEN`, apenas para uma autoridade em loopback. Em Docker, as rotas do Circuit exigem que o BitBuddies esteja publicado em loopback e que o pedido venha da origem da aplicação no host. Nunca copies o ficheiro da credencial para o diretório do cliente.

Como alternativa às variáveis, o ensaio local pode guardar `url` e `token` em `circuit-bridge.json` no diretório privado de dados do BitBuddies. Em Docker, esse diretório é `/data` e mantém a configuração quando o contentor é substituído. Este ficheiro só é lido se não houver configuração Circuit no ambiente.

Para usar contas no Docker local quando a autoridade corre no host, `scripts/circuit-local-relay.mjs` permite manter a autoridade existente e ligar o BitBuddies ao host por HTTPS. Configura `url` e `local_ca: true` no ficheiro privado `circuit-bridge.json`, sem `token` de ensaio. Guarda apenas o certificado público correspondente em `circuit-local-ca.pem` no diretório de dados. A chave TLS privada fica no host. O cliente HTTP valida o endereço do certificado e usa essa CA apenas para o Circuit.

Na vista integrada, uma nova conta tem as visitas fechadas. Abre **Visitas** na rua e escolhe **Permitir visitas** para publicar a vista de leitura desse escritório. **Fechar visitas** devolve quem estiver dentro à rua e retira os dados anteriormente partilhados do servidor. Não é preciso permitir visitas para entrares no teu próprio escritório. Na rota autónoma de ensaio, **Entrar na rua** confirma a publicação do escritório dessa instância. A confirmação do ensaio não autoriza a publicação do escritório da instalação habitual.

## Experimentar a visita

1. Em B, entra com uma conta de ensaio. Da primeira vez, o Circuit avisa que a entrada torna o escritório visitável pelos membros. Escolhe **Entrar na rua**.
2. Em A, clica no nome sobre a porta de B ou na fachada para ires a pé. Quando a entrada reagir à aproximação, prime **E**, clica na porta ou toca na indicação **E**. Os lotes livres não mostram placas.
3. Usa **Voltar à rua** ou **Escape** para saíres pela mesma porta. Se B ficar offline, A continua dentro e os agentes deixam de aparecer em direto.

O serviço guarda os nomes das salas e projetos junto ao livro de moradas, em `account-addresses.json.offices.json`. Usa a última lista para visitas sem ligação ao dono e depois de um reinício. Os nomes e estados dos agentes só ficam em memória e expiram após oito segundos sem sinal do backend do dono, independentemente do avatar na rua. O modo sem conta só mostra a sala de ensaio.

## Entrar no teu escritório

Clica no teu nome sobre a porta para ires a pé. Junto à porta, prime **E**, clica na própria entrada ou toca na indicação **E**. As folhas rodam para dentro e os estores sobem quando podes entrar. O Circuit confirma que chegaste à tua morada e abre o BitBuddies normal da mesma instância. Manténs as permissões e os dados dessa instância. Outros membros só têm acesso à vista de visita. A rua segue a preferência Dia/Noite do escritório e os letreiros acendem com o resto da iluminação.

O avatar sai da rua enquanto estás dentro, mas os outros membros podem continuar a fazer visitas autorizadas. Na vista integrada não há recarregamento de página nem troca de instância. No canto superior direito, abre o **Menu de perfil** e escolhe **Voltar ao Circuit** para regressar à mesma porta. O ponto de regresso fica apenas em memória no serviço. Se o serviço reiniciar durante a estadia, o avatar regressa ao ponto de chegada normal.

`node scripts/circuit-native-smoke.mjs` testa a ida e volta no Chrome, incluindo a identidade do escritório antes e depois e o que a segunda instância vê na rua. Define `BITBUDDIES_CIRCUIT_TEST_ORIGIN` para repetir o teste numa instância já configurada.

## Alojar uma rua com convite no browser

O fluxo **Alojar servidor** corre a rua no computador do anfitrião. Uma autoridade comum trata do login Google e do perfil portátil e encaminha o tráfego para a rua. Os convites HTTPS abrem no browser sem instalar o BitBuddies. A autoridade e o anfitrião não têm acesso aos escritórios privados dos visitantes. [Instalação e teste](../docs/CIRCUIT-ALOJAR-SERVIDOR.md)

## Alojar o Circuit num PC (Docker + Túnel HTTPS pela internet)

Para alojar o Circuit de forma permanente num PC (sem relay separado nem processos presos a um terminal), usa o serviço opcional `bitbuddies-circuit` no Docker Compose (`restart: unless-stopped`), com HTTPS direto em `circuit/service.mjs`:

1. Configura `BITBUDDIES_CIRCUIT_RESEND_KEY` e `BITBUDDIES_CIRCUIT_MAIL_FROM` em `~/.bitbuddies/circuit/providers.env` (se o ficheiro ainda não existir, o primeiro arranque cria-o a partir de `circuit/providers.env.example`).
2. Para abrir o Circuit a amigos noutras casas pela internet (via Cloudflare Quick Tunnel gratuito, sem abrir portas no router):

   ```powershell
   npm run circuit:host:public
   ```

   O comando arranca `bitbuddies-circuit` + `bitbuddies-circuit-tunnel`, publica um endereço HTTPS (`https://*.trycloudflare.com`), liga o teu próprio BitBuddies e mostra o endereço pronto a copiar (também visível na UI do Circuit).

3. Este modo publica o protocolo usado pelas ligações entre instalações. Para convidar jogadores no browser, usa **Alojar uma rua com convite no browser**.
4. Para alojamento apenas na LAN (sem túnel público), usa `npm run circuit:host` e `npm run circuit:join -- <caminho-para-circuit-lan-invite.json>`. Para parar tudo no host, usa `npm run circuit:stop`.

## Prova com dois computadores

A prova com a instância B noutro computador foi executada e aprovada pelo utilizador. Os passos abaixo ficam como referência para repetir a verificação.

Usa duas instalações independentes com uma versão que suporte o protocolo definitivo. A aloja a autoridade em Docker. Atualiza primeiro a autoridade e depois A e B. O escritório de cada PC continua acessível localmente, em loopback. Só a autoridade precisa de aceitar a rede. Configura entrega real de códigos num remetente autorizado e usa duas contas de ensaio distintas, A e B, com endereços que possam receber códigos. Não uses `--legacy-credentials` nem o modo `no-login` nesta prova.

Escolhe um dos percursos e regista qual foi usado:

- **LAN.** Em A, executa `npm run circuit:host`. Copia para B apenas o `circuit-lan-invite.json` indicado pelo comando. Em B, corre `npm run circuit:join -- <caminho-do-convite>` com o BitBuddies Docker em execução. Numa instalação nativa, acrescenta `--data-dir <pasta-de-dados-do-BitBuddies>` e reinicia essa instalação. O comando de adesão valida o certificado e os metadados v1 antes de guardar a configuração. Se falhar, confirma o IPv4 privado do convite, a versão da autoridade e se B chega à porta HTTPS anunciada.
- **Túnel HTTPS entre instalações.** Em A, executa `npm run circuit:host:public` e usa o endereço publicado na configuração do backend autenticado. Confirma `curl.exe --fail --silent "<URL-HTTPS>/health"`. A resposta deve indicar `ok=true`, `protocol=1`, `maxOffices=100` e `initialOffices=11`.

| Passo | Resultado esperado |
| --- | --- |
| Entrar com A e B em simultâneo | Ambos veem as mesmas duas moradas e os mesmos avatares, com uma única presença por conta. Regista as duas moradas. |
| Andar e parar nos dois sentidos | Cada PC vê o outro andar e parar. Uma parede ou o limite do pavimento não ficam atravessáveis após correção. |
| Visitar B a partir de A | A não entra enquanto B tiver visitas fechadas. B ativa **Visitas → Permitir visitas**. A aproxima-se e entra com **E**. A vê a projeção só de leitura, sem acesso ao código, às conversas ou ao terminal de B. |
| Silenciar a atividade e revogar a visita | Com A dentro e a ligação de B cortada, as salas mantêm-se e a atividade em direto desaparece após cerca de 8 s. Volta a ligar B e fecha as visitas. A regressa à rua sem precisar de atualizar a página. |
| Desligar e voltar a ligar | Fecha a rua de B com B no exterior. A deixa de ver o avatar após cerca de 2,5 s, mas a morada fica. B volta a abrir e ressurge uma única vez na mesma morada. |
| Reiniciar só a autoridade | Em A, corre `docker restart bitbuddies-circuit`, mantendo os dados e, se existir, o túnel. A e B recuperam a ligação e as duas moradas não mudam. |
| Transferir uma conta | Termina a sessão da conta B em B e inicia ali a conta A enquanto esta está aberta em A. O novo PC mantém a morada de A, a sessão anterior é terminada e não aparece um segundo avatar para A. |

Regista data, versão das duas instalações, percurso e resultado de cada passo. Nas falhas, indica em que PC aconteceu e o código HTTP ou a mensagem, sem guardar códigos de acesso nem tokens. A prova de dois processos na mesma máquina não substitui este ensaio. Se foi criado um alojamento apenas para a prova, termina-o com `npm run circuit:stop`.

## Entrega de e-mail real

No ensaio local, copia [`providers.env.example`](providers.env.example) para `.runtime/circuit-lab/providers.env`. Para testar só com o teu próprio endereço, cria a conta Resend com esse e-mail e cria uma chave com permissão de envio. Preenche `BITBUDDIES_CIRCUIT_RESEND_KEY` no ficheiro local e usa `BITBUDDIES_CIRCUIT_MAIL_FROM=onboarding@resend.dev`. O remetente de teste não envia para outras pessoas. Para testar com outros destinatários, verifica um domínio e usa um remetente desse domínio. [Remetente de teste Resend](https://resend.com/docs/knowledge-base/403-error-resend-dev-domain)

O lançador lê o ficheiro só no arranque. Se as variáveis Resend estiverem ausentes, mantém a caixa local `.test`. Se as duas estiverem preenchidas, os pedidos de código vão exclusivamente para a Resend. Não copies chaves para o chat ou para o Git.

Para configurar um piloto com e-mails reais, o serviço central iniciado com `node circuit/service.mjs` aceita `BITBUDDIES_CIRCUIT_ACCOUNTS` e `BITBUDDIES_CIRCUIT_LEDGER` apontados para ficheiros distintos e privados. Define `BITBUDDIES_CIRCUIT_RESEND_KEY` no ambiente do serviço e um endereço remetente verificado em `BITBUDDIES_CIRCUIT_MAIL_FROM`. Não combines estas variáveis com `BITBUDDIES_CIRCUIT_MAIL_DIR` ou o ficheiro de credenciais antigas. [API de envio da Resend](https://resend.com/docs/api-reference/emails/send-email)

Configura o backend local apenas com `BITBUDDIES_CIRCUIT_URL`. O modo de contas só aceita HTTP para o loopback. Para sair da máquina, o URL deve usar HTTPS com certificado válido num IPv4 privado, à frente do serviço central. A caixa de teste fica limitada ao loopback e nunca é servida ao navegador. A entrega real requer configuração do remetente e não foi usada no ensaio local.

## Continuar com Google

1. Na [Google Auth Platform](https://console.developers.google.com/auth/clients), cria um projeto e um cliente OAuth do tipo **Web application** para o BitBuddies Circuit. Para um piloto pessoal, mantém a aplicação em teste. Se a consola pedir utilizadores de teste, adiciona a conta que vais usar.
2. Em **Authorized redirect URIs**, adiciona `http://127.0.0.1:5911/circuit/google/` e, para testar também a instância B, `http://127.0.0.1:5912/circuit/google/`. Para a entrada remota, regista também o endereço HTTPS exato do escritório com o caminho `/circuit/google/`. Mantém a barra final. [Configuração oficial do cliente OAuth](https://support.google.com/cloud/answer/15549257)
3. Preenche o ID e o segredo do cliente em `.runtime/circuit-lab/providers.env`, define `BITBUDDIES_CIRCUIT_GOOGLE_ORIGINS` com as origens das instâncias registadas e reinicia o lançador. O botão aparece no registo e no login apenas nas origens autorizadas. Não é preciso ativar APIs do Gmail.

O Circuit pede identificação e e-mail. Não pede acesso ao Gmail, não guarda tokens Google e só liga automaticamente uma conta existente quando o Google confirma um endereço pelo qual é responsável. Para outros endereços, continua disponível o código de e-mail. [Como o Google confirma a titularidade do e-mail](https://developers.google.com/identity/gsi/web/guides/verify-google-id-token)

O ícone Google no botão é o [recurso oficial de marca](https://developers.google.com/identity/branding-guidelines), guardado em `scene/assets/google-g.png`.

## Fronteira e verificação

O navegador envia posição, direção, estado de movimento e, quando solicitado, um comando de entrada ou saída a `POST /api/circuit/frame` no backend local. O backend usa a sua credencial em `POST /v1/circuit/frame`. O serviço decide o ID, a morada, a presença e a posição aceite. A entrada própria usa sempre a morada associada à conta. Para visitar outro membro, é preciso estar junto da porta.

Depois da entrada na rua, o backend local envia a `POST /v1/circuit/office` apenas os nomes visíveis das salas e dos agentes, o índice da sala e o estado de cada agente. A API associa os dados à credencial e rejeita outros campos. Não recebe o snapshot privado, código, conversas, terminais, IDs de sessão ou caminhos. O lançador desativa o World legado e as atualizações nos dois processos.

O fluxo de conta usa `POST /api/circuit/account`. A credencial fica no diretório de dados do backend local, ligada à origem do Circuit que a emitiu, e nunca é enviada ao navegador.

```powershell
node --test circuit/protocol.test.mjs circuit/accounts.test.mjs circuit/google.test.mjs circuit/service.test.mjs circuit/growth.test.mjs
node --test circuit/street-runtime.test.mjs
node scripts/build-circuit-scene.mjs --check
cargo test --locked -p bitbuddies-backend circuit::
node scripts/circuit-smoke.mjs
node scripts/circuit-account-smoke.mjs
node scripts/circuit-google-smoke.mjs
```

O build do frontend gera `actors.js` e `motion.js` para a rua autónoma e o palco das contas. Após editar as entradas TypeScript, `node scripts/build-circuit-scene.mjs` atualiza também as cópias em `circuit/scene` usadas no desenvolvimento. O modo `--check` verifica as cópias e os módulos incorporados nas três entradas, incluindo a vista integrada.

Para verificar a marcha, a colisão, a câmara, o modo Dia/Noite e a ida e volta à mesma porta no Chrome com dados descartáveis, executa `node scripts/circuit-native-smoke.mjs --verify-street-runtime` sem indicar uma origem live.

Os dois smoke tests iniciam backends reais e um serviço temporário. O primeiro testa movimento nos dois sentidos, correção, desconexão, reconexão e reinício. O segundo testa registo, início e fim de sessão, persistência, transferência da morada e visita a um escritório com dados de ensaio, com e sem atividade em direto. Podem receber o caminho do binário como primeiro argumento. Com `BITBUDDIES_CIRCUIT_CHROME` a apontar para o executável do Chrome, testam também a interface no navegador.
