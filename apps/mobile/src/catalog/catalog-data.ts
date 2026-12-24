/**
 * Built-in curated subject/module catalog (versioned app content, no
 * server). Structure only: tracks -> subjects -> modules -> subtopics,
 * ordered as a learning path, aligned with the Brazilian national
 * curriculum (BNCC areas) and the ENEM reference matrix. Topic names
 * are factual curriculum structure written for this app — no
 * proprietary syllabus text or branding from any course platform.
 *
 * Adding from the catalog copies names (in the active UI locale)
 * into normal Subject/Topic profile entities; the catalog itself is
 * never exported in .studyprofile files.
 */
import type { EnemDiscipline } from "@study-platform/discovery";

import type { IconName } from "../components/icon";

export const CATALOG_VERSION = 3;

export interface LocalizedName {
  "pt-BR": string;
  "en-US": string;
}

export interface CatalogModule {
  id: string;
  name: LocalizedName;
  subtopics: { id: string; name: LocalizedName }[];
}

export interface CatalogSubject {
  id: string;
  icon: IconName;
  /** ENEM area for question import, when applicable. */
  enemDiscipline: EnemDiscipline | null;
  name: LocalizedName;
  modules: CatalogModule[];
}

export type CatalogAreaKey = "home" | "study" | "practice" | "planning" | "settings" | "ai";

export interface CatalogTrack {
  id: string;
  icon: IconName;
  area: CatalogAreaKey;
  /**
   * Slice 8: vestibulinho institution tracks render grouped under
   * their own goal-picker section (fundamental -> médio/técnico),
   * never mixed into the main goal cards.
   */
  group?: "vestibulinhos";
  name: LocalizedName;
  description: LocalizedName;
  subjectIds: string[];
}

const n = (pt: string, en: string): LocalizedName => ({ "pt-BR": pt, "en-US": en });

type Sub = [string, string, string]; // id suffix, pt-BR, en-US
const m = (id: string, pt: string, en: string, subs: Sub[] = []): CatalogModule => ({
  id,
  name: n(pt, en),
  subtopics: subs.map(([suffix, spt, sen]) => ({ id: `${id}-${suffix}`, name: n(spt, sen) })),
});

const s = (
  id: string,
  icon: IconName,
  enemDiscipline: EnemDiscipline | null,
  pt: string,
  en: string,
  modules: CatalogModule[],
): CatalogSubject => ({ id, icon, enemDiscipline, name: n(pt, en), modules });

