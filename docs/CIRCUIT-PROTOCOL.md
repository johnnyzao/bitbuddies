# BitBuddies Circuit · Protocolo HTTP v1

Este documento define a interface entre o backend local BitBuddies e a autoridade Circuit. O navegador usa apenas as rotas locais `/api/circuit/*`. O backend guarda as credenciais na área privada, associa-as à origem que as emitiu e nunca as envia ao navegador. A autoridade não recebe snapshots privados do escritório, código, conversas, terminais, IDs de sessão nem caminhos locais.

O alojamento através de convite web é uma superfície separada, descrita em [Alojar servidor](CIRCUIT-ALOJAR-SERVIDOR.md). O relay não executa o motor da rua. O anfitrião prepara uma credencial aleatória e entrega ao browser só o identificador de emparelhamento derivado dela. O dono autentica-se no portal e confirma a abertura antes de o relay aceitar a ligação desse anfitrião. O convite público só fica disponível depois da primeira ligação autenticada do anfitrião.

O anfitrião usa pedidos de saída para `POST /api/circuit/relay/poll` e `POST /api/circuit/relay/close`. O relay encaminha apenas frames de movimento e o perfil mínimo `{id,name,appearance?}`. A resposta do anfitrião é reduzida novamente aos campos de presença da rua, sem visitas, comandos de escritório ou dados de conta. A ligação do anfitrião é independente do cookie do browser e perde validade se a máquina deixar de responder.

## Descoberta e compatibilidade

`GET /health` é público e não precisa de credencial. A autoridade v1 responde `200` com `Content-Type: application/json` e os seguintes campos obrigatórios:

```json
{"ok":true,"protocol":1,"maxOffices":100,"initialOffices":11}
```

O backend e o alojador aceitam até 1 024 bytes de metadados. O backend valida HTTP, tipo de conteúdo, versão e ambas as capacidades antes de guardar uma ligação configurada pela interface, ou antes do primeiro uso de uma ligação carregada do disco ou do ambiente. A confirmação fica em memória por configuração do backend, nunca em disco, e uma tentativa falhada pode ser repetida. A interface recusa frames com versão ou catálogo incompatível antes de atualizar a cena. Um servidor que ainda só devolva `{"ok":true}` tem de ser atualizado primeiro.

Podem acrescentar-se metadados a `/health` sem mudar o protocolo. Alterar o significado dos campos, os valores obrigatórios do catálogo, ou os esquemas e enumerações fechados dos frames exige uma nova versão do contrato. O caminho `/v1/circuit/` não muda durante a vida deste contrato. O `v` dos frames é a mesma versão anunciada em `/health`, independente da versão do executável e dos ficheiros em disco.

## Transporte e erros

- Fora do loopback IPv4, o modo de contas requer HTTPS com validação do nome e do certificado. Em LAN, o convite inclui o certificado público para confiança específica do Circuit. O backend não segue redirecionamentos da autoridade.
- As rotas v1 usam `POST`, `Content-Type: application/json`, objetos JSON em UTF-8 e, quando autenticadas, `Authorization: Bearer <token>`. O token tem 43 caracteres base64url, sem padding. Pedidos às rotas `POST` com `Origin` ou `Sec-Fetch-Site` são recusados. As respostas JSON usam `Cache-Control: no-store`.
- O limite do corpo do pedido é 1 024 bytes, exceto em `office` (96 KiB), `account/save-appearance` (16 KiB) e `account/google-finish` (4 KiB). O backend lê no máximo 256 KiB por resposta JSON da autoridade, inclusive, exceto na descoberta. Aplica o limite mesmo sem `Content-Length`. Este limite garante espaço para o frame, não estabelece um objetivo de desempenho sob carga.
- Erros da autoridade têm a forma `{"error":"<code>"}`. Entre rotas válidas são comuns `403 backend_only`, `401 invalid_credential` nas operações autenticadas, `415 json_required` e `413 frame_too_large`. Um caminho ou método desconhecido devolve `404 unknown_route`. Uma falha interna devolve `500 circuit_unavailable`. O backend local tem códigos próprios e distingue `circuit_incompatible_protocol` de `circuit_unavailable`.

