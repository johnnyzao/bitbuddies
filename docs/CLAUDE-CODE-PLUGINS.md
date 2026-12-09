# Distribuição dos plugins BitBuddies para Claude Code

O marketplace `bitbuddies` está em [`.claude-plugin/marketplace.json`](../.claude-plugin/marketplace.json).
Os plugins carregados pelo Claude Code continuam separados.

| ID | O que faz | Versão candidata |
|---|---|---|
| `bitbuddies@bitbuddies` | Comando `/bitbuddies`, avisos e acompanhamento de quota quando o fornecedor a disponibiliza | `1.0.1` |
| `bitbuddies-permissions@bitbuddies` | Encaminha pedidos para decisão no escritório e ensina os agentes a mostrar lá as páginas web, através do executável Rust do BitBuddies | `1.0.7` |
| `bitbuddies-messages@bitbuddies` | Entrega mensagens à sessão do Claude Code e permite escolher e executar as suas skills no Centro de Chats | `1.0.4` |

## Instalar ou migrar

É necessário ter o Claude Code e o executável BitBuddies instalados. A versão de Claude Code validada para o
piloto foi a 2.1.322. Use um caminho estável para o executável quando instalar o plugin de permissões.

Substitua `URL_GIT` pelo URL HTTPS do repositório que aloja o catálogo, terminado em `.git`. Pode fixar o
canal com `#REF`. Substitua `PERFIL` pelo caminho da pasta do perfil do Claude Code que quer usar.
Para um perfil novo, crie primeiro uma pasta vazia.
Um catálogo Git privado requer acesso ao repositório através das credenciais Git da máquina.

```text
bitbuddies-backend mod install --account PERFIL --marketplace URL_GIT
bitbuddies-backend mod status --account PERFIL
```

Uma instalação nova por Git instala apenas o acompanhamento. Para adicionar permissões, mensagens ou ambos,
use as opções correspondentes. O instalador configura automaticamente `BITBUDDIES_INTEGRATION_BIN` quando
prepara o plugin de permissões.

```text
bitbuddies-backend mod install --account PERFIL --with-permissions --with-messages
```

O primeiro comando também migra quem já tem o catálogo `bitbuddies` registado como pasta local.
Mantém os IDs e os estados de ativação existentes. Um plugin instalado mas desligado continua desligado,
incluindo quando é atualizado. Para o ligar de novo, use `claude plugin enable ID --scope user` no perfil
correspondente. `--no-permissions` e `--no-messages` saltam o respetivo plugin nessa execução e não o
desinstalam. A instalação por pasta continua disponível com `npm run mod:install`.

Para instalar apenas o plugin de mensagens a partir deste checkout, sem Rust nem Cargo, execute na raiz do
BitBuddies. O primeiro comando só é necessário se o marketplace ainda não estiver registado.

```text
claude plugin marketplace add .
claude plugin install bitbuddies-messages@bitbuddies --scope user
```

O âmbito `user` aplica-se aos projetos que usam o mesmo perfil. Se `claude plugin list --json` mostrar também
uma versão antiga no âmbito `local` ou `project`, atualize-a na pasta desse projeto com
`claude plugin update bitbuddies-messages@bitbuddies --scope local` (ou `--scope project`).

## Atualizar

Por agora, o canal usa atualização manual. Um perfil que já aponta para o Git pode atualizar sem o checkout
do projeto e sem voltar a fornecer o URL.

```text
bitbuddies-backend mod install --account PERFIL
```

Abra uma sessão nova ou execute `/reload-plugins` para carregar as versões atualizadas. No `CLAUDE_CONFIG_DIR`
do perfil, `claude plugin list --json` confirma as versões instaladas e `claude plugin marketplace list --json`
mostra a fonte do catálogo.

Nas sessões em segundo plano (`claude --bg`) que já estavam abertas, se o compositor ainda estiver indisponível,
execute `claude respawn ID` depois do turno atual. `claude agents --json` mostra os IDs. O reinício conserva a
conversa. Se a sessão estiver a pedir uma resposta no terminal, use `claude attach ID` para responder antes de a reiniciar.

Suba a versão no `plugin.json` de cada pacote que mudou antes de atualizar o ref servido pelo catálogo.
A versão do catálogo não substitui a versão de cada plugin. Guarde um ref Git para cada entrega publicada
e mantenha o nome `bitbuddies` no manifesto do catálogo, mesmo que a localização mude.

## Repetir o piloto

O teste cria um repositório Git temporário com a versão anterior e a versão candidata, valida o catálogo e
instala, atualiza e migra os plugins em dois perfis descartáveis. Também testa a recuperação quando a origem
Git não está disponível. O URL de teste é redirecionado para o repositório temporário apenas dentro do ensaio.

```sh
cargo build --locked
npm run test:claude-marketplace
# Com Python 3 e terminal Unix, acrescentar o ensaio com sessão interativa e gateway local
npm run test:claude-marketplace -- --runtime
```

O ensaio interativo usa os plugins vindos do Git sem `--plugin-dir`. Verifica o comando `/bitbuddies`,
uma aprovação, uma recusa e uma mensagem confirmada que chega a um único turno. Não usa uma conta Anthropic
nem mede quota real. O catálogo desta fase é um piloto Git local e não faz parte do marketplace da Anthropic.

O ensaio de distribuição passou em Windows e Linux. O ensaio interativo com o gateway local passou em
Linux. A instância live foi atualizada e respondeu com o novo instalador e a ponte do host ativa.

As duas versões validadas ficaram no ramo local `claude-plugins` (`dd0a1c2` → `0f33b34`).
O ramo contém apenas o catálogo, os três pacotes e as respetivas licenças. Ainda não foi enviado para
o GitHub. Se for publicado no repositório do BitBuddies, o URL do canal será
`https://github.com/johnnyzao/bitbuddies.git#claude-plugins`.
