# BitBuddies Circuit · Catálogo de Crescimento (11 → 100)

Simulação autónoma e interativa do crescimento do **BitBuddies Circuit** desde o estado inicial (**Núcleo + 2 blocos = 11 moradas**) até ao limite de **100 moradas** (**27 blocos** na grelha `9 × 3`, compostos por 12 troços de 3 lotes e 15 troços de 4 lotes).

A [página](index.html) funciona apenas com os ficheiros desta pasta e um servidor HTTP estático, sem backend nem contas.

## O que demonstra
- **Arranque compacto:** 4 moradas no núcleo + 2 blocos iniciais (`a` e `b`) = 11 moradas.
- **25 passos de expansão:** cada novo bloco abre automaticamente na primeira atribuição do seu primeiro lote, com revelação do piso, jardim e fachadas nas quatro direções (`east`, `west`, `south` e `north`).
- **Controlos:** simulação contínua de entradas (`1× / 2× / 4× / 8×`), `+1 utilizador`, `+1 bloco`, `Ir para 100`, `Reiniciar`, câmara `Seguir bloco` / `Cidade toda`, minimapa clicável e alternância Dia / Noite.

## Abrir localmente

```powershell
python -m http.server 5990 --bind 127.0.0.1 --directory identity/circuit/catalogo-crescimento
```

Depois abre `http://127.0.0.1:5990/`.