## Rua e moradas

`POST /v1/circuit/frame` exige sessão. Aceita `{v:1}` e três campos opcionais independentes. Campos não previstos são recusados com `400 invalid_frame`.

| Campo | Forma e significado |
| --- | --- |
| `position` | `{x,y,dir,moving}`. `x` e `y` são números finitos em píxeis da grelha, `dir` é `up`, `down`, `left` ou `right` e `moving` é booleano. A autoridade aceita a posição apenas se o percurso e a distância forem válidos. |
| `command` | `{"type":"enter","officeId":"…"}` para visitar, ou só `type` com `leave`, `enter_own` ou `return_own`. `officeId` é um ID de escritório que respeita `[a-z][a-z0-9-]{0,23}`. A entrada própria usa sempre a morada da sessão. Para entrar, é preciso poder chegar à porta e estar a até 24 píxeis dela. |
| `interior` | A mesma forma de posição, com coordenadas entre −2 000 e 10 000. Só tem efeito no interior. A posição é partilhada com membros no mesmo escritório, não na rua. |

Resposta `200` com `v:1`, `self:{id,addressId,position,appearance?}`, `corrected`, `peers:[{id,position,appearance?}]` e `offices:[{id,addressId,visitsOpen,name?}]`. Campos opcionais, quando aplicáveis:

- `visit:{officeId,addressId,interior?}` para uma visita, `ownOffice:true` para a entrada própria e `interiorPeers:[{id,position,name?,owner?,appearance?}]` para as outras presenças no mesmo interior.
- `notice` pode ser `visit_unavailable`, `visit_too_far` ou `own_office_too_far`. Uma ação de porta recusada continua a devolver um frame autoritativo com `200`. Ao fechar uma visita em curso, o frame seguinte retira `visit`, devolve `visit_unavailable` e confirma a posição de rua.
- A morada é atribuída quando necessária e persistida. `offices` contém as atribuições, não só as sessões presentes, até 100 entradas. `peers` e `interiorPeers` não incluem o próprio nem repetem um membro entre listas, até 99 entradas no total. A presença de rua/visita e as posições interiores expiram após 2,5 s sem atualização correspondente. Estacionar na porta do próprio escritório conserva o ponto de regresso em memória até a sessão sair, rodar ou a autoridade reiniciar.
- O mapa inicial contém 11 lotes. O catálogo partilhado define a geometria, a ordem de atribuição e o bloco que cada morada desbloqueia. A primeira atribuição num bloco torna-o disponível para todos. Não há atribuição adicional se o catálogo estiver cheio (`409 no_address_available`).

## Publicação e consentimento de visitas

| Rota autenticada | Pedido | Resposta e efeitos |
| --- | --- | --- |
| `/v1/circuit/office/sharing` | `{enabled:boolean}` | `200 {state:"office_sharing",enabled}`. Só afeta o próprio escritório. A predefinição é fechado. Desativar retira imediatamente a projeção partilhada do disco e da memória, e termina visitas ativas. `400 invalid_office_sharing` ou `409 no_address_available`. |
| `/v1/circuit/office` | `{rooms,agents}` | `200 {ok:true}`. Recusa campos fora da projeção (`400 invalid_office`) ou publicação com visitas fechadas (`403 office_private`). |

`rooms` contém até 64 objetos `{name,slot?,seed?}`. `agents` contém até 128 objetos `{room,name,status,kind?,provider?,look?,seed?,appearanceSeed?,parts?,activityKind?}`. `room` é o índice de uma sala existente. Os nomes têm entre 1 e 80 caracteres Unicode e não contêm caracteres de controlo. `slot` e os seeds são inteiros sem sinal de 32 bits. `status` é `working`, `waiting`, `idle`, `shell` ou `done`. Os campos visuais e de atividade respeitam as listas fechadas de `parseOffice` em [service.mjs](../circuit/service.mjs). Esta projeção não concede acesso ao escritório anfitrião.

Na visita, `interior` tem `rooms` e, quando existe publicação em direto, `agents`. A autoridade conserva apenas a última lista de salas em disco. Os agentes só vivem em memória durante 8 s sem nova publicação do anfitrião, independentemente da presença de rua. Enquanto as visitas estiverem abertas, a última lista de salas continua disponível sem o anfitrião online.

