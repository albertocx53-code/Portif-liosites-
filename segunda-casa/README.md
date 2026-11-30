# Segunda Casa Skate Shop · site

Site da Segunda Casa Skate Shop (Rua 24 de Outubro, 275, Centro, Caxias-MA).

O site publicado é um HTML único (`index.html`, na raiz) com as fotos embutidas.
Ele é gerado a partir da pasta `src/`. Não edite o `index.html` à mão: edite `src/template.html` e gere de novo.

## Arquivos

- `src/template.html`: estrutura, estilos (design system no topo do `<style>`) e scripts.
- `src/build.py`: converte as fotos de `src/img/` para WebP, embute tudo e gera o `index.html` da raiz.
- `src/img/`: fotos originais (tiradas do Instagram da loja), logo e o traço vermelho.
- `src/tests/qa.js`: 30 testes de ponta a ponta (Playwright + Chrome).

## O que a loja costuma mudar

Tudo fica no começo do `<script>` em `src/template.html`:

- **WhatsApp**: em `CONFIG.whatsapp`, coloque só dígitos, com 55 e DDD (ex.: `5599900000000`).
  Com o número preenchido, todos os botões, o botão flutuante e o envio do pedido passam a usar o WhatsApp.
- **Preços**: em `PRODUCTS`, troque `pr: null` pelo valor (ex.: `pr: 99.9`).
  O site mostra "R$ 99,90" e soma o total da sacola quando todas as peças têm preço.
- **Nova peça**: copie um item de `PRODUCTS`, coloque a foto em `src/img/` e adicione o nome em `PHOTOS` no `src/build.py`.

## Gerar e testar

```bash
python3 src/build.py                  # gera index.html
python3 -m http.server 8765           # serve a pasta do site
node src/tests/qa.js http://localhost:8765/index.html
```

Requisitos: Python 3 com Pillow; Node com Playwright e o Google Chrome.
