# Crista · Logotipo e movimento

O utilizador escolheu a **Crista integrada em azul-petróleo**, com olhos creme e rebordos azul-escuros, após comparar os contornos e as cores a 16 e 32 px. A subida assimétrica termina em degraus integrados na têmpora. O SVG conserva a grelha de 32 × 32 e a assinatura em Pixelify Sans. Jersey 15 é a fonte secundária. [Paleta Farol atlântico](../../paleta/README.md)

## Ficheiros para o portal

- [Crista animada](../../assets/brand/crista/crista-animada.svg) para a marca no ecrã e [Crista fixa](../../assets/brand/crista/crista-fixa.svg) para os formatos estáticos. O pestanejo dura 240 ms e repete-se de seis em seis segundos.
- Usar `#simbolo` no URL quando for preciso mostrar apenas a cara. A assinatura escolhe a cor do lettering pela preferência de tema do sistema. Para um tema fixo do portal, o fragmento `#dia` força lettering escuro e `#noite` força lettering claro.
- A assinatura animada pestaneja por defeito. A [prévia](../../assets/brand/concept/crista-motion/index.html) permite pausar e repetir o ciclo.
- A prévia compara as duas assinaturas e mostra a versão animada numa barra com símbolo de 32 px. Inclui reprodução, pausa, reinício, velocidade e controlo de tempo.

A animação funciona em imagens SVG. Este exemplo corresponde à barra escura.

```html
<img src="crista-animada.svg#noite" width="104" height="32" alt="BitBuddies" />
```

| Tempo | Olhos |
| --- | --- |
| 0–340 ms | Abertos |
| 340–390 ms | Meio fechados |
| 390–500 ms | Fechados |
| 500–580 ms | Meio fechados |
| 580–6000 ms | Abertos |

Os três fotogramas vêm da prévia «A cor da Crista» aprovada. As exportações PNG partem do SVG fixo e mantêm os tamanhos do navegador, da aplicação e da sinalética. A imagem de partilha, a capa do README e o selo esmaltado dos Tostões usam a pose em repouso.

## Tipografia

A interface do BitBuddies usa Pixelify Sans nos rótulos, mantendo o símbolo da Crista independente da tipografia.

- **Pixelify Sans** é a fonte principal para títulos e assinatura. Os SVGs convertem «bitbuddies» em contornos no peso 500 para dispensar o carregamento da fonte. [Pixelify Sans](https://fonts.google.com/specimen/Pixelify+Sans)
- **Jersey 15** é a fonte secundária para subtítulos e rótulos da marca. [Jersey 15](https://fonts.google.com/specimen/Jersey+15)

A prévia desativa ligaduras comuns nos títulos em Pixelify Sans para preservar a leitura de palavras como «Tipografia».

As fontes aprovadas foram obtidas no repositório Google Fonts e estão guardadas com os respetivos avisos OFL. A prévia usa as mesmas declarações de fonte disponíveis para o portal. [Fontes e licenças](../../assets/brand/fonts/) · [CSS de tipografia](../../assets/brand/fonts/typography.css)

A comparação inclui também Tiny5 e Bytesized. O protótipo com lettering Jersey 15 está conservado junto da prévia. [Fixa do estudo](../../assets/brand/concept/crista-motion/crista-fixa.svg) · [Animada do estudo](../../assets/brand/concept/crista-motion/crista-animada.svg)
