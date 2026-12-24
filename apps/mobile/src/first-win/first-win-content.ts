/** Provenance markers for seeded warm-up content (never a banca). */
export const STARTER_AI_PROVIDER = "gostudy-starter";
export const STARTER_AI_MODEL = "first-win-v1";

export type FirstWinLocale = "pt-BR" | "en-US";

export interface LocalizedText {
  "pt-BR": string;
  "en-US": string;
}

export interface StarterQuestion {
  prompt: LocalizedText;
  options: Record<FirstWinLocale, string[]>;
  correctIndex: number;
  explanation: LocalizedText;
}

export interface StarterFlashcard {
  front: LocalizedText;
  back: LocalizedText;
}

export type FirstWinPackId = "mat-operacoes" | "por-ideia-central" | "pef-inferencia";

export interface StarterPack {
  id: FirstWinPackId;
  catalogSubjectId: string;
  catalogModuleId: string;
  subjectName: LocalizedText;
  moduleName: LocalizedText;
  conceptTitle: LocalizedText;
  /** ~80-120 words, readable offline in under a minute. */
  concept: LocalizedText;
  workedExample: LocalizedText;
  trap: LocalizedText;
  /** 3 day-0 questions followed by 3 reserve variants. */
  questions: StarterQuestion[];
  flashcards: StarterFlashcard[];
}

const q = (
  promptPt: string,
  promptEn: string,
  optionsPt: string[],
  optionsEn: string[],
  correctIndex: number,
  explanationPt: string,
  explanationEn: string,
): StarterQuestion => ({
  prompt: { "pt-BR": promptPt, "en-US": promptEn },
  options: { "pt-BR": optionsPt, "en-US": optionsEn },
  correctIndex,
  explanation: { "pt-BR": explanationPt, "en-US": explanationEn },
});

const card = (
  frontPt: string,
  frontEn: string,
  backPt: string,
  backEn: string,
): StarterFlashcard => ({
  front: { "pt-BR": frontPt, "en-US": frontEn },
  back: { "pt-BR": backPt, "en-US": backEn },
});