export const CATALOG_SUBJECTS: CatalogSubject[] = [
  s("matematica", "calculator-variant-outline", "matematica", "Matemática", "Mathematics", [
    m("mat-basica", "Matemática básica", "Basic mathematics", [
      ["operacoes", "Operações e expressões", "Operations and expressions"],
      ["fracoes", "Frações e decimais", "Fractions and decimals"],
      ["potencias", "Potenciação e radiciação", "Powers and roots"],
      ["equacoes", "Equações do 1º e 2º grau", "Linear and quadratic equations"],
      ["conjuntos", "Conjuntos e inequações", "Sets and inequalities"],
    ]),
    m("mat-razao", "Razão, proporção e porcentagem", "Ratio, proportion and percentages", [
      ["regra-tres", "Regra de três", "Rule of three"],
      ["porcentagem", "Porcentagem e juros", "Percentages and interest"],
      ["escalas", "Escalas e grandezas", "Scales and quantities"],
    ]),
    m("mat-funcoes", "Funções", "Functions", [
      ["afim", "Função afim", "Linear functions"],
      ["quadratica", "Função quadrática", "Quadratic functions"],
      ["exponencial", "Função exponencial e logaritmos", "Exponential functions and logarithms"],
      ["graficos", "Leitura de gráficos", "Reading graphs"],
      ["trigonometricas", "Funções trigonométricas", "Trigonometric functions"],
    ]),
    m("mat-sequencias", "Sequências", "Sequences", [
      ["pa", "Progressão aritmética", "Arithmetic progression"],
      ["pg", "Progressão geométrica", "Geometric progression"],
    ]),
    m("mat-geometria-plana", "Geometria plana", "Plane geometry", [
      ["angulos", "Ângulos e triângulos", "Angles and triangles"],
      ["areas", "Áreas de figuras planas", "Areas of plane figures"],
      ["circulo", "Circunferência e círculo", "Circumference and circle"],
      ["semelhanca", "Semelhança e Teorema de Tales", "Similarity and Thales' theorem"],
    ]),
    m("mat-trigonometria", "Trigonometria", "Trigonometry", [
      ["razoes", "Razões trigonométricas", "Trigonometric ratios"],
      ["leis", "Lei dos senos e dos cossenos", "Sine and cosine laws"],
      ["ciclo", "Ciclo trigonométrico", "Unit circle"],
    ]),
    m("mat-geometria-espacial", "Geometria espacial", "Solid geometry", [
      ["prismas", "Prismas e cilindros", "Prisms and cylinders"],
      ["piramides", "Pirâmides e cones", "Pyramids and cones"],
      ["esfera", "Esfera", "Sphere"],
    ]),
    m("mat-analitica", "Geometria analítica", "Analytic geometry", [
      ["ponto-reta", "Ponto e reta", "Points and lines"],
      ["circunferencia", "Circunferência", "Circumference"],
      ["conicas", "Cônicas", "Conic sections"],
    ]),
    m("mat-matrizes", "Matrizes, sistemas e polinômios", "Matrices, systems and polynomials", [
      ["matrizes", "Matrizes e determinantes", "Matrices and determinants"],
      ["sistemas", "Sistemas lineares", "Linear systems"],
      ["polinomios", "Polinômios e números complexos", "Polynomials and complex numbers"],
    ]),
    m("mat-combinatoria", "Análise combinatória e probabilidade", "Combinatorics and probability", [
      ["contagem", "Princípio da contagem", "Counting principle"],
      [
        "arranjos",
        "Arranjos, permutações e combinações",
        "Arrangements, permutations and combinations",
      ],
      ["probabilidade", "Probabilidade", "Probability"],
    ]),
    m("mat-estatistica", "Estatística", "Statistics", [
      ["medias", "Média, mediana e moda", "Mean, median and mode"],
      ["dispersao", "Variância e desvio padrão", "Variance and standard deviation"],
      ["graficos", "Gráficos e tabelas", "Graphs and tables"],
    ]),
  ]),
  s("fisica", "atom", "ciencias-natureza", "Física", "Physics", [
    m("fis-cinematica", "Cinemática", "Kinematics", [
      ["vetores", "Vetores e grandezas", "Vectors and quantities"],
      ["mru", "Movimento uniforme", "Uniform motion"],
      ["muv", "Movimento uniformemente variado", "Uniformly accelerated motion"],
      ["queda", "Queda livre e lançamento", "Free fall and projectile motion"],
      ["circular", "Movimento circular", "Circular motion"],
    ]),
    m("fis-dinamica", "Dinâmica", "Dynamics", [
      ["newton", "Leis de Newton", "Newton's laws"],
      ["atrito", "Força de atrito", "Friction"],
      ["trabalho", "Trabalho e energia", "Work and energy"],
      ["impulso", "Impulso e quantidade de movimento", "Impulse and momentum"],
    ]),
    m("fis-estatica", "Estática", "Statics", [
      ["equilibrio", "Equilíbrio e torque", "Equilibrium and torque"],
      ["alavancas", "Alavancas e centro de massa", "Levers and center of mass"],
    ]),
    m("fis-gravitacao", "Gravitação", "Gravitation", [
      ["kepler", "Leis de Kepler", "Kepler's laws"],
      ["newton", "Gravitação universal", "Universal gravitation"],
    ]),
    m("fis-hidrostatica", "Hidrostática", "Hydrostatics", [
      ["pressao", "Pressão e densidade", "Pressure and density"],
      ["empuxo", "Empuxo e princípio de Arquimedes", "Buoyancy and Archimedes' principle"],
    ]),
    m("fis-termologia", "Termologia e termodinâmica", "Thermology and thermodynamics", [
      ["temperatura", "Temperatura e dilatação", "Temperature and expansion"],
      ["calor", "Calorimetria", "Calorimetry"],
      ["gases", "Gases ideais", "Ideal gases"],
      ["leis", "Leis da termodinâmica", "Laws of thermodynamics"],
    ]),
    m("fis-ondulatoria", "Ondulatória", "Waves", [
      ["ondas", "Natureza e fenômenos ondulatórios", "Wave nature and phenomena"],
      ["som", "Acústica", "Acoustics"],
      ["efeitos", "Efeito Doppler", "Doppler effect"],
    ]),
    m("fis-optica", "Óptica", "Optics", [
      ["reflexao", "Reflexão e espelhos", "Reflection and mirrors"],
      ["refracao", "Refração e lentes", "Refraction and lenses"],
      ["visao", "Instrumentos ópticos e visão", "Optical instruments and vision"],
    ]),
    m("fis-eletricidade", "Eletricidade", "Electricity", [
      ["carga", "Carga e campo elétrico", "Charge and electric field"],
      ["circuitos", "Circuitos e Lei de Ohm", "Circuits and Ohm's law"],
      ["potencia", "Potência e energia elétrica", "Electric power and energy"],
      ["magnetismo", "Magnetismo e indução", "Magnetism and induction"],
    ]),
    m("fis-moderna", "Física moderna", "Modern physics", [
      ["fotoeletrico", "Efeito fotoelétrico", "Photoelectric effect"],
      ["relatividade", "Relatividade restrita", "Special relativity"],
      ["atomica", "Estrutura atômica", "Atomic structure"],
    ]),
  ]),
  s("quimica", "flask-outline", "ciencias-natureza", "Química", "Chemistry", [
    m("qui-geral", "Química geral", "General chemistry", [
      ["materia", "Matéria e suas transformações", "Matter and its transformations"],
      ["atomos", "Modelos atômicos", "Atomic models"],
      ["tabela", "Tabela periódica", "Periodic table"],
      ["radioatividade", "Radioatividade", "Radioactivity"],
      ["nox", "Nox e oxirredução", "Oxidation numbers and redox"],
    ]),
    m("qui-ligacoes", "Ligações químicas", "Chemical bonds", [
      ["ionica", "Ligação iônica", "Ionic bonds"],
      ["covalente", "Ligação covalente", "Covalent bonds"],
      ["metalica", "Ligação metálica", "Metallic bonds"],
      ["intermoleculares", "Forças intermoleculares", "Intermolecular forces"],
      ["polaridade", "Geometria molecular e polaridade", "Molecular geometry and polarity"],
    ]),
    m("qui-funcoes", "Funções inorgânicas", "Inorganic functions", [
      ["acidos", "Ácidos e bases", "Acids and bases"],
      ["sais", "Sais e óxidos", "Salts and oxides"],
      ["ph", "pH e pOH", "pH and pOH"],
    ]),
    m("qui-estequiometria", "Estequiometria", "Stoichiometry", [
      ["mol", "Mol e massa molar", "Mole and molar mass"],
      ["calculos", "Cálculos estequiométricos", "Stoichiometric calculations"],
      ["solucoes", "Soluções e concentração", "Solutions and concentration"],
    ]),
    m("qui-termoquimica", "Termoquímica", "Thermochemistry", [
      [
        "conceitos",
        "Calor e processos endotérmicos e exotérmicos",
        "Heat and endothermic/exothermic processes",
      ],
      ["entalpia", "Entalpia e Lei de Hess", "Enthalpy and Hess's law"],
    ]),
    m("qui-cinetica", "Cinética e equilíbrio químico", "Kinetics and chemical equilibrium", [
      ["velocidade", "Velocidade das reações", "Reaction rates"],
      ["equilibrio", "Equilíbrio químico", "Chemical equilibrium"],
      ["le-chatelier", "Princípio de Le Chatelier", "Le Chatelier's principle"],
    ]),
    m("qui-eletroquimica", "Eletroquímica", "Electrochemistry", [
      ["pilhas", "Pilhas e baterias", "Galvanic cells and batteries"],
      ["eletrolise", "Eletrólise", "Electrolysis"],
      ["corrosao", "Corrosão", "Corrosion"],
    ]),
    m("qui-organica", "Química orgânica", "Organic chemistry", [
      ["hidrocarbonetos", "Hidrocarbonetos", "Hydrocarbons"],
      ["funcoes", "Funções orgânicas", "Organic functions"],
      ["isomeria", "Isomeria", "Isomerism"],
      ["reacoes", "Reações orgânicas", "Organic reactions"],
    ]),
    m("qui-ambiental", "Química ambiental", "Environmental chemistry", [
      ["poluicao", "Poluição e tratamento de água", "Pollution and water treatment"],
      ["combustiveis", "Combustíveis e energia", "Fuels and energy"],
    ]),
  ]),
  s("biologia", "leaf", "ciencias-natureza", "Biologia", "Biology", [
    m("bio-bioquimica", "Bioquímica", "Biochemistry", [
      ["agua-sais", "Água e sais minerais", "Water and mineral salts"],
      ["carboidratos-lipidios", "Carboidratos e lipídios", "Carbohydrates and lipids"],
      ["proteinas-enzimas", "Proteínas e enzimas", "Proteins and enzymes"],
    ]),
    m("bio-citologia", "Citologia", "Cell biology", [
      ["membrana", "Membrana e transportes", "Membrane and transport"],
      ["organelas", "Organelas celulares", "Cell organelles"],
      [
        "metabolismo",
        "Respiração celular e fotossíntese",
        "Cellular respiration and photosynthesis",
      ],
    ]),
    m("bio-genetica", "Genética", "Genetics", [
      ["mendel", "Leis de Mendel", "Mendel's laws"],
      ["heranca", "Herança e probabilidade", "Inheritance and probability"],
      ["dna", "DNA, RNA e síntese de proteínas", "DNA, RNA and protein synthesis"],
      ["biotecnologia", "Biotecnologia", "Biotechnology"],
    ]),
    m("bio-evolucao", "Evolução", "Evolution", [
      ["darwin", "Teorias evolutivas", "Evolutionary theories"],
      ["especiacao", "Especiação", "Speciation"],
      ["evidencias", "Evidências da evolução", "Evidence of evolution"],
    ]),
    m("bio-ecologia", "Ecologia", "Ecology", [
      ["cadeias", "Cadeias e teias alimentares", "Food chains and webs"],
      ["ciclos", "Ciclos biogeoquímicos", "Biogeochemical cycles"],
      ["relacoes", "Relações ecológicas", "Ecological relationships"],
      ["impactos", "Impactos ambientais", "Environmental impacts"],
    ]),
    m("bio-fisiologia", "Fisiologia humana", "Human physiology", [
      ["digestivo", "Sistema digestório", "Digestive system"],
      ["circulatorio", "Sistema circulatório", "Circulatory system"],
      ["nervoso", "Sistema nervoso e endócrino", "Nervous and endocrine systems"],
      ["imunologico", "Sistema imunológico", "Immune system"],
    ]),
    m("bio-micro", "Microbiologia e saúde", "Microbiology and health", [
      ["virus", "Vírus e bactérias", "Viruses and bacteria"],
      ["doencas", "Doenças e prevenção", "Diseases and prevention"],
      ["vacinas", "Vacinas e soros", "Vaccines and serums"],
    ]),
    m("bio-zoologia", "Zoologia e botânica", "Zoology and botany", [
      ["animais", "Grupos animais", "Animal groups"],
      ["plantas", "Grupos vegetais", "Plant groups"],
      ["fisiologia-vegetal", "Fisiologia vegetal", "Plant physiology"],
    ]),
  ]),
  s("portugues", "book-open-page-variant-outline", "linguagens", "Português", "Portuguese", [
    m("por-interpretacao", "Interpretação de texto", "Reading comprehension", [
      ["ideia-central", "Ideia central e inferência", "Main idea and inference"],
      ["generos", "Gêneros textuais", "Text genres"],
      ["multimodal", "Textos multimodais e charges", "Multimodal texts and cartoons"],
    ]),
    m("por-morfologia", "Morfologia", "Morphology", [
      ["classes", "Classes de palavras", "Word classes"],
      ["formacao", "Formação de palavras", "Word formation"],
      ["verbos", "Verbos: tempos e modos", "Verbs: tenses and moods"],
    ]),
    m("por-sintaxe", "Sintaxe", "Syntax", [
      ["termos", "Termos da oração", "Sentence terms"],
      ["periodo-composto", "Período composto", "Compound sentences"],
      ["concordancia", "Concordância verbal e nominal", "Verbal and nominal agreement"],
      ["regencia", "Regência e crase", "Verb government and crase"],
    ]),
    m("por-semantica", "Semântica e estilística", "Semantics and stylistics", [
      ["figuras", "Figuras de linguagem", "Figures of speech"],
      ["variacao", "Variação linguística", "Language variation"],
      ["funcoes", "Funções da linguagem", "Language functions"],
    ]),
    m("por-ortografia", "Ortografia e pontuação", "Spelling and punctuation", [
      ["acentuacao", "Acentuação gráfica", "Graphic accentuation"],
      ["pontuacao", "Pontuação", "Punctuation"],
    ]),
  ]),
  s("literatura", "book-open-variant", "linguagens", "Literatura", "Literature", [
    m("lit-generos", "Gêneros literários", "Literary genres", [
      ["narrativo", "Narrativo", "Narrative"],
      ["lirico", "Lírico", "Lyric"],
      ["dramatico", "Dramático", "Dramatic"],
    ]),
    m("lit-colonial", "Literatura colonial e barroco", "Colonial literature and Baroque", [
      ["quinhentismo", "Quinhentismo", "16th-century literature"],
      ["barroco", "Barroco", "Baroque"],
      ["arcadismo", "Arcadismo", "Arcadianism"],
    ]),
    m("lit-romantismo", "Romantismo", "Romanticism", [
      ["poesia", "Poesia romântica", "Romantic poetry"],
      ["romance", "Romance romântico", "Romantic novel"],
    ]),
    m(
      "lit-realismo",
      "Realismo, naturalismo e parnasianismo",
      "Realism, Naturalism and Parnassianism",
      [
        ["realismo", "Realismo", "Realism"],
        ["naturalismo", "Naturalismo", "Naturalism"],
        ["simbolismo", "Simbolismo", "Symbolism"],
        ["parnasianismo", "Parnasianismo", "Parnassianism"],
      ],
    ),
    m("lit-modernismo", "Modernismo", "Modernism", [
      ["primeira-fase", "Primeira fase modernista", "First modernist phase"],
      ["segunda-fase", "Segunda fase modernista", "Second modernist phase"],
      ["terceira-fase", "Terceira fase e contemporânea", "Third phase and contemporary"],
    ]),
    m("lit-obras", "Obras e autores recorrentes", "Recurring works and authors", [
      ["romance", "Romance brasileiro", "Brazilian novel"],
      ["poesia", "Poesia brasileira", "Brazilian poetry"],
      ["conto", "Conto e crônica", "Short story and chronicle"],
    ]),
  ]),
  s("redacao", "pencil-outline", "linguagens", "Redação", "Essay writing", [
    m("red-dissertativo", "Texto dissertativo-argumentativo", "Argumentative essay", [
      ["estrutura", "Estrutura e tese", "Structure and thesis"],
      ["introducao", "Introdução", "Introduction"],
      ["desenvolvimento", "Desenvolvimento", "Development"],
      ["conclusao", "Conclusão e proposta de intervenção", "Conclusion and intervention proposal"],
      ["competencias", "Competências da redação do ENEM", "ENEM essay competencies"],
    ]),
    m("red-argumentacao", "Argumentação", "Argumentation", [
      ["repertorio", "Repertório sociocultural", "Sociocultural repertoire"],
      ["estrategias", "Estratégias argumentativas", "Argumentative strategies"],
      ["coesao", "Coesão e coerência", "Cohesion and coherence"],
    ]),
    m("red-temas", "Temas recorrentes", "Recurring themes", [
      ["sociedade", "Sociedade e cidadania", "Society and citizenship"],
      ["tecnologia", "Tecnologia e mídia", "Technology and media"],
      ["ambiente", "Meio ambiente", "Environment"],
      ["educacao", "Educação e cultura", "Education and culture"],
    ]),
    m("red-pratica", "Prática e correção", "Practice and correction", [
      ["planejamento", "Planejamento do texto", "Text planning"],
      ["revisao", "Revisão e reescrita", "Revision and rewriting"],
    ]),
  ]),
  s("historia", "bank-outline", "ciencias-humanas", "História", "History", [
    m("his-antiga", "História antiga", "Ancient history", [
      ["grecia", "Grécia antiga", "Ancient Greece"],
      ["roma", "Roma antiga", "Ancient Rome"],
      ["oriente", "Civilizações orientais", "Eastern civilizations"],
    ]),
    m("his-medieval", "Idade Média", "Middle Ages", [
      ["feudalismo", "Feudalismo", "Feudalism"],
      ["igreja", "Igreja e cruzadas", "Church and crusades"],
    ]),
    m("his-moderna", "Idade Moderna", "Early modern age", [
      ["expansao", "Expansão marítima", "Maritime expansion"],
      ["renascimento", "Renascimento e Reforma", "Renaissance and Reformation"],
      ["absolutismo", "Absolutismo e iluminismo", "Absolutism and Enlightenment"],
    ]),
    m("his-revolucoes", "Revoluções e século XIX", "Revolutions and the 19th century", [
      ["industrial", "Revolução Industrial", "Industrial Revolution"],
      ["francesa", "Revolução Francesa", "French Revolution"],
      ["imperialismo", "Liberalismo e imperialismo", "Liberalism and imperialism"],
    ]),
    m("his-brasil-colonia", "Brasil colonial", "Colonial Brazil", [
      ["acucar", "Economia açucareira e escravidão", "Sugar economy and slavery"],
      ["ouro", "Ciclo do ouro", "Gold cycle"],
      ["resistencia", "Resistência e movimentos coloniais", "Resistance and colonial movements"],
    ]),
    m("his-brasil-imperio", "Brasil Império", "Imperial Brazil", [
      ["independencia", "Independência", "Independence"],
      ["segundo-reinado", "Segundo Reinado", "Second Reign"],
      [
        "abolicao",
        "Abolição e Proclamação da República",
        "Abolition and Proclamation of the Republic",
      ],
    ]),
    m("his-republica", "Brasil República", "Republican Brazil", [
      ["velha", "República Velha", "Old Republic"],
      ["vargas", "Era Vargas", "Vargas era"],
      ["ditadura", "Ditadura militar", "Military dictatorship"],
      ["redemocratizacao", "Redemocratização", "Redemocratization"],
    ]),
    m("his-contemporanea", "História contemporânea", "Contemporary history", [
      ["guerras", "Guerras mundiais", "World wars"],
      ["guerra-fria", "Guerra Fria", "Cold War"],
      ["globalizacao", "Globalização e mundo atual", "Globalization and today's world"],
    ]),
  ]),
  s("geografia", "earth", "ciencias-humanas", "Geografia", "Geography", [
    m("geo-cartografia", "Cartografia", "Cartography", [
      ["mapas", "Mapas e escalas", "Maps and scales"],
      ["coordenadas", "Coordenadas e fusos horários", "Coordinates and time zones"],
      ["projecoes", "Projeções cartográficas", "Map projections"],
    ]),
    m("geo-fisica", "Geografia física", "Physical geography", [
      ["relevo", "Relevo e geologia", "Relief and geology"],
      ["clima", "Clima e vegetação", "Climate and vegetation"],
      ["hidrografia", "Hidrografia", "Hydrography"],
      ["biomas", "Biomas brasileiros", "Brazilian biomes"],
    ]),
    m("geo-populacao", "População", "Population", [
      ["demografia", "Dinâmica demográfica", "Demographic dynamics"],
      ["migracoes", "Migrações", "Migrations"],
      ["urbanizacao", "Urbanização", "Urbanization"],
    ]),
    m("geo-economia", "Geografia econômica", "Economic geography", [
      ["agricultura", "Agricultura e agronegócio", "Agriculture and agribusiness"],
      ["industria", "Indústria e energia", "Industry and energy"],
      ["comercio", "Comércio e globalização", "Trade and globalization"],
    ]),
    m("geo-brasil", "Geografia do Brasil", "Geography of Brazil", [
      ["regioes", "Regiões brasileiras", "Brazilian regions"],
      ["questoes", "Questões ambientais e sociais", "Environmental and social issues"],
    ]),
    m("geo-politica", "Geopolítica", "Geopolitics", [
      ["blocos", "Blocos econômicos", "Economic blocs"],
      ["conflitos", "Conflitos e tensões atuais", "Current conflicts and tensions"],
    ]),
  ]),
  s("filosofia", "head-lightbulb-outline", "ciencias-humanas", "Filosofia", "Philosophy", [
    m("fil-antiga", "Filosofia antiga", "Ancient philosophy", [
      ["socrates", "Sócrates, Platão e Aristóteles", "Socrates, Plato and Aristotle"],
      ["etica", "Ética antiga", "Ancient ethics"],
    ]),
    m("fil-medieval-moderna", "Filosofia medieval e moderna", "Medieval and modern philosophy", [
      ["fe-razao", "Fé e razão", "Faith and reason"],
      ["racionalismo", "Racionalismo e empirismo", "Rationalism and empiricism"],
      ["contrato", "Contrato social", "Social contract"],
    ]),
    m("fil-etica-politica", "Ética e filosofia política", "Ethics and political philosophy", [
      ["kant", "Kant e o dever", "Kant and duty"],
      ["utilitarismo", "Utilitarismo", "Utilitarianism"],
      ["justica", "Justiça e direitos", "Justice and rights"],
    ]),
    m("fil-conhecimento", "Teoria do conhecimento", "Theory of knowledge", [
      ["ciencia", "Filosofia da ciência", "Philosophy of science"],
      ["logica", "Lógica e argumentação", "Logic and argumentation"],
    ]),
    m("fil-contemporanea", "Filosofia contemporânea", "Contemporary philosophy", [
      ["existencialismo", "Existencialismo", "Existentialism"],
      ["escola-frankfurt", "Escola de Frankfurt", "Frankfurt School"],
      ["bioetica", "Bioética e tecnologia", "Bioethics and technology"],
    ]),
  ]),
  s("sociologia", "account-group-outline", "ciencias-humanas", "Sociologia", "Sociology", [
    m("soc-classicos", "Clássicos da sociologia", "Classical sociology", [
      ["durkheim", "Durkheim e o fato social", "Durkheim and social facts"],
      ["weber", "Weber e a ação social", "Weber and social action"],
      ["marx", "Marx e as classes sociais", "Marx and social classes"],
    ]),
    m("soc-cultura", "Cultura e sociedade", "Culture and society", [
      ["identidade", "Identidade e diversidade", "Identity and diversity"],
      ["industria-cultural", "Indústria cultural e mídia", "Culture industry and media"],
    ]),
    m("soc-trabalho", "Trabalho e desigualdade", "Work and inequality", [
      ["capitalismo", "Capitalismo e trabalho", "Capitalism and work"],
      ["desigualdade", "Desigualdade social", "Social inequality"],
      ["movimentos", "Movimentos sociais", "Social movements"],
    ]),
    m("soc-politica", "Política e cidadania", "Politics and citizenship", [
      ["estado", "Estado e democracia", "State and democracy"],
      ["direitos", "Direitos e cidadania", "Rights and citizenship"],
    ]),
  ]),
  s("ingles", "translate", "linguagens", "Inglês", "English", [
    m("ing-leitura", "Leitura e interpretação", "Reading comprehension", [
      ["estrategias", "Estratégias de leitura", "Reading strategies"],
      ["vocabulario", "Vocabulário em contexto", "Vocabulary in context"],
      ["cognatos", "Cognatos e falsos cognatos", "Cognates and false cognates"],
    ]),
    m("ing-gramatica", "Gramática essencial", "Essential grammar", [
      ["tempos", "Tempos verbais", "Verb tenses"],
      ["modais", "Verbos modais", "Modal verbs"],
      ["conectores", "Conectores", "Connectors"],
      ["comparativos", "Comparativos e superlativos", "Comparatives and superlatives"],
    ]),
  ]),
  s("espanhol", "translate", "linguagens", "Espanhol", "Spanish", [
    m("esp-leitura", "Leitura e interpretação", "Reading comprehension", [
      ["estrategias", "Estratégias de leitura", "Reading strategies"],
      ["heterossemanticos", "Heterossemânticos", "False friends"],
    ]),
    m("esp-gramatica", "Gramática essencial", "Essential grammar", [
      ["verbos", "Verbos e tempos verbais", "Verbs and tenses"],
      ["conectores", "Conectores", "Connectors"],
    ]),
  ]),
  s("artes", "palette-outline", "linguagens", "Artes", "Arts", [
    m("art-historia", "História da arte", "Art history", [
      ["movimentos", "Movimentos artísticos", "Art movements"],
      ["brasil", "Arte brasileira", "Brazilian art"],
    ]),
    m("art-linguagens", "Linguagens artísticas", "Artistic languages", [
      ["visual", "Artes visuais", "Visual arts"],
      ["musica", "Música", "Music"],
      ["teatro-danca", "Teatro e dança", "Theatre and dance"],
    ]),
  ]),
];

