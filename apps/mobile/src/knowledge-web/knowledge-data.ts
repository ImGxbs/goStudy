import { CATALOG_VERSION } from "../catalog/catalog-data";
import type {
  KnowledgeExplanation,
  KnowledgePackage,
  KnowledgeRelation,
  KnowledgeRelationType,
} from "./knowledge-logic";

/**
 * Initial editorial Knowledge Web package (goStudy 0.3).
 * Quality over quantity: every relation below was individually
 * curated with a pedagogical justification. Catalog order and name
 * similarity were never used as justification. Prerequisites are
 * editorially reviewed; all published relations are validated by
 * validateKnowledgePackage() in tests and at package load.
 */
type Row = [KnowledgeRelationType, string, string, string, string];
const P = "prerequisite" as const;
const C = "complementary" as const;
const I = "interdisciplinary" as const;
const ROWS: Row[] = [
  // Prerequisites: mathematics foundations
  [P, "mat-basica-operacoes", "mat-basica-fracoes", "Operações com inteiros sustentam o cálculo com frações e decimais.", "Integer operations underpin work with fractions and decimals."],
  [P, "mat-basica-fracoes", "mat-razao-regra-tres", "Comparar frações e decimais é a base para montar proporções na regra de três.", "Comparing fractions and decimals is the basis for proportions in the rule of three."],
  [P, "mat-basica-equacoes", "mat-funcoes-afim", "Resolver equações do 1º grau permite encontrar raízes e interpretar a função afim.", "Solving linear equations enables finding roots and interpreting linear functions."],
  [P, "mat-basica-potencias", "mat-funcoes-exponencial", "Potenciação e radiciação são a linguagem da função exponencial e dos logaritmos.", "Powers and roots are the language of exponential functions and logarithms."],
  [P, "mat-funcoes-afim", "mat-funcoes-quadratica", "A leitura de gráficos e raízes da função afim prepara o estudo da parábola.", "Reading linear graphs and roots prepares the study of parabolas."],
  [P, "mat-geometria-plana-angulos", "mat-trigonometria-razoes", "Ângulos e triângulos definem seno, cosseno e tangente.", "Angles and triangles define sine, cosine and tangent."],
  [P, "mat-combinatoria-contagem", "mat-combinatoria-probabilidade", "Contar casos favoráveis e possíveis é o núcleo da probabilidade clássica.", "Counting favorable and possible cases is the core of classical probability."],
  [P, "mat-estatistica-medias", "mat-estatistica-dispersao", "Variância e desvio padrão medem dispersão em torno da média.", "Variance and standard deviation measure spread around the mean."],
  // Prerequisites: sciences
  [P, "fis-cinematica-vetores", "fis-cinematica-mru", "Grandezas vetoriais descrevem direção e sentido do movimento uniforme.", "Vector quantities describe direction of uniform motion."],
  [P, "fis-cinematica-muv", "fis-cinematica-queda", "A queda livre é um movimento uniformemente variado sob gravidade.", "Free fall is uniformly accelerated motion under gravity."],
  [P, "fis-dinamica-newton", "fis-dinamica-atrito", "A força de atrito só faz sentido dentro das leis de Newton.", "Friction only makes sense within Newton's laws."],
  [P, "qui-geral-atomos", "qui-geral-tabela", "Os modelos atômicos explicam a organização da tabela periódica.", "Atomic models explain the periodic table's organization."],
  [P, "qui-geral-tabela", "qui-ligacoes-ionica", "A posição na tabela prevê tendência a perder ou ganhar elétrons.", "Table position predicts tendencies to lose or gain electrons."],
  [P, "qui-estequiometria-mol", "qui-estequiometria-calculos", "O mol converte massa em quantidade de matéria para os cálculos.", "The mole converts mass into amount of substance for calculations."],
  [P, "qui-funcoes-acidos", "qui-funcoes-ph", "pH quantifica a acidez estudada em ácidos e bases.", "pH quantifies the acidity studied in acids and bases."],
  [P, "bio-citologia-membrana", "bio-citologia-organelas", "A membrana delimita a célula onde as organelas atuam.", "The membrane bounds the cell where organelles act."],
  [P, "bio-genetica-mendel", "bio-genetica-heranca", "As leis de Mendel geram as probabilidades de herança.", "Mendel's laws generate inheritance probabilities."],
  [P, "bio-genetica-dna", "bio-genetica-biotecnologia", "Biotecnologia manipula DNA, RNA e síntese de proteínas.", "Biotechnology manipulates DNA, RNA and protein synthesis."],
  // Prerequisites: language/humanities
  [P, "por-morfologia-classes", "por-sintaxe-termos", "Reconhecer classes de palavras permite identificar termos da oração.", "Recognizing word classes enables identifying sentence terms."],
  [P, "por-interpretacao-ideia-central", "red-dissertativo-estrutura", "Identificar ideia central e inferir sustenta construir tese própria.", "Identifying central ideas and inferring supports building a thesis."],
  [P, "red-dissertativo-estrutura", "red-argumentacao-estrategias", "Estrutura e tese organizam onde cada estratégia argumentativa entra.", "Structure and thesis organize where each argumentative strategy fits."],
  [P, "his-moderna-expansao", "his-brasil-colonia-acucar", "A expansão marítima explica a colonização e a economia açucareira.", "Maritime expansion explains colonization and the sugar economy."],
  [P, "geo-cartografia-mapas", "geo-cartografia-coordenadas", "Ler mapas e escalas prepara localizar por coordenadas e fusos.", "Reading maps and scales prepares locating by coordinates and time zones."],
  [P, "fil-antiga-socrates", "fil-etica-politica-kant", "A ética antiga é o ponto de partida que Kant reformula como dever.", "Ancient ethics is the starting point Kant reframes as duty."],
  // Complementary (same subject)
  [C, "mat-funcoes-graficos", "mat-estatistica-graficos", "Ler gráficos de funções e de estatística usa a mesma habilidade de eixos e tendências.", "Reading function and statistics graphs uses the same axis-and-trend skill."],
  [C, "mat-sequencias-pa", "mat-sequencias-pg", "PA e PG contrastam crescimento aditivo e multiplicativo.", "Arithmetic and geometric progressions contrast additive and multiplicative growth."],
  [C, "fis-dinamica-trabalho", "fis-eletricidade-potencia", "Trabalho, energia e potência elétrica compartilham o conceito de energia por tempo.", "Work, energy and electric power share energy-over-time."],
  [C, "fis-termologia-calor", "fis-termologia-leis", "Calorimetria quantifica trocas que as leis da termodinâmica governam.", "Calorimetry quantifies exchanges governed by thermodynamics laws."],
  [C, "qui-cinetica-velocidade", "qui-cinetica-equilibrio", "Velocidade das reações direta e inversa define o equilíbrio químico.", "Forward and reverse reaction rates define chemical equilibrium."],
  [C, "bio-ecologia-cadeias", "bio-ecologia-ciclos", "Cadeias alimentares movem matéria dos ciclos biogeoquímicos.", "Food chains move matter through biogeochemical cycles."],
  [C, "bio-evolucao-darwin", "bio-evolucao-evidencias", "Evidências fósseis e moleculares testam as teorias evolutivas.", "Fossil and molecular evidence tests evolutionary theories."],
  [I, "por-semantica-figuras", "lit-generos-lirico", "Figuras de linguagem são a matéria-prima da poesia lírica.", "Figures of speech are the raw material of lyric poetry."],
  [C, "his-revolucoes-industrial", "his-revolucoes-imperialismo", "A industrialização impulsionou a busca imperialista por mercados e matérias-primas.", "Industrialization drove the imperialist search for markets and raw materials."],
  [C, "geo-fisica-clima", "geo-fisica-biomas", "Clima e vegetação explicam a distribuição dos biomas brasileiros.", "Climate and vegetation explain Brazilian biome distribution."],
  [C, "soc-classicos-durkheim", "soc-classicos-weber", "Durkheim e Weber oferecem leituras contrastantes do fato e da ação social.", "Durkheim and Weber offer contrasting readings of social facts and action."],
  [C, "ing-leitura-estrategias", "ing-leitura-cognatos", "Cognatos aceleram estratégias de leitura em inglês.", "Cognates speed up English reading strategies."],
  // Interdisciplinary
  [I, "mat-funcoes-afim", "fis-cinematica-mru", "Posição em função do tempo no MRU é uma função afim.", "Position over time in uniform motion is a linear function."],
  [I, "mat-funcoes-quadratica", "fis-cinematica-queda", "Altura no lançamento segue uma função quadrática do tempo.", "Height in projectile motion follows a quadratic function of time."],
  [I, "mat-trigonometria-razoes", "fis-cinematica-vetores", "Decompor vetores usa seno e cosseno.", "Decomposing vectors uses sine and cosine."],
  [I, "mat-razao-escalas", "geo-cartografia-mapas", "Escala de mapa é razão entre desenho e terreno real.", "Map scale is the ratio between drawing and real terrain."],
  [I, "mat-combinatoria-probabilidade", "bio-genetica-heranca", "Probabilidade de herança genética usa casos favoráveis e possíveis.", "Genetic inheritance probability uses favorable and possible cases."],
  [I, "mat-estatistica-medias", "geo-populacao-demografia", "Indicadores demográficos são médias e taxas estatísticas.", "Demographic indicators are statistical means and rates."],
  [I, "mat-funcoes-exponencial", "bio-ecologia-cadeias", "Crescimento populacional pode seguir modelo exponencial.", "Population growth can follow an exponential model."],
  [I, "mat-funcoes-exponencial", "qui-geral-radioatividade", "Decaimento radioativo é exponencial no tempo.", "Radioactive decay is exponential over time."],
  [I, "fis-eletricidade-circuitos", "qui-eletroquimica-pilhas", "Pilhas geram a diferença de potencial que alimenta circuitos.", "Batteries generate the potential difference powering circuits."],
  [I, "fis-termologia-gases", "qui-cinetica-equilibrio", "Pressão e temperatura dos gases deslocam equilíbrios químicos.", "Gas pressure and temperature shift chemical equilibria."],
  [I, "fis-optica-visao", "bio-fisiologia-nervoso", "Visão combina óptica do olho e processamento nervoso.", "Vision combines eye optics and neural processing."],
  [I, "qui-ligacoes-polaridade", "bio-bioquimica-agua-sais", "Polaridade da água explica solvente universal e sais minerais.", "Water polarity explains its solvent power and mineral salts."],
  [I, "qui-funcoes-ph", "bio-ecologia-impactos", "Acidificação de águas é impacto ambiental medido por pH.", "Water acidification is an environmental impact measured by pH."],
  [I, "qui-ambiental-combustiveis", "geo-economia-industria", "Combustíveis e energia ligam química, indústria e matriz energética.", "Fuels and energy link chemistry, industry and the energy mix."],
  [I, "bio-ecologia-ciclos", "geo-fisica-hidrografia", "Ciclo da água conecta hidrografia e ciclos biogeoquímicos.", "The water cycle connects hydrography and biogeochemical cycles."],
  [I, "bio-ecologia-impactos", "geo-brasil-questoes", "Impactos ambientais aparecem como questões ambientais e sociais do Brasil.", "Environmental impacts appear as Brazil's environmental and social issues."],
  [I, "bio-micro-vacinas", "his-contemporanea-globalizacao", "Vacinas e pandemias mostram saúde em escala globalizada.", "Vaccines and pandemics show health at a globalized scale."],
  [I, "por-interpretacao-multimodal", "geo-cartografia-mapas", "Mapas e charges são textos multimodais que exigem leitura de imagem e legenda.", "Maps and cartoons are multimodal texts requiring image and legend reading."],
  [I, "red-argumentacao-repertorio", "fil-etica-politica-justica", "Justiça e direitos fornecem repertório sociocultural para argumentar.", "Justice and rights provide sociocultural repertoire for arguing."],
  [I, "red-temas-tecnologia", "soc-cultura-industria-cultural", "Tecnologia e mídia são tema de redação e objeto da indústria cultural.", "Technology and media are an essay theme and object of the culture industry."],
  [I, "lit-colonial-quinhentismo", "his-brasil-colonia-acucar", "Literatura quinhentista registra o início da colonização açucareira.", "Sixteenth-century literature records early sugar colonization."],
  [I, "lit-romantismo-romance", "his-brasil-imperio-independencia", "Romance romântico construiu identidade nacional após a Independência.", "Romantic novels built national identity after Independence."],
  [I, "his-revolucoes-industrial", "geo-economia-industria", "Revolução Industrial explica a geografia da indústria e da energia.", "The Industrial Revolution explains the geography of industry and energy."],
  [I, "his-republica-vargas", "soc-trabalho-capitalismo", "Era Vargas moldou trabalho e capitalismo no Brasil.", "The Vargas era shaped labor and capitalism in Brazil."],
  [I, "geo-populacao-urbanizacao", "soc-trabalho-desigualdade", "Urbanização concentra desigualdade social e moradia precária.", "Urbanization concentrates social inequality and precarious housing."],
  [I, "fil-conhecimento-ciencia", "fis-moderna-relatividade", "Filosofia da ciência examina como teorias como a relatividade substituem paradigmas.", "Philosophy of science examines how theories like relativity replace paradigms."],
  [I, "fil-contemporanea-bioetica", "bio-genetica-biotecnologia", "Bioética avalia limites da biotecnologia e da edição genética.", "Bioethics assesses limits of biotechnology and gene editing."],
  [I, "ing-leitura-estrategias", "por-interpretacao-ideia-central", "Estratégias de leitura transferem entre inglês e português.", "Reading strategies transfer between English and Portuguese."],
  [I, "esp-leitura-heterossemanticos", "por-semantica-variacao", "Heterossemânticos mostram variação de sentido entre línguas próximas.", "False friends show meaning variation between close languages."],
  [I, "art-historia-movimentos", "his-moderna-renascimento", "Movimentos artísticos acompanham Renascimento e Reforma.", "Art movements accompany the Renaissance and Reformation."],
  [I, "mat-razao-porcentagem", "rl-matematica-porcentagem", "Porcentagem e juros são cobrados em matemática e raciocínio lógico de concursos.", "Percentages and interest appear in both mathematics and exam logic."],
  [I, "fil-conhecimento-logica", "rl-proposicoes-conectivos", "Lógica filosófica fundamenta conectivos e tabelas-verdade.", "Philosophical logic grounds connectives and truth tables."],
  [I, "inf-office-planilhas", "mat-estatistica-graficos", "Planilhas organizam dados para gráficos e tabelas estatísticas.", "Spreadsheets organize data for statistical graphs and tables."],
  [I, "adm-fundamentos-funcoes", "soc-trabalho-capitalismo", "Funções administrativas organizam o trabalho capitalista.", "Administrative functions organize capitalist labor."],
  [I, "con-fundamentos-patrimonio", "mat-razao-porcentagem", "Patrimônio e contas usam porcentagem, razão e variação.", "Equity and accounts use percentages, ratios and variation."],
  [I, "mef-algebra-equacoes", "mat-basica-equacoes", "Equações do ensino fundamental preparam equações do ensino médio.", "Middle-school equations prepare high-school equations."],
  [I, "cef-vida-celula", "bio-citologia-organelas", "Célula no ensino fundamental aprofunda em organelas no médio.", "Middle-school cell study deepens into organelles later."],
  [I, "gef-cartografia-mapas", "geo-cartografia-mapas", "Mapas e escalas evoluem da cartografia inicial à avançada.", "Maps and scales evolve from initial to advanced cartography."],
  [I, "pef-leitura-inferencia", "por-interpretacao-ideia-central", "Inferência inicial sustenta interpretação avançada de texto.", "Early inference supports advanced text interpretation."],
];

