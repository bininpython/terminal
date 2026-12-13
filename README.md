# Aurum Terminal

Painel de consulta em português para XAUUSD e BTCUSD, agenda econômica dos EUA e política monetária. Next.js App Router, TypeScript estrito e rotas no próprio projeto. Sem login no terminal, ordens ou acesso a corretora. O histórico de produção fica no Supabase.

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

## Projeções de XAU/USD e BTC/USD

- **Manual** ou comando `simular`. Digite o alvo e o prazo em minutos, horas, dias ou semanas (inteiro entre 1 minuto e 365 dias). O preço inicial vem automaticamente da [Gold API](https://gold-api.com/faqs) ou da [Coinbase](https://api.exchange.coinbase.com/products/BTC-USD/ticker). Tocar inclui cruzar o alvo e voltar. Terminar exige encerrar no nível ou além dele na direção escolhida.
- **Auto · 30 min**, `auto`, `previsão` ou `previsao`. Um clique consulta a referência e simula meia hora. O servidor ignora valores manuais nesse modo. Exibe mediana, probabilidades de alta e queda e frequência na faixa de ±0,1% da mediana com limites arredondados para fora ao centavo. Um preço exato isolado tem probabilidade zero sob uma distribuição contínua.
- O POST /api/projecao calcula no servidor. A referência independente do gráfico pode ser reaproveitada por 30 segundos. O relógio é do servidor. Cotações adiantadas mais de 5 s, atrasadas mais de 2 min ou sujeitas à pausa de negociação recebem aviso. Sem referência o automático é suspenso. Só é hipótese com cotação defasada ou sem nenhuma hora de mercado no prazo; prazos que atravessam fechamentos contam apenas as horas de sessão.

### Modelo quantitativo v6

O cálculo roda no servidor, sem Monte Carlo, em menos de 1 ms. O log-retorno até o prazo é X = m + s·T, em que T segue uma t de Student com variância unitária. Código em `lib/quant`.

1. **Volatilidade recente.** Velas de 1 minuto do Supabase (26 h) são agregadas em blocos de 5 minutos. Para o BTC, com máxima e mínima reais, usa-se o estimador de Garman-Klass, cerca de 7 vezes mais eficiente que o fechamento. O ouro só tem amostras por minuto, então usa o retorno ao quadrado. A média é exponencial com meia-vida de 1 hora e correção de viés. Velas com mais de 15 minutos de atraso são descartadas.
2. **Âncora de longo prazo.** Combina 60% da volatilidade implícita (GVZ para o ouro, DVOL da Deribit para o BTC, com desconto de 20% pelo prêmio de risco de variância) e 40% da realizada diária. A realizada diária vem do NBP para o ouro, normalizada pelas horas de sessão entre fixings, e das velas diárias da Coinbase para o BTC.
3. **Estrutura a termo.** A variância média no prazo parte do nível recente e converge para a âncora, com meia-vida de 12 h, como num GARCH(1,1). Prazos curtos refletem o momento atual e prazos longos refletem a implícita.
4. **Ajustes intradiários.** Até 24 h, um perfil de variância por hora de Nova York, medido em 30 dias, escala o horizonte e é encolhido para 1 quando há poucos dias de dados. Até 2 h, a razão de variâncias de Lo-MacKinlay corrige a reversão de microestrutura.
5. **Eventos e Fed.** Decisões do FOMC (calendário oficial de 2027 em `lib/quant/events.ts`) e divulgações de CPI, emprego, PCE, PPI e PIB dentro do prazo somam uma variância de salto. Os valores iniciais são conservadores e são atualizados pelo excesso de r² nos dias de evento, com peso de 6 eventos para a priori.
6. **Caudas grossas.** A curtose dos retornos padronizados de 5 minutos, encolhida para 3, decai com a raiz do número de passos do prazo e define ν entre 4,5 e a normal.
7. **Juros.** A tendência é o custo de carregamento: SOFR, depois EFFR, depois T-bill de 3 meses, sem momentum. O preço a termo S·e^(rT) aparece no detalhamento. O backtest não mostrou valor no momentum de curto prazo.
8. **Toque.** P(toque) = P(terminar além do alvo) + ∫ f(x)·exp(−2b(b−x)/s²) dx (ponte browniana), integrada por Simpson sobre a densidade t.

O resultado inclui 19 quantis (5% a 95%). Na apuração, o Supabase registra em qual faixa o preço final caiu (PIT). O painel Acertos mostra o histograma por decil e a cobertura da faixa 10–90%, que deve ficar perto de 80% se o modelo estiver calibrado.

**Painel Juros e volatilidade** (comandos `juros` e `fatores`): banda dos Fed funds, EFFR e SOFR (NY Fed), Treasuries de 3M, 2 e 10 anos, juro real e inflação implícita de 10 anos (Tesouro dos EUA), VIX e GVZ (Cboe), DVOL (Deribit), com o percentil em 1 ano e o próximo FOMC. A coleta é horária, pelo `pg_cron` (`aurum.factors`).

**Limites.** Nada aqui prevê direção: a mediana é o preço a termo. O modelo estima o tamanho provável dos movimentos. Os pesos (60/40, meia-vida, prioris dos eventos e desconto de 20%) são escolhas documentadas e devem ser revistos com a calibração acumulada. Não há calendário de feriados.

**Backtest.** `npm run backtest -- velas.csv [DVOL] [minutos]` compara o v5 com o v6 em velas de 1 minuto exportadas de `terminal_btc` (instruções no cabeçalho de `scripts/backtest.ts`). Em 4 dias sintéticos com troca de regime e caudas t(5), o v6 teve cobertura de 79% na faixa 10–90% contra 83% do v5, e Brier de 0,214 contra 0,234 na faixa de ±0,1%. Nas primeiras 7 horas reais de BTC (12/12/2026), os dois superestimaram a volatilidade, porque o mercado acalmou. A amostra equivale a cerca de 6 janelas independentes, então ainda não permite conclusões.

### Take e stop no Manual

O campo **Stop (opcional)** transforma o alvo em uma operação: compra quando o take está acima do preço e o stop abaixo, venda no caso inverso. O terminal resolve a barreira dupla (equação de Kolmogorov por Crank-Nicolson, `lib/quant/barrier.ts`) e mostra a chance de take antes do stop, de stop antes do take, de nenhum até o prazo e de sair no lucro. Também mostra a relação ganho : perda, o take mínimo para empatar e a expectativa em US$ e em R. Sem vantagem direcional, a expectativa fica perto de zero qualquer que seja a posição: take perto e stop longe dão alta chance de take e perda proporcionalmente maior. Na apuração, o primeiro nível tocado decide. Um empate no mesmo minuto conta como stop.

### Modo Sniper (experimental)

Botão **Sniper** ou comando `sniper`. Escolha o tempo gráfico (1m, 5m, 15m, 1h ou 4h) ou **Melhor**, que avalia todos. O custo de ida e volta fica em Ajustes, com padrão de 0,04% no BTC e 0,01% no ouro. **A operação não tem prazo: termina só no take ou no stop.** A probabilidade usa a fórmula fechada da barreira dupla sem prazo, P = (1 − e^{2θb}) / (e^{−2θa} − e^{2θb}) com θ = μ/σ², ou b/(a+b) sem tendência. O tempo médio até a saída vem de E[X_τ] = μ·E[τ]. A volatilidade usa a escala de 15 velas, e 30 dias é só um limite técnico no banco.

1. **Sinal** (`lib/quant/sniper.ts`): momentum de 12 velas e desvio da EMA de 20, ponderados pelo regime da razão de variâncias (tendência quando VR > 1, reversão quando VR < 1).
2. **Força aprendida**: a correlação (IC) entre o sinal e o retorno das 15 velas seguintes no histórico recente, encolhida para zero com peso de 50 janelas independentes. Sem evidência, IC ≈ 0.
3. **Busca**: compra e venda × 64 combinações de take e stop (0,25σ a 2σ) pela barreira dupla. Exige chance de take de pelo menos 45% e relação ganho : perda entre 1 : 2 e 3 : 1, e escolhe a maior expectativa líquida de custos por R.
4. **Filtros**: FOMC, CPI ou emprego dentro do prazo, mercado fechado ou expectativa ≤ 0 resultam em **Sem entrada**.

Toda operação recebe uma nota: A (expectativa positiva), B (positiva, com evento no prazo de escala) ou C (sinal fraco). O resultado aparece num gráfico próprio (Lightweight Charts, Apache-2.0) com entrada, take e stop. O gráfico também ocupa o painel principal até a saída, com velas novas a cada 30 s e a vela atual a cada 5 s. A janela do Sniper é separada do resto do terminal, com as abas Operação, Abertas, Histórico e Placar. Toda operação vai para o **Checklist Sniper** deste navegador e para o placar público em R, líquido de custos, com no máximo uma por navegador, ativo e minuto. O BTC usa velas da Coinbase. O ouro usa as amostras de 1 minuto do Supabase, apenas até 15m. O sinal não tem vantagem comprovada: o placar em R é a medida real.

### Supabase Terminal

O código fica no GitHub e a aplicação na Vercel. As migrações em supabase/migrations configuram as tabelas com RLS, sem acesso direto pelo navegador. A função terminal-history verifica a assinatura OIDC, emissor, público e identidade de produção dos projetos autorizados antes de acessar o banco com credencial interna do Supabase. O verificador padrão de JWT do gateway precisa ficar desativado para esse emissor externo. Os arquivos Deno são independentes do build Next.js.


- terminal_quotes guarda XAU/USD só durante a sessão (domingo 18h a sexta 17h de Nova York, sem a pausa das 17h). terminal_btc guarda velas encerradas de BTC/USD. A coleta roda a cada minuto pelo pg_cron. terminal_factors guarda juros e volatilidades implícitas, e `terminal_market` entrega velas, fatores e perfil intradiário ao motor. terminal_inputs mantém os dados de cada cálculo, e terminal_runs guarda as projeções, o preço observado e o resultado.
- O botão Histórico e os comandos histórico e historico abrem os registros individuais filtrados por ativo e modo, paginados de 12 em 12. Um cookie aleatório HttpOnly identifica este navegador por até um ano. O banco só recebe seu hash. Limpar cookies ou trocar de domínio inicia outra lista. Os registros antigos sem identificador não ficam visíveis individualmente.
- Na aba Acertos, o placar Auto de 30 min é público e o checklist manual é privado. O Auto é único por ativo e minuto (`terminal_save`). Janelas que se sobrepõem em minutos diferentes contam separadamente. A taxa por ativo é a fração das projeções verificadas que terminaram dentro de ±0,1% da mediana, com limites arredondados para fora ao centavo. Usa-se a última amostra nos 90 s anteriores ao vencimento. As 10 últimas decisões aparecem ao lado do gráfico e na guia Acertos no celular.
- **Excel** no checklist baixa todos os alvos manuais deste navegador em abas de ouro e BTC. Em Histórico, a exportação respeita o modo escolhido e inclui ambos os ativos, mesmo quando a tela mostra apenas um. Os horários são de Brasília. Tempos de toque desconhecidos ficam em branco.
- **Salvar no checklist** confirma o cálculo manual no histórico deste navegador. O prazo começa no cálculo. O rascunho privado expira no vencimento. A apuração continua com a aba fechada. O painel mostra os 12 alvos manuais mais recentes. O histórico completo tem paginação por ativo. O horário do primeiro toque observado é aproximado e usa o fim da vela para BTC. O limite é inclusivo. A apuração aguarda 90 segundos para receber os dados e até dez minutos se houver lacunas.
- No manual, a contagem é pessoal e indica se houve toque observado. São usadas amostras do ouro, fechamentos de BTC e máximas e mínimas de velas BTC inteiramente contidas no intervalo. A ausência de toque observado não prova que o preço não passou pelo alvo entre amostras. Uma tentativa sem toque só vira erro com amostras em pelo menos 80% dos minutos de mercado do prazo (o ouro desconta pausas e fins de semana).
- A apuração roda a cada minuto. Um toque manual pode ser confirmado antes do vencimento. O fechamento automático e as falhas manuais aguardam pelo menos 90 s após o vencimento. Se faltarem amostras, tenta novamente por até 10 minutos antes de classificar como sem dados. Hipóteses, pendências e casos sem dados não entram nos denominadores. Frequência de acertos não é garantia de desempenho nem validação de calibração. O terminal não executa ordens.
- Comandos adicionais: btc, btcusd e bitcoin escolhem Bitcoin, ouro e xauusd voltam ao ouro, acertos exibe o placar. A integração de histórico depende da Vercel em produção. O teste de interface com CHECK_HISTORY=1 verifica a persistência e requer as APIs públicas e o Supabase.

### Toque e fechamento

A partir da versão 4 do cálculo, o Auto usa a mediana arredondada para centavos como alvo. Para cada preço final, soma a probabilidade de cruzar a barreira segundo uma ponte browniana em log-preços. A média estima a chance de tocar ou ultrapassar o alvo em algum instante da janela. Um alvo próximo da cotação pode ter chance alta de toque mesmo quando a chance de terminar na faixa de ±0,1% é baixa. O placar automático continua usando o fechamento na faixa. O histórico anterior mantém a identificação da faixa sem atribuir um percentual de toque a um alvo diferente.
