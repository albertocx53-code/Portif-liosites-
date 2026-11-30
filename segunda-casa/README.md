# Segunda Casa Skate Shop

| Campo | Informação |
| --- | --- |
| Endereço | Rua 24 de Outubro, 275 · Centro · Caxias-MA |
| Instagram | [@segundacasaskate](https://www.instagram.com/segundacasaskate/) |
| WhatsApp | ainda não informado |
| Site | `index.html` (arquivo único, fotos embutidas) |
| Situação | Site pronto; faltam WhatsApp e preços |

## Pendências

- [ ] Número do WhatsApp da loja
- [ ] Preço de cada uma das 6 peças
- [ ] Grade real de tamanhos por peça (hoje P a GG em tudo e "Único" no boné)
- [ ] Ok da @milalalima para usar a foto da collab
- [ ] Horário de funcionamento

## O que o site faz

- **Arara única com filtros e busca**: Tudo, Kits, Camisetas, Bonés e Favoritos, e busca que ignora acento ("bone" acha "boné"). Se a busca não achar nada, oferece perguntar no direct se a loja tem.
- **Pedir agora**: na peça aberta, escolhe o tamanho e manda o pedido daquela peça direto para a loja, sem passar pela sacola.
- **Sacola**: para juntar várias peças e mandar tudo numa mensagem só.
- **Favoritos**: coração nas peças, salvo no próprio aparelho.
- **Comprar o look**: etiquetas nas fotos do banner abrem a peça da foto.
- **Peça aberta**: zoom na foto, "Qual meu tamanho?" (manda altura e caimento para a loja indicar), compartilhar e "Veja também".
- **Link direto**: `index.html#peca/kit-anjos` já abre a peça.
- **Compra segura**: o site não recebe pagamento nem pede cartão, senha ou dados pessoais. Ele só monta a mensagem; pagamento e retirada são combinados com a loja.
- Atalho `/` leva para a busca no computador.

## Como o site é feito

O `index.html` é gerado a partir da pasta `src/`. Não edite o `index.html` à mão: edite `src/template.html` e gere de novo.

## Arquivos

- `src/template.html`: estrutura, estilos (design system no topo do `<style>`) e scripts.
- `src/build.py`: converte as fotos de `src/img/` para WebP, embute tudo e gera o `index.html` desta pasta.
- `src/img/`: fotos originais (tiradas do Instagram da loja), logo e o traço vermelho.
- `src/tests/qa.js`: 40 testes de ponta a ponta (Playwright + Chrome).

## O que a loja costuma mudar

Tudo fica no começo do `<script>` em `src/template.html`:

- **WhatsApp**: em `CONFIG.whatsapp`, coloque só dígitos, com 55 e DDD (ex.: `5599900000000`).
  Com o número preenchido, todos os botões, o botão flutuante e o envio do pedido passam a usar o WhatsApp.
- **Preços**: em `PRODUCTS`, troque `pr: null` pelo valor (ex.: `pr: 99.9`).
  O site mostra "R$ 99,90" e soma o total da sacola quando todas as peças têm preço.
- **Nova peça**: copie um item de `PRODUCTS`, escolha o `group` (`kits`, `camisetas` ou `bones`, que são os filtros), coloque a foto em `src/img/` e adicione o nome em `PHOTOS` no `src/build.py`.
- **Endereço do site**: quando tiver domínio, coloque em `CONFIG.siteUrl` para o botão "Compartilhar" mandar o link certo da peça.

## Gerar e testar (dentro da pasta `segunda-casa/`)

```bash
python3 src/build.py                  # gera index.html
python3 -m http.server 8765           # serve a pasta do site
node src/tests/qa.js http://localhost:8765/index.html
```

Requisitos: Python 3 com Pillow; Node com Playwright e o Google Chrome.