## Contas

Todas as ações abaixo usam `POST /v1/circuit/account/<ação>`. Os campos indicados são o corpo completo do pedido. A primeira autenticação de uma conta nova escolhe nome, não cria uma identidade por instalação. Uma nova autenticação da mesma conta roda o token, revoga o anterior e retira a presença antiga. O ID, o perfil e a morada conservam-se. O email não faz parte dos frames nem do perfil público.

| Ação | Corpo | Sessão e sucesso `200` |
| --- | --- | --- |
| `request-code` | `{email}` | Sem token. `code_sent` com `challenge`. Código de seis dígitos, válido por 10 minutos e até cinco tentativas erradas. |
| `verify-code` | `{challenge,code}` | Sem token. `choose_name` com `ticket` para a conta nova, ou `signed_in` com perfil e novo token. |
| `choose-name` | `{ticket,name}` | Sem token. `signed_in` com perfil e token. Nomes de 3 a 20 caracteres ASCII alfanuméricos, `_` ou `-`, começando em alfanumérico e únicos sem distinguir maiúsculas de minúsculas. |
| `session` | `{}` | Com token. `signed_in` com perfil, sem novo token. |
| `logout` | `{}` | Com token. `signed_out`. Revoga o token e retira a presença em direto, sem libertar a morada. |
| `save-appearance` | `{appearance?,wardrobe?}` com pelo menos um campo | Com token. `signed_in` com o perfil atualizado. Os esquemas fechados de aparência e vestuário são validados em [accounts.mjs](../circuit/accounts.mjs). |
| `google-available` | `{redirect}` | Sem token. `google_available` com `enabled`. |
| `google-start` | `{redirect,flowProof}` | Sem token. `google_started` com `url`. |
| `google-finish` | `{redirect,state,code,flowSecret}` | Sem token. `choose_name` com `ticket` ou `signed_in` com perfil e novo token. O provedor é opcional e exige callback configurado. |

`state` identifica o resultado. O perfil é `{id,name,appearance?,wardrobe?}`. Respostas `signed_in` incluem `officeShared` na API HTTP. Um token de sessão é válido por até 30 dias. Erros previstos incluem `400 invalid_email`, `400 invalid_code`, `400 invalid_name`, `400 invalid_appearance`, `401 invalid_code`, `401 enrollment_expired`, `409 name_taken`, `409 circuit_full`, `429 code_rate_limited` e `503 mail_unavailable`. Google usa `404 google_unavailable`, `400` ou `401 invalid_google_flow`, `403 google_email_not_authoritative` e `409 google_account_conflict` conforme a etapa. A conta existente não é ligada automaticamente a um endereço que o Google não possa atestar.

Para a entrada de dono, o escritório usa `office-request-code`, `office-verify-code`, `office-google-available`, `office-google-start` e `office-google-finish`. São extensões v1 com os mesmos corpos das ações sem o prefixo e exigem o token da conta que já está ligada naquele escritório. O desafio e o fluxo Google ficam ligados a essa sessão. Uma confirmação bem-sucedida devolve apenas `{"state":"office_verified"}`. Não cria contas, não emite outro token de rua e não altera as visitas. O escritório emite um cookie próprio para o navegador remoto e invalida-o se a sessão Circuit do anfitrião mudar ou for revogada. Uma autoridade v1 anterior sem estas ações mantém a rua operacional, mas tem de ser atualizada para permitir o login remoto.

## Verificação do contrato

Executar `node --test circuit/protocol.test.mjs circuit/service.test.mjs circuit/accounts.test.mjs circuit/google.test.mjs` e `cargo test --locked -p bitbuddies-backend circuit::`. A cobertura inclui limites em bytes, respostas por streaming, negociação incompleta ou incompatível, a lotação do catálogo, um frame de visita real acima de 128 KiB, consentimento e revogação. O modo `--legacy-credentials` só existe em loopback para o ensaio sem login e não faz parte do protocolo oficial. A prova de instalações físicas segue o [guião de dois computadores](../circuit/README.md#prova-com-dois-computadores).
