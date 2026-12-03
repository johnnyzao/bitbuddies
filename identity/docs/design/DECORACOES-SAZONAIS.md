# Decorações sazonais

A coleção da oficina atlântica foi aprovada a 29 de novembro de 2026. O desenho e os ciclos originais foram criados na grelha nativa com GPT‑6.2 Astra, seguindo `pixel-character-art` e `pixel-sprite-animation`. As referências foram a paleta Farol atlântico, a planta do escritório e a escala do mobiliário e do elenco. [Paleta Farol atlântico](../../paleta/README.md) · [Escritório BitBuddies](ESCRITORIO.md)

As folhas RGBA têm oito fotogramas de 40 × 64 px por variante de luz, em passos de 220 ms. O primeiro é a pose de repouso. O renderer usa a luz do escritório para escolher a variante, incluindo quando a preferência está fixada em Dia ou Noite.

No Natal, a árvore e o presente usam as posições dos vasos na receção e a grinalda fica na parede entre as portas. No Halloween, a lanterna de abóbora e o fantasma usam as posições dos vasos na copa e o morcego fixa-se à parede acima dos equipamentos. O apoio de chão fica em (20, 60). A grinalda fixa-se em (20, 34) e o morcego em (20, 39), medidos a partir do canto superior esquerdo dos fotogramas. As posições herdadas dos vasos nas outras divisões acolhem as decorações da respetiva época.

A fonte usa Pillow para rasterizar as formas originais e as suas variações na grelha. [Fonte editável](../../../bitbuddies-frontend/src/art/seasonal-assets/draw.py) · [Manifesto e nomes das folhas](../../../bitbuddies-frontend/src/art/seasonal-assets/manifest.json)
