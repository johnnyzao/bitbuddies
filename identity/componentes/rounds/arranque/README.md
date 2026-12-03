# BitBuddies · Estudos de arranque

Simulação autónoma. Abre `index.html` ou serve a pasta com `python -m http.server 5900 --bind 127.0.0.1 --directory .runtime/previews/arranque-bitbuddies` a partir da raiz do BitBuddies.

- **Toque 01** · Grelha nativa 32 × 32, pose de espera da marca. Ao receber o primeiro estado, usa a pose de contacto durante 120 ms e acentua «Bit» e «Buddies» em dois tempos. A saída visual dura 228 ms e não bloqueia o escritório. Desmarcar «Animar o logótipo no toque» repõe a saída de 150 ms.
- **Ligar o escritório** · Agente humano de perfil a 24 × 34, pés fixos na âncora (12, 31). A pose inicial aproxima a mão do botão, o terminal acende no contacto e a saída acaba 310 ms após o primeiro estado.
- **Entrada direta** · Mantém o enquadramento do mapa, com uma doca temporária e agente humano de frente a 24 × 34. O mapa ganha nitidez e a doca deixa de capturar eventos ao receber o primeiro estado.
- **Ecrã atual** · Reconstituição de `Splash` em `bitbuddies-frontend/src/ui/overlays.ts`, com barra indeterminada, ciclo 01–10 e saída de 500 ms. A escala e posição são adaptadas à janela de comparação.

Todos os tempos e estados são de demonstração. O aviso surge aos 8 s. Nas propostas, a partir do primeiro estado a transição visual não captura eventos. A página não modifica nem usa o backend em tempo de execução.

## Proveniência

- Marca, fotogramas, paleta e fontes de `identity/assets/brand/`. Os avisos OFL seguem junto das fontes.
- Base humana de `identity/assets/agents/human-previews/cast.png`. O ficheiro `assets/build-sprites.py` reproduz o gesto de consola em cinco fotogramas (repouso, pestanejo, preparação, extensão e contacto). A tela da estação foi desenhada para esta prévia e não usa o catálogo LPC. Estudo de direção artística revisto com Astra.
- `assets/office.webp` é uma captura da simulação local do BitBuddies em `?mock=1`, com painéis escondidos. Antes de receber o primeiro estado, a imagem serve apenas de maquete desfocada. Numa integração, o mapa pré-snapshot deve representar exclusivamente a estrutura estática local disponível, sem mostrar agentes nem dados a partir da imagem.