export const STARTER_PACKS: readonly StarterPack[] = [
  {
    id: "mat-operacoes",
    catalogSubjectId: "matematica",
    catalogModuleId: "mat-basica",
    subjectName: { "pt-BR": "Matemática", "en-US": "Mathematics" },
    moduleName: { "pt-BR": "Matemática básica", "en-US": "Basic mathematics" },
    conceptTitle: {
      "pt-BR": "Operações e expressões: a ordem importa",
      "en-US": "Operations and expressions: order matters",
    },
    concept: {
      "pt-BR":
        "Numa expressão, a ordem em que calculamos muda o resultado. Primeiro resolvemos o que está entre parênteses. Depois vêm multiplicações e divisões, da esquerda para a direita. Só então fazemos adições e subtrações, também da esquerda para a direita. É uma fila com prioridades: em 3 + 4 × 2, a multiplicação passa na frente, então 4 × 2 = 8 e 3 + 8 = 11. Já em (3 + 4) × 2, os parênteses mandam somar primeiro, e o resultado é 14. Guardar essa ordem evita o erro mais comum nas contas do dia a dia e das provas.",
      "en-US":
        "In an expression, the order in which we calculate changes the result. First we solve what is inside parentheses. Then come multiplications and divisions, from left to right. Only after that do we add and subtract, also from left to right. It is a queue with priorities: in 3 + 4 × 2, multiplication goes first, so 4 × 2 = 8 and 3 + 8 = 11. In (3 + 4) × 2, the parentheses tell us to add first, and the result is 14. Remembering this order avoids the most common mistake in everyday calculations and in exams.",
    },
    workedExample: {
      "pt-BR": "Exemplo resolvido: 20 − 3 × 4 → primeiro 3 × 4 = 12 → depois 20 − 12 = 8.",
      "en-US": "Worked example: 20 − 3 × 4 → first 3 × 4 = 12 → then 20 − 12 = 8.",
    },
    trap: {
      "pt-BR":
        "Armadilha: fazer tudo da esquerda para a direita sem olhar a operação. Em 3 + 4 × 2, somar primeiro dá 14 — e está errado.",
      "en-US":
        "Trap: doing everything left to right without looking at the operation. In 3 + 4 × 2, adding first gives 14 — and that is wrong.",
    },
    questions: [
      q(
        "Quanto é 3 + 4 × 2?",
        "What is 3 + 4 × 2?",
        ["14", "11", "24", "10"],
        ["14", "11", "24", "10"],
        1,
        "A multiplicação vem primeiro: 4 × 2 = 8. Depois, 3 + 8 = 11.",
        "Multiplication comes first: 4 × 2 = 8. Then 3 + 8 = 11.",
      ),
      q(
        "Quanto é (10 − 4) ÷ 2?",
        "What is (10 − 4) ÷ 2?",
        ["8", "6", "3", "12"],
        ["8", "6", "3", "12"],
        2,
        "Os parênteses vêm primeiro: 10 − 4 = 6. Depois, 6 ÷ 2 = 3.",
        "Parentheses come first: 10 − 4 = 6. Then 6 ÷ 2 = 3.",
      ),
      q(
        "Uma lanchonete vende 5 sucos a R$ 4 cada e cobra R$ 3 de entrega. Quanto sai o pedido?",
        "A snack bar sells 5 juices at $4 each and charges a $3 delivery fee. How much is the order?",
        ["R$ 35", "R$ 20", "R$ 27", "R$ 23"],
        ["$35", "$20", "$27", "$23"],
        3,
        "Primeiro os sucos: 5 × 4 = 20. Somando a entrega: 20 + 3 = 23.",
        "First the juices: 5 × 4 = 20. Adding delivery: 20 + 3 = 23.",
      ),
      q(
        "Quanto é 2 × (6 − 1)?",
        "What is 2 × (6 − 1)?",
        ["11", "10", "7", "12"],
        ["11", "10", "7", "12"],
        1,
        "Parênteses primeiro: 6 − 1 = 5. Depois, 2 × 5 = 10.",
        "Parentheses first: 6 − 1 = 5. Then 2 × 5 = 10.",
      ),
      q(
        "Quanto é 4 + 12 ÷ 4?",
        "What is 4 + 12 ÷ 4?",
        ["4", "16", "7", "12"],
        ["4", "16", "7", "12"],
        2,
        "A divisão vem primeiro: 12 ÷ 4 = 3. Depois, 4 + 3 = 7.",
        "Division comes first: 12 ÷ 4 = 3. Then 4 + 3 = 7.",
      ),
      q(
        "Maria tinha R$ 30 e comprou 3 cadernos de R$ 6 cada. Com quanto ela ficou?",
        "Maria had $30 and bought 3 notebooks at $6 each. How much did she have left?",
        ["R$ 72", "R$ 18", "R$ 24", "R$ 12"],
        ["$72", "$18", "$24", "$12"],
        3,
        "Os cadernos custam 3 × 6 = 18. Sobram 30 − 18 = 12.",
        "The notebooks cost 3 × 6 = 18. She had 30 − 18 = 12 left.",
      ),
    ],
    flashcards: [
      card(
        "Numa expressão, o que resolvemos primeiro: parênteses, multiplicação ou adição?",
        "In an expression, what do we solve first: parentheses, multiplication, or addition?",
        "Parênteses primeiro; depois multiplicação e divisão; por último adição e subtração.",
        "Parentheses first; then multiplication and division; addition and subtraction last.",
      ),
      card(
        "Quanto é 3 + 4 × 2? Por quê?",
        "What is 3 + 4 × 2? Why?",
        "11 — a multiplicação vem antes da adição: 4 × 2 = 8 e 3 + 8 = 11.",
        "11 — multiplication comes before addition: 4 × 2 = 8 and 3 + 8 = 11.",
      ),
      card(
        "O que os parênteses fazem numa expressão?",
        "What do parentheses do in an expression?",
        "Eles mandam resolver aquela parte primeiro, antes de qualquer outra operação.",
        "They tell us to solve that part first, before any other operation.",
      ),
    ],
  },
  {
    id: "por-ideia-central",
    catalogSubjectId: "portugues",
    catalogModuleId: "por-interpretacao",
    subjectName: { "pt-BR": "Português", "en-US": "Portuguese" },
    moduleName: { "pt-BR": "Interpretação de texto", "en-US": "Reading comprehension" },
    conceptTitle: {
      "pt-BR": "Ideia central: o que o texto realmente afirma",
      "en-US": "Central idea: what the text actually claims",
    },
    concept: {
      "pt-BR":
        "Todo texto tem um assunto, mas a ideia central é o que o autor afirma sobre esse assunto. Os detalhes servem para sustentar essa afirmação, não para substituí-la. Para encontrá-la, pergunte: “o que este texto quer que eu entenda no fim?”. A alternativa certa resume o texto inteiro sem exagerar e sem trazer informação de fora. As erradas costumam repetir um detalhe isolado, exagerar com palavras como sempre, nunca ou todos, ou afirmar algo que o texto não disse. Inferir é concluir a partir de pistas do texto — nunca inventar além delas.",
      "en-US":
        "Every text has a topic, but the central idea is what the author claims about that topic. Details support that claim; they do not replace it. To find it, ask: “what does this text want me to understand in the end?”. The right option sums up the whole text without exaggerating and without bringing in outside information. Wrong options usually repeat an isolated detail, exaggerate with words like always, never, or everyone, or claim something the text never said. Inferring means concluding from clues in the text — never inventing beyond them.",
    },
    workedExample: {
      "pt-BR":
        "Exemplo: “A biblioteca do bairro passou a abrir aos sábados. Em um mês, os empréstimos dobraram.” Ideia central: abrir aos sábados facilitou o acesso dos moradores aos livros. O dobro de empréstimos é o detalhe que sustenta isso.",
      "en-US":
        "Example: “The neighborhood library started opening on Saturdays. In one month, loans doubled.” Central idea: Saturday opening made it easier for residents to reach books. The doubled loans are the detail that supports it.",
    },
    trap: {
      "pt-BR":
        "Armadilha: a alternativa com sempre, nunca ou todos. Se o texto não foi tão absoluto, ela está exagerando — e exagero é erro.",
      "en-US":
        "Trap: the option with always, never, or everyone. If the text was not that absolute, the option is exaggerating — and exaggeration is wrong.",
    },
    questions: [
      q(
        "“A biblioteca do bairro passou a abrir aos sábados. Em um mês, os empréstimos de livros dobraram e as mesas de estudo ficaram cheias.” Qual é a ideia central?",
        "“The neighborhood library started opening on Saturdays. In one month, book loans doubled and the study tables were full.” What is the central idea?",
        [
          "As mesas de estudo da biblioteca são confortáveis.",
          "Abrir aos sábados facilitou o acesso dos moradores à biblioteca.",
          "Todos os moradores do bairro leem livros toda semana.",
          "Bibliotecas deveriam fechar durante a semana.",
        ],
        [
          "The library's study tables are comfortable.",
          "Saturday opening made the library easier for residents to use.",
          "Every resident in the neighborhood reads books every week.",
          "Libraries should close on weekdays.",
        ],
        1,
        "O texto inteiro mostra o efeito de abrir aos sábados. As mesas cheias são um detalhe, e “todos” exagera o que foi dito.",
        "The whole text shows the effect of Saturday opening. The full tables are a detail, and “every” exaggerates what was said.",
      ),
      q(
        "“Trabalhar de casa reduz o tempo no trânsito, mas exige organização: sem horário definido, o trabalho invade a noite.” Qual é a ideia central?",
        "“Working from home cuts commuting time, but it takes organization: without set hours, work spills into the night.” What is the central idea?",
        [
          "Trabalhar de casa é sempre melhor do que ir ao escritório.",
          "O trânsito é o maior problema das cidades.",
          "Trabalhar de casa tem vantagens, mas pede limites de horário.",
          "Quem trabalha de casa nunca descansa.",
        ],
        [
          "Working from home is always better than going to the office.",
          "Traffic is the biggest problem in cities.",
          "Working from home has advantages, but it needs time boundaries.",
          "People who work from home never rest.",
        ],
        2,
        "O texto apresenta um benefício e um cuidado. “Sempre” e “nunca” exageram; o trânsito é só um detalhe.",
        "The text presents a benefit and a caution. “Always” and “never” exaggerate; traffic is only a detail.",
      ),
      q(
        "“Na rua arborizada, os moradores colocam cadeiras na calçada à tarde. Na rua sem árvores, ninguém fica do lado de fora no mesmo horário.” O que se pode inferir?",
        "“On the tree-lined street, residents put chairs on the sidewalk in the afternoon. On the street without trees, nobody stays outside at the same time.” What can be inferred?",
        [
          "A sombra das árvores torna a rua mais agradável à tarde.",
          "Os moradores da rua sem árvores não gostam de conversar.",
          "Cadeiras na calçada são proibidas em ruas sem árvores.",
          "Todas as ruas da cidade deveriam ter calçadas largas.",
        ],
        [
          "Tree shade makes the street more pleasant in the afternoon.",
          "Residents of the treeless street do not like talking.",
          "Chairs on the sidewalk are forbidden on treeless streets.",
          "Every street in the city should have wide sidewalks.",
        ],
        0,
        "A comparação entre as duas ruas é a pista: onde há sombra, as pessoas ficam fora. As outras opções inventam além do texto.",
        "The comparison between the two streets is the clue: where there is shade, people stay outside. The other options invent beyond the text.",
      ),
      q(
        "“Depois que a coleta seletiva passou a recolher vidro às terças, os cacos nas calçadas do bairro quase sumiram.” Qual é a ideia central?",
        "“After selective collection started picking up glass on Tuesdays, shards on the neighborhood sidewalks nearly disappeared.” What is the central idea?",
        [
          "Vidro é o material mais perigoso do lixo.",
          "A coleta de vidro melhorou a limpeza das calçadas.",
          "Todos os bairros têm coleta seletiva às terças.",
          "Calçadas deveriam ser lavadas toda semana.",
        ],
        [
          "Glass is the most dangerous material in trash.",
          "Glass collection improved sidewalk cleanliness.",
          "Every neighborhood has selective collection on Tuesdays.",
          "Sidewalks should be washed every week.",
        ],
        1,
        "O texto liga a coleta de vidro ao sumiço dos cacos. As outras opções generalizam ou falam do que não foi dito.",
        "The text links glass collection to the shards disappearing. The other options generalize or say what was not said.",
      ),
      q(
        "“Ler dez minutos por dia parece pouco, mas, em um ano, são mais de sessenta horas de leitura — vários livros inteiros.” Qual é a ideia central?",
        "“Reading ten minutes a day seems like little, but over a year it adds up to more than sixty hours of reading — several whole books.” What is the central idea?",
        [
          "Livros longos são melhores do que livros curtos.",
          "Ninguém consegue ler por mais de dez minutos.",
          "Pequenos hábitos diários somam um resultado grande.",
          "Ler à noite é o melhor horário para estudar.",
        ],
        [
          "Long books are better than short books.",
          "Nobody can read for more than ten minutes.",
          "Small daily habits add up to a big result.",
          "Night is the best time to study.",
        ],
        2,
        "O contraste entre “parece pouco” e o total do ano é a afirmação central do texto.",
        "The contrast between “seems like little” and the yearly total is the text's central claim.",
      ),
      q(
        "“Com a faixa exclusiva, o ônibus passou a atravessar a avenida em metade do tempo, mesmo no horário de pico.” O que se pode inferir?",
        "“With the exclusive lane, the bus now crosses the avenue in half the time, even at rush hour.” What can be inferred?",
        [
          "Carros foram proibidos na avenida.",
          "A faixa exclusiva deixou o ônibus mais rápido e previsível.",
          "Todos os passageiros preferem ônibus a carro.",
          "O horário de pico acabou na cidade.",
        ],
        [
          "Cars were banned from the avenue.",
          "The exclusive lane made the bus faster and more predictable.",
          "Every passenger prefers the bus to a car.",
          "Rush hour ended in the city.",
        ],
        1,
        "Metade do tempo mesmo no pico é a pista de rapidez e previsibilidade. As outras opções vão além do texto.",
        "Half the time even at rush hour is the clue to speed and predictability. The other options go beyond the text.",
      ),
    ],
    flashcards: [
      card(
        "Qual é a diferença entre assunto e ideia central de um texto?",
        "What is the difference between a text's topic and its central idea?",
        "Assunto é sobre o que o texto fala; ideia central é o que o autor afirma sobre esse assunto.",
        "The topic is what the text is about; the central idea is what the author claims about it.",
      ),
      card(
        "Que palavras costumam denunciar uma alternativa exagerada?",
        "Which words usually give away an exaggerated option?",
        "Sempre, nunca, todos, ninguém — se o texto não foi tão absoluto, a alternativa está errada.",
        "Always, never, everyone, nobody — if the text was not that absolute, the option is wrong.",
      ),
      card(
        "O que é inferir a partir de um texto?",
        "What does it mean to infer from a text?",
        "Concluir algo a partir das pistas que o texto dá, sem inventar informação de fora.",
        "Concluding something from the clues the text gives, without inventing outside information.",
      ),
    ],
  },
  {
    id: "pef-inferencia",
    catalogSubjectId: "portugues-ef",
    catalogModuleId: "pef-leitura",
    subjectName: { "pt-BR": "Português", "en-US": "Portuguese" },
    moduleName: { "pt-BR": "Leitura e interpretação", "en-US": "Reading comprehension" },
    conceptTitle: {
      "pt-BR": "Ideia principal e inferência: ler como detetive",
      "en-US": "Main idea and inference: reading like a detective",
    },
    concept: {
      "pt-BR":
        "A ideia principal é o que o texto conta de mais importante. Os detalhes são as partes menores que ajudam a entender essa ideia. Inferir é descobrir algo que o texto não fala diretamente, usando as pistas que ele deixa — como um detetive. Se um personagem chega com o tênis molhado e o guarda-chuva pingando, você infere que choveu no caminho, mesmo sem a palavra chuva aparecer. Para acertar, pergunte: “o que aconteceu? por quê?”. A resposta certa cabe no texto inteiro e usa só as pistas dele, sem inventar coisas novas.",
      "en-US":
        "The main idea is the most important thing the text tells us. Details are the smaller parts that help us understand that idea. Inferring means discovering something the text does not say directly, using the clues it leaves — like a detective. If a character arrives with wet sneakers and a dripping umbrella, you infer it rained on the way, even if the word rain never appears. To get it right, ask: “what happened? why?”. The right answer fits the whole text and uses only its clues, without inventing new things.",
    },
    workedExample: {
      "pt-BR":
        "Exemplo: “Léo entrou sacudindo o guarda-chuva e deixou pegadas molhadas no chão.” O texto não diz “choveu”, mas as pistas mostram: estava chovendo quando Léo chegou.",
      "en-US":
        "Example: “Leo came in shaking his umbrella and left wet footprints on the floor.” The text does not say “it rained”, but the clues show it: it was raining when Leo arrived.",
    },
    trap: {
      "pt-BR":
        "Armadilha: escolher um detalhe pequeno do texto ou inventar algo que as pistas não mostram. A resposta certa combina com o texto inteiro.",
      "en-US":
        "Trap: picking a small detail from the text or inventing something the clues do not show. The right answer matches the whole text.",
    },
    questions: [
      q(
        "“Léo entrou sacudindo o guarda-chuva e deixou pegadas molhadas no chão da sala.” O que dá para inferir?",
        "“Leo came in shaking his umbrella and left wet footprints on the classroom floor.” What can we infer?",
        [
          "Léo gosta de brincar na chuva.",
          "Estava chovendo quando Léo chegou.",
          "A sala estava sendo lavada.",
          "Léo comprou um guarda-chuva novo.",
        ],
        [
          "Leo likes playing in the rain.",
          "It was raining when Leo arrived.",
          "The classroom was being washed.",
          "Leo bought a new umbrella.",
        ],
        1,
        "Guarda-chuva sacudindo e pegadas molhadas são as pistas: choveu no caminho de Léo.",
        "A shaken umbrella and wet footprints are the clues: it rained on Leo's way.",
      ),
      q(
        "“Os alunos da escola plantaram alface e tomate na horta. Toda semana, uma turma rega as plantas e anota quanto elas cresceram.” Qual é a ideia principal?",
        "“The school students planted lettuce and tomatoes in the garden. Every week, one class waters the plants and writes down how much they grew.” What is the main idea?",
        [
          "Alface cresce mais rápido do que tomate.",
          "A horta fica perto da quadra da escola.",
          "Os alunos cuidam da horta e acompanham o crescimento das plantas.",
          "Regar plantas é a tarefa mais difícil da escola.",
        ],
        [
          "Lettuce grows faster than tomatoes.",
          "The garden is near the school court.",
          "The students care for the garden and track how the plants grow.",
          "Watering plants is the hardest task at school.",
        ],
        2,
        "O texto inteiro fala dos alunos cuidando da horta. As outras opções falam de detalhes que nem aparecem.",
        "The whole text is about students caring for the garden. The other options mention details that do not even appear.",
      ),
      q(
        "“Ana fechou o livro, bocejou duas vezes e apagou a luz do quarto.” O que dá para inferir?",
        "“Ana closed her book, yawned twice, and turned off her bedroom light.” What can we infer?",
        [
          "Ana não gostou do livro.",
          "Ana está com sono e vai dormir.",
          "A luz do quarto quebrou.",
          "Ana terminou de ler o livro inteiro.",
        ],
        [
          "Ana did not like the book.",
          "Ana is sleepy and is going to sleep.",
          "The bedroom light broke.",
          "Ana finished reading the whole book.",
        ],
        1,
        "Bocejar e apagar a luz são pistas de sono. O texto não diz se ela gostou ou terminou o livro.",
        "Yawning and turning off the light are clues of sleepiness. The text does not say whether she liked or finished the book.",
      ),
      q(
        "“O gato miava ao lado da tigela vazia e olhava para a porta da cozinha.” O que dá para inferir?",
        "“The cat meowed beside its empty bowl and looked toward the kitchen door.” What can we infer?",
        [
          "O gato quer sair para passear.",
          "O gato está com fome e espera comida.",
          "O gato perdeu a tigela.",
          "O gato não gosta da cozinha.",
        ],
        [
          "The cat wants to go for a walk.",
          "The cat is hungry and waiting for food.",
          "The cat lost its bowl.",
          "The cat does not like the kitchen.",
        ],
        1,
        "Tigela vazia, miado e olhar para a cozinha são as pistas de fome.",
        "An empty bowl, meowing, and looking at the kitchen are the clues of hunger.",
      ),
      q(
        "“O time treinou chutes a gol todos os dias da semana. No sábado, venceu o jogo por 3 a 0.” Qual é a ideia principal?",
        "“The team practiced shooting at goal every day of the week. On Saturday, it won the game 3 to 0.” What is the main idea?",
        [
          "O jogo de sábado foi o mais difícil do ano.",
          "Treinar durante a semana ajudou o time a vencer.",
          "Chutar a gol é a única coisa importante no futebol.",
          "O outro time não treinou nada.",
        ],
        [
          "Saturday's game was the hardest of the year.",
          "Practicing during the week helped the team win.",
          "Shooting at goal is the only important thing in soccer.",
          "The other team did not practice at all.",
        ],
        1,
        "O texto liga o treino da semana à vitória. Não diz nada sobre o outro time nem sobre o jogo ser o mais difícil.",
        "The text links the week's practice to the win. It says nothing about the other team or the game being the hardest.",
      ),
      q(
        "“Na biblioteca, os alunos falavam baixinho e viravam as páginas com cuidado.” O que dá para inferir?",
        "“In the library, the students spoke softly and turned pages carefully.” What can we infer?",
        [
          "Os alunos estavam com medo da bibliotecária.",
          "Os livros da biblioteca são muito velhos.",
          "Os alunos respeitavam o silêncio do lugar.",
          "Ninguém gostava de ler na biblioteca.",
        ],
        [
          "The students were afraid of the librarian.",
          "The library books are very old.",
          "The students respected the quiet of the place.",
          "Nobody liked reading in the library.",
        ],
        2,
        "Falar baixinho e cuidar das páginas mostram respeito pelo silêncio. Medo e idade dos livros não aparecem no texto.",
        "Speaking softly and handling pages carefully show respect for the quiet. Fear and the books' age do not appear in the text.",
      ),
    ],
    flashcards: [
      card(
        "O que é a ideia principal de um texto?",
        "What is the main idea of a text?",
        "É o que o texto conta de mais importante; os detalhes ajudam a entender essa ideia.",
        "It is the most important thing the text tells us; details help us understand that idea.",
      ),
      card(
        "O que significa inferir?",
        "What does inferring mean?",
        "Descobrir algo que o texto não fala direto, usando as pistas que ele deixa.",
        "Discovering something the text does not say directly, using the clues it leaves.",
      ),
      card(
        "Um personagem chega com o tênis molhado e o guarda-chuva pingando. O que você infere?",
        "A character arrives with wet sneakers and a dripping umbrella. What do you infer?",
        "Que choveu no caminho dele — as pistas mostram, mesmo sem a palavra chuva.",
        "That it rained on their way — the clues show it, even without the word rain.",
      ),
    ],
  },
];

export function starterPackById(id: string): StarterPack | null {
  return STARTER_PACKS.find((pack) => pack.id === id) ?? null;
}
