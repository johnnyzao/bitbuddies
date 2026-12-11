# Ligar um Dot a uma instalação do BitBuddies

Este guia distingue o percurso implementado no repositório da distribuição pública. O conector público, o endereço permanente e o fornecedor OAuth ainda têm de ser configurados e submetidos. O conector manual existente continua independente.

## Percurso para a pessoa que instala

1. Abrir **Mais ferramentas → O meu Dot**, dar-lhe um nome e escolher **Obter código de ligação**.
2. No ChatGPT, instalar e ativar o plugin BitBuddies para o próprio Dot. Autorizar a ligação pedida pelo plugin, depois dar ao Dot o código exibido pelo escritório. O botão de cópia prepara a instrução completa.
3. Comparar a referência que o Dot devolve com a que aparece no escritório. Confirmar só se coincidir. A confirmação associa a conta a essa instalação e partilha os nomes dos projetos disponíveis na Central de Projetos. Não autoriza pastas arbitrárias nem altera as permissões do Codex.
4. Em **O meu Dot**, manter o visual neutro, escolher o Salazar, abrir **Personalizar no Camarim**, ou usar **Usar o visual do meu Dot**. Colar ou escolher um PNG só com o avatar, ajustar o recorte, rever a personagem na grelha do escritório e guardar. O Camarim do Dot não altera o avatar do jogador. Se houver uma captura, a roupa pode mudar sem substituir o rosto importado. O mesmo visual aparece na receção e no Circuito de bits. Para refletir uma alteração no ChatGPT, voltar a importar.

O BitBuddies não lê a personalização do Dot no ChatGPT. O PNG original só é descodificado no navegador. Apenas a grelha RGBA de 16 × 16 é guardada no escritório associado ao perfil. O serviço de ligação nunca recebe o PNG. O perfil é escolhido pela credencial da conta e não pelo nome escrito para o Dot. Desligar o Dot revoga a ligação e a fila remota. Não termina sessões do Codex que já arrancaram.

## Operação do serviço

O `hosting/dot-relay.mjs` disponibiliza `/mcp`, descoberta OAuth, e as rotas do escritório. O escritório faz pedidos de saída; não é necessário abrir uma porta no PC. A imagem pode ser construída com `docker build -f hosting/Dockerfile.dot-relay .`. Executar **uma réplica** com um volume persistente privado em `/data` e um proxy HTTPS à frente do porto interno 8549. Não colocar a base SQLite no servidor de ficheiros estáticos.

- `BITBUDDIES_DOT_RESOURCE` é o endereço HTTPS público e canónico terminado em `/mcp`.
- `BITBUDDIES_DOT_OAUTH_ISSUER` e `BITBUDDIES_DOT_OAUTH_JWKS` são URLs HTTPS do fornecedor de identidade configurado pelo operador. O fornecedor deve emitir access tokens JWT do tipo `at+jwt` com RS256 ou ES256, audiência igual ao recurso MCP, emissor esperado e scope `bitbuddies:dot`. A autorização do plugin usa Authorization Code com PKCE S256. Não usar os tokens, a sessão ou a fotografia de perfil da pessoa no ChatGPT como substituto da autorização.
- `BITBUDDIES_DOT_DATABASE` aponta para a base privada. Por defeito na imagem é `/data/relay.sqlite`. Manter fora de acessos ao website e rever regras de retenção e backups antes de uso público. As tarefas e respostas no relay expiram depois de 24 horas. Não registar corpos de pedidos, códigos, resultados ou `Authorization` nos logs do proxy.
- `BITBUDDIES_DOT_RELAY_URL` é a origem HTTPS no BitBuddies local, sem `/mcp`. A variável passa pela instalação Docker. Sem origem configurada, não se abre uma ligação guiada. Para uma distribuição sem configuração pelo utilizador, a versão distribuída deve trazer essa origem como configuração do pacote.
- Para distribuir sem configurar cada instalação, compilar o escritório com `BITBUDDIES_PUBLIC_DOT_RELAY_URL` e, quando existir, o link oficial `BITBUDDIES_PUBLIC_DOT_PLUGIN_URL`. As variáveis locais mantêm-se como substituições explícitas.
- Quando o portal da OpenAI pedir o desafio do domínio, configurar `BITBUDDIES_DOT_OPENAI_CHALLENGE` no relay. O valor fica disponível em texto simples no caminho pedido pelo portal. Não colocar segredos OAuth nessa configuração.