CATALOG_SUBJECTS.push(
  s(
    "direito-constitucional",
    "scale-balance",
    null,
    "Direito Constitucional",
    "Constitutional Law",
    [
      m(
        "dc-principios",
        "Princípios e direitos fundamentais",
        "Principles and fundamental rights",
        [
          ["principios", "Princípios fundamentais", "Fundamental principles"],
          ["direitos", "Direitos e garantias individuais", "Individual rights and guarantees"],
          ["sociais", "Direitos sociais", "Social rights"],
        ],
      ),
      m("dc-organizacao", "Organização do Estado", "Organization of the State", [
        ["federacao", "Federação e competências", "Federation and competences"],
        ["administracao", "Administração pública", "Public administration"],
      ]),
      m("dc-poderes", "Poderes e funções essenciais", "Branches and essential functions", [
        ["legislativo", "Poder Legislativo", "Legislative branch"],
        ["executivo", "Poder Executivo", "Executive branch"],
        ["judiciario", "Poder Judiciário", "Judicial branch"],
      ]),
      m("dc-controle", "Controle de constitucionalidade", "Constitutionality review", [
        ["difuso", "Controle difuso", "Diffuse review"],
        ["concentrado", "Controle concentrado", "Concentrated review"],
      ]),
    ],
  ),
  s(
    "direito-administrativo",
    "office-building-outline",
    null,
    "Direito Administrativo",
    "Administrative Law",
    [
      m("da-principios", "Princípios e organização", "Principles and organization", [
        ["principios", "Princípios da administração", "Administrative principles"],
        ["organizacao", "Administração direta e indireta", "Direct and indirect administration"],
      ]),
      m("da-atos", "Atos administrativos", "Administrative acts", [
        ["requisitos", "Requisitos e atributos", "Requirements and attributes"],
        ["invalidacao", "Anulação e revogação", "Annulment and revocation"],
      ]),
      m("da-licitacoes", "Licitações e contratos", "Bidding and contracts", [
        ["modalidades", "Modalidades de licitação", "Bidding modalities"],
        ["contratos", "Contratos administrativos", "Administrative contracts"],
      ]),
      m("da-servidores", "Agentes públicos", "Public agents", [
        ["cargos", "Cargos e provimento", "Positions and appointment"],
        ["responsabilidade", "Responsabilidade do Estado", "State liability"],
      ]),
    ],
  ),
  s("direito-penal", "gavel", null, "Direito Penal", "Criminal Law", [
    m("dp-teoria", "Teoria do crime", "Theory of crime", [
      ["fato", "Fato típico", "Typical fact"],
      ["ilicitude", "Ilicitude e culpabilidade", "Unlawfulness and culpability"],
    ]),
    m("dp-penas", "Penas e medidas de segurança", "Penalties and security measures", [
      ["aplicacao", "Aplicação da pena", "Sentencing"],
      ["extincao", "Extinção da punibilidade", "Extinction of punishability"],
    ]),
    m("dp-crimes", "Crimes em espécie", "Specific crimes", [
      ["pessoa", "Crimes contra a pessoa", "Crimes against the person"],
      ["patrimonio", "Crimes contra o patrimônio", "Crimes against property"],
      [
        "administracao",
        "Crimes contra a administração pública",
        "Crimes against public administration",
      ],
    ]),
  ]),
  s("direito-civil", "book-outline", null, "Direito Civil", "Civil Law", [
    m("dciv-pessoas", "Pessoas e bens", "Persons and goods", [
      ["capacidade", "Capacidade civil", "Civil capacity"],
      ["bens", "Classificação dos bens", "Classification of goods"],
    ]),
    m("dciv-obrigacoes", "Obrigações e contratos", "Obligations and contracts", [
      ["obrigacoes", "Modalidades das obrigações", "Types of obligations"],
      ["contratos", "Contratos em geral", "Contracts in general"],
    ]),
    m("dciv-responsabilidade", "Responsabilidade civil", "Civil liability", [
      ["elementos", "Pressupostos, dano e nexo causal", "Elements, damage and causation"],
    ]),
  ]),
  s("raciocinio-logico", "puzzle-outline", "matematica", "Raciocínio Lógico", "Logical Reasoning", [
    m("rl-proposicoes", "Lógica proposicional", "Propositional logic", [
      ["conectivos", "Conectivos e tabelas-verdade", "Connectives and truth tables"],
      ["equivalencias", "Equivalências e negações", "Equivalences and negations"],
    ]),
    m("rl-argumentos", "Argumentos e diagramas", "Arguments and diagrams", [
      ["validade", "Validade de argumentos", "Argument validity"],
      ["conjuntos", "Conjuntos e diagramas de Venn", "Sets and Venn diagrams"],
    ]),
    m("rl-sequencias", "Sequências e padrões", "Sequences and patterns", [
      ["numericas", "Sequências numéricas", "Numerical sequences"],
      ["figuras", "Sequências de figuras", "Figure sequences"],
    ]),
    m("rl-matematica", "Matemática para concursos", "Mathematics for public exams", [
      ["porcentagem", "Porcentagem e juros", "Percentages and interest"],
      ["probabilidade", "Probabilidade e contagem", "Probability and counting"],
    ]),
  ]),
  s("informatica", "laptop", null, "Informática", "Computing", [
    m("inf-fundamentos", "Fundamentos e hardware", "Fundamentals and hardware", [
      ["componentes", "Componentes do computador", "Computer components"],
      ["sistemas", "Sistemas operacionais", "Operating systems"],
    ]),
    m("inf-office", "Editores e planilhas", "Editors and spreadsheets", [
      ["texto", "Editor de texto", "Word processor"],
      ["planilhas", "Planilhas e fórmulas", "Spreadsheets and formulas"],
      ["apresentacoes", "Apresentações", "Presentations"],
    ]),
    m("inf-internet", "Internet e redes", "Internet and networks", [
      ["navegadores", "Navegadores e busca", "Browsers and search"],
      ["email", "E-mail e nuvem", "Email and cloud"],
    ]),
    m("inf-seguranca", "Segurança da informação", "Information security", [
      ["ameacas", "Ameaças e malware", "Threats and malware"],
      ["boas-praticas", "Senhas e boas práticas", "Passwords and good practices"],
    ]),
  ]),
  s(
    "atualidades",
    "newspaper-variant-outline",
    "ciencias-humanas",
    "Atualidades",
    "Current Affairs",
    [
      m("atu-brasil", "Brasil atual", "Brazil today", [
        ["politica", "Política e economia", "Politics and economy"],
        ["sociedade", "Sociedade e meio ambiente", "Society and environment"],
      ]),
      m("atu-mundo", "Mundo atual", "World today", [
        ["geopolitica", "Geopolítica", "Geopolitics"],
        ["tecnologia", "Tecnologia e ciência", "Technology and science"],
      ]),
    ],
  ),
  s("administracao", "briefcase-outline", null, "Administração", "Administration", [
    m("adm-fundamentos", "Fundamentos da administração", "Fundamentals of administration", [
      ["teorias", "Teorias administrativas", "Administrative theories"],
      ["funcoes", "Funções administrativas", "Administrative functions"],
    ]),
    m("adm-pessoas", "Gestão de pessoas", "People management", [
      ["lideranca", "Liderança e motivação", "Leadership and motivation"],
      ["cultura", "Cultura organizacional", "Organizational culture"],
    ]),
    m("adm-processos", "Processos e qualidade", "Processes and quality", [
      ["gestao", "Gestão por processos", "Process management"],
      ["qualidade", "Gestão da qualidade", "Quality management"],
    ]),
  ]),
  s("contabilidade", "calculator", null, "Contabilidade", "Accounting", [
    m("con-fundamentos", "Fundamentos contábeis", "Accounting fundamentals", [
      ["patrimonio", "Patrimônio e contas", "Equity and accounts"],
      ["lancamentos", "Lançamentos e razonetes", "Entries and T-accounts"],
    ]),
    m("con-demonstracoes", "Demonstrações contábeis", "Financial statements", [
      ["balanco", "Balanço patrimonial", "Balance sheet"],
      ["dre", "Demonstração do resultado", "Income statement"],
    ]),
  ]),
  s("portugues-ef", "book-open-page-variant-outline", null, "Português", "Portuguese", [
    m("pef-leitura", "Leitura e interpretação", "Reading comprehension", [
      ["generos", "Gêneros textuais", "Text genres"],
      ["inferencia", "Inferência e ideia central", "Inference and main idea"],
    ]),
    m("pef-gramatica", "Gramática", "Grammar", [
      ["classes", "Classes de palavras", "Word classes"],
      ["sintaxe", "Frase, oração e período", "Phrase, clause and sentence"],
      ["ortografia", "Ortografia e acentuação", "Spelling and accentuation"],
      ["concordancia", "Concordância, regência e crase", "Agreement, government and crase"],
      ["termos", "Termos da oração", "Clause elements"],
    ]),
    m("pef-producao", "Produção de texto", "Writing", [
      ["narrativo", "Texto narrativo", "Narrative text"],
      ["argumentativo", "Texto argumentativo", "Argumentative text"],
    ]),
    m("pef-leitura-avancada", "Leitura avançada e literatura", "Advanced reading and literature", [
      ["figuras", "Figuras de linguagem", "Figures of speech"],
      ["variacao", "Variação linguística", "Language variation"],
      ["literatura", "Gêneros literários e poesia", "Literary genres and poetry"],
    ]),
  ]),
  s("matematica-ef", "calculator-variant-outline", null, "Matemática", "Mathematics", [
    m("mef-numeros", "Números e operações", "Numbers and operations", [
      ["inteiros", "Números inteiros", "Integers"],
      ["fracoes", "Frações e decimais", "Fractions and decimals"],
      ["porcentagem", "Porcentagem", "Percentages"],
    ]),
    m("mef-algebra", "Álgebra inicial", "Early algebra", [
      ["expressoes", "Expressões algébricas", "Algebraic expressions"],
      ["equacoes", "Equações do 1º e 2º grau", "Linear and quadratic equations"],
      ["funcoes", "Funções: introdução", "Functions: introduction"],
      ["sistemas", "Sistemas de equações", "Systems of equations"],
    ]),
    m("mef-geometria", "Geometria", "Geometry", [
      ["angulos", "Ângulos e polígonos", "Angles and polygons"],
      ["areas", "Perímetro e área", "Perimeter and area"],
      ["pitagoras", "Teorema de Pitágoras", "Pythagorean theorem"],
    ]),
    m("mef-dados", "Dados e probabilidade", "Data and probability", [
      ["graficos", "Gráficos e tabelas", "Graphs and tables"],
      ["probabilidade", "Probabilidade inicial", "Early probability"],
      ["medias", "Média, mediana e moda", "Mean, median and mode"],
    ]),
    m("mef-razao", "Razão, proporção e juros", "Ratio, proportion and interest", [
      ["regra-tres", "Regra de três", "Rule of three"],
      ["juros", "Juros simples e compostos", "Simple and compound interest"],
      ["escalas", "Escalas e grandezas proporcionais", "Scales and proportional quantities"],
    ]),
    m("mef-geometria-avancada", "Geometria do 9º ano", "9th-grade geometry", [
      ["semelhanca", "Semelhança e Teorema de Tales", "Similarity and Thales' theorem"],
      ["circunferencia", "Circunferência e círculo", "Circumference and circle"],
      ["trigonometria", "Trigonometria no triângulo retângulo", "Right-triangle trigonometry"],
      ["volumes", "Volumes de sólidos", "Volumes of solids"],
    ]),
  ]),
  s("ciencias-ef", "flask-outline", null, "Ciências", "Science", [
    m("cef-vida", "Vida e evolução", "Life and evolution", [
      ["celula", "Célula e corpo humano", "Cell and human body"],
      ["ecossistemas", "Ecossistemas", "Ecosystems"],
      ["hereditariedade", "Hereditariedade e reprodução", "Heredity and reproduction"],
    ]),
    m("cef-materia", "Matéria e energia", "Matter and energy", [
      ["estados", "Estados físicos e misturas", "Physical states and mixtures"],
      ["energia", "Energia e transformações", "Energy and transformations"],
    ]),
    m("cef-terra", "Terra e universo", "Earth and universe", [
      ["sistema-solar", "Sistema solar", "Solar system"],
      ["clima", "Clima e estações", "Climate and seasons"],
    ]),
    m("cef-fisica-inicial", "Física inicial", "Introductory physics", [
      ["movimento", "Movimento e velocidade", "Motion and velocity"],
      ["forca", "Força e leis de Newton", "Force and Newton's laws"],
      ["eletricidade", "Eletricidade básica", "Basic electricity"],
    ]),
    m("cef-quimica-inicial", "Química inicial", "Introductory chemistry", [
      ["atomo", "Átomo e tabela periódica", "Atom and periodic table"],
      ["reacoes", "Reações químicas", "Chemical reactions"],
      ["acidos-bases", "Ácidos, bases e pH", "Acids, bases and pH"],
    ]),
  ]),
  s("historia-ef", "bank-outline", null, "História", "History", [
    m("hef-antiga-medieval", "Mundo antigo e medieval", "Ancient and medieval world", [
      ["civilizacoes", "Civilizações antigas", "Ancient civilizations"],
      ["feudalismo", "Feudalismo", "Feudalism"],
    ]),
    m("hef-brasil", "História do Brasil", "History of Brazil", [
      ["colonia", "Brasil colonial", "Colonial Brazil"],
      ["imperio-republica", "Império e República", "Empire and Republic"],
    ]),
    m("hef-contemporanea", "Mundo contemporâneo", "Contemporary world", [
      ["guerras", "Guerras mundiais", "World wars"],
      ["atual", "Brasil e mundo atual", "Brazil and world today"],
    ]),
  ]),
  s("geografia-ef", "earth", null, "Geografia", "Geography", [
    m("gef-cartografia", "Cartografia e orientação", "Cartography and orientation", [
      ["mapas", "Mapas e escalas", "Maps and scales"],
      ["coordenadas", "Coordenadas geográficas", "Geographic coordinates"],
    ]),
    m("gef-natureza", "Natureza e paisagens", "Nature and landscapes", [
      ["relevo-clima", "Relevo, clima e vegetação", "Relief, climate and vegetation"],
      ["biomas", "Biomas brasileiros", "Brazilian biomes"],
    ]),
    m("gef-sociedade", "Sociedade e espaço", "Society and space", [
      ["populacao", "População brasileira", "Brazilian population"],
      ["cidades", "Cidades e campo", "Cities and countryside"],
    ]),
  ]),
  s("ingles-ef", "translate", null, "Inglês", "English", [
    m("ief-basico", "Inglês básico", "Basic English", [
      ["vocabulario", "Vocabulário essencial", "Essential vocabulary"],
      ["presente", "Present simple e continuous", "Present simple and continuous"],
      ["passado", "Past simple", "Past simple"],
    ]),
    m("ief-leitura", "Leitura", "Reading", [
      ["estrategias", "Estratégias de leitura", "Reading strategies"],
      ["cognatos", "Cognatos e vocabulário em contexto", "Cognates and vocabulary in context"],
    ]),
    m("ief-gramatica", "Gramática para leitura", "Grammar for reading", [
      ["futuro-perfeito", "Future e present perfect", "Future and present perfect"],
      ["modais-comparativos", "Modais e comparativos", "Modals and comparatives"],
      ["voz-passiva", "Voz passiva e conectores", "Passive voice and connectors"],
    ]),
  ]),
  s(
    "redacao-ef",
    "pencil-outline",
    null,
    "Redação e produção de texto",
    "Essay and text production",
    [
      m("ref-argumentativo", "Texto argumentativo", "Argumentative text", [
        ["tese", "Tese e argumentos", "Thesis and arguments"],
        [
          "estrutura",
          "Introdução, desenvolvimento e conclusão",
          "Introduction, development and conclusion",
        ],
        ["proposta", "Conclusão e proposta de solução", "Conclusion and solution proposal"],
      ]),
      m("ref-producao", "Produção textual", "Text production", [
        ["narrativo", "Narrativa e descrição", "Narrative and description"],
        ["generos", "Carta, artigo de opinião e crônica", "Letter, opinion article and chronicle"],
      ]),
      m("ref-revisao", "Revisão e norma culta", "Revision and standard language", [
        ["coesao", "Coesão e conectores", "Cohesion and connectors"],
        ["reescrita", "Reescrita e correção do próprio texto", "Rewriting and self-correction"],
      ]),
    ],
  ),
);

