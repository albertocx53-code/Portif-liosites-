# Portfólio de sites de lojas

Este repositório guarda os sites de várias lojas, todos juntos.
Cada loja tem uma pasta com o nome dela, e toda pasta segue a mesma estrutura.

## Lojas

| Loja | Pasta | Cidade | Situação |
| --- | --- | --- | --- |
| Segunda Casa Skate Shop | [`segunda-casa/`](segunda-casa/) | Caxias-MA | Site pronto; faltam WhatsApp e preços |

## Estrutura de cada loja

```
nome-da-loja/
├── README.md         ficha da loja + como editar, gerar e testar
├── index.html        site pronto (gerado pelo build, não editar à mão)
└── src/
    ├── template.html código-fonte do site
    ├── build.py      gera o index.html
    ├── img/          fotos e logo originais
    └── tests/        testes automáticos
```

## Como adicionar uma loja

1. Crie a pasta com o nome da loja: minúsculas, sem acento, palavras separadas por hífen.
   Exemplo: "Loja Exemplo Modas" vira `loja-exemplo-modas/`.
2. Monte a pasta com a estrutura acima. Dá para partir de uma cópia de `segunda-casa/`.
3. Preencha a ficha no `README.md` da loja, usando o modelo abaixo.
4. Adicione uma linha na tabela **Lojas** deste arquivo.
5. Faça o commit com o nome da pasta na frente: `nome-da-loja: o que mudou`.
   Exemplo: `segunda-casa: adiciona preços`.

## Modelo de ficha da loja

```markdown
# Nome da Loja

| Campo | Informação |
| --- | --- |
| Endereço | Rua, número · Bairro · Cidade-UF |
| Instagram | @perfil |
| WhatsApp | número com DDD ou "ainda não informado" |
| Site | `index.html` |
| Situação | o que já está pronto e o que falta |

## Pendências

- [ ] o que depende da loja
```
