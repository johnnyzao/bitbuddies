# Acesso privado de dono no browser

O PC do dono inicia um túnel de saída. O browser abre apenas o endereço HTTPS do escritório. O Circuit autentica a conta já ligada localmente e o Codex continua a correr no anfitrião. Isto não aloja uma rua nem altera as visitas. O convite do Circuit nunca inclui o endereço ou as credenciais do escritório privado.

O serviço automático requer uma infraestrutura configurada pelo operador. Esta versão não inclui um serviço público por defeito. O escritório local continua disponível sem conta.

## Instalação manual em Docker

Numa instalação com o túnel manual configurado, abre **Definições → Acesso remoto**. Liga a conta Google uma vez e ativa o acesso antes de abrires o endereço HTTPS noutro PC. O botão desativa sessões e previews remotas sem desligar o escritório local. A escolha de acesso mantém-se após reiniciar o escritório enquanto o anfitrião e a sessão Circuit ligada forem os mesmos. Os browsers voltam a autenticar-se após cada reinício.

A live carrega [a configuração do escritório](../hosting/compose.owner-office.yml) quando `BITBUDDIES_OWNER_LIVE=1` está no `.env` da instalação. O processo Docker do BitBuddies e o Caddy partilham a rede interna `bb-owner-office-private`. O túnel já existente aponta para o Caddy. A autoridade Google também corre em Docker e guarda a conta num diretório próprio. A publicação das ruas continua a usar o respetivo Tailscale Funnel.

A autoridade pode enviar códigos via Resend quando `BITBUDDIES_CIRCUIT_RESEND_KEY` e `BITBUDDIES_CIRCUIT_MAIL_FROM` estão no ficheiro privado `authority.env`. O remetente de testes `onboarding@resend.dev` só entrega no endereço da própria conta Resend. Para entregar a outros endereços, usa um remetente num domínio verificado.

As duas portas públicas de preview já configuradas servem as portas locais `4800` e `4801`. As restantes portas continuam disponíveis no escritório local. Para iniciar novamente os três serviços do túnel e da conta desta instalação, usa, na raiz do repositório, o seguinte comando.

```powershell
docker compose --env-file .runtime/owner-web-pilot/tunnel.env -p bb-owner-pilot -f hosting/compose.owner-cloudflare.yml -f hosting/compose.owner-edge-live.yml up -d --no-build
```

A imagem da autoridade é `bitbuddies:owner-circuit-runtime`. Se precisares de a reconstruir, usa `docker build -f circuit/Dockerfile -t bitbuddies:owner-circuit-runtime .`. Mantém as chaves TLS e o segredo OAuth fora do Git. O overlay live não requer o piloto nativo nas portas `23546` e `23547` do anfitrião.

## Instalações com provisionamento automático

Abre **Definições → Acesso remoto → Ligar conta Circuit** em `http://127.0.0.1:<porta>` ou `http://localhost:<porta>`. O operador pode disponibilizar Google ou códigos por e-mail. Liga a conta e carrega em **Ativar acesso remoto**. O BitBuddies pede um endereço próprio, inicia o túnel de saída e só mostra o link após confirmar uma resposta HTTPS. No segundo computador, abre o link e entra com a mesma conta. Desativar corta o túnel e as sessões abertas, guardando o endereço para a próxima ativação. Enquanto a sessão ligada e o anfitrião forem os mesmos, a preferência permanece entre arranques e os browsers voltam a autenticar-se.

A imagem Docker normal inclui o conector `cloudflared`. Uma distribuição nativa pode incluir o mesmo executável ou encontrá-lo no `PATH`. O cliente recebe apenas a credencial do seu túnel. Os segredos da Cloudflare e do remetente de e-mail ficam nos serviços centrais. Cada escritório recebe um nome aleatório e dois nomes próprios de preview, sem partilhar cookies com outras instalações.

Os três nomes chegam ao mesmo serviço em `127.0.0.1:4748`. O BitBuddies verifica o nome e a sessão e serve apenas previews registadas. Os nomes `p4800--` e `p4801--` correspondem às duas primeiras portas do intervalo local de previews. O túnel nunca contacta diretamente essas portas. Se uma estiver ocupada por outra aplicação, essa aplicação fica de fora.

### Piloto privado com Google e workers.dev

