# Figure quarantine — seed questions removed for missing images (2026-12-24)

Gabriel's direction: question images are hosted externally and
download on demand; **no image is preinstalled** in the app. Until a
hosted figure crop exists for a question, a row whose answer needs
the missing figure must not be drawn in Praticar, so it is
quarantined: removed from the embedded seed by
`tools/audit-question-seed.mjs` (the classified list lives there as
`FIGURE_QUARANTINE`).

## How to reinstate

The figure-rescue pipeline extracts crops from the official exam
papers, hosts them externally and lists the reinstated questions in
`tools/figure-rescue-manifest.json`. The audit tool reads that
manifest when it exists: rows listed there are exempt from the
figure quarantine (merged/missing-context rows stay out regardless).
At the time of this audit the manifest did not exist yet, so all
rows below are quarantined now and exported here for the rescue
pipeline: externalId, banca, year, subject, sourceUrl and a prompt
excerpt.

## Counts

- Seed before: 18,436 (official 11,367 · unofficial 7,069 · ETEC 899 · vestibulinho pool 1,968)
- Quarantined: 186 (figure-reference-missing 177 · merged-questions 6 · missing-context 3)
- Seed after: 18,250 (official 11,181 · unofficial 7,069 · ETEC 883 · vestibulinho pool 1,931)
- By banca: FUVEST 41 · ENEM 26 · OBMEP 23 · ETEC 16 · PAS UnB 13 · UnB 13 · CEFET-MG 12 · UPE 8 · UNICAMP 7 · COTUCA 5 · OBF 5 · AFA 3 · COTIL 3 · EsPCEx 3 · IME 3 · EPCAR 2 · EFOMM 1 · ENCCEJA 1 · IFES 1
- Classified and kept as answerable from the text alone
  (transcribed table/graph data, explicit "descrição da figura",
  text-complete geometry/physics, concept mentions such as "figura
  de linguagem" or a generic "tabela periódica"): 211 rows,
  listed at the end. 166 of them still match the figure detector and
  are reported by the audit as `figure-reference-transcribed-kept`;
  none remain as unhandled `figure-reference`.
- Dead plain-http image citations stripped, rows kept (answerable
  from their text): `official:etec-2014-2014/2-q48-1cs3inu`
  (escolamaxima) and `official:etec-2014-2014/2-q31-xtnvol`
  (sbcoaching).

Classification scope: the original strong figure-reference set plus
the detector holes found while strengthening it — inverted
"seguinte mapa" / "refere-se ao mapa" (CEFET-MG 2011 Q49 shape),
plurals ("analise os mapas", "observe os gráficos") and deictic data
visuals ("no mapa/gráfico/charge/infográfico"). Every flagged row
(392) was read and classified; ambiguous dimension/region mapping
was quarantined for rescue rather than guessed.

## Quarantined rows (186)

| externalId | banca | year | subject | reason | sourceUrl | prompt excerpt |
| --- | --- | --- | --- | --- | --- | --- |
| `expanded:afa-2021-q024` | AFA | 2021 | sociologia | figure-reference-missing | https://www.sigc.fab.mil.br/public/anteriores/arquivos/provas/afa2021_prova_a.pdf | Considere uma dada massa gasosa de um gás perfeito que pode ser submetida a três transformações cíclicas diferentes I, II e III, como mostram os respectivos diagramas abaixo. O gás |
| `expanded:afa-2022-q018` | AFA | 2022 | matematica | figure-reference-missing | https://www.sigc.fab.mil.br/public/anteriores/arquivos/provas/afa2022_prova_versao_a.pdf | Foram apresentados a um aluno de física, os seguintes gráficos representativos de movimentos retilíneos. Ao analisar os gráficos o aluno percebeu que podem representar um mesmo mov |
| `expanded:afa-2024-q017` | AFA | 2024 | portugues | figure-reference-missing | https://www.sigc.fab.mil.br/public/anteriores/arquivos/2023/afa2024_prova_versao_a.pdf | Abaixo, há uma versão simplificada do experimento relatado em As viagens de Gulliver, conforme o texto II do Caderno de Língua Portuguesa. Imagine um dispositivo que seja programad |
| `expanded:cefetmg-2008-q054` | CEFET-MG | 2008 | geografia | figure-reference-missing | https://copeve.cefetmg.br/processos/20081_TEC/arquivos/provas/prova-ensino-tecnico-integrado-2008-1/download | Analise os mapas dos movimentos migratórios no Brasil, no período 1940–2000. FONTE: COELHO, Marcos de Amorim, TERRA, Lygia. Geografia geral e socioeconômico. São Paulo: Moderna, 20 |
| `expanded:cefetmg-2011-q049` | CEFET-MG | 2011 | geografia | figure-reference-missing | https://copeve.cefetmg.br/processos/20111_TEC/arquivos/provas/prova-ensino-tecnico-integrado-2011-1/download | A questão (49) refere-se ao seguinte mapa das migrações internas brasileiras. Fonte: SIMIELLI, M.E. Geoatlas. São Paulo: Ática, 2009. Os principais fluxos migratórios representados |
| `expanded:cefetmg-2012-q035` | CEFET-MG | 2012 | fisica | figure-reference-missing | https://copeve.cefetmg.br/processos/2012_TEC/arquivos/provas/prova-ensino-tecnico-integrado-2012/download | Na figura, os blocos A e B, com massas iguais a 5 e 20 kg, respectivamente, são ligados por meio de um cordão inextensível. B A Desprezando-se as massas do cordão e da roldana e qu |
| `expanded:cefetmg-2013-q059` | CEFET-MG | 2013 | historia | figure-reference-missing | https://copeve.cefetmg.br/processos/2013_TEC/arquivos/provas/prova-ensino-tecnico-integrado-2013/download | Considere os seguintes gráficos. FREIRE, Américo et all. História em curso: o Brasil e suas relações com o mundo ocidental. Rio de Janeiro: Editora do Brasil; FGV, 2004. p. 303. A  |
| `expanded:cefetmg-2014-q049` | CEFET-MG | 2014 | geografia | figure-reference-missing | https://copeve.cefetmg.br/processos/2014_TEC/arquivos/provas/prova-ensino-tecnico-integrado-2014/download | Considere o cartograma abaixo. Belém N Maranhão Pará Serra dos Carajás Tocantins Palmas Fonte: FERREIRA, Graça Maria Lemos. Atlas geográfico: espaço mundial. 3ªed. São Paulo: Moder |
| `expanded:cefetmg-2016-q038` | CEFET-MG | 2016 | ciencias | figure-reference-missing | https://copeve.cefetmg.br/processos/2016_TEC/arquivos/provas/prova-ensino-tecnico-integrado-2016/download | Observe os dois gráficos de variação da temperatura ao longo do tempo, disponibilizados abaixo: 140 120 100 80 60 40 20 0 0 10 20 30 40 50 Tempo (s) 100 80 60 40 20 0 0 5 10 15 20  |
| `expanded:cefetmg-2018-q054` | CEFET-MG | 2018 | geografia | figure-reference-missing | https://copeve.cefetmg.br/processos/2018_TEC/arquivos/provas/prova-ensino-tecnico-integrado-2018/download | A questão (54) refere-se ao mapa de vetores logísticos do Brasil. Fonte: Ministério dos Transportes. Disponível em: <ww2.transportes.gov.br/01-inicial/ pnlt.html>. Acesso: 19 abr 2 |
| `expanded:cefetmg-2023-q026` | CEFET-MG | 2023 | matematica | figure-reference-missing | https://copeve.cefetmg.br/processos/2023_TEC/arquivos/provas/prova-ensino-tecnico-2023/download | Em um triângulo qualquer, ao dividir um dos lados em partes congruentes, os triângulos formados por esses segmentos e o vértice oposto terão áreas iguais. Para ilustrar essa propri |
| `expanded:cefetmg-2025-q025` | CEFET-MG | 2025 | matematica | figure-reference-missing | https://copeve.cefetmg.br/processos/2025_TEC/arquivos/provas/caderno-de-provas-ensino-tecnico-2025/download | Sara e Pedro estudam na mesma escola que fica a 140 metros do prédio onde os dois moram. Um dia, eles saíram da portaria do prédio no mesmo instante e realizaram o mesmo percurso.  |
| `expanded:cefetmg-2026-q026` | CEFET-MG | 2026 | fisica | figure-reference-missing | https://copeve.cefetmg.br/processos/2026_TEC/arquivos/provas/caderno-de-provas-ensino-tecnico-2026/download | Arthur e Bernardo partem simultaneamente dos pontos A e B, sobre a reta r, e correm com a mesma velocidade, em direção ao ponto P, onde o primeiro a chegar aguardará pelo outro. Na |
| `expanded:cefetmg-2026-q027` | CEFET-MG | 2026 | matematica | figure-reference-missing | https://copeve.cefetmg.br/processos/2026_TEC/arquivos/provas/caderno-de-provas-ensino-tecnico-2026/download | Na figura, ABCD é um quadrilátero inserido numa malha quadriculada cujo lado mede 1 cm. Os pontos A,B, C e D estão situados em vértices de quadrados da malha. A B C D A medida do p |
| `expanded:cefetmg-2026-q028` | CEFET-MG | 2026 | matematica | figure-reference-missing | https://copeve.cefetmg.br/processos/2026_TEC/arquivos/provas/caderno-de-provas-ensino-tecnico-2026/download | Na figura, ABCD e MNPQ são quadrados e os pontos M, N, P e Q são pontos médios dos lados do quadrado ABCD. Sabe-se que a circunferência de centro O está inscrita no quadrado MNPQ e |
| `expanded:cotil-2016-q042` | COTIL | 2016 | matematica | figure-reference-missing | https://www.cotil.unicamp.br/wp-content/uploads/sites/96/2025/11/prova_2016.pdf | Um estudante interessado em estudar o fenômeno de dilatação térmica dos sólidos foi ao laboratório de Física e realizou um experimento em que ele media o comprimento de uma barra d |
| `expanded:cotil-2017-q045` | COTIL | 2017 | fisica | figure-reference-missing | https://www.cotil.unicamp.br/wp-content/uploads/sites/96/2025/11/prova_2017.pdf | Quando um corpo está sujeito a uma força resultante não nula, esta irá lhe causar alteração em sua velocidade (aceleração). Da segunda lei de Newton, podemos escrever a relação FR  |
| `expanded:cotil-2025-q017` | COTIL | 2025 | matematica | figure-reference-missing | https://www.cotil.unicamp.br/wp-content/uploads/sites/96/2025/11/Prova_COTIL2025.pdf | Na figura, ABCD e DEFG são quadrados de lados 12 cm e 15 cm, respectivamente. A área do triângulo ACF, em cm², é: |
| `expanded:cotuca-2010-q021` | COTUCA | 2010 | matematica | figure-reference-missing | https://exame.cotuca.unicamp.br/arquivos/provas_anteriores/Vestibulinho%202010.pdf | Uma folha de papel retangular possui área de 672 cm². Se dobrada, conforme representação abaixo, obtêm-se duas figuras: um retângulo de área 416 cm² e um triângulo retângulo. Qual  |
| `expanded:cotuca-2014-q026` | COTUCA | 2014 | ciencias | figure-reference-missing | https://exame.cotuca.unicamp.br/arquivos/provas_anteriores/Vestibulinho%202014.pdf | Um estudante foi ao laboratório de Física analisar o aquecimento de uma determinada substância. Ele construiu os seguintes gráficos com os dados das suas observações: A partir da a |
| `expanded:cotuca-2015-q026` | COTUCA | 2015 | matematica | figure-reference-missing | https://exame.cotuca.unicamp.br/arquivos/provas_anteriores/Vestibulinho%202015.pdf | Dois automóveis, A e B, trafegam pelo mesmo trecho retilíneo de uma rodovia. Os gráficos abaixo mostram como foram os seus deslocamentos em função do tempo. A partir da análise dos |
| `expanded:cotuca-2019-q013` | COTUCA | 2019 | matematica | figure-reference-missing | https://exame.cotuca.unicamp.br/arquivos/provas_anteriores/Vestibulinho%202019.pdf | João brinca com palitos de fósforo montando figuras. Na 1ª etapa, monta um triângulo e, nas etapas seguintes, vai acrescentando triângulos conforme a sequência representada abaixo. |
| `expanded:cotuca-2024-q025` | COTUCA | 2024 | ciencias | figure-reference-missing | https://exame.cotuca.unicamp.br/arquivos/provas_anteriores/Vestibulinho%202024.pdf | Os gráficos ao lado mostram o comportamento das energias potencial gravitacional e cinética de uma bola de vôlei durante o intervalo de tempo referente a um saque. A partir da leit |
| `expanded:efomm-2027-dia2-q036` | EFOMM | 2027 | fisica | merged-questions | https://assets.marinha.mil.br/ciaga/sites/www.marinha.mil.br.ciaga/files/Processos%20Seletivos/2%C2%BA%20DIA%20-%20BRANCA_compressed.pdf | Duas partículas P, e P) idênticas possuindo carga elétrica positiva de intensidade q e massa m realizam movimento circular uniforme de raio r no plano xy no sentido anti-horário. E |
| `expanded:encceja-2020-ef-matematica-ppl-q039` | ENCCEJA | 2020 | matematica | figure-reference-missing | https://download.inep.gov.br/encceja/provas_e_gabaritos/2020_PV_reaplicacao_PPL_EF_matematica.pdf | Desconto 1,80 10% 1,50 7% 1,90 4% 2,10 12% Uma indústria fabricante de máquinas agrícolas realizou um levantamento sobre a quantidade de unidades produzidas anualmente, no período  |
| `expanded:enem-inep-2011-d1-azul-q070` | ENEM | 2011 | fisica | merged-questions | https://download.inep.gov.br/educacao_basica/enem/provas/2011/dia1_caderno1_azul.pdf | Um curioso estudante, empolgado com a aula de circuito elétrico que assistiu na escola, resolve desmontar sua lanterna. Utilizando-se da lâmpada e da pilha, retiradas do equipament |
| `expanded:enem-inep-2011-d2-azul-q153` | ENEM | 2011 | matematica | merged-questions | https://download.inep.gov.br/educacao_basica/enem/provas/2011/dia2_caderno7_azul.pdf | As frutas que antes se compravam por dúzias, Observe as dicas para calcular a quantidade certa hoje em dia, podem ser compradas por quilogramas, de alimentos e bebidas para as fest |
| `expanded:enem-inep-2012-d2-azul-q158` | ENEM | 2012 | matematica | figure-reference-missing | https://download.inep.gov.br/educacao_basica/enem/provas/2012/dia2_caderno7_azul.pdf | Alguns objetos, durante a sua fabricação, necessitam passar por um processo de resfriamento. Para que isso ocorra, uma fábrica utiliza um tanque de resfriamento, como mostrado na f |
| `expanded:enem-inep-2012-d2-azul-q162` | ENEM | 2012 | matematica | figure-reference-missing | https://download.inep.gov.br/educacao_basica/enem/provas/2012/dia2_caderno7_azul.pdf | O gráfico fornece os valores das ações da empresa XPN, no período das 10 às 17 horas, num dia em que elas oscilaram acentuadamente em curtos intervalos de tempo. Valor da Ação (em  |
| `expanded:enem-inep-2013-d2-azul-q137` | ENEM | 2013 | matematica | figure-reference-missing | https://download.inep.gov.br/educacao_basica/enem/provas/2013/dia2_caderno7_azul.pdf | As notas de um professor que participou de um processo seletivo, em que a banca avaliadora era composta por cinco membros, são apresentadas no gráfico. Sabe-se que cada membro da b |
| `expanded:enem-inep-2013-d2-azul-q143` | ENEM | 2013 | matematica | figure-reference-missing | https://download.inep.gov.br/educacao_basica/enem/provas/2013/dia2_caderno7_azul.pdf | A Secretaria de Saúde de um município avalia um programa que disponibiliza, para cada aluno de uma escola municipal, uma bicicleta, que deve ser usada no trajeto de ida e volta, en |
| `expanded:enem-inep-2014-d2-azul-q151` | ENEM | 2014 | matematica | figure-reference-missing | https://download.inep.gov.br/educacao_basica/enem/provas/2014/2014_PV_impresso_D2_CD7.pdf | Uma lata de tinta, com a forma de um paralelepípedo retangular reto, tem as dimensões, em centímetros, mostradas na figura. 40 24 24 Será produzida uma nova lata, com os mesmos for |
| `expanded:enem-inep-2016-d2-azul-q136` | ENEM | 2016 | matematica | figure-reference-missing | https://download.inep.gov.br/educacao_basica/enem/provas/2016/2016_PV_impresso_D2_CD7.pdf | Em regiões agrícolas, é comum a presença de silos para armazenamento e secagem da produção de grãos, no formato de um cilindro reto, sobreposto por um cone, e dimensões indicadas n |
| `expanded:enem-inep-2017-d2-azul-q093` | ENEM | 2017 | quimica | figure-reference-missing | https://download.inep.gov.br/educacao_basica/enem/provas/2017/2017_PV_impresso_D2_CD7.pdf | Dispositivos eletrônicos que utilizam materiais de baixo custo, como polímeros semicondutores, têm sido desenvolvidos para monitorar a concentração de amônia (gás tóxico e incolor) |
| `expanded:enem-inep-2017-d2-azul-q099` | ENEM | 2017 | fisica | figure-reference-missing | https://download.inep.gov.br/educacao_basica/enem/provas/2017/2017_PV_impresso_D2_CD7.pdf | Em uma colisão frontal entre dois automóveis, a força que o cinto de segurança exerce sobre o tórax e abdômen do motorista pode causar lesões graves nos órgãos internos. Pensando n |
| `expanded:enem-inep-2017-d2-azul-q112` | ENEM | 2017 | fisica | figure-reference-missing | https://download.inep.gov.br/educacao_basica/enem/provas/2017/2017_PV_impresso_D2_CD7.pdf | O trombone de Quincke é um dispositivo experimental utilizado para demonstrar o fenômeno da interferência de ondas sonoras. Uma fonte emite ondas sonoras de determinada frequência  |
| `expanded:enem-inep-2017-d2-azul-q147` | ENEM | 2017 | matematica | figure-reference-missing | https://download.inep.gov.br/educacao_basica/enem/provas/2017/2017_PV_impresso_D2_CD7.pdf | Num dia de tempestade, a alteração na profundidade de um rio, num determinado local, foi registrada durante um período de 4 horas. Os resultados estão indicados no gráfico de linha |
| `expanded:enem-inep-2018-d2-azul-q142` | ENEM | 2018 | matematica | figure-reference-missing | https://download.inep.gov.br/educacao_basica/enem/provas/2018/2018_PV_impresso_D2_CD7.pdf | De acordo com a Lei Universal da Gravitação, proposta por Isaac Newton, a intensidade da força gravitacional F que a Terra exerce sobre um satélite em órbita circular é proporciona |
| `expanded:enem-inep-2018-d2-azul-q160` | ENEM | 2018 | matematica | figure-reference-missing | https://download.inep.gov.br/educacao_basica/enem/provas/2018/2018_PV_impresso_D2_CD7.pdf | De acordo com um relatório recente da Agência Internacional de Energia (AIE), o mercado de veículos elétricos atingiu um novo marco em 2016, quando foram vendidos mais de 750 mil a |
| `expanded:enem-inep-2019-d2-azul-q146` | ENEM | 2019 | matematica | figure-reference-missing | https://download.inep.gov.br/educacao_basica/enem/provas/2019/2019_PV_impresso_D2_CD7.pdf | O serviço de meteorologia de uma cidade emite relatórios diários com a previsão do tempo. De posse dessas informações, a prefeitura emite três tipos de alertas para a população: •  |
| `expanded:enem-inep-2019-d2-azul-q164` | ENEM | 2019 | matematica | figure-reference-missing | https://download.inep.gov.br/educacao_basica/enem/provas/2019/2019_PV_impresso_D2_CD7.pdf | Um mestre de obras deseja fazer uma laje com espessura de 5 cm utilizando concreto usinado, conforme as dimensões do projeto dadas na figura. O concreto para fazer a laje será forn |
| `expanded:enem-inep-2019-d2-azul-q169` | ENEM | 2019 | matematica | figure-reference-missing | https://download.inep.gov.br/educacao_basica/enem/provas/2019/2019_PV_impresso_D2_CD7.pdf | Um aplicativo de relacionamentos funciona da seguinte forma: o usuário cria um perfil com foto e informações pessoais, indica as características dos usuários com quem deseja estabe |
| `expanded:enem-inep-2019-d2-azul-q174` | ENEM | 2019 | matematica | figure-reference-missing | https://download.inep.gov.br/educacao_basica/enem/provas/2019/2019_PV_impresso_D2_CD7.pdf | A taxa de urbanização de um município é dada pela razão entre a população urbana e a população total do município (isto é, a soma das populações rural e urbana). Os gráficos aprese |
| `expanded:enem-inep-2019-d2-azul-q178` | ENEM | 2019 | matematica | figure-reference-missing | https://download.inep.gov.br/educacao_basica/enem/provas/2019/2019_PV_impresso_D2_CD7.pdf | Um comerciante, que vende somente pastel, refrigerante em lata e caldo de cana em copos, fez um levantamento das vendas realizadas durante a semana. O resultado desse levantamento  |
| `expanded:enem-inep-2020-d2-azul-q106` | ENEM | 2020 | fisica | figure-reference-missing | https://download.inep.gov.br/enem/provas_e_gabaritos/2020_PV_impresso_D2_CD7.pdf | Um mergulhador fica preso ao explorar uma caverna no oceano. Dentro da caverna formou-se um bolsão de ar, como mostrado na figura, onde o mergulhador se abrigou. Durante o resgate, |
| `expanded:enem-inep-2020-d2-azul-q145` | ENEM | 2020 | matematica | figure-reference-missing | https://download.inep.gov.br/enem/provas_e_gabaritos/2020_PV_impresso_D2_CD7.pdf | Um clube deseja produzir miniaturas em escala do troféu que ganhou no último campeonato. O troféu está representado na Figura 1 e é composto por uma base em formato de um paralelep |
| `expanded:enem-inep-2020-d2-azul-q174` | ENEM | 2020 | matematica | figure-reference-missing | https://download.inep.gov.br/enem/provas_e_gabaritos/2020_PV_impresso_D2_CD7.pdf | O fenômeno das manifestações populares de massa traz à discussão como estimar o número de pessoas presentes nesse tipo de evento. Uma metodologia usada é: no momento do ápice do ev |
| `expanded:enem-inep-2022-d2-azul-q111` | ENEM | 2022 | ciencias | figure-reference-missing | https://download.inep.gov.br/enem/provas_e_gabaritos/2022_PV_impresso_D2_CD7.pdf | O eixo de rotação da Terra apresenta uma inclinação em relação ao plano de sua órbita em torno do Sol, interferindo na duração do dia e da noite ao longo do ano. Polo Norte Trópico |
| `expanded:enem-inep-2023-d2-azul-q109` | ENEM | 2023 | fisica | figure-reference-missing | https://download.inep.gov.br/enem/provas_e_gabaritos/2023_PV_impresso_D2_CD7.pdf | Uma academia decide trocar gradualmente seus aparelhos de musculação. Agora, os frequentadores que utilizam os aparelhos do tipo 1 podem também utilizar os aparelhos do tipo 2, rep |
| `expanded:enem-inep-2024-d2-azul-q141` | ENEM | 2024 | matematica | figure-reference-missing | https://download.inep.gov.br/enem/provas_e_gabaritos/2024_PV_impresso_D2_CD7.pdf | Três grandezas (I, II e III) se relacionam entre si. Os gráficos a seguir, formados por segmentos de reta, descrevem as relações de dependência existentes entre as grandezas I e II |
| `expanded:enem-inep-2025-d2-azul-q147` | ENEM | 2025 | matematica | figure-reference-missing | https://download.inep.gov.br/enem/provas_e_gabaritos/2025_PV_impresso_D2_CD7.pdf | Uma escola de idiomas oferece cursos de inglês, espanhol, francês e alemão. Os gráficos apresentam a distribuição percentual das matrículas, por idioma, em 2023, e a distribuição d |
| `expanded:epcar-2022-q022` | EPCAR | 2022 | filosofia | figure-reference-missing | https://www.sigc.fab.mil.br/public/anteriores/arquivos/provas/cpcar2022_versa╠âo_A.pdf | Com a finalidade de conhecer a preferência de seus clientes por chocolates, a equipe de marketing de vendas de um shopping fez uma pesquisa com 792 pessoas, as quais foram question |
| `expanded:epcar-2026-q022` | EPCAR | 2026 | biologia | figure-reference-missing | https://www.sigc.fab.mil.br/public/anteriores/arquivos/2025/cpcar/cpcar-2026-08-05-2025-P1-versão-A.pdf | Em 2024, a EPCAR foi notícia no âmbito da educação em nível nacional. O motivo foi o excelente resultado obtido pelos alunos do 3o esquadrão na prova do Sistema de Avaliação da Edu |
| `expanded:espcex-2005-matematica-geografia-historia-q015` | EsPCEx | 2005 | geografia | figure-reference-missing | https://espcex.eb.mil.br/images/concurso/provas/2005.rar | Comparando as formas de relevo e as estruturas geológicas apresentadas nos mapas acima, pode-se afirmar que |
| `expanded:espcex-2016-2dia-q019` | EsPCEx | 2016 | matematica | merged-questions | https://espcex.eb.mil.br/images/concurso/provas/2016.rar | Na figura, o raio da circunferência de centro O é cm e a corda MP mede 10 cm. A medida, em centímetros, do segmento PQ é 25 [A] 2 [B] 10 [C] 5 21 [D] 21 [E] 2 21 20 2 P M N Q O des |
| `expanded:espcex-2018-1dia-q037` | EsPCEx | 2018 | quimica | figure-reference-missing | https://espcex.eb.mil.br/images/concurso/provas/2018.rar | A representação a seguir corresponde à parte superior da tabela periódica, na qual as letras não correspondem aos verdadeiros símbolos dos elementos. C B A TABELA PERIÓDICA Conside |
| `official:etec-2014-2014/2-q22-1p6bgvk` | ETEC | 2014 | matematica | figure-reference-missing | https://bkpsitecpsnew.blob.core.windows.net/uploadsitecps/sites/1/2021/09/prova-vestibulinho-2s-2014.pdf | Se, na figura 2, a medida do segmento El for de 2 m, então a altura do triângulo AEI relativa ao lado Al aproximadamente, em metro(s), |
| `official:etec-2015-2015/1-q50-1ojejc1` | ETEC | 2015 | historia | figure-reference-missing | https://bkpsitecpsnew.blob.core.windows.net/uploadsitecps/sites/1/2021/09/prova-vestibulinho-1s-2015.pdf | Na cena criada por Quino, está presente a intertextualidade, pois |
| `official:etec-2016-2016/1-q30-6ki2pj` | ETEC | 2016 | matematica | merged-questions | https://bkpsitecpsnew.blob.core.windows.net/uploadsitecps/sites/1/2021/09/prova-vestibulinho-1s-2016.pdf | Apenas 11% dos solos terrestres são agricultáveis e até mesmo esse pequeno espaço é constantemente agredido com o uso de práticas nocivas. De acordo com a Organização das Nações Un |
| `official:etec-2016-2016/2-q45-148si3o` | ETEC | 2016 | ciencias | figure-reference-missing | https://bkpsitecpsnew.blob.core.windows.net/uploadsitecps/sites/1/2021/09/prova-vestibulinho-2s-2016.pdf | Leia os textos e responda às questões de números 43 a 45. Os moinhos de vento – utilizados para moer grãos ou bombear água – são bons exemplos do emprego da energia eólica. No trec |
| `official:etec-2017-2017/2-q33-107ulpf` | ETEC | 2017 | portugues | figure-reference-missing | https://fatweb.s3.amazonaws.com/vestibulinhoetec/gabarito/201727490/Prova_1modulo.pdf | Um jogo de estratégia bastante difundido no Brasil e no mundo tem como tabuleiro o mapa mundi. Os jogadores recebem uma missão de conquistar continentes e dominar exércitos inimigo |
| `official:etec-2017-2017/2-q35-npv611` | ETEC | 2017 | portugues | figure-reference-missing | https://fatweb.s3.amazonaws.com/vestibulinhoetec/gabarito/201727490/Prova_1modulo.pdf | Leia o texto para responder às questões 34 e 35. O Tangram é um quebra-cabeça chinês. Há uma lenda sobre esse quebra-cabeça que afirma que um jovem chinês, ao despedir-se de seu me |
| `official:etec-2018-2018/1-q14-jd0tsu` | ETEC | 2018 | ciencias | merged-questions | https://fatweb.s3.amazonaws.com/vestibulinhoetec/gabarito/201816012/Prova_1modulo.pdf | Um aluno deseja calcular a energia envolvida no cozimento de um certo alimento. Para isso, verifica que a potência do forno que utilizará é de 1 000 W. Ao colocar o alimento no for |
| `official:etec-2018-2018/1-q27-pgovdg` | ETEC | 2018 | ciencias | figure-reference-missing | https://fatweb.s3.amazonaws.com/vestibulinhoetec/gabarito/201816012/Prova_1modulo.pdf | Leia os textos e considere o infográfico. • Mata ciliar é a formação vegetal às margens dos rios, córregos, lagos, represas e nascentes. É considerada pelo Código Florestal Federal |
| `official:etec-2018-2018/2-q11-sze6u5` | ETEC | 2018 | portugues | figure-reference-missing | https://fatweb.s3.amazonaws.com/vestibulinhoetec/gabarito/201826901/Prova_1modulo.pdf | Com o intuito de convencer o maior número possível de pessoas a adotar atividades ecologicamente corretas, o autor do infográfico utiliza vários recursos diferentes para se aproxim |
| `official:etec-2018-2018/2-q27-1n2gg9r` | ETEC | 2018 | quimica | figure-reference-missing | https://fatweb.s3.amazonaws.com/vestibulinhoetec/gabarito/201826901/Prova_1modulo.pdf | Uma das formas de mobilidade urbana sustentável é o uso de bicicletas. O aumento da autonomia das bicicletas elétricas tem chamado a atenção do mercado, que observa a crescente pro |
| `official:etec-2023-2023/1-q20-1m1c2z5` | ETEC | 2023 | matematica | figure-reference-missing | https://fatweb.s3.amazonaws.com/vestibulinhoetec/gabarito/202311698/Prova.pdf | Há milhares de anos, o transporte marítimo tem sido fundamental para o comércio. Hoje a maior parte do comércio internacional é feita por vias marítimas. Os gráficos apresentam a p |
| `official:etec-2023-2023/2-q28-lfctzq` | ETEC | 2023 | portugues | figure-reference-missing | https://fatweb.s3.amazonaws.com/vestibulinhoetec/gabarito/202323718/Prova.pdf | No site Inova Educação, do estado de São Paulo, encontramos est e infográfico. <https://tinyurl.com/y2zk2fsr> Acesso em: 26.02.23. Original colorido. Adaptado. De acordo com o info |
| `official:etec-2023-2023/2-q38-pnj757` | ETEC | 2023 | matematica | figure-reference-missing | https://fatweb.s3.amazonaws.com/vestibulinhoetec/gabarito/202323718/Prova.pdf | Leia o texto para responder às questões de 37 a 39. Em 1899, foi criado o cargo de prefeito em São Paulo e o primeiro a ser eleito foi Antônio da Silva Prado, que aí ficaria até 19 |
| `official:etec-2023-2023/2-q39-1qmnl6j` | ETEC | 2023 | matematica | figure-reference-missing | https://fatweb.s3.amazonaws.com/vestibulinhoetec/gabarito/202323718/Prova.pdf | Leia o texto para responder às questões de 37 a 39. Em 1899, foi criado o cargo de prefeito em São Paulo e o primeiro a ser eleito foi Antônio da Silva Prado, que aí ficaria até 19 |
| `official:etec-2024-2024/1-q28-9yd8ix` | ETEC | 2024 | geografia | figure-reference-missing | https://fatweb.s3.amazonaws.com/vestibulinhoetec/gabarito/202423718/Prova.pdf | É possível concluir corretamente que, em exatamente três quintos dos anos apresentados no gráfico, o desmatamento registrado ano a ano foi 2 . |
| `official:etec-2024-2024/2-q42-rvn04w` | ETEC | 2024 | matematica | figure-reference-missing | https://fatweb.s3.amazonaws.com/vestibulinhoetec/gabarito/20242918930/Prova.pdf | A melatonina é o mensageiro químico que transmite informação sobre os ciclos claro-escuro para o centro encefálico que governa o relógio biológico do corpo. No corpo humano, sua co |
| `expanded:fuvest-2005-prova-primeira-fase-q048` | FUVEST | 2005 | geografia | figure-reference-missing | https://www.fuvest.br/wp-content/uploads/fuvest_2005_prova_primeira_fase.pdf | A diversidade de vegetação que acontece em cada um dos sistemas indicados no mapa se dá principalmente em relação às diferenças de Fonte: Adapt. HUDSON, 1999 |
| `expanded:fuvest-2005-prova-primeira-fase-q056` | FUVEST | 2005 | geografia | figure-reference-missing | https://www.fuvest.br/wp-content/uploads/fuvest_2005_prova_primeira_fase.pdf | No corte A-B, indicado no mapa do Estado de São Paulo, as atividades econômicas mais significativas são |
| `expanded:fuvest-2005-prova-primeira-fase-q062` | FUVEST | 2005 | fisica | figure-reference-missing | https://www.fuvest.br/wp-content/uploads/fuvest_2005_prova_primeira_fase.pdf | Um grande aquário, com paredes laterais de vidro, permite visualizar, na superfície da água, uma onda que se propaga. A Figura representa o perfil de tal onda no instante T0. Duran |
| `expanded:fuvest-2005-prova-primeira-fase-q070` | FUVEST | 2005 | quimica | figure-reference-missing | https://www.fuvest.br/wp-content/uploads/fuvest_2005_prova_primeira_fase.pdf | Uma solução aquosa de penicilina sofre degradação com o tempo, perdendo sua atividade antibiótica. Para determinar o prazo de validade dessa solução, sua capacidade antibiótica foi |
| `expanded:fuvest-2006-1fase-prova-v-q052` | FUVEST | 2006 | geografia | figure-reference-missing | https://www.fuvest.br/wp-content/uploads/fuvest_2006_1fase_prova_V.pdf | Pode-se afirmar que os dados populacionais do período indicado no gráfico são característicos de alguns municípios |
| `expanded:fuvest-2006-1fase-prova-v-q053` | FUVEST | 2006 | geografia | figure-reference-missing | https://www.fuvest.br/wp-content/uploads/fuvest_2006_1fase_prova_V.pdf | Os climogramas I e II correspondem, respectivamente, às áreas assinaladas no mapa com as letras |
| `expanded:fuvest-2006-1fase-prova-v-q070` | FUVEST | 2006 | quimica | figure-reference-missing | https://www.fuvest.br/wp-content/uploads/fuvest_2006_1fase_prova_V.pdf | A efervescência observada, ao se abrir uma garrafa de champanhe, deve-se à rápida liberação, na forma de bolhas, do gás carbônico dissolvido no líquido. Nesse líquido, a concentraç |
| `expanded:fuvest-2007-1fase-prova-v-q028` | FUVEST | 2007 | matematica | figure-reference-missing | https://www.fuvest.br/wp-content/uploads/fuvest_2007_1fase_prova_V.pdf | Os comprimidos de um certo anti-ácido efervescente contêm ácido acetilsalicílico, ácido cítrico e determinada quantidade de bicarbonato de sódio, que não é totalmente consumida pel |
| `expanded:fuvest-2008-1fase-prova-v-q024` | FUVEST | 2008 | matematica | figure-reference-missing | https://www.fuvest.br/wp-content/uploads/fuvest_2008_1fase_prova_V.pdf | Para a transformação representada por, a velocidade da reação, em função da pressão de hidrogênio ( P ) , para duas diferentes pressões de óxido H 2 nítrico (PNO), à temperatura de |
| `expanded:fuvest-2008-1fase-prova-v-q081` | FUVEST | 2008 | biologia | figure-reference-missing | https://www.fuvest.br/wp-content/uploads/fuvest_2008_1fase_prova_V.pdf | Os biomas do Brasil, cujas condições ambientais estão representadas no gráfico pelas regiões demarcadas I, II, III e IV, correspondem, respectivamente, a |
| `expanded:fuvest-2009-1fase-prova-v-q043` | FUVEST | 2009 | ciencias | figure-reference-missing | https://www.fuvest.br/wp-content/uploads/fuvest_2009_1fase_prova_V.pdf | Considere os mapas e as afirmações abaixo. I. Atualmente, observam-se significativos graus de degradação de ecossistemas marinhos e costeiros, sendo o mangue um dos mais afetados,  |
| `expanded:fuvest-2009-1fase-prova-v-q050` | FUVEST | 2009 | geografia | figure-reference-missing | https://www.fuvest.br/wp-content/uploads/fuvest_2009_1fase_prova_V.pdf | A recente urbanização brasileira tem características parcialmente representadas nas situações I e II dos esquemas acima. Considerando essas situações, é correto afirmar que, entre  |
| `expanded:fuvest-2010-1fase-prova-v-q046` | FUVEST | 2010 | sociologia | figure-reference-missing | https://www.fuvest.br/wp-content/uploads/fuvest_2010_1fase_prova_V.pdf | Desde o final da década de 1970, no Brasil, os movimentos sociais urbanos têm reivindicado o chamado Direito à Cidade, em que a moradia é elemento fundamental. Acerca desse tema, c |
| `expanded:fuvest-2010-1fase-prova-v-q047` | FUVEST | 2010 | geografia | figure-reference-missing | https://www.fuvest.br/wp-content/uploads/fuvest_2010_1fase_prova_V.pdf | Considere os mapas do Estado de São Paulo, seus conhecimentos e as afirmativas abaixo. I. A expansão desse cultivo tem ocorrido, principalmente, com vistas ao aumento da produção d |
| `expanded:fuvest-2011-1fase-prova-v-q003` | FUVEST | 2011 | historia | figure-reference-missing | https://www.fuvest.br/wp-content/uploads/fuvest_2011_1fase_prova_V.pdf | Em 2008, o candidato do Partido Democrata, Barack Obama, foi eleito presidente dos Estados Unidos da América (EUA). Os gráficos abaixo se referem a uma pesquisa eleitoral realizada |
| `expanded:fuvest-2012-1fase-prova-v-q001` | FUVEST | 2012 | portugues | figure-reference-missing | https://www.fuvest.br/wp-content/uploads/fuvest_2012_1fase_prova_V.pdf | Observe as charges. As charges, respectivamente, dos cartunistas Henfil (1982) e Dalcio (2011) estão separadas por quase trinta anos de história, mas unidas na crítica |
| `expanded:fuvest-2012-1fase-prova-v-q004` | FUVEST | 2012 | geografia | figure-reference-missing | https://www.fuvest.br/wp-content/uploads/fuvest_2012_1fase_prova_V.pdf | Observe os seguintes mapas do Brasil. Os mapas representam, respectivamente, os temas I II |
| `expanded:fuvest-2013-1fase-prova-v-q002` | FUVEST | 2013 | quimica | figure-reference-missing | https://www.fuvest.br/wp-content/uploads/fuvest_2013_1fase_prova_V.pdf | A uma determinada temperatura, as substâncias HI, H2 e I2 estão no estado gasoso. A essa temperatura, o equilíbrio entre as três substâncias foi estudado, em recipientes fechados,  |
| `expanded:fuvest-2013-1fase-prova-v-q057` | FUVEST | 2013 | portugues | figure-reference-missing | https://www.fuvest.br/wp-content/uploads/fuvest_2013_1fase_prova_V.pdf | Com base nas charges e em seus conhecimentos, assinale a alternativa correta. |
| `expanded:fuvest-2013-1fase-prova-v-q063` | FUVEST | 2013 | portugues | figure-reference-missing | https://www.fuvest.br/wp-content/uploads/fuvest_2013_1fase_prova_V.pdf | Observe os gráficos. Com base nos gráficos e em seus conhecimentos, assinale a alternativa correta. |
| `expanded:fuvest-2013-1fase-prova-v-q065` | FUVEST | 2013 | portugues | figure-reference-missing | https://www.fuvest.br/wp-content/uploads/fuvest_2013_1fase_prova_V.pdf | Observe os gráficos. Com base nos gráficos e em seus conhecimentos, assinale a alternativa correta. |
| `expanded:fuvest-2013-1fase-prova-v-q066` | FUVEST | 2013 | ciencias | figure-reference-missing | https://www.fuvest.br/wp-content/uploads/fuvest_2013_1fase_prova_V.pdf | Observe os mapas. Os períodos do ano que oferecem as melhores condições para a produção de energia hidrelétrica no Sudeste e energia eólica no Nordeste são aqueles em que predomina |
| `expanded:fuvest-2014-1fase-prova-v-q001` | FUVEST | 2014 | biologia | figure-reference-missing | https://www.fuvest.br/wp-content/uploads/fuvest_2014_1fase_prova_V.pdf | A sequência de fotografias abaixo mostra uma célula em interfase e outras em etapas da mitose, até a formação de novas células. Considerando que o conjunto haploide de cromossomos  |
| `expanded:fuvest-2015-1fase-prova-v-q018` | FUVEST | 2015 | portugues | figure-reference-missing | https://www.fuvest.br/wp-content/uploads/fuvest_2015_1fase_prova_V.pdf | Considere os mapas sobre a produção de leite no Brasil. Com base nos mapas e em seus conhecimentos, é correto afirmar que a produção de leite no Brasil, no período retratado, |
| `expanded:fuvest-2015-1fase-prova-v-q020` | FUVEST | 2015 | portugues | figure-reference-missing | https://www.fuvest.br/wp-content/uploads/fuvest_2015_1fase_prova_V.pdf | O Brasil possui cerca de 7.500 km de litoral, ao longo dos quais encontramos distintas paisagens naturais, pouco ou muito transformadas pelo homem. Com base nas imagens e em seus c |
| `expanded:fuvest-2016-1fase-prova-v-q072` | FUVEST | 2016 | geografia | figure-reference-missing | https://www.fuvest.br/wp-content/uploads/fuvest_2016_1fase_prova_V.pdf | Observe os mapas. Dentre as seguintes alternativas, a única que apresenta a principal causa para o correspondente fluxo migratório é: |
| `expanded:fuvest-2018-1fase-prova-v-q056` | FUVEST | 2018 | geografia | figure-reference-missing | https://www.fuvest.br/wp-content/uploads/fuv2018_1fase_prova_V.pdf | Observe os mapas referentes à delimitação da bacia hidrográfica do rio Xingu, com o detalhamento da parte sul, onde fica o Parque Indígena do Xingu (PIX). DELIMITAÇÃO DA PARTE SUL  |
| `expanded:fuvest-2019-primeira-fase-q010` | FUVEST | 2019 | historia | figure-reference-missing | https://www.fuvest.br/wp-content/uploads/fuvest_2019_primeira_fase.pdf | A metropolização de São Paulo foi induzida pela industrialização no século XX. Nas últimas décadas, o deslocamento de parte da indústria da metrópole e o crescimento do setor terci |
| `expanded:fuvest-2019-primeira-fase-q018` | FUVEST | 2019 | matematica | figure-reference-missing | https://www.fuvest.br/wp-content/uploads/fuvest_2019_primeira_fase.pdf | Três pequenas esferas carregadas com carga positiva ܳ ocupam os vértices de um triângulo, como mostra a figura. Na parte interna do triângulo, está afixada outra pequena esfera, co |
| `expanded:fuvest-2020-primeira-fase-prova-v-q054` | FUVEST | 2020 | biologia | figure-reference-missing | https://www.fuvest.br/wp-content/uploads/fuvest_2020_primeira_fase_prova_V.pdf | Analise os esquemas simplificados das células 1 e 2: Células como as representadas em 1 e 2 podem ser encontradas, respectivamente, no |
| `expanded:fuvest-2021-primeira-fase-q026` | FUVEST | 2021 | geografia | figure-reference-missing | https://www.fuvest.br/wp-content/uploads/fuvest_2021_primeira_fase.pdf | Os gráficos mostram a variação nas taxas de emigração, imigração, mortalidade e natalidade de uma dada população de mamíferos ao longo de 20 anos. 4 A 4007 4007 Taxa de emigração T |
| `expanded:fuvest-2022-primeira-fase-tipo-k-q010` | FUVEST | 2022 | geografia | figure-reference-missing | https://www.fuvest.br/wp-content/uploads/fuvest_2022_primeira_fase_tipo_K.pdf | A pandemia da COVID-19 acendeu o alerta sobre os impactos que a rápida disseminação de enfermidades produz em um mundo cada vez mais globalizado. Além disso, ressaltou a importânci |
| `expanded:fuvest-2022-primeira-fase-tipo-k-q011` | FUVEST | 2022 | geografia | figure-reference-missing | https://www.fuvest.br/wp-content/uploads/fuvest_2022_primeira_fase_tipo_K.pdf | A deficiência na enzima G6PD é uma condição recessiva ligada ao cromossomo X, que pode ser diagnosticada no teste do pezinho expandido. Pessoas com deficiência nesta enzima são sus |
| `expanded:fuvest-2022-primeira-fase-tipo-k-q015` | FUVEST | 2022 | biologia | figure-reference-missing | https://www.fuvest.br/wp-content/uploads/fuvest_2022_primeira_fase_tipo_K.pdf | Os gráficos mostram três trajetórias distintas com relação ao número de espécies animais e vegetais, após desmatamento de áreas da floresta Amazônica: Após os desmatamentos, os grá |
| `expanded:fuvest-2023-primeira-fase-prova-k-q070` | FUVEST | 2023 | biologia | figure-reference-missing | https://www.fuvest.br/wp-content/uploads/fuvest2023_primeira_fase_prova_K.pdf | Os gráficos mostram a variação da biomassa de duas populações (A e B) de uma planta herbácea ao longo da sucessão primária. Em ambos os casos, em um dado momento indicado no gráfic |
| `expanded:fuvest-2023-primeira-fase-prova-k-q085` | FUVEST | 2023 | ingles | figure-reference-missing | https://www.fuvest.br/wp-content/uploads/fuvest2023_primeira_fase_prova_K.pdf | Os três gráficos mostram o comportamento circadiano das variáveis hormônio melatonina (produzida na glândula pineal), hormônio cortisol (produzido nas glândulas supra-renais) e tem |
| `expanded:fuvest-2024-primeira-fase-prova-k-q012` | FUVEST | 2024 | matematica | figure-reference-missing | https://www.fuvest.br/wp-content/uploads/fuvest2024_primeira_fase_prova_K.pdf | Modais de transporte, em porcentagem do total, em diferentes países (2021) Associação Nacional dos Transportadores Ferroviários, 2021. A partir dos dados e dos seus conhecimentos,  |
| `expanded:fuvest-2024-primeira-fase-prova-q-q032` | FUVEST | 2024 | matematica | figure-reference-missing | https://www.fuvest.br/wp-content/uploads/fuvest2024_primeira_fase_prova_Q.pdf | Considere a função f, dada por f(x) = b5, com b> 0, b≠1 1. A figura destaca dois pontos, um e x∈ℝ, e a sua inversa f 1. pertencente ao gráfico de f e outro ao gráfico de f Determin |
| `expanded:fuvest-2025-primeira-fase-prova-v1-q048` | FUVEST | 2025 | biologia | figure-reference-missing | https://www.fuvest.br/wp-content/uploads/fuvest2025_primeira_fase_prova_V1.pdf | {48} Os gráficos a seguir apresentam a evolução do abate de bovinos e da participação de machos e fêmeas, por trimestre (indicado por algarismo romano), segundo informações obtidas |
| `expanded:fuvest-2026-fase1-prova-v1-q017` | FUVEST | 2026 | ciencias | figure-reference-missing | https://www.fuvest.br/wp-content/uploads/fuvest2026-fase1-prova-V1.pdf | {17} Em março de 2025, postagens em redes sociais digitaisdiscutiram uma tendência verificada entre crianças eadolescentes de utilizar o termo “CLT” como uma ofensa. Namatéria “'Cr |
| `expanded:fuvest-2026-fase1-prova-v1-q075` | FUVEST | 2026 | fisica | figure-reference-missing | https://www.fuvest.br/wp-content/uploads/fuvest2026-fase1-prova-V1.pdf | {75} Uma criança brinca com uma bolinha, deixando-a cair emdireção ao chão, onde ela quica e retorna praticamente àaltura de origem. Qual dos gráficos a seguir melhor representacom |
| `expanded:ifes-2023-q019` | IFES | 2023 | matematica | figure-reference-missing | https://www.ifes.edu.br/images/stories/-publicacoes/processos-seletivos/alunos/2023/95-2023/caderno-e-gabarito-prova/prova.pdf | A malha quadriculada abaixo representa parte de uma carta náutica. Os quadrados são iguais e a escala utilizada no mapa indica que cada 1 cm corresponde a 1000 m. Um navio de carga |
| `expanded:ime-2019-cfg-prova-objetiva-20-q020` | IME | 2019 | fisica | figure-reference-missing | https://www.ime.eb.mil.br/images/arquivos/admissao/cfg/provas-anteriores/2019-2020/CFG_PROVA_OBJETIVA_2019_20.pdf | Uma barra de metal de massa M uniformemente distribuída e seção reta quadrada de lado L encontra-se totalmente submersa e sustentada pela estrutura na figura, composta por uma hast |
| `expanded:ime-2021-cfg1fase2021-q027` | IME | 2021 | fisica | figure-reference-missing | https://www.ime.eb.mil.br/images/arquivos/admissao/cfg/provas-anteriores/2021-2022/CFG1fase2021.pdf | Em um experimento, dois objetos de massas m1 e m² partem, respectivamente, das posições 0 e 30 m do mesmo eixo horizontal. Suas velocidades são programadas de acordo com os gráfico |
| `expanded:ime-2022-provaobjetiva2022-q016` | IME | 2022 | fisica | figure-reference-missing | https://www.ime.eb.mil.br/images/arquivos/admissao/cfg/provas-anteriores/2022-2023/provaobjetiva2022.pdf | Valor: 0,25 Um cubo de arestas de comprimento L é fabricado a partir de uma chapa metálica fina de densidade superficial de massa S. O cubo encontra-se bem vedado e possui 20% de s |
| `expanded:obf-2008-1fase-1-2serie-q014` | OBF | 2008 | fisica | figure-reference-missing | http://www.sbf1.sbfisica.org.br/olimpiadas/obf2008/provas/OBF2008_1Fase_1&2serie_prova.pdf | No gráfico p = f (V), em que p representa a pressão sobre um gás ideal e V o volume desta massa gasosa, está representada uma transformação gasosa, desde o estado A até o estado B. |
| `expanded:obf-2009-f1-1-2o-v1-q013` | OBF | 2009 | fisica | figure-reference-missing | http://www.sbf1.sbfisica.org.br/olimpiadas/obf2009/provas/OBF2009_F1_1&2o_v1.pdf | Qual das equações abaixo representa o movimento s(t) (distância como função do tempo) descrito no gráfico anterior: |
| `expanded:obf-2017-provaniel2fase1final2017b-q014` | OBF | 2017 | fisica | figure-reference-missing | https://www.sbfisica.org.br/v1/olimpiada/2017/images/arquivos/OBF_Provas/OBF2017_Provas/ProvaNiel2Fase1final2017b.pdf | Procurando atingir a outra margem de um rio, o garoto representado na figura chuta uma bola de massa (m), com uma velocidade de valor (v0), atingindo o ponto A da figura, a 40 m de |
| `expanded:obf-2017-provanivel1fase1final2017b-q016` | OBF | 2017 | fisica | figure-reference-missing | https://www.sbfisica.org.br/v1/olimpiada/2017/images/arquivos/OBF_Provas/OBF2017_Provas/ProvaNivel1Fase1final2017b.pdf | Procurando atingir a outra margem de um rio, o garoto representado na figura chuta uma bola de massa (m), com uma velocidade de valor (v0), atingindo o ponto A da figura, situado a |
| `expanded:obf-2017-provanivel3fase1final2017b-q010` | OBF | 2017 | fisica | figure-reference-missing | https://www.sbfisica.org.br/v1/olimpiada/2017/images/arquivos/OBF_Provas/OBF2017_Provas/ProvaNivel3Fase1final2017b.pdf | O corpo B da figura possui 1,6 kg de massa, através de um sistema de cordas e polias ideais, faz com que o corpo A de massa 1,0 kg suba o plano inclinado com velocidade constante d |
| `expanded:obmep-2007-1fase-n1-q016` | OBMEP | 2007 | matematica | figure-reference-missing | https://drive.google.com/file/d/1hQJ5lJ9UPx2KvjvTKtl2MRO4E0pO8jXs/view | Um retângulo de papelão com 45 cm de altura foi cortado em dois pedaços iguais, como na figura. Com esses dois pedaços é possível montar um quadrado de lado maior que 45 cm. Qual é |
| `expanded:obmep-2007-1fase-n2-q007b` | OBMEP | 2007 | matematica | figure-reference-missing | https://drive.google.com/file/d/1U86otx1VI92RPkX32nARruRPtj6_2Bcw/view | Um retângulo de papelão com 45 cm de altura é cortado em dois pedaços, como na figura. Com esses dois pedaços é possível montar um quadrado de lado maior que 45 cm. Qual é o compri |
| `expanded:obmep-2007-1fase-n2-q009` | OBMEP | 2007 | matematica | figure-reference-missing | https://drive.google.com/file/d/1U86otx1VI92RPkX32nARruRPtj6_2Bcw/view | José e seus parentes moram em algumas das cidades A, B, C, D e E, indicadas na figura com as distâncias entre elas. Ele saiu de sua cidade e viajou 13 km para visitar seu tio, depo |
| `expanded:obmep-2008-1fase-n1-q008b` | OBMEP | 2008 | matematica | figure-reference-missing | https://drive.google.com/file/d/1-n85hyZwloC3mYaGdwCnANNn9XwVVY8u/view | A região cinza na figura é um quadrado de área 36 cm² que corresponde a da área do retângulo ABCD. Qual é o perímetro desse retângulo? |
| `expanded:obmep-2008-1fase-n1-q014` | OBMEP | 2008 | matematica | figure-reference-missing | https://drive.google.com/file/d/1-n85hyZwloC3mYaGdwCnANNn9XwVVY8u/view | A figura mostra as letras V e Z, ambas montadas com as mesmas duas peças de cartolina, uma branca e uma cinza, sem sobreposição. Qual das afi rmativas abaixo é verdadeira? |
| `expanded:obmep-2008-1fase-n2-q007b` | OBMEP | 2008 | matematica | figure-reference-missing | https://drive.google.com/file/d/1wZp0kb_0v7Spqt9YNjQQd_0cSXkP-O14/view | O gráfico mostra o resultado de uma pesquisa sobre como os moradores de um bairro de uma grande cidade vão ao trabalho. Entre os entrevistados que não vão ao trabalho a pé, qual é  |
| `expanded:obmep-2008-1fase-n2-q015` | OBMEP | 2008 | matematica | figure-reference-missing | https://drive.google.com/file/d/1wZp0kb_0v7Spqt9YNjQQd_0cSXkP-O14/view | Numa folha quadrada de papel de 30 cm de lado, branca de um lado e cinza do outro, marcou-se um quadrado ABCD em linhas pontilhadas, como na figura 1. A folha foi dobrada ao longo  |
| `expanded:obmep-2009-1fase-n1-q016` | OBMEP | 2009 | matematica | figure-reference-missing | https://drive.google.com/file/d/1U1cej_UzczDgwTy40ANHj9f_7Rwl-bFW/view | Os alunos do sexto ano da Escola Municipal de Quixajuba fizeram uma prova com 5 questões. O gráfico mostra quantos alunos acertaram o mesmo número de questões; por exemplo, 30 alun |
| `expanded:obmep-2009-1fase-n1-q017` | OBMEP | 2009 | matematica | figure-reference-missing | https://drive.google.com/file/d/1U1cej_UzczDgwTy40ANHj9f_7Rwl-bFW/view | A figura mostra um quadrado de lado 12 cm, dividido em três retângulos de mesma área. Qual é o perímetro do retângulo sombreado? |
| `expanded:obmep-2009-1fase-n2-q010` | OBMEP | 2009 | matematica | figure-reference-missing | https://drive.google.com/file/d/107RbWFZ3yVw-hoDN_utALPuM5_DY1fhg/view | A figura mostra um quadrado de lado 12 cm, dividido em três retângulos de mesmo perímetro. Qual é a área do retângulo sombreado? |
| `expanded:obmep-2009-1fase-n3-q012` | OBMEP | 2009 | matematica | figure-reference-missing | https://drive.google.com/file/d/1Nyg4mmfj7sJ4D2A2Ja1lxaJnLl1AxdoL/view | A figura mostra um quadrado de lado 1 m dividido em dois retângulos e um quadrado. As áreas do quadrado Q e do retângulo R são iguais. Qual é a área do retângulo S? |
| `expanded:obmep-2009-1fase-n3-q013` | OBMEP | 2009 | matematica | figure-reference-missing | https://drive.google.com/file/d/1Nyg4mmfj7sJ4D2A2Ja1lxaJnLl1AxdoL/view | Na figura, as duas circunferências têm centro O e os quadradinhos do quadriculado têm lado 1 cm. Há 20 pontos do quadriculado na região delimitada pelas circunferências. Quantos po |
| `expanded:obmep-2009-1fase-n3-q018` | OBMEP | 2009 | matematica | figure-reference-missing | https://drive.google.com/file/d/1Nyg4mmfj7sJ4D2A2Ja1lxaJnLl1AxdoL/view | A figura mostra a planta de uma escola que tem seis salas, indicadas pelas letras de A até F. Joãozinho entrou na escola, percorreu todas as salas e foi embora, tendo passado exata |
| `expanded:obmep-2010-1fase-n1-q005b` | OBMEP | 2010 | matematica | figure-reference-missing | https://drive.google.com/file/d/1vDFxJNHbxptTbpybhewBYCsyhA8Xvs85/view | A turma do Carlos organizou uma rifa. O gráfico mostra quantos alunos compraram um mesmo número de bilhetes; por exemplo, sete alunos compraram três bilhetes cada um. Quantos bilhe |
| `expanded:obmep-2010-1fase-n1-q014` | OBMEP | 2010 | matematica | figure-reference-missing | https://drive.google.com/file/d/1vDFxJNHbxptTbpybhewBYCsyhA8Xvs85/view | A figura mostra quatro quadrados iguais dentro de um quadrado maior. A área em cinza é 128 cm² e a área de cada quadrado menor é igual a 9% da área do quadrado maior. Qual é a área |
| `expanded:obmep-2010-1fase-n2-q009` | OBMEP | 2010 | matematica | figure-reference-missing | https://drive.google.com/file/d/1g4Rl6566h7wPLwlDQMUAQ5bbd1x9CoIG/view | O gráfico mostra 20 200 a temperatura média e a precipitação de chuva em Quixajuba 10 100 em cada um dos meses de 2009. Qual das afi rmativas °C mm abaixo está correta? Jan Fev Mar |
| `expanded:obmep-2010-1fase-n2-q010` | OBMEP | 2010 | matematica | figure-reference-missing | https://drive.google.com/file/d/1g4Rl6566h7wPLwlDQMUAQ5bbd1x9CoIG/view | Seis crianças fizeram uma roda e cada uma, em voz baixa, falou seu número favorito para seus dois vizinhos. Em seguida, cada criança disse em voz alta a soma dos dois números que o |
| `expanded:obmep-2010-1fase-n3-q009` | OBMEP | 2010 | matematica | figure-reference-missing | https://drive.google.com/file/d/1jhEt_aHkQspkZLDXytZjT547HsvRLxzQ/view | O gráfico mostra a operação de três trens na cidade de Quixajuba de 8h às 8h30min. O eixo horizontal mostra o horário e o eixo vertical mostra a distância a partir da Estação Alfa. |
| `expanded:obmep-2010-1fase-n3-q018` | OBMEP | 2010 | matematica | figure-reference-missing | https://drive.google.com/file/d/1jhEt_aHkQspkZLDXytZjT547HsvRLxzQ/view | A figura mostra três circunferências de raios 1, 2 e 3, tangentes duas a duas nos pontos destacados. Qual é o comprimento do segmento AB? |
| `expanded:obmep-2018-1fase-n1-q010` | OBMEP | 2018 | matematica | figure-reference-missing | https://drive.google.com/file/d/13TGb_47jzpdG0aCggZa2gRqEICfHztAY/view | Na figura temos um retângulo com área igual a 120 cm², um círculo com área igual a 81 cm² e um triângulo com área igual a 29 cm². Qual é a diferença entre a soma das áreas das regi |
| `expanded:obmep-2018-1fase-nivela-q019` | OBMEP | 2018 | matematica | figure-reference-missing | https://drive.google.com/file/d/1Pq5kKyXBkZq-XvQdVeeFaeyIw_KuIbHh/view | A figura mostra o caminho entre as cidades de Serrinha e Taquaral. Uma parte da estrada está interrompida para obras, indicada pela linha tracejada, e os viajantes devem passar pel |
| `expanded:obmep-2024-1fase-n3-q010` | OBMEP | 2024 | matematica | figure-reference-missing | https://drive.google.com/file/d/1JjCcVmGeGe1x5H1E3XD3oFcXiKRST3q4/view | O triângulo ABC da figura é isósceles e sua base AB mede 8 cm. Os pontos M e N são pontos médios dos lados AC e BC, respectivamente. Qual é o perímetro, em centímetros, do triângul |
| `expanded:obmep-2025-1fase-n2-q001b` | OBMEP | 2025 | matematica | figure-reference-missing | https://drive.google.com/file/d/1zenCLUanY6pcA2vKAv0suvmdn2-NXiLx/view | Na figura, ABCDEFGH é um octógono regular de centro O. O ponto M é o ponto médio do lado CD e a área do octógono é igual a 16 cm². Qual é a área da região amarela? |
| `expanded:pas-unb-2018-etapa1-q058` | PAS UnB | 2018 | quimica | figure-reference-missing | https://cdn.cebraspe.org.br/pas/arquivos/405_PAS1_001_01.pdf | De acordo com o quadro II, são necessárias mais de 70 tragadas eletrônicas para que o número de moléculas de formaldeído contidas nessas tragadas exceda o número de moléculas de be |
| `expanded:pas-unb-2018-etapa1-q061` | PAS UnB | 2018 | quimica | missing-context | https://cdn.cebraspe.org.br/pas/arquivos/405_PAS1_001_01.pdf | Para que um usuário do cigarro eletrônico inale as quantidades de substâncias cancerígenas presentes também na fumaça de um cigarro comum, o número de tragadas eletrônicas deverá s |
| `expanded:pas-unb-2018-etapa1-q095` | PAS UnB | 2018 | matematica | figure-reference-missing | https://cdn.cebraspe.org.br/pas/arquivos/405_PAS1_001_01.pdf | As chuvas se formam em decorrência do aquecimento nas camadas mais altas da atmosfera, o que causa a formação de nuvens que, ao evaporarem, retornam aos continentes e mares na form |
| `expanded:pas-unb-2018-etapa2-q046` | PAS UnB | 2018 | artes | figure-reference-missing | https://cdn.cebraspe.org.br/pas/arquivos/406_PAS2_001_01.pdf | Questões sobre razões e seus limites estão presentes em obras de artes visuais realizadas em diferentes épocas e a partir de diversos meios e suportes, como, por exemplo, nas fotog |
| `expanded:pas-unb-2018-etapa3-q043` | PAS UnB | 2018 | matematica | figure-reference-missing | https://cdn.cebraspe.org.br/pas/arquivos/407_PAS3_001_01.pdf | Na situação mostrada na figura, com o carrossel e a roda-gigante parados, a probabilidade de José estar em um dos quatro cavalos visíveis e João e Juliana estarem em uma das três c |
| `expanded:pas-unb-2018-etapa3-q085` | PAS UnB | 2018 | matematica | figure-reference-missing | https://cdn.cebraspe.org.br/pas/arquivos/407_PAS3_001_01.pdf | Entre as coordenadas das cidades mostradas no mapa, apenas para uma delas o correspondente número complexo é raiz da equação z3 – 12z = 0. |
| `expanded:pas-unb-2019-etapa1-q053` | PAS UnB | 2019 | matematica | figure-reference-missing | https://cdn.cebraspe.org.br/pas/arquivos/461_PAS_1_2019_Matriz.pdf | No gráfico, a equação da reta que contém o segmento que separa as porções A1 e A2 é 3x + 2y = 600. |
| `expanded:pas-unb-2019-etapa2-q076` | PAS UnB | 2019 | biologia | figure-reference-missing | https://cdn.cebraspe.org.br/pas/arquivos/462_PAS_2_2019_Matriz.pdf | Considere que, em determinado horário, a temperatura t no DF, em graus Celsius, registrada no gráfico, tenha sido tal que cos(t 2 – 36t + 260) = 1 e ǀt 2 – 36t + 260ǀ < 2. Nesse ca |
| `expanded:pas-unb-2019-etapa3-q118` | PAS UnB | 2019 | literatura | figure-reference-missing | https://cdn.cebraspe.org.br/pas/arquivos/463_PAS_3_2019_Matriz.pdf | Considerando-se apenas os dados no gráfico referentes a países sul-americanos, infere-se que a série correspondente aos percentuais de participação de mulheres entre o total de aut |
| `expanded:pas-unb-2020-etapa1-parte2-q089` | PAS UnB | 2020 | matematica | figure-reference-missing | https://cdn.cebraspe.org.br/pas/arquivos/570_PAS1_002_01.pdf | Na base do modelo do arcobotante, o torque gerado pela força F é igual a (L·cos α + H) / F. I II A figura precedente ilustra a lateral de duas estruturas, I e II, construídas pela  |
| `expanded:pas-unb-2022-etapa3-parte1e2-q059` | PAS UnB | 2022 | sociologia | missing-context | https://cdn.cebraspe.org.br/pas/arquivos/762_PAS3_001_01.pdf | A respeito da sociologia como ciência e de aspectos sociológicos suscitados nessa canção, assinale a opção correta. |
| `expanded:pas-unb-2023-etapa3-q090` | PAS UnB | 2023 | portugues | figure-reference-missing | https://cdn.cebraspe.org.br/pas/arquivos/884_PAS3_001_01.pdf | Infere-se dos dados do gráfico II que o saldo da balança comercial das exportações e importações entre México e EUA, em 2021, foi 72% maior que o de 2016. |
| `expanded:pas-unb-2024-etapa2-q060` | PAS UnB | 2024 | quimica | figure-reference-missing | https://cdn.cebraspe.org.br/pas/arquivos/986_PAS2_001_01.pdf | Suponha que uma piscina tenha área de 250 m² e que sobre ela tenham caído 20 mm de chuva a cada dia de uma semana. Nessa situação, a quantidade de água que caiu nos 7 dias dessa se |
| `expanded:unb-2016-conhecimentos3-q030` | UnB | 2016 | biologia | figure-reference-missing | https://cdn.cebraspe.org.br/vestibulares/VESTUNB_16_2/arquivos/218VEST2016_002_01.PDF | A divisão celular representada no gráfico é do tipo equacional, visto que as células-filhas deverão ter a mesma quantidade de DNA presente na célula progenitora, após o término da  |
| `expanded:unb-2018-dia2-q093` | UnB | 2018 | matematica | figure-reference-missing | https://cdn.cebraspe.org.br/vestibulares/VESTUNB_18_2/arquivos/371VESTIBULAR2018_001_2__DIA.PDF | Em t = 0,01 s, a potência dissipada no resistor R3 é igual a 10,0 W. As funções polinomiais F(T) e G(T), cujos gráficos estão mostrados anteriormente, representam a sensibilidade o |
| `expanded:unb-2018-dia2-q098` | UnB | 2018 | matematica | missing-context | https://cdn.cebraspe.org.br/vestibulares/VESTUNB_18_2/arquivos/371VESTIBULAR2018_001_2__DIA.PDF | em que A, B e C são constantes reais e θ1 e θ2 são as raízes de G(t) = 0, com θ1 < θ2. Nesse caso, se G(6) for o valor máximo da função G(T), então |
| `expanded:unb-2019-dia1-q089` | UnB | 2019 | matematica | figure-reference-missing | https://cdn.cebraspe.org.br/vestibulares/VESTUNB_19/arquivos/MATRIZ_430_VEST2019_001.PDF | A partir dessas informações, assinale a opção que apresenta a escala que melhor se adéqua ao mapa em que o referido percurso foi traçado. |
| `expanded:unb-2019-dia2-q035` | UnB | 2019 | matematica | figure-reference-missing | https://cdn.cebraspe.org.br/vestibulares/VESTUNB_19/arquivos/MATRIZ_430_VEST2019_002.PDF | O perímetro do polígono ABCEDA, destacado na figura, é superior a 68 cm. |
| `expanded:unb-2019-dia2-q036` | UnB | 2019 | matematica | figure-reference-missing | https://cdn.cebraspe.org.br/vestibulares/VESTUNB_19/arquivos/MATRIZ_430_VEST2019_002.PDF | A área do polígono ABCEDA, destacado na figura, é inferior a 245 cm². |
| `expanded:unb-2022-conhecimentos2-q084` | UnB | 2022 | portugues | figure-reference-missing | https://cdn.cebraspe.org.br/vestibulares/VESTUNB_22/arquivos/649_VEST22_002_01.PDF | No último balão, o personagem emprega verbos que surgiram com a tecnologia digital, como “abrir”, “conectar” e “navegar”. Sabendo que o mapa precedente, com escala 1:200.000, repre |
| `expanded:unb-2022-conhecimentos3-q121` | UnB | 2022 | fisica | figure-reference-missing | https://cdn.cebraspe.org.br/vestibulares/VESTUNB_22/arquivos/650_VEST22_003_01.PDF | Os pares (Ei, Gj), em que o experimento Ei corresponde ao gráfico Gj, no qual os índices 5 e < podem assumir os valores 1 ou 2, são A (E1, G1), (E2, G2) e (E3, G3). B (E1, G3), (E2 |
| `expanded:unb-2023-dia2-q031` | UnB | 2023 | fisica | figure-reference-missing | https://cdn.cebraspe.org.br/vestibulares/VESTUNB_23/arquivos/751_VESTUNB23_002_01.PDF | A partir dos gráficos apresentados, infere-se que a intensidade da luz I pode ser descrita corretamente por uma expressão do tipo I = IM cos(θ + 90). |
| `expanded:unb-2023-dia2-q050` | UnB | 2023 | matematica | figure-reference-missing | https://cdn.cebraspe.org.br/vestibulares/VESTUNB_23/arquivos/751_VESTUNB23_002_01.PDF | Se os valores da produção nacional de cana-de-açúcar, nos anos 2000, 2005, 2010, 2015 e 2020, estivessem em progressão aritmética, com os dois primeiros termos sendo os valores apr |
| `expanded:unb-2024-conhecimentos3-q004` | UnB | 2024 | matematica | figure-reference-missing | https://cdn.cebraspe.org.br/vestibulares/VESTUNB_24/arquivos/902_VEST_UNB_2024_003_01.PDF | No período de 1998 até 2013, a média da sequência de dados no gráfico é inferior a 0,39. |
| `expanded:unb-2024-conhecimentos3-q023` | UnB | 2024 | fisica | figure-reference-missing | https://cdn.cebraspe.org.br/vestibulares/VESTUNB_24/arquivos/902_VEST_UNB_2024_003_01.PDF | A menor média de precipitação de chuva em 2030 ocorrerá no mês de agosto. Espaço livre O início do período chuvoso proporciona um aumento da incidência de descargas elétricas atmos |
| `expanded:unb-2026-conhecimentos3-q057` | UnB | 2026 | quimica | figure-reference-missing | https://cdn.cebraspe.org.br/vestibulares/VESTUNB_26/arquivos/798ABA626ED2B1E4DBB34F92E9C959988CFBD7928A132CDA31139D2537B9D670.pdf | Infere-se das informações do gráfico que a fração de radiação remanescente de 137Ce em 2025 é superior a 40%. A radioatividade é um fenômeno natural que ocorre quando núcleos atômi |
| `expanded:unicamp-2011-f12011qz-q043` | UNICAMP | 2011 | portugues | figure-reference-missing | https://www.comvest.unicamp.br/vest2011/F1/f12011QZ.pdf | Os gráficos abaixo representam a espacialização e proporção da pobreza e da indigência no Brasil entre 1990 e 2004. Considerando esses gráficos, assinale a alternativa correta: |
| `expanded:unicamp-2011-f12011sx-q043` | UNICAMP | 2011 | portugues | figure-reference-missing | https://www.comvest.unicamp.br/vest2011/F1/f12011SX.pdf | Os gráficos abaixo representam a espacialização e proporção da pobreza e da indigência no Brasil entre 1990 e 2004. Considerando esses gráficos, assinale a alternativa correta: |
| `expanded:unicamp-2011-f12011tw-q043` | UNICAMP | 2011 | portugues | figure-reference-missing | https://www.comvest.unicamp.br/vest2011/F1/f12011TW.pdf | Os gráficos abaixo representam a espacialização e proporção da pobreza e da indigência no Brasil entre 1990 e 2004. Considerando esses gráficos, assinale a alternativa correta: |
| `expanded:unicamp-2015-f12015qw-q044` | UNICAMP | 2015 | biologia | figure-reference-missing | https://www.comvest.unicamp.br/vest2015/F1/f12015QW.pdf | O crescimento das plantas é afetado pelo balanço entre a fotossíntese e a respiração. O padrão de resposta desses dois importantes processos fisiológicos em função da temperatura é |
| `expanded:unicamp-2015-f12015qw-q076` | UNICAMP | 2015 | matematica | figure-reference-missing | https://www.comvest.unicamp.br/vest2015/F1/f12015QW.pdf | PROJEÇÕES MAPAS A representação de uma esfera num plano estabelece um desafio técnico resolvido a partir de distintas formas de projeção, cada uma delas adequada a um objetivo. Faç |
| `expanded:unicamp-2017-f12017qy-q082` | UNICAMP | 2017 | quimica | figure-reference-missing | https://www.comvest.unicamp.br/wp-content/uploads/2017/02/f12017QY.pdf | Um filme de ficção muito recente destaca o isótopo 2 He, muito abundante na Lua, como uma solução para a produção de energia limpa na Terra. Uma das transformações que esse element |
| `expanded:unicamp-2025-f12025q-z-q010` | UNICAMP | 2025 | fisica | figure-reference-missing | https://www.comvest.unicamp.br/vest2025/F1/f12025Q_Z.pdf | Ao longo da linha que une o centro da Terra ao da Lua (ver figura A), há um ponto P para o qual as forças gravitacionais r r da Terra, , e da Lua, , exercidas sobre uma sonda, têm  |
| `expanded:upe-2016-ssa1-dia2-q032` | UPE | 2016 | geografia | figure-reference-missing | https://processodeingresso.upe.pe.gov.br/processo2016/arquivos/ssa1/PROVA-SSA1-2DIA.pdf | Observe, atentamente, as ilustrações a seguir: Pelas características observadas, é CORRETO afirmar que a sequência de ilustrações exibe esquematicamente a |
| `expanded:upe-2016-ssa3-dia2-q022` | UPE | 2016 | fisica | figure-reference-missing | https://processodeingresso.upe.pe.gov.br/processo2016/arquivos/ssa3/PROVA-SSA3-2-DIA.pdf | Um relógio inteligente utiliza fotopletismografia para medir a frequência cardíaca de seu usuário. Essa tecnologia consiste na emissão de luz de coloração esverdeada no braço do po |
| `expanded:upe-2016-ssa3-dia2-q029` | UPE | 2016 | fisica | figure-reference-missing | https://processodeingresso.upe.pe.gov.br/processo2016/arquivos/ssa3/PROVA-SSA3-2-DIA.pdf | Uma partícula de carga positiva se move com velocidade de módulo v, em uma região do espaço que possui um campo magnético de módulo B. Nessa situação, uma força magnética de módulo |
| `expanded:upe-2018-ssa1-dia2-q006` | UPE | 2018 | biologia | figure-reference-missing | https://processodeingresso.upe.pe.gov.br/processo2018/arquivos/SSA1/CADERNO_DE_PROVAS_SSA_1_2_DIA.pdf | A meiose é um tipo de divisão celular, que persiste entre os seres vivos como um mecanismo gerador de variabilidade e uma consequente evolução biológica. Assinale a alternativa que |
| `expanded:upe-2018-ssa2-dia2-q031` | UPE | 2018 | geografia | figure-reference-missing | https://processodeingresso.upe.pe.gov.br/processo2018/arquivos/SSA2/caderno-de-provas-SSA2-2DIA.pdf | Em maio de 2017, uma parte do Estado de Pernambuco foi duramente atingida por fortes aguaceiros, que fizeram transbordar, inclusive, rios sazonais intermitentes. Conforme noticiou  |
| `expanded:upe-2019-ssa1-dia1-q013` | UPE | 2019 | matematica | figure-reference-missing | https://processodeingresso.upe.pe.gov.br/processo2019/arquivos/SSA1/CADERNO-SSA-1-1-DIA.pdf | Analise o infográfico abaixo que trata de estatísticas sobre ataques de tubarão ocorridos até meados de junho do corrente ano (Publicado no Jornal do Commercio em 04/06/2018). ‘ Co |
| `expanded:upe-2022-ssa1-dia2-q035` | UPE | 2022 | geografia | figure-reference-missing | https://processodeingresso.upe.pe.gov.br/processo2022/arquivos/ssa1/CADERNO-DE-PROVAS-SSA1-2-DIA27-10_ok.pdf | Os compartimentos de relevo a seguir apresentados na fotografia desenvolveram-se numa antiga bacia sedimentar. Fonte: google.com.br Pelas características identificadas nessas paisa |
| `expanded:upe-2023-ssa3-dia2-q043` | UPE | 2023 | geografia | figure-reference-missing | https://processodeingresso.upe.pe.gov.br/processo2023/arquivos/ssa3/CADERNO-DE-PROVAS-SSA3-2DIA.pdf | 43.Observe os mapas a seguir. África: hostilidades à vida humana RUANDA Fonte: SIMIELLI, M. E. Geoatlas básico. São Paulo: Ática, 2013. (Adaptado) SIMIELLI, M. E. Geoatlas básico.  |

## Kept: transcribed/answerable figure references (211)

- `expanded:cefetmg-2009-q020`
- `expanded:cefetmg-2010-q036`
- `expanded:cefetmg-2010-q037`
- `expanded:cefetmg-2011-q050`
- `expanded:cefetmg-2014-q053`
- `expanded:cefetmg-2015-q050`
- `expanded:cefetmg-2018-q027`
- `expanded:cefetmg-2019-q048`
- `expanded:cefetmg-2023-q034`
- `expanded:cefetmg-2024-q027`
- `expanded:cefetmg-2025-q020`
- `expanded:cefetmg-2025-q025`
- `expanded:cotuca-2017-q012`
- `expanded:cotuca-2023-q013`
- `expanded:cp2-2015-2-q019`
- `expanded:cp2-2017-1-q014`
- `expanded:cp2-2019-1-q013`
- `expanded:encceja-2018-em-matematica-ppl-q035`
- `expanded:encceja-2018-em-matematica-ppl-q046`
- `expanded:encceja-2018-em-matematica-ppl-q048`
- `expanded:encceja-2019-em-matematica-q057`
- `expanded:encceja-2020-em-matematica-q041`
- `expanded:encceja-2022-em-ciencias-q013`
- `expanded:enem-inep-2012-d2-azul-q155`
- `expanded:enem-inep-2013-d2-azul-q162`
- `expanded:enem-inep-2014-d2-azul-q142`
- `expanded:enem-inep-2014-d2-azul-q169`
- `expanded:enem-inep-2015-d2-azul-q148`
- `expanded:enem-inep-2015-d2-azul-q169`
- `expanded:enem-inep-2016-d2-azul-q138`
- `expanded:enem-inep-2016-d2-azul-q166`
- `expanded:enem-inep-2016-d2-azul-q169`
- `expanded:enem-inep-2018-d2-azul-q128`
- `expanded:enem-inep-2018-d2-azul-q144`
- `expanded:enem-inep-2018-d2-azul-q172`
- `expanded:enem-inep-2019-d2-azul-q106`
- `expanded:enem-inep-2019-d2-azul-q143`
- `expanded:enem-inep-2019-d2-azul-q145`
- `expanded:enem-inep-2020-d2-azul-q172`
- `expanded:enem-inep-2022-d2-azul-q170`
- `expanded:enem-inep-2023-d1-azul-q076`
- `expanded:enem-inep-2023-d1-ledor-q066`
- `expanded:enem-inep-2023-d2-azul-q136`
- `expanded:enem-inep-2023-d2-ledor-q111`
- `expanded:enem-inep-2023-d2-ledor-q142`
- `expanded:enem-inep-2024-d2-azul-q101`
- `expanded:enem-inep-2024-d2-azul-q150`
- `expanded:enem-inep-2024-d2-ledor-q091`
- `expanded:enem-inep-2024-d2-ledor-q157`
- `expanded:escola-naval-2021-dia1-q014`
- `expanded:escola-naval-2026-dia2-q035`
- `expanded:espcex-2005-fisica-quimica-idioma-q004`
- `expanded:espcex-2008-matematica-portugues-redacao-q009`
- `expanded:espcex-2013-2dia-q019`
- `expanded:espcex-2015-2dia-q027`
- `expanded:espcex-2017-1dia-q024`
- `expanded:espcex-2020-1dia-q017`
- `expanded:espcex-2021-2dia-q020`
- `expanded:espcex-2023-1dia-q040`
- `expanded:espcex-2024-2dia-q019`
- `expanded:etec-2024-1s-q028`
- `expanded:fuvest-2006-1fase-prova-v-q046`
- `expanded:fuvest-2007-1fase-prova-v-q005`
- `expanded:fuvest-2007-1fase-prova-v-q055`
- `expanded:fuvest-2009-1fase-prova-v-q009`
- `expanded:fuvest-2009-1fase-prova-v-q082`
- `expanded:fuvest-2012-1fase-prova-v-q005`
- `expanded:fuvest-2013-1fase-prova-v-q003`
- `expanded:fuvest-2017-1fase-prova-v-q043`
- `expanded:fuvest-2018-1fase-prova-v-q002`
- `expanded:fuvest-2019-primeira-fase-q045`
- `expanded:fuvest-2019-primeira-fase-q052`
- `expanded:fuvest-2020-primeira-fase-prova-v-q084`
- `expanded:fuvest-2020-primeira-fase-prova-v-q085`
- `expanded:fuvest-2021-primeira-fase-q042`
- `expanded:fuvest-2024-primeira-fase-prova-q-q061`
- `expanded:fuvest-2026-fase1-prova-v1-q072`
- `expanded:fuvest-2026-simulado-fase1-prova-s1-q086`
- `expanded:ime-2007-provaobj-2008-q037`
- `expanded:ime-2008-objetiva-cfg-q026`
- `expanded:ime-2019-cfg-prova-objetiva-20-q015`
- `expanded:ime-2020-prova-objetiva-1-fase-q016`
- `expanded:ime-2023-prova-objetiva-1-fase-q019`
- `expanded:ita-2021-q046`
- `expanded:obf-2007-1fase-8serie-prova1-q002`
- `expanded:obf-2009-f1-1-2o-v1-q023`
- `expanded:obf-2009-f1-1-2o-v1-q026`
- `expanded:obf-2009-f1-3o-v1-q004`
- `expanded:obmep-2008-1fase-n1-q007b`
- `expanded:obmep-2008-1fase-n2-q016`
- `expanded:obmep-2009-1fase-n1-q010`
- `expanded:obmep-2009-1fase-n2-q012`
- `expanded:obmep-2009-1fase-n2-q019`
- `expanded:obmep-2009-1fase-n3-q009`
- `expanded:obmep-2009-1fase-n3-q014`
- `expanded:obmep-2009-1fase-n3-q016`
- `expanded:obmep-2009-1fase-n3-q017`
- `expanded:obmep-2018-1fase-nivela-q010`
- `expanded:obmep-2019-1fase-n3-q011`
- `expanded:obmep-2024-1fase-n2-q013`
- `expanded:obmep-2024-1fase-n3-q008b`
- `expanded:pas-unb-2018-etapa1-q089`
- `expanded:pas-unb-2018-etapa2-q044`
- `expanded:pas-unb-2020-etapa1-parte2-q065`
- `expanded:pas-unb-2020-etapa1-parte2-q091`
- `expanded:pas-unb-2023-etapa1-q015`
- `expanded:pas-unb-2023-etapa3-q026`
- `expanded:pas-unb-2023-etapa3-q118`
- `expanded:pas-unb-2025-etapa3-q015`
- `expanded:uerj-2018-2s-q005`
- `expanded:uerj-2018-2s-q008`
- `expanded:uerj-2018-2s-q038`
- `expanded:unb-2019-dia1-q111`
- `expanded:unb-2019-dia1-q117`
- `expanded:unb-2022-conhecimentos3-q088`
- `expanded:unb-2022-conhecimentos3-q090`
- `expanded:unb-2023-dia2-q004`
- `expanded:unb-2023-dia2-q017`
- `expanded:unb-2023-dia2-q149`
- `expanded:unb-2024-conhecimentos3-q048`
- `expanded:unb-2025-conhecimentos2-q119`
- `expanded:unicamp-2012-f12012qz-q010`
- `expanded:unicamp-2012-f12012sx-q010`
- `expanded:unicamp-2012-f12012tw-q010`
- `expanded:unicamp-2013-f12013qz-q002`
- `expanded:unicamp-2013-f12013qz-q018`
- `expanded:unicamp-2013-f12013ry-q018`
- `expanded:unicamp-2013-f12013sx-q018`
- `expanded:unicamp-2017-f12017qy-q044`
- `expanded:upe-2016-ssa1-dia2-q042`
- `expanded:upe-2016-ssa3-dia1-q020`
- `expanded:upe-2018-ssa2-dia1-q012`
- `expanded:upe-2019-ssa2-dia2-q001`
- `expanded:upe-2020-ssa3-dia1-q012`
- `expanded:upe-2021-ssa3-dia1-q008`
- `expanded:upe-2021-ssa3-dia2-q021`
- `expanded:upe-2022-ssa1-dia1-q021`
- `expanded:upe-2023-ssa2-dia1-q022`
- `expanded:upe-2024-ssa2-dia2-q011`
- `expanded:upe-2024-ssa3-dia2-q016`
- `mmmlu:PT_BR:college_computer_science:1016`
- `mmmlu:PT_BR:college_computer_science:1025`
- `mmmlu:PT_BR:college_mathematics:1132`
- `mmmlu:PT_BR:formal_logic:2456`
- `mmmlu:PT_BR:formal_logic:2457`
- `mmmlu:PT_BR:formal_logic:2472`
- `mmmlu:PT_BR:formal_logic:2478`
- `mmmlu:PT_BR:formal_logic:2487`
- `mmmlu:PT_BR:formal_logic:2491`
- `mmmlu:PT_BR:formal_logic:2540`
- `mmmlu:PT_BR:formal_logic:2551`
- `mmmlu:PT_BR:formal_logic:2564`
- `mmmlu:PT_BR:high_school_european_history:3317`
- `mmmlu:PT_BR:high_school_european_history:3324`
- `mmmlu:PT_BR:high_school_european_history:3434`
- `mmmlu:PT_BR:high_school_european_history:3443`
- `mmmlu:PT_BR:high_school_european_history:3446`
- `mmmlu:PT_BR:high_school_geography:3485`
- `mmmlu:PT_BR:high_school_geography:3493`
- `mmmlu:PT_BR:high_school_geography:3611`
- `mmmlu:PT_BR:high_school_geography:3629`
- `mmmlu:PT_BR:high_school_mathematics:4263`
- `mmmlu:PT_BR:high_school_mathematics:4279`
- `mmmlu:PT_BR:high_school_mathematics:4316`
- `mmmlu:PT_BR:high_school_mathematics:4399`
- `mmmlu:PT_BR:high_school_mathematics:4436`
- `mmmlu:PT_BR:high_school_physics:4777`
- `mmmlu:PT_BR:high_school_statistics:5502`
- `mmmlu:PT_BR:high_school_statistics:5511`
- `mmmlu:PT_BR:high_school_statistics:5525`
- `mmmlu:PT_BR:high_school_statistics:5549`
- `mmmlu:PT_BR:high_school_statistics:5586`
- `mmmlu:PT_BR:high_school_world_history:5985`
- `mmmlu:PT_BR:logical_fallacies:6729`
- `oab:2019-01-57`
- `oab:2019-03-42`
- `oab:2024-01-38`
- `oab:2024-02-8`
- `official:etec-2013-2013/1-q28-k5bbmj`
- `official:etec-2013-2013/1-q31-2dtlaf`
- `official:etec-2013-2013/1-q32-189hp3d`
- `official:etec-2013-2013/2-q21-1tcadf7`
- `official:etec-2014-2014/1-q26-1ei77x4`
- `official:etec-2014-2014/2-q21-1bmffps`
- `official:etec-2015-2015/1-q2-w4arw3`
- `official:etec-2015-2015/2-q25-1jz82ft`
- `official:etec-2016-2016/1-q40-9s0xi2`
- `official:etec-2016-2016/2-q26-y8ir4y`
- `official:etec-2018-2018/1-q12-1u1y9j7`
- `official:etec-2018-2018/1-q23-1spxa3i`
- `official:etec-2018-2018/2-q10-3t8gpj`
- `official:etec-2019-2019/1-q16-jg6287`
- `official:etec-2019-2019/1-q17-46t4km`
- `official:etec-2019-2019/1-q36-117ddu`
- `official:etec-2019-2019/2-q22-1t9s71b`
- `official:etec-2019-2019/2-q40-1g4o31n`
- `official:etec-2020-2020/1-q43-14cxldr`
- `official:etec-2020-2020/1-q44-13pdbwu`
- `official:etec-2020-2020/1-q7-17gd1g7`
- `official:etec-2022-2022/2-q40-190blpe`
- `official:etec-2022-2022/2-q41-1rmfl2p`
- `official:etec-2023-2023/1-q7-avtjto`
- `official:etec-2024-2024/1-q2-1jh4k2`
- `official:etec-2024-2024/2-q2-1glefmt`
- `official:etec-2024-2024/2-q33-1gcddux`
- `official:etec-2024-2024/2-q34-18lul38`
- `official:etec-2026-2026/1-q41-erx0ft`
- `official:etec-2026-2026/2-q27-mbkx4n`
- `official:etec-2027-2027/1-q22-1mqbin8`
- `official:etec-2027-2027/1-q43-1cot4hx`
- `poscomp:POSCOMP_2022_18`