O operador gera o diretório de submissão com `node hosting/build-dot-plugin.mjs`. Além do recurso, são necessários `BITBUDDIES_DOT_OAUTH_AUTHORIZE`, `BITBUDDIES_DOT_OAUTH_TOKEN`, `BITBUDDIES_DOT_WEBSITE`, `BITBUDDIES_DOT_SUPPORT`, `BITBUDDIES_DOT_PRIVACY`, `BITBUDDIES_DOT_TERMS` e `BITBUDDIES_DOT_PUBLISHER`. O modo OAuth por defeito é `cimd`; `dcr` requer `BITBUDDIES_DOT_OAUTH_REGISTER` e `provided` requer `BITBUDDIES_DOT_OAUTH_CLIENT_ID`. O ZIP não leva segredos. A OpenAI pede identidade de programador validada, demonstração e casos de revisão antes da publicação. [Autenticação](https://developers.openai.com/plugins/build/auth) · [Submissão](https://developers.openai.com/plugins/deploy/submission)

## Verificação

- `node --test hosting/dot-pairing-store.test.mjs hosting/dot-relay.test.mjs` cobre expiração, uso único, confirmação, tokens com audiência ou scope errados, isolamento de duas contas, catálogo, deduplicação, resultados e revogação.
- `node scripts/check-dot-pairing.mjs DEBUG_BINARY CLIENT_DIR CHROME_EXECUTABLE` arranca dois escritórios descartáveis, um relay local e uma ponte Codex de teste. Num dos escritórios faz o emparelhamento e a importação PNG pela interface. A rede externa não é necessária.
- Para aceitar a distribuição, repetir com duas contas reais elegíveis e duas instalações limpas usando o endereço publicado. Provar que o Dot de cada conta mostra o seu visual, abre uma sessão nova no projeto correto e devolve o resultado, sem terminal e sem acesso cruzado. O reconhecimento da configuração do plugin dentro de Dots só fica confirmado nesse ensaio real.

## Preparar a revisão pública

Usar uma conta de demonstração e um escritório de teste com projetos fictícios. Não entregar a conta pessoal do mantenedor nem ligar os seus projetos à revisão. Os casos abaixo são cenários a executar e filmar no endereço público, não resultados de revisão já obtidos.

| Caso | Entrada ou ação | Resultado esperado |
| --- | --- | --- |
| Positivo | Dar o código da instalação de teste ao Dot | `pair_office` apresenta a mesma referência que o escritório. O vínculo só fica ativo depois da confirmação local. |
| Positivo | Pedir os projetos do escritório ligado | `list_projects` mostra apenas os nomes que o escritório disponibiliza. |
| Positivo | Pedir uma leitura num projeto de exemplo | `delegate_to_codex` regista um pedido e abre uma nova sessão no projeto escolhido. |
| Positivo | Pedir o andamento do pedido anterior | `get_delegation` mostra o estado e devolve a resposta só para o pedido do perfil ligado. |
| Positivo | Repetir a entrega da mesma operação | `delegate_to_codex` devolve o mesmo pedido. Não aparece outro agente. |
| Negativo | Dar um código já consumido ou expirado | `pair_office` não cria uma associação. |
| Negativo | Indicar uma pasta não partilhada pelo escritório | `delegate_to_codex` não coloca o pedido na fila. |
| Negativo | Apresentar um identificador de uma segunda conta | `get_delegation` não devolve estado, projeto nem conteúdo desse pedido. |