Este modo usa [um Worker de autenticação](../hosting/owner-web-edge/authority.mjs), uma base D1 e um conjunto limitado de túneis reservados pelo operador. Dispensa um domínio próprio, o Resend e o Cloudflare Access. A sessão de dono fica em `owner-account` nos dados locais, separada da sessão das ruas. A sessão do anfitrião expira ao fim de 30 dias. Se mudar de sessão depois de ativar o túnel, desativa o acesso e reinicia o BitBuddies antes de voltar a ativar.

1. Em `hosting/owner-web-edge`, instala as dependências com `npm ci`. Cria uma base D1 dedicada e aplica [schema.sql](../hosting/owner-web-edge/schema.sql). Regista no cliente OAuth Web do Google o retorno exato `https://<autoridade>.<conta>.workers.dev/circuit/google/`.
2. Para cada instalação disponível, reserva um túnel Cloudflare e um serviço VPC HTTP associado exclusivamente a esse túnel e a `127.0.0.1:4748`. Escolhe um nome aleatório `office-<24 dígitos hexadecimais minúsculos>.<conta>.workers.dev`. Define `BITBUDDIES_OWNER_WEB_HOST` com esse nome, `BITBUDDIES_OWNER_VPC_SERVICE_ID` com o ID do serviço e deixa `BITBUDDIES_OWNER_AUTH_DB` por definir. Publica com `npm run deploy` três vezes, variando `BITBUDDIES_OWNER_WORKER_HOST` entre o nome e as variantes com os prefixos `p4800--` e `p4801--`.
3. Para publicar a autoridade, remove a variável do serviço VPC, define `BITBUDDIES_OWNER_AUTH_DB` com o UUID da base e aponta ambas as variáveis de hostname para a autoridade. Usa `npm run deploy -- --secrets-file <ficheiro-privado.json>` com quatro valores de texto. `CLIENT_ID` e `CLIENT_SECRET` pertencem ao cliente OAuth. `OWNERS` é uma lista JSON serializada de identificadores calculados por `identityId(sub)` a partir do identificador Google previamente verificado de cada titular autorizado. `TUNNELS` é um objeto JSON serializado que associa cada nome de escritório à credencial do respetivo túnel. Mantém o ficheiro fora do Git e elimina a cópia temporária após a publicação. O Worker não precisa da chave de administração da conta Cloudflare.
4. Numa instalação de teste, define `BITBUDDIES_MANAGED_CIRCUIT_ORIGIN` e `BITBUDDIES_MANAGED_OFFICE_ORIGIN` com a mesma origem HTTPS da autoridade, sem barra final, e `BITBUDDIES_MANAGED_OFFICE_DOMAIN` com `<conta>.workers.dev`. O retorno Google passa apenas um comprovativo de uso único no fragmento do endereço. Expira em 90 segundos e exige a prova do browser que iniciou o pedido.

