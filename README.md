# Aurum Terminal

Painel de consulta em português para XAUUSD, agenda econômica dos EUA e política monetária. Next.js App Router, TypeScript estrito e rotas no próprio projeto. Sem conta, chaves, banco de dados, ordens ou acesso a corretora.

## Desenvolvimento

Use Node.js 22 ou 24 LTS e npm. A aplicação precisa de internet para carregar as fontes e o gráfico.

```sh
git clone https://github.com/bininpython/terminal.git
cd terminal
npm ci
npm run dev
```

Abra http://localhost:3000. Para produção local, use `npm run build` e depois `npm start`. Não há variáveis de ambiente obrigatórias.

- `npm run lint` e `npm run typecheck` verificam ESLint e TypeScript.
- `npm test` executa casos isolados com amostras de RSS e ICS. Respostas 503 simuladas fazem parte do teste de falha.
- `npm run test:ui` abre o Chrome instalado em modo headless com Playwright. Mantenha o servidor ativo em localhost:3000 ou defina BASE_URL para outro endereço local. O teste usa dados reais e requer BEA e Fed disponíveis, incluindo registros PCE. Também simula o bloqueio do script do gráfico. Capturas ficam em test-results, fora do Git.

## Operação

No computador, os painéis ficam lado a lado. Em telas de até 940 px, selecione uma guia. O comando ativa o painel correspondente. Use / para focar o prompt quando o foco estiver na página, Enter para executar, Tab para completar uma entrada parcial, ↑ e ↓ para o histórico e Esc para fechar a saída e as sugestões. Atalhos dentro do iframe pertencem à TradingView.

| Comando | Resultado |
| --- | --- |
| ouro ou xauusd | Seleciona o gráfico |
| agenda hoje | Dia civil de Brasília |
| agenda semana | Segunda a domingo da semana atual em Brasília |
| feed fed | Volta ao comunicado mais recente |
| evento cpi ou evento pce | Filtra a agenda completa e abre a fonte do próximo registro correspondente ou do último passado. Se o navegador bloquear a aba, clique na linha |
| ajuda | Mostra os comandos disponíveis |
| limpar | Limpa apenas a saída do prompt |

Todos mostra os eventos desde o início do dia, com os futuros primeiro. A indicação de próxima divulgação considera apenas as fontes disponíveis. O tema de alto contraste, o filtro e até 50 comandos reconhecidos ficam no localStorage. O prompt aceita somente a lista de lib/commands.ts.

## Fontes e atualização

