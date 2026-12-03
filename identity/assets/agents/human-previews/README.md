# Elenco humano das prévias BitBuddies

Figuras humanas originais desenhadas para a galeria autónoma. Crisóstomo conserva o cabelo escuro e a roupa azul-petróleo, Urraca o cabelo castanho e o azul dos meios-tons, e Isilda o boné e o casaco verde. Não são exportações do renderizador da aplicação e não usam sprites de outras bibliotecas.

- `cast.png` é uma folha transparente de 240 × 408 px. As células são de 24 × 34 px com âncora (12, 31). Para cada agente, há quatro linhas (sul, oeste, norte, este), filmadas com dois fotogramas de repouso seguidos por oito de caminhada.
- `crisostomo.png` é o repouso frontal na grelha nativa, usado nos exemplos de ícones e componentes.
- `atlas.js` permite apresentar a pose de repouso nos catálogos. O [Selo 01](../../../selo-01/index.html) também apresenta o ciclo de caminhada.

Para regenerar os PNGs, executar `py tools/generate-identity-preview-humans.py` na raiz do projeto com Pillow. A pose de repouso foi desenhada primeiro. O movimento alterna os apoios e aplica a oscilação ao tronco sem deslocar a âncora.