Cada titular pode reservar até três instalações enquanto houver capacidade. Desativar preserva a reserva. Para retirar uma instalação, desativa-a, retira o nome de `TUNNELS`, revoga a credencial, elimina os três Workers, o serviço VPC e o túnel e só depois remove a linha correspondente de `offices`. Nunca reatribuas uma credencial ou um nome de uma instalação antiga. Confirma os limites e o preço atual de [Workers VPC](https://developers.cloudflare.com/workers-vpc/platform/pricing/) antes de aumentar a capacidade.

### Configuração com domínio próprio e códigos por e-mail

1. Prepara uma zona DNS dedicada ao produto na Cloudflare, com certificados HTTPS para os subdomínios de primeiro nível. Escolhe dois nomes para a autoridade Circuit e o serviço de provisionamento. Publica a autoridade com o envio de códigos configurado no Resend e um remetente de domínio verificado. O domínio de teste `resend.dev` só entrega ao titular da conta Resend.
2. Executa `node hosting/managed-office.mjs` com Node 24 ou constrói a imagem com `docker build -f hosting/Dockerfile.managed-office .`. Publica o endpoint HTTPS através de um proxy, mantém o HTTP interno na rede privada e monta o diretório do registo num volume persistente. O serviço de provisionamento usa uma única instância por registo.
3. Configura no serviço de provisionamento `BITBUDDIES_CF_ACCOUNT`, `BITBUDDIES_CF_ZONE`, `BITBUDDIES_MANAGED_DOMAIN`, `BITBUDDIES_CF_TOKEN`, `BITBUDDIES_CIRCUIT_AUTHORITY` e `BITBUDDIES_MANAGED_REGISTRY`. Limita a credencial Cloudflare à conta do serviço e à zona dedicada, com acesso aos túneis e aos registos DNS dessa zona. Exercita as quotas e os limites de pedidos antes de abrires inscrições. O serviço tem um limite por instalação e por titular, com máximo global definido por `BITBUDDIES_MANAGED_OFFICE_LIMIT`.
4. Define uma vez na distribuição `BITBUDDIES_MANAGED_OFFICE_ORIGIN`, `BITBUDDIES_MANAGED_OFFICE_DOMAIN` e `BITBUDDIES_MANAGED_CIRCUIT_ORIGIN`. A última variável identifica a mesma autoridade Circuit usada no passo anterior. Estes três valores são públicos. Para que uma instalação que apenas faz `git pull` use o serviço publicado sem configurar variáveis, inclui os valores públicos nos defaults da distribuição depois de validar o serviço. A configuração manual do laboratório tem prioridade enquanto estiver ativa.

Antes do lançamento, valida uma instalação limpa com DNS e envio reais, incluindo a associação de duas contas independentes e a política de remoção de instalações descontinuadas.

O registo admite três instalações por conta e, por defeito, 100 no total. Cada instalação reserva um túnel e três registos DNS. Uma tentativa interrompida pode deixar uma reserva para a próxima tentativa. Desativar mantém a reserva. Antes de abrir inscrições, confirma a capacidade da autoridade Circuit, as quotas do fornecedor e o procedimento de remoção definitiva de uma instalação, incluindo o túnel, os três nomes e a libertação da reserva.

### Serviços centrais em Docker

O [Compose do operador](../hosting/compose.managed-office.yml) cria uma autoridade Circuit e um provisionador com volumes próprios. Usa `accounts.<domínio>` e `offices.<domínio>` e mantém as portas HTTPS no loopback. A autoridade e o provisionador comunicam pela rede interna do projeto. Este Compose é independente da instalação dos utilizadores e das ruas.

Define `BITBUDDIES_MANAGED_DOMAIN` com a zona dedicada e `BITBUDDIES_MANAGED_SECRETS` com o caminho absoluto para uma pasta privada fora do Git. Coloca nessa pasta os seguintes ficheiros, legíveis pelo utilizador dos serviços (UID 1000).

| Ficheiros | Conteúdo |
| --- | --- |
| `accounts.crt`, `accounts.key` | Cadeia TLS de `accounts.<domínio>` e chave privada |
| `offices.crt`, `offices.key` | Cadeia TLS de `offices.<domínio>` e chave privada |
| `mail.env` | `BITBUDDIES_CIRCUIT_RESEND_KEY` e `BITBUDDIES_CIRCUIT_MAIL_FROM` |
| `provider.env` | `BITBUDDIES_CF_ACCOUNT`, `BITBUDDIES_CF_ZONE` e `BITBUDDIES_CF_TOKEN` |

Usa certificados válidos para cada nome e de confiança para o Node. Cada serviço recebe apenas os seus ficheiros. Arranca o projeto na raiz do repositório.

```sh
docker compose -p bitbuddies-managed -f hosting/compose.managed-office.yml up -d --build --wait
```

Encaminha HTTPS de `accounts.<domínio>` para `127.0.0.1:23701` e de `offices.<domínio>` para `127.0.0.1:23700`, validando o certificado com o respetivo nome no proxy. Na autoridade publica apenas `/health` e `/v1/circuit/account/*`. No provisionador publica apenas `/health` e `/v1/offices/provision`. Mantém os cabeçalhos de autorização fora dos logs. Confirma os dois endpoints de saúde e o fluxo completo antes de distribuir os endereços.

### Ensaio isolado do acesso automático

Na raiz do projeto, usa Node 24, Chrome, OpenSSL e a toolchain Rust. Se o OpenSSL estiver fora do `PATH`, define `BITBUDDIES_FIXTURE_OPENSSL` com o caminho para o executável. O ensaio precisa da porta local 4748 livre e usa as portas 22600 e 22601 para as duas previews. Se estiverem ocupadas, preserva a instalação em execução e usa outro ambiente.

```powershell
node --test hosting/managed-office.test.mjs hosting/owner-web-edge/authority.test.mjs
cargo test --locked -p bitbuddies-backend remote::
cargo test --locked -p bitbuddies-backend previews::
cargo build --locked -p bitbuddies-backend
npm run build:client
node scripts/check-owner-web-gateway.mjs --managed
node scripts/check-owner-web-gateway.mjs --google
```

Os ensaios usam dados novos, HTTPS local e o Chrome para registar a conta, ligar o acesso e autenticar dois browsers. O primeiro interceta os códigos em memória. O segundo executa o Worker com SQLite e simula as respostas do Google. Ambos simulam o conector e restringem os certificados temporários aos processos do ensaio. Antes de configurar valores públicos por defeito, valida o túnel real, o login com duas contas independentes, as previews e a revogação numa instalação limpa.

## Piloto separado

Usa uma pasta exclusiva dentro de .runtime como diretório de trabalho, um perfil Codex autenticado próprio, um projeto descartável, estado novo e um frontend compilado. Não reutilizes o estado da live nem encaminhes a porta 5847. Executa o backend nativo do anfitrião. Não uses o ingresso SSO do executor pessoal nem a configuração de alojamento da rua.

### Piloto Cloudflare sem VPS

O [Worker dedicado](../hosting/owner-web-edge) recebe o escritório e cada preview no respetivo endereço `workers.dev`. Os três Workers partilham um único serviço VPC HTTP, apontado para `owner-origin:8080` no túnel privado. O Caddy verifica o certificado TLS próprio do piloto antes de encaminhar para as portas locais. Não abras um hostname público no túnel nem publiques portas no Docker. Usa dois nomes de preview distintos do nome do escritório, com o formato `p<porta>--<hostname-do-escritório>`.

No Windows deste piloto, a autoridade Circuit escuta em `127.0.0.1:23546`, o BitBuddies local em `127.0.0.1:23547`, o escritório privado em TLS em `127.0.0.1:23548` e as duas previews em `23600–23601`. A autoridade usa apenas Google. A mesma aplicação OAuth deve registar o callback local `http://127.0.0.1:23547/circuit/google/` e o callback equivalente no endereço público HTTPS do escritório, sem wildcards. Liga a conta pelo botão nas Definições do BitBuddies local, sem entrar numa rua.

Para retomar este piloto após reiniciar o PC, na raiz do repositório, confirma se os dois contentores do túnel estão ativos. Se não estiverem, arranca só o projeto do dono com a configuração exclusiva. Não uses o ficheiro do antigo Bairro Circuit.

```powershell
docker compose --env-file .runtime/owner-web-pilot/tunnel.env -p bb-owner-pilot -f hosting/compose.owner-cloudflare.yml up -d
```

Em dois terminais separados, dentro de `.runtime/owner-web-pilot`, arranca primeiro a autoridade e depois o BitBuddies nativo. A configuração Circuit usa o `.env` do respetivo componente. Se ainda não houver uma sessão Codex, faz `codex login` no segundo terminal depois de definires `CODEX_HOME` e antes de arrancar o backend. Este perfil não deve ser partilhado com a live. O endereço público fica inativo até o ligares nas Definições locais, também depois de um reinício. Mantém o PC ligado enquanto o usas à distância. O certificado de origem do piloto tem de ser renovado antes de expirar.

```powershell
node --env-file=authority.env ../../hosting/owner-circuit.mjs
```

```powershell
$env:CODEX_HOME = Join-Path (Get-Location) 'codex'
& '../../target/debug/bitbuddies-backend.exe'
```

### Alternativa com um gateway num VPS

O exemplo fixa três nomes no domínio DNS dedicado pilot.example.com. Substitui-o por um domínio sob o teu controlo. O certificado público de cada nome é emitido no gateway. O certificado TLS do backend, emitido pela CA privada do piloto para o nome do escritório, fica no anfitrião. Só o gateway recebe o certificado público dessa CA para verificar o salto privado. Nenhuma CA ou chave vai para o segundo computador.

| Nome público em 443 | Loopback no gateway | Destino no anfitrião |
| --- | --- | --- |
| office.pilot.example.com | 22548 | Listener TLS de dono em 22548 |
| p22600--office.pilot.example.com | 22600 | Preview registada em 22600 |
| p22601--office.pilot.example.com | 22601 | Preview registada em 22601 |

Configura o processo piloto com estes valores, usando caminhos absolutos para as pastas. Mantém o listener HTTP local em 22547 e a opção de gateway desligada na live.

    BITBUDDIES_HOST=127.0.0.1
    BITBUDDIES_PORT=22547
    BITBUDDIES_REMOTE_ENABLED=1
    BITBUDDIES_REMOTE_HOST=127.0.0.1
    BITBUDDIES_REMOTE_PORT=22548
    BITBUDDIES_REMOTE_HTTP_PORT=0
    BITBUDDIES_REMOTE_ALLOW=full
    BITBUDDIES_REMOTE_WEB_HOST=office.pilot.example.com
    BITBUDDIES_PREVIEW_PORTS=22600-22601
    BITBUDDIES_REMOTE_TLS_DIR=<tls com server.crt e server.key>
    BITBUDDIES_CLIENT_DIR=<frontend compilado>
    BITBUDDIES_DATA_DIR=<estado exclusivo do piloto>
    BITBUDDIES_PROJECTS_DIR=<raiz de projetos do piloto>
    CODEX_HOME=<perfil Codex do piloto sob a home da conta de sistema>
    BITBUDDIES_CODEX_DIRS=<mesmo caminho de CODEX_HOME>

Liga primeiro a conta Circuit no endereço HTTP de loopback do piloto. O login remoto por email usa essa conta. Para ligar por Google, é necessário configurar também o callback HTTPS do domínio público na autoridade Circuit e no fornecedor.

No BitBuddies local, abre **Definições → Acesso remoto** e escolhe **Ativar acesso remoto**. O link privado aparece após o anfitrião validar a conta Circuit ligada. A entrada começa desligada numa instalação nova. **Desativar acesso remoto** corta as sessões de todos os browsers remotos e termina também os canais de preview abertos. Reativar exige um novo login. Nenhum browser remoto pode operar este botão.

Cada preview tem cookies próprios, apenas no seu hostname. Ao abrir o link, a preview confirma no escritório que o browser é o mesmo que o pediu e regressa com uma autorização de uso único. A prova de preview não vai no cookie do escritório nem é partilhada pelo domínio pai.

No VPS, configura o [Caddyfile do piloto](../hosting/owner-web.Caddyfile) com o mesmo BITBUDDIES_OWNER_WEB_HOST, o caminho BITBUDDIES_OWNER_WEB_CA e os três registos DNS. O [conector SSH](../hosting/executor-ssh.mjs) serve este piloto com localIngress e remoteIngress em 22548, previewFirst e previewBase em 22600 e previewCount de 2. Usa uma chave exclusiva, verificação do servidor SSH e forwards reversos autorizados só nas três portas de loopback, sem shell SSH nessa conta. Não exponhas essas portas como ingressos públicos. Parar o túnel deve deixar o endereço indisponível, sem redirecionar para outra instância.

## Verificação

Em laboratório, com o backend e o frontend compilados, corre o teste seguinte. Usa Chrome, Vite e um Circuit descartável. O proxy de teste só escuta em loopback. Não precisa de DNS público nem mexe na live. Em Windows, aponta BITBUDDIES_FIXTURE_OPENSSL para o executável OpenSSL se não estiver no PATH.

    node scripts/check-owner-web-gateway.mjs CAMINHO_DO_BACKEND CAMINHO_DO_FRONTEND

O ensaio local confirma no Chrome a ativação no painel local, a recusa da mesma ação em acesso remoto, a separação de contas, as previews em HTTPS sem porta no URL, a republicação estática, o HMR do Vite e a revogação por sessão ou em todos os browsers. A variante com um Codex autenticado confirma também a resposta, a transcrição no terminal e os bytes descarregados. O teste opcional recebe em BITBUDDIES_FIXTURE_REAL_CODEX_AUTH o caminho para o ficheiro de autenticação de um perfil de ensaio. Usa-o apenas localmente. A cópia temporária usada pelo perfil do teste é removida no fim.

Num browser limpo fora da rede, abre o URL do escritório, entra como dono, pede a um Codex real para ler e entregar um ficheiro do projeto de ensaio e confirma a transcrição no terminal e os bytes descarregados. Abre as duas previews no painel e num separador. Republica a estática com um recurso relativo e confirma que a dinâmica aplica uma alteração por WSS sem recarregar. Testa uma conta Circuit diferente, uma visita da rua e um link copiado para outro perfil. Termina sessão com ambas as previews abertas e confirma que nenhum pedido novo passa e que o WSS aberto fecha. O terminal do piloto é a transcrição do Codex, não um PTY interativo.
