# Escritório pessoal alojado

Este piloto separa a identidade do escritório da credencial do motor. O gateway usa a identidade SSO para encontrar os executores da pessoa. O motor recebe a credencial da conta autenticada **nesse executor**, num perfil separado. O servidor não encaminha um pedido recusado, nem tenta outro executor quando o escolhido deixa de responder.

## Ensaios locais

Na raiz do repositório, com o cliente e o binário Rust compilados:

```sh
node --test hosting/gateway.test.mjs hosting/office-state.test.mjs circuit/company-members.test.mjs
```

O teste do gateway usa um verificador SSO sintético com sujeitos independentes, três instâncias do backend real, logins distintos no mesmo escritório, e uma preview que não passa de um login para outro. Não consome uma subscrição. Um escritório sem a sua credencial própria não arranca o Codex.

Com `BITBUDDIES_FIXTURE_RUSTC` a apontar para `rustc`, o teste também arranca dois motores sintéticos com credenciais distintas. Com `BITBUDDIES_FIXTURE_CHROME=1`, usa o Chrome e HTTPS em nomes de teste sob o mesmo domínio. Requer OpenSSL no PATH ou indicado por `BITBUDDIES_FIXTURE_OPENSSL`. Confirma a planta com dois executores do mesmo sujeito, a abertura de chat, terminal, entregas e preview na máquina certa, e a falha sem redirecionamento quando essa máquina para. O teste `hosting/docker-lab.test.mjs`, com `BITBUDDIES_FIXTURE_IMAGE` a apontar para a imagem local construída, confirma volumes distintos, recusa de chaves trocadas, paragem e recuperação dos dados.

Para ensaiar o isolamento dos contentores, constrói uma imagem a partir do código atual e configura `BITBUDDIES_PERSONAL_IMAGE`, `BITBUDDIES_ALICE_KEY` e `BITBUDDIES_BOB_KEY`. Cria duas chaves diferentes de 32 bytes aleatórios codificadas em hexadecimal. Cada ficheiro mantém-se privado e fica disponível só ao gateway e ao respetivo contentor.

```sh
docker compose -p bitbuddies-personal-lab -f hosting/compose.lab.yml up -d
docker compose -p bitbuddies-personal-lab -f hosting/compose.lab.yml stop alice
docker compose -p bitbuddies-personal-lab -f hosting/compose.lab.yml start alice
```

Cada serviço tem uma rede, um volume de estado e uma home seus. Não monta a pasta pessoal do servidor, o socket do Docker ou contas de outros utilizadores. Só publica as portas locais autenticadas. Se o motor Codex for instalado na imagem, a pessoa entra diretamente através do binário Codex no seu executor, com o `CODEX_HOME` configurado. Depois reinicia o serviço para atualizar a disponibilidade. O estado mantém-se quando o serviço para. Usa `down` sem `--volumes` para guardar os dados do piloto.

## Gateway e SSO

Corre `node hosting/gateway.mjs caminho/da-configuracao.json`. Guarda os ficheiros reais de configuração e chaves fora do Git. Exemplo para o laboratório, com os endpoints públicos da aplicação a apontar para localhost:

```json
{
  "lab": true,
  "bind": "127.0.0.1",
  "port": 4580,
  "auth": "http://127.0.0.1:4180/oauth2/auth",
  "login": "http://login.localhost:4180/oauth2/start",
  "cookie": "bitbuddies_lab",
  "executors": [
    { "owner": "subject-alice", "name": "Escritório da Alice",
      "host": "alice-office.localhost", "http": "http://127.0.0.1:4581", "keyFile": "alice.key",
      "previewBase": 5800, "previewCount": 10 },
    { "owner": "subject-bob", "name": "Escritório do Bob",
      "host": "bob-office.localhost", "http": "http://127.0.0.1:4582", "keyFile": "bob.key",
      "previewBase": 5820, "previewCount": 10 }
  ]
}
```

A configuração HTTP localhost serve os testes de protocolo. Para o fluxo SSO num browser, usa HTTPS e nomes irmãos sob um domínio de teste, incluindo o login, para o browser aceitar o cookie de domínio. Remove `lab`, usa `tls: { "cert": "...", "key": "..." }`, atualiza a origem de cada escritório e usa DNS e certificado wildcard. Cada preview usa `p<porta>--<nome-do-escritório>`, à mesma profundidade DNS. Não reenvies a cookie de SSO, as chaves do gateway ou os cabeçalhos de identidade a um servidor de preview.

