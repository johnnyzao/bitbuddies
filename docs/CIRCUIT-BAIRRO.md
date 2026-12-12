# Bairro Circuit no browser

O bairro é uma rua comum, até 100 moradas, com login Google no portal. As instalações podem ligar um publicador para acender a fachada quando há agentes a trabalhar. O mapa e as moradas continuam disponíveis enquanto o serviço do bairro estiver ligado, mesmo que o escritório de um jogador esteja desligado. Para entrar numa visita, aproxima-te da porta de outro prédio e usa E ou toca na porta.

O publicador envia apenas um sinal de atividade. Se o dono escolher **Permitir visitas**, envia também o número de salas e a lista de estados por sala. Os nomes são gerados no bairro. Não são enviados nomes de projetos, caminhos, nomes de agentes, contas de agentes, modelos, histórico, código ou trabalho. A vista é só de leitura. As visitas fecham quando o dono revoga o consentimento ou deixa de haver sinal durante oito segundos. O conteúdo da visita não é guardado em disco. O bairro guarda moradas, contas e as permissões e hashes das chaves dos publicadores. O endereço do bairro não encaminha para a porta `5847`, para o acesso privado de dono nem para as previews.

## Ligação a um escritório

1. No portal do bairro, entra com Google. Em **O meu prédio**, gera a chave do publicador. Uma chave só pode publicar o estado do respetivo prédio. Substituí-la ou desligar o escritório revoga a anterior.
2. No PC do escritório, guarda os valores abaixo num ficheiro de ambiente privado dentro de `.runtime`, fora do Git. O endereço local deve ser de loopback. Para ensaios, usa uma instância com dados próprios em vez da live.

   ```dotenv
   BITBUDDIES_WORLD_ORIGIN=https://<endereço-do-bairro>
   BITBUDDIES_WORLD_OFFICE=http://127.0.0.1:22547
   BITBUDDIES_WORLD_TOKEN=<chave-do-publicador>
   ```

3. Na raiz do projeto, arranca o publicador com `node --env-file .runtime/circuit-world-publisher.env circuit/world-publisher.mjs`. O primeiro `Circuit World publisher linked.` confirma publicação. No portal, **Atualizar estado** confirma a ligação. Para partilhar visitas, usa o botão no portal. Sair da conta no browser não para o publicador. Para parar definitivamente, usa **Desligar escritório** e retira a chave do ficheiro local.

## Publicação com Cloudflare sem domínio próprio

O Worker só aceita a sua origem HTTPS e só encaminha rotas Circuit para um serviço no Workers VPC. O serviço VPC liga-se ao contentor `circuit-web` na porta HTTP `5920` pela rede Docker do piloto. O túnel só faz ligações de saída. O anfitrião do Circuit tem de ficar ligado. Este piloto usa `workers.dev` e Workers VPC, que está em beta. Com domínio próprio, um túnel nomeado pode servir o Circuit diretamente.

1. Escolhe o endereço `https://<worker>.<subdomínio>.workers.dev` da conta Cloudflare. Cria um cliente OAuth web próprio para o piloto e regista o callback exato `https://<worker>.<subdomínio>.workers.dev/circuit/google/`. Não reaproveites a configuração ou o estado do Circuit live.
2. Cria um túnel Cloudflare dedicado. Guarda o token num ficheiro privado. Prepara um ficheiro dotenv privado com `BITBUDDIES_CIRCUIT_HUB_ORIGIN`, `BITBUDDIES_CIRCUIT_GOOGLE_CLIENT_ID`, `BITBUDDIES_CIRCUIT_GOOGLE_CLIENT_SECRET`, `BITBUDDIES_CIRCUIT_TUNNEL_TOKEN_FILE` com caminho absoluto, e `BITBUDDIES_CIRCUIT_WORLD=1`. Arranca o projeto Compose isolado.

   ```powershell
   docker compose -p bb-circuit-bairro --env-file .runtime/circuit-world-pilot/pilot.env -f hosting/compose.circuit-web.yml -f hosting/compose.circuit-tunnel.yml up -d --build --wait
   ```

3. Na Cloudflare, cria um VPC Service HTTP para o túnel, `circuit-web`, porta `5920`, com resolução através do túnel. A partir de `hosting/circuit-world`, instala as dependências com `npm ci --workspaces=false`. Define `BITBUDDIES_WORLD_PUBLIC_ORIGIN` com a origem escolhida e `BITBUDDIES_WORLD_VPC_SERVICE_ID` com o ID do serviço. Com credenciais Cloudflare que possam editar Workers e ligar esse serviço, corre `npm run deploy`. As URLs de pré-visualização do Worker ficam desativadas.

## Aceitação

Confirma `/health` no URL público e a recusa de `/api/snapshot`, `/api/remote/login` e `/api/previews`. No browser, usa duas contas admitidas pelo cliente OAuth. Liga um publicador com dados de ensaio na primeira, verifica a fachada na segunda e visita junto à porta. Fecha as visitas e verifica o regresso à rua sem dados residuais. Confirma que parar o publicador também fecha uma visita em curso. Nunca uses o túnel para expor uma API da instância privada.

Para a regressão local, corre `node --test hosting/circuit-world-gateway.test.mjs circuit/web-host.test.mjs circuit/service.test.mjs circuit/accounts.test.mjs circuit/google.test.mjs circuit/protocol.test.mjs`. Define `BITBUDDIES_FIXTURE_CHROME=1` para incluir os fluxos de browser com contas de ensaio.
