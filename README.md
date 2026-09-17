# Renovador Roxo

Extensão Chrome (MV3) que repete, em sequência, o fluxo manual de renovação gratuita de anúncios de classificados expirados: abrir o anúncio, escolher a opção gratuita, confirmar, voltar para a lista e seguir para o próximo.

Projeto pessoal, sem vínculo com a plataforma onde roda.

## Instalar

1. `chrome://extensions` → ligar **Modo do desenvolvedor**
2. **Carregar sem compactação** → escolher a pasta do projeto
3. Se já estava carregada, clicar no ícone de recarregar no card

## Usar

1. Abrir a lista de anúncios expirados da sua conta
2. Primeira rodada: deixar **dry-run** marcado e limite 1. O painel mostra qual opção clicaria e para, sem clicar.
3. Conferido o alvo, desmarcar dry-run e subir o limite

Deixe a aba em primeiro plano enquanto roda. O Chrome estrangula timers de aba em segundo plano para uma execução por minuto depois de alguns minutos escondida, o que não quebra a fila mas a deixa lentíssima.

### Controles

O painel é arrastável pelo cabeçalho e redimensionável pelas bordas. Posição, tamanho, tema e estado ficam salvos no navegador.

| Onde | O quê |
| --- | --- |
| Ícone na barra do Chrome | chave mestra: ligada mostra o painel, desligada some com tudo e interrompe a fila em andamento |
| `×` no cabeçalho do painel | minimiza para uma bolinha no canto, que fica verde enquanto a fila roda |
| Sol e lua no cabeçalho | alterna tema claro e escuro |

## O fluxo automatizado

A máquina de estados é decidida pela URL, não por adivinhação de DOM:

| Página | Ação |
| --- | --- |
| `conta.olx.com.br/anuncios/expirados` | clica em `Renovar` no primeiro card |
| `adquirir.olx.com.br/destaques?action=renewal` | marca a opção gratuita e clica em `Renovar agora` |
| `adquirir.olx.com.br/?type=free-renewal-success` | conta +1 e volta para os expirados |

Ao terminar a fila, abre a lista de anúncios publicados.

Como o anúncio renovado sai da aba de expirados, a fila anda sozinha: basta sempre atacar o primeiro card, sem rolar a página nem paginar.

## Freios

O fluxo passa por uma tela que vende planos pagos, então errar o alvo custa dinheiro. As travas, em ordem:

- A opção gratuita é identificada pelo `aria-label="FREE_RENEW"`, com **igualdade exata**. Os planos pagos contêm essa mesma string no identificador (`BUNDLE_SILVER_FREE_RENEW` e companhia), então uma busca por "contém" selecionaria um plano pago.
- Trava independente da primeira: se o texto do card escolhido tiver qualquer preço pago, aborta.
- Qualquer menção a forma de pagamento ou cartão na página interrompe na hora.
- O modo dry-run percorre o fluxo inteiro e apenas registra qual card seria clicado.
- Para sozinho se a fila acabar, se não achar botão, ou se cair numa tela inesperada.

Além disso, pausa com variação aleatória entre cliques e pausa longa a cada 10 renovações.

## Arquivos

| Arquivo | Papel |
| --- | --- |
| `manifest.json` | MV3, permissão `storage` e os dois domínios do fluxo |
| `content.js` | máquina de estados, seleção da opção gratuita e painel |
| `panel.css` | estilo do painel, com temas claro e escuro por variáveis CSS |
| `popup.html` e `popup.js` | popup do ícone na barra, com a chave mestra e o estado da fila |
| `icons/` | losango roxo nos quatro tamanhos que o Chrome pede |

O estado fica em `chrome.storage.local` porque o fluxo atravessa dois domínios, e `sessionStorage` é isolado por origem: a fila perderia a memória no meio de cada anúncio.

## Privacidade

Não coleta nem envia nada. Só grava preferências e progresso da fila no `chrome.storage.local`, no seu próprio navegador. Não faz requisição a nenhum serviço externo, e nenhuma chamada a IA: é JavaScript rodando na página.

## Limitações

Depende do frontend da plataforma. Quando mudarem os identificadores, a extensão para de achar os elementos e interrompe a fila em vez de fazer besteira, mas vai precisar de ajuste. Feita para uso próprio na minha conta, não para distribuição.