const EXPLANATION_ROWS: [string, string, string, string, string][] = [
  ["mat-funcoes-afim", "Relação linear entre duas grandezas, com gráfico em reta.", "A linear relation between two quantities, graphed as a line.", "Modela movimento uniforme, custos e tarifas.", "Models uniform motion, costs and tariffs."],
  ["mat-combinatoria-probabilidade", "Medida de chance entre 0 e 1 a partir de casos possíveis.", "A chance measure from 0 to 1 based on possible cases.", "Sustenta genética, estatística e decisões sob incerteza.", "Supports genetics, statistics and decisions under uncertainty."],
  ["fis-dinamica-newton", "Três leis que ligam força, massa e aceleração.", "Three laws linking force, mass and acceleration.", "Explicam movimento, atrito, gravitação e engenharia.", "Explain motion, friction, gravitation and engineering."],
  ["qui-geral-tabela", "Organização dos elementos por número atômico e propriedades.", "Elements organized by atomic number and properties.", "Prevê ligações, reatividade e funções inorgânicas.", "Predicts bonds, reactivity and inorganic functions."],
  ["qui-estequiometria-mol", "Unidade de quantidade de matéria, 6,02×10²³ entidades.", "Unit of amount of substance, 6.02×10²³ entities.", "Converte massa em partículas para qualquer cálculo químico.", "Converts mass into particles for any chemical calculation."],
  ["bio-genetica-dna", "Molécula que guarda informação hereditária e orienta proteínas.", "Molecule storing hereditary information and guiding proteins.", "Base de herança, evolução e biotecnologia.", "Basis of inheritance, evolution and biotechnology."],
  ["bio-ecologia-ciclos", "Circulação de água, carbono e nitrogênio entre seres e ambiente.", "Circulation of water, carbon and nitrogen between life and environment.", "Conecta ecologia, clima e impactos humanos.", "Connects ecology, climate and human impacts."],
  ["por-interpretacao-ideia-central", "Identificar tese do texto e inferir o não dito.", "Identifying a text's thesis and inferring the unsaid.", "Base de todas as provas de leitura e da redação.", "Basis of all reading tests and essay writing."],
  ["red-dissertativo-estrutura", "Introdução, desenvolvimento e conclusão com proposta.", "Introduction, development and conclusion with a proposal.", "Organiza argumentação avaliada nas competências do ENEM.", "Organizes argumentation assessed by ENEM competencies."],
  ["his-revolucoes-industrial", "Mecanização da produção a partir do século XVIII.", "Mechanization of production from the 18th century.", "Transformou trabalho, cidades, imperialismo e energia.", "Transformed labor, cities, imperialism and energy."],
  ["geo-cartografia-mapas", "Representação reduzida e simbólica do espaço geográfico.", "Reduced symbolic representation of geographic space.", "Escala e legenda permitem medir e interpretar territórios.", "Scale and legend enable measuring and interpreting territories."],
  ["geo-fisica-clima", "Padrões de temperatura, chuva e ventos de uma região.", "Temperature, rainfall and wind patterns of a region.", "Explica biomas, agricultura e questões ambientais.", "Explains biomes, agriculture and environmental issues."],
  ["fil-etica-politica-justica", "Debate sobre direitos, deveres e distribuição justa.", "Debate on rights, duties and fair distribution.", "Repertório para redação, cidadania e bioética.", "Repertoire for essays, citizenship and bioethics."],
  ["soc-trabalho-desigualdade", "Diferenças de renda, acesso e oportunidades na sociedade.", "Differences in income, access and opportunity in society.", "Liga urbanização, trabalho e políticas públicas.", "Links urbanization, labor and public policy."],
  ["ing-leitura-estrategias", "Skimming, scanning e inferência para ler em inglês.", "Skimming, scanning and inference for English reading.", "Transfere para leitura em português e provas de línguas.", "Transfers to Portuguese reading and language tests."],
  ["fis-eletricidade-circuitos", "Caminho fechado de cargas sob diferença de potencial.", "Closed path of charges under potential difference.", "Lei de Ohm liga pilhas, potência e segurança elétrica.", "Ohm's law links batteries, power and electrical safety."],
  ["qui-funcoes-ph", "Escala logarítmica de acidez e alcalinidade.", "Logarithmic scale of acidity and alkalinity.", "Mede solo, água, sangue e impactos ambientais.", "Measures soil, water, blood and environmental impacts."],
  ["mat-estatistica-medias", "Média, mediana e moda resumem conjuntos de dados.", "Mean, median and mode summarize data sets.", "Base de demografia, pesquisas e gráficos.", "Basis of demography, surveys and graphs."],
];

export const INITIAL_KNOWLEDGE_PACKAGE: KnowledgePackage = {
  format: "gostudy-knowledge",
  packageVersion: 1,
  catalogVersion: CATALOG_VERSION,
  minCatalogVersion: CATALOG_VERSION,
  maxCatalogVersion: CATALOG_VERSION,
  publishedAt: "2026-12-24",
  relations: ROWS.map(([type, fromId, toId, pt, en], index): KnowledgeRelation => ({
    id: `kw-${String(index + 1).padStart(3, "0")}`,
    fromId,
    toId,
    type,
    justification: { "pt-BR": pt, "en-US": en },
    provenance: "goStudy editorial curation 0.3 (initial package v1)",
    validationStatus: "validated",
    editorialReviewed: true,
  })),
  explanations: EXPLANATION_ROWS.map(([nodeId, pt, en, whyPt, whyEn]): KnowledgeExplanation => ({
    nodeId,
    overview: { "pt-BR": pt, "en-US": en },
    whyItMatters: { "pt-BR": whyPt, "en-US": whyEn },
  })),
};