O verificador é o [OAuth2 Proxy](https://oauth2-proxy.github.io/oauth2-proxy/configuration/overview/) com um único emissor OIDC, `set-xauthrequest` e `X-Auth-Request-User` a devolver o sujeito estável do emissor. Confirma o valor antes de associar um escritório. O `/oauth2/auth` é privado e só o gateway o usa. O browser abre apenas os endpoints de login, callback e logout. Usa uma cookie `__Secure-` de domínio comum, HttpOnly e SameSite=Lax. Restringe a lista de destinos de retorno ao domínio dos escritórios e ao emissor configurado. Não partilhes esse domínio com outras aplicações. A autenticação do Circuit continua independente.

## Segundo executor da mesma pessoa

Cria outro runtime pessoal, com a sua própria conta de sistema ou contentor. Usa um clone separado no diretório `BITBUDDIES_PROJECTS_DIR` do executor. Não montes nem copies a pasta de trabalho de outro computador. Acrescenta o executor ao gateway com o **mesmo sujeito SSO**, nome, origem e chave distintos. O seletor no novo chat abre o executor escolhido num separador, preservando o rascunho do atual.

A planta mostra os agentes das outras máquinas do mesmo sujeito. Clica num deles ou abre **Outros computadores** nas ferramentas. O chat, o terminal, as entregas e a pré-visualização abrem no endereço da máquina que criou a sessão. O painel mostra o perfil do motor e os tokens quando o executor os reporta. Isto não é uma confirmação de faturação. Uma máquina desligada fica indisponível sem enviar pedidos às restantes.

Guarda as alterações ao ficheiro do gateway depois de validares a configuração. O gateway volta a ler o registo automaticamente. Remover um executor fecha os pedidos e canais abertos que lhe pertencem. Configurações incompletas são ignoradas e mudanças de TLS, SSO ou endereço do gateway requerem reinício. Ao reutilizar a origem de um executor para outra máquina, gera uma chave nova antes de a registar. Os links do registo anterior deixam de abrir.

Se estiver atrás de NAT, usa o túnel de saída `node hosting/executor-ssh.mjs EXECUTOR.json`. O ficheiro tem `host`, `user`, `identityFile`, `knownHostsFile`, `localIngress`, `remoteIngress`, `previewFirst`, `previewBase` e `previewCount`. O servidor SSH deve permitir apenas os forwards reversos necessários a esse executor, em loopback, sem acesso ao resto do host. Usa uma chave exclusiva, `AllowTcpForwarding remote`, `GatewayPorts no`, sem sessão interativa e com `PermitListen` por porta. A revogação exige remover a entrada do gateway, fechar o túnel ativo e retirar a chave autorizada. [Opções do OpenSSH](https://man.openbsd.org/sshd_config.5)

### Contas dos motores

O modo pessoal só executa Codex, num perfil próprio dentro da home do executor. Claude Code oferece `claude auth status`, que distingue tipos de credencial e identifica o diretório de configuração nas versões recentes. A integração ainda tem de aplicar essa verificação a todos os caminhos de arranque e continuação, incluindo os que lançam um terminal. [Referência Claude Code](https://code.claude.com/docs/en/cli-reference)

No Antigravity, o ACP reaproveita o login local ou aceita credenciais vindas do ambiente. A recusa quando não há login não confirma qual conta seria usada quando há várias fontes. O modo pessoal mantém o motor desativado até essa origem ficar controlada e verificável. [Autenticação do Antigravity via ACP](https://antigravity.google/docs/ide/extensions/acp/#authentication)

## Cidade e mudança de máquina

Para uma cidade privada, usa um serviço Circuit próprio com `BITBUDDIES_CIRCUIT_MEMBERS` a apontar para um ficheiro JSON de emails verificados admitidos, por exemplo `["alice@example.test","bob@example.test"]`. Configura o mesmo `BITBUDDIES_COMPANY_CIRCUIT` em ambos os escritórios. Tirar um membro da lista corta o acesso da credencial dele enquanto estiver fora da lista. As visitas continuam a exigir a partilha do dono e só recebem a cena pública prevista no [protocolo do Circuit](CIRCUIT-PROTOCOL.md).

Com o escritório de origem parado, `node hosting/office-state.mjs ESTADO_ORIGEM ESTADO_NOVO [CODEX_HOME_ORIGEM]` copia estado, nomes, salas, aparência e a parte portátil do histórico para um destino novo. Se mudares a pasta de projetos, acrescenta `--project-roots RAIZ_ANTIGA RAIZ_NOVA` para atualizar as chaves dos nomes e dos nomes das salas. O destino pode ser usado como estado do próximo escritório.

Ao exportar históricos Codex, estes ficam em `codex-transcripts`. Com o destino parado, corre `node hosting/office-state.mjs import-codex ESTADO_NOVO CODEX_HOME_DESTINO` para os instalar num perfil explícito. Acrescenta o mesmo `--project-roots RAIZ_ANTIGA RAIZ_NOVA` para atualizar os diretórios de trabalho nos metadados conhecidos. Texto, comandos e outros dados históricos não são reescritos. A importação recusa sessões com o mesmo ID e não altera as credenciais do destino. Logs comprimidos podem ser importados sem remapeamento.

A transferência não copia sessões SSO, ficheiros de autenticação, segredos remotos ou configuração do Circuit. Não desloca processos abertos nem recupera o contexto dos outros motores. O conteúdo dos históricos continua privado. Conserva a origem até verificares o regresso.

## Antes de considerar aceite

- **Acesso do próprio dono.** Segundo PC em HTTPS real e via túnel, incluindo uma conversa com cada motor, paragem, permissões, ficheiros, previews com atualização e entrada no Circuit.
- **Executores.** Dois executores e duas contas reais, verificar qual motor responde, comparar os tokens da sessão com o consumo da conta e confirmar que uma máquina desligada nunca muda a conta usada. Os fluxos equivalentes para Claude Code e Antigravity alojados ainda não estão ativos.
- **Alojamento.** Ensaio com o IdP escolhido e duas contas, visita pelo Circuit, arranque e paragem, importação de um escritório real de ida e volta e dimensionamento com builds simultâneos. O laboratório não expõe o escritório atual.