const track = (
  id: string,
  icon: IconName,
  area: CatalogAreaKey,
  pt: string,
  en: string,
  descPt: string,
  descEn: string,
  subjectIds: string[],
): CatalogTrack => ({
  id,
  icon,
  area,
  name: n(pt, en),
  description: n(descPt, descEn),
  subjectIds,
});

const vestibulinhoTrack = (
  id: string,
  icon: IconName,
  pt: string,
  en: string,
  descPt: string,
  descEn: string,
  subjectIds: string[],
): CatalogTrack => ({
  ...track(id, icon, "study", pt, en, descPt, descEn, subjectIds),
  group: "vestibulinhos",
});

const SCHOOL_SUBJECTS = [
  "matematica",
  "fisica",
  "quimica",
  "biologia",
  "portugues",
  "literatura",
  "redacao",
  "historia",
  "geografia",
  "filosofia",
  "sociologia",
  "ingles",
];

export const CATALOG_TRACKS: CatalogTrack[] = [
  track(
    "enem",
    "school-outline",
    "practice",
    "ENEM",
    "ENEM",
    "Matérias e módulos na ordem das áreas do exame",
    "Subjects and modules ordered by exam areas",
    [...SCHOOL_SUBJECTS, "espanhol", "artes"],
  ),
  track(
    "vestibulares",
    "school",
    "study",
    "Vestibulares",
    "College entrance exams",
    "Base completa para vestibulares tradicionais",
    "Complete base for traditional entrance exams",
    [...SCHOOL_SUBJECTS, "espanhol"],
  ),
  track(
    "concursos",
    "briefcase-check-outline",
    "planning",
    "Concursos",
    "Public exams",
    "Disciplinas mais cobradas em editais",
    "Most common subjects in public exam notices",
    [
      "portugues",
      "raciocinio-logico",
      "informatica",
      "direito-constitucional",
      "direito-administrativo",
      "direito-penal",
      "direito-civil",
      "atualidades",
      "administracao",
      "contabilidade",
    ],
  ),
  track(
    "ensino-medio",
    "book-education-outline",
    "study",
    "Ensino Médio",
    "High school",
    "Currículo do ensino médio por matéria",
    "High school curriculum by subject",
    [...SCHOOL_SUBJECTS, "artes"],
  ),
  track(
    "ensino-fundamental",
    "pencil-ruler",
    "home",
    "Ensino Fundamental",
    "Middle school",
    "Anos finais do ensino fundamental",
    "Final years of middle school",
    [
      "portugues-ef",
      "matematica-ef",
      "ciencias-ef",
      "historia-ef",
      "geografia-ef",
      "ingles-ef",
      "artes",
    ],
  ),
  /* Slice 8 — vestibulinhos: fundamental -> ensino médio/técnico.
     One track per institution, subjects = what its last verified
     edital actually tests (see catalog/vestibulinho-logic.ts for
     format, question-bank coverage and sources). EsPCEx is NOT
     here: it is admission after ensino médio (concursos/military),
     not a vestibulinho. */
  vestibulinhoTrack(
    "vestibulinho-etec",
    "wrench-outline",
    "ETEC (Centro Paula Souza)",
    "ETEC (Centro Paula Souza)",
    "Vestibulinho ETEC: 50 questões das 4 áreas, sem redação",
    "ETEC entrance: 50 questions across 4 areas, no essay",
    ["portugues-ef", "matematica-ef", "ciencias-ef", "historia-ef", "geografia-ef"],
  ),
  vestibulinhoTrack(
    "vestibulinho-cotuca",
    "school",
    "COTUCA (Unicamp)",
    "COTUCA (Unicamp)",
    "36 questões de Português, Matemática e Ciências + redação",
    "36 Portuguese, Mathematics and Science questions + essay",
    ["portugues-ef", "matematica-ef", "ciencias-ef", "redacao-ef"],
  ),
  vestibulinhoTrack(
    "vestibulinho-cotil",
    "school-outline",
    "COTIL (Unicamp)",
    "COTIL (Unicamp)",
    "48 questões das 5 matérias + redação curta",
    "48 questions across 5 subjects + short essay",
    ["portugues-ef", "matematica-ef", "ciencias-ef", "historia-ef", "geografia-ef", "redacao-ef"],
  ),
  vestibulinhoTrack(
    "vestibulinho-ifs",
    "office-building-outline",
    "Institutos Federais (IFSP e outros)",
    "Federal Institutes (IFSP and others)",
    "IFSP: 30 questões de Português e Matemática; outros IFs variam",
    "IFSP: 30 Portuguese and Mathematics questions; other IFs vary",
    ["portugues-ef", "matematica-ef", "ciencias-ef", "historia-ef", "geografia-ef"],
  ),
  vestibulinhoTrack(
    "vestibulinho-pedro-ii",
    "bank-outline",
    "Colégio Pedro II",
    "Colégio Pedro II",
    "20 questões de Português e Matemática + redação",
    "20 Portuguese and Mathematics questions + essay",
    ["portugues-ef", "matematica-ef", "redacao-ef"],
  ),
  vestibulinhoTrack(
    "vestibulinho-militar",
    "shield-outline",
    "Colégio Militar",
    "Military School",
    "40 questões de Matemática e Português + produção textual",
    "40 Mathematics and Portuguese questions + writing task",
    ["portugues-ef", "matematica-ef", "redacao-ef"],
  ),
  vestibulinhoTrack(
    "vestibulinho-faetec",
    "hammer-wrench",
    "FAETEC (RJ)",
    "FAETEC (RJ)",
    "40 questões de Português e Matemática, sem redação",
    "40 Portuguese and Mathematics questions, no essay",
    ["portugues-ef", "matematica-ef"],
  ),
  vestibulinhoTrack(
    "vestibulinho-epcar",
    "airplane",
    "EPCAR (Cadetes do Ar)",
    "EPCAR (Air Cadets)",
    "48 questões de Inglês, Matemática e Português + redação",
    "48 English, Mathematics and Portuguese questions + essay",
    ["portugues-ef", "matematica-ef", "ingles-ef", "redacao-ef"],
  ),
];