- [Fed, política monetária](https://www.federalreserve.gov/feeds/press_monetary.xml). A data de publicação vem de pubDate. O feed é ordenado por data e deduplicado pelo link oficial.
- [BLS, calendário](https://www.bls.gov/schedule/news_release/bls.ics). O BLS pode recusar consultas automatizadas com HTTP 403. Nesse caso, confira a [agenda oficial](https://www.bls.gov/schedule/news_release/) diretamente. O terminal não contorna bloqueios.
- [BEA, assinatura](https://www.bea.gov/news/schedule/icalendar). A página HTML referencia o [arquivo ICS](https://www.bea.gov/news/schedule/ics/online-calendar-subscription.ics). Personal Income and Outlays é a divulgação usada para localizar PCE. As siglas são identificadas pelo título. Eventos sem URL individual apontam para a agenda da agência.
- [TradingView Advanced Chart](https://www.tradingview.com/widget-docs/widgets/charts/advanced-chart/). Símbolo inicial OANDA:XAUUSD em 15 minutos. Observe os avisos de atraso ou dados indicativos dentro do widget. A aplicação não consegue medir a latência nem inspecionar falhas internas do iframe. O link externo permanece disponível.

A rota GET /api/macro consulta em paralelo apenas os três endereços fixos, com limite de 3 MB, timeout de 8,5 s por fonte e sem seguir redirecionamentos. Não recebe URLs do cliente. O leitor de agenda trata eventos individuais com DTSTART incluindo hora, UTC ou TZID, e presume America/New_York para datas flutuantes sem fuso do calendário. Não expande recorrências. A interface converte para America/Sao_Paulo. Uma previsão vencida não confirma publicação. Não há consenso nem valores anteriores estimados.

O navegador consulta a rota ao abrir e a cada minuto. A resposta permite cache compartilhado por 60 s. Cada fonte válida é reaproveitada por cinco minutos e mantida por até 24 horas no Runtime Cache da Vercel, sujeito a descarte e região. Fora da Vercel, o SDK usa memória local temporária. Se uma consulta falhar, a última resposta válida disponível no cache ou na aba aparece como desatualizada com o horário da última consulta bem-sucedida. Sem cópia anterior, a fonte fica indisponível. As consultas dependem de visitas, sem tarefas agendadas ou garantia de atualização imediata.

## Publicação e personalização

Na Vercel, entre em Add New → Project, importe bininpython/terminal, selecione main e mantenha o diretório raiz e o preset Next.js. O arquivo `vercel.json` define o framework `nextjs`. Deixe o campo Output Directory com o override desligado. A pasta `public` é reservada aos arquivos estáticos e a rota `/api/macro` precisa do servidor Next.js. Use Node.js 24, sem chaves adicionais. Escolha Deploy e confira /api/macro e a página inicial na região implantada. O acesso das agências pode variar por rede.

Altere brand em lib/config.ts para trocar o nome na tela e nos metadados. Para mudar o provedor, ajuste chart no mesmo arquivo e substitua components/Chart.tsx, incluindo atribuição, configurações, avisos e link externo. Revise também o texto do comando em app/page.tsx e o teste de falha do widget.

## Fase 2

Só habilite a reação de 5 e 15 minutos com um fornecedor licenciado de candles M1 e horário confirmado da divulgação. Adicione um adaptador no servidor em lib, com credenciais apenas nas variáveis privadas da hospedagem. Normalize símbolo, fuso, instante de abertura e fechamento e série de preços para UTC. Defina a referência como o fechamento imediatamente anterior à divulgação e compare com os fechamentos em +5 e +15 minutos apenas quando os instantes coincidirem com os limites dos candles e a série estiver completa. Sem alinhamento, omita o cálculo. O resultado é descritivo. O widget não fornece essa série à aplicação. Considere banco de dados apenas para arquivo, sincronização ou histórico de resultados.

## Horário de Brasília e filtros

A rota /api/hora responde com o instante UTC do servidor sem cache. O navegador compensa metade do tempo de ida e volta e avança com performance.now(). Há nova sincronização a cada minuto e ao retornar à aba. Um asterisco indica falha recente. Após três minutos sem referência válida, o terminal suspende as classificações temporais da agenda. Não há substituição pelo relógio civil do PC. Notícias e eventos usam America/Sao_Paulo (BRT), independentemente do fuso do navegador.

Os títulos são resumos em português por padrões de lib/pt.ts. Passe o mouse para conferir o original ou abra o link da agência. Uma categoria genérica identifica títulos desconhecidos. A tradução não altera o conteúdo do iframe nem das páginas externas. Os comandos notícias e noticias também abrem o Fed. Em Filtros e busca, combine palavras nos dois idiomas, sem acentos, datas inclusivas, agência, situação e indicador ou tema do Fed. Datas explícitas permitem consultar registros passados disponíveis. O teste de navegador simula uma data local inválida e exige também a disponibilidade do NBP.

## Frequências diárias de ouro

A rota /api/ouro combina as últimas 180 observações de [ouro](https://api.nbp.pl/api/cenyzlota/last/180/?format=json) e [câmbio USD da tabela A](https://api.nbp.pl/api/exchangerates/rates/a/usd/last/180/?format=json) do [banco central polonês](https://api.nbp.pl/). Para cada data comum, divide PLN por grama pelo câmbio médio PLN por dólar. As datas são as da série oficial. Os horários de apuração podem diferir. A série aproximada em dólares é independente da OANDA. A rota usa cache compartilhado de cinco minutos, reaproveita dados por uma hora e tenta recuperar a última amostra válida por até 48 horas em falhas. A aba consulta a cada 30 minutos.

Cada variação compara dois registros comuns consecutivos, inclusive quando há feriado entre eles. A janela seleciona as últimas 30, 60 ou 120 variações. Após alta e Após queda restringem a amostra às variações precedidas pela condição indicada. Cada percentual é a contagem da direção dividida pelo tamanho da amostra filtrada, com arredondamento de uma casa. Menos de dez observações ocultam os percentuais. O resultado descreve o histórico diário, sem estimar a próxima vela, o efeito de uma notícia ou uma probabilidade futura calibrada.

## Simulação de XAU/USD por uma hora

Clique em **Simular 1h** ou use `simular`, `previsão` ou `previsao`. Informe um alvo em dólares por onça troy. O campo inicial vazio usa a referência da [Gold API](https://gold-api.com/faqs), independente do iframe OANDA. Um preço digitado permite testar hipóteses. O resultado congela os parâmetros no instante do clique. Refaça o cálculo para mudar o início da hora. Os valores digitados e os resultados são processados no navegador.

- **Tocar** contabiliza o cruzamento da barreira a qualquer momento da hora. **Terminar** exige que o preço final alcance ou ultrapasse o alvo na direção escolhida. Os percentis 10, 50 e 90 descrevem preços finais simulados.
- A rota /api/cotacao consulta somente https://api.gold-api.com/price/XAU, com timeout de 6,5 s, cache de 30 s e consulta do navegador a cada minuto. Não há chave. O teste de interface usa a fonte externa. Cotações indisponíveis, atrasadas mais de dois minutos, adiantadas mais de cinco segundos ou em possível fechamento são sinalizadas. A regra conservadora exclui fins de semana e horizontes que cruzam 17h–18h em Nova York. Não há calendário completo de feriados.
- O Runtime Cache acumula amostras enquanto há acessos, por região, sem garantia de retenção. O estimador usa até oito horas de retornos logarítmicos consecutivos, com pelo menos 36 intervalos entre 295 e 390 segundos. Cada retorno é multiplicado pela raiz de 3600 dividido pela duração em segundos. Sem essa sequência, usa o desvio padrão de 60 a 120 retornos diários do NBP dividido pela raiz de 23, hipótese de variância uniforme em uma sessão. Sem base válida, não há resultado.
- A análise usa os registros completos das fontes atualizadas, independentemente dos filtros de tela. Verifica eventos previstos do BLS e BEA entre uma hora antes e uma hora depois e comunicados publicados pelo Fed na hora anterior. Agrupa por agência e indicador, incluindo o Fed como um grupo. Associa cada dia de Brasília com evento comparável ao retorno do registro NBP daquela data até o seguinte, sem repetir o intervalo. É uma aproximação diária, sujeita a diferenças de horário e seleção. Não mede reação intradiária, surpresa econômica, sentimento ou causalidade.
- Com pelo menos 12 intervalos comparáveis, multiplica a variância horária por (n × variância comparável / variância diária geral + 30) / (n + 30). O peso 30 é uma escolha de regularização sem calibração histórica. Nos demais casos não altera o risco. Uma agenda vencida não confirma divulgação.
- O modelo de movimento browniano geométrico usa retorno esperado simples zero. Para cada um de 50 mil sorteios com semente fixa, o retorno logarítmico final é σZ − σ²/2, com Z normal padrão. Para uma barreira logarítmica de distância b e retorno orientado x menor que b, sorteia o toque com probabilidade exp(−2b(b−x)/σ²) pela ponte browniana. Se x ≥ b, o toque é certo no modelo. Não desenha candles. Os testes verificam propriedades matemáticas e de integração, sem comprovar desempenho preditivo no mercado.
- GitHub armazena o código e a Vercel executa as APIs. Não há banco, tarefas contínuas nem captura de ticks sem visitantes. Para validar previsões fora da amostra seria necessário guardar entradas, versões, horários, previsões e preços observados durante e ao fim de cada janela, com fonte intradiária licenciada, coleta contínua e armazenamento durável. Comparar calibração e Brier score com uma referência simples antes de interpretar frequências simuladas como previsões de mercado.
