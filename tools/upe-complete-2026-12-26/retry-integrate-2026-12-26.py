#!/usr/bin/env python3
"""Integrate the 2026-12-26 UPE retry into chunk 17 (local only).

Gabriel authorized retrying only the 4 partial catalog entries
(3 physical booklets): 2026 SSA2 dia 2, 2025 SSA3 dia 1
(Ingles/Espanhol) and 2022 SSA2 dia 2. Candidate rows come from
~/workspace/upe-retry-*/ (visual transcription of the official
scans / official UPE mirror text). Contaminated neighbours found
by the retry are repaired here by the same visual transcription
of the rendered official pages -- never invented text:

- 2026 SSA2 dia 2: Q26/Q34 (swallowed Q27/Q35), Q28 (leaked
  "Dados:" in alternatives, subject quimica -> fisica), Q36
  (fallback alternatives C/D).
- 2025 SSA3 dia 1: Q10/Q11 corrupted, Q12/Q13/Q14 holding the
  content of Q14/Q15/Q16 shifted with wrong keys (replaced by
  the true Q12/Q13/Q14; candidates supply Q15/Q16), Ingles
  Q18/Q20/Q22/Q23 and Espanhol Q18/Q19/Q20 contaminated.
- 2022 SSA2 dia 2: only the 7 text-complete mirror slots
  (Q31, Q33, Q36, Q39 NULA, Q41, Q42, Q46); the 9
  figure-dependent slots stay missing until the official
  mirror binary can be downloaded for crops.

Dry-run by default; --write rewrites chunk-17.ts and the 2022
manifest entry (durationMinutes=240 from the mirror cover).
No push/build/publication is done or implied.
"""
import base64
import gzip
import hashlib
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SEED = ROOT / "apps/mobile/src/practice/question-seed"
FIGDIR = ROOT / "figures"
WS = Path.home() / "workspace"
GABARITO = json.load(open(Path(__file__).parent / "gabarito.json"))

FIG = "https://raw.githubusercontent.com/ImGxbs/goStudy/main/{}.webp"


def fig(sha, w, h):
    return f"![figura|{w}x{h}]({FIG.format(sha)})"


# New crops made for the neighbour repairs (official PDF page
# image rects, WebP q82 like assemble.py; files in figures/).
HQ_Q11 = fig("0f0b194b3f8629c06155141d125864213607bc88c0dc44e6ed4a7e13c3912cb2", 1201, 716)
PERSONAGENS = fig("cd206b6d366043940cbcc51ecadf0522775591efb6e9093152d2c0a11c457f2f", 1201, 210)
TEXT18 = fig("8813755cbdb94b9113556675047d884f7fc0ae4439c30602a260b634b2c3282f", 1093, 304)
TEXT19 = fig("535b68f6af3bf31d2064b623cb8f3d0634c7e7dc2f46d1342164be88e4e257af", 1085, 290)
TEXT20 = fig("7e7816eab5ef057f2e653a49ea097d45e21ffe2f1a628fbe7e1e990c781d791b", 1112, 357)
GRAFICO_Q28 = fig("87935859695a624dbd2ccf42717258e40feaad9118e185a2d401c57d67b9f9dc", 474, 319)
HIPOFISE_Q34 = fig("233e0da56350ea50cc595b78aa9fbc88300cb8b27fc8424f00cd5429c7abab6c", 830, 580)

NOTE_2025 = (
    "Prova completa reextraída do caderno oficial UPE SSA3 2025 dia 1 + gabarito "
    "definitivo oficial (2026-12-26); matéria: {materia}; caderno escaneado, "
    "vizinha contaminada/deslocada pelo OCR reparada por transcrição visual da "
    "página oficial no retry de 2026-12-26"
)
NOTE_2026 = (
    "Prova completa reextraída do caderno oficial UPE SSA2 2026 dia 2 + gabarito "
    "definitivo oficial (2026-12-26); matéria: {materia}; caderno escaneado, "
    "vizinha contaminada pelo OCR reparada por transcrição visual da página "
    "oficial no retry de 2026-12-26"
)

# ---------------------------------------------------------------- 2025 base
INTRO_11 = (
    "De volta ao campo das artes, podemos perceber como alguns escritores têm "
    "habilidades especiais de brincar com a língua portuguesa, ou mesmo de se "
    "expressar nesse idioma marcando uma identidade própria. Leia, a seguir, o "
    "**Texto 11**, trecho de uma **novela**, do **campo artístico-literário**."
)
TEXTO11 = (
    "[...] Comovido, ele pressentia que estava assistindo ao nascimento de uma "
    "dessas cantigas migradoras, que pousam no coração do povo: que as violas e "
    "os cegos vendem pelas estradas. Até ao seu Juca, seu pai, ou mesmo a um "
    "sujeito rústico braçal, como aquele Ivo, ali defronte, se embaciavam os "
    "olhos, quase de cai lágrimas. — “Importante... Importante...” — afirmava o "
    "senhor Alquist, sisudo subitamente, desejando que lhe traduzissem o texto "
    "*digestim ac districtim*, para o anotar. Sem apreender embora o inteiro "
    "sentido, de fora aquele pudera perceber o profundo do bafo, da força "
    "melodiã e do sobressalto que o verso transmuz da pedra das palavras. E seo "
    "Jujuca pedia ao Laudelim que recantasse e acompanhasse em surdina, e ia "
    "explicando. Tarefa que se levava, pois o senhor Alquist queria comentar "
    "muito, em inglês ou em francês, ou mesmo em seus cacos de português, "
    "quando não se ajudando com termos em grego ou latim. — “Digno! Digno! "
    "Como na saga de Hrold filho de Helgi, Hrolf o Liberal: ainda era menino, "
    "quando Helgi morreu, e ele subiu ao trono da Dinamarca...” Referia: — “Ah, "
    "está em Saxo Grammaticus! Ou quando o outro, Hrolf Kraki, entrou na "
    "peleja: foi como um rio estua no mar — ele simultâneo, a todo átimo "
    "pronto na espada, qual com os bífidos cascos o veado se atira... Está em "
    "Saxo Grammaticus...” [...].\n\n"
    "ROSA, João Guimarães. *O recado do morro*. São Paulo: Global, 2021. p. 79-80."
)
INTRO_12 = (
    "Também tem a língua uma função utilitária de transmissão de histórias e "
    "informações. A escritora Carolina Maria de Jesus nota isso numa das "
    "passagens da obra *Quarto de Despejo*, um **diário**, do **campo "
    "artístico-literário**, reproduzido no **Texto 12**, a seguir."
)
TEXTO12 = (
    "***21 DE JULHO*** [...] Enquanto as roupas corava eu sentei na calçada "
    "para escrever. Passou um senhor e perguntou-me:\n"
    "— O que escreve?\n"
    "— Todas as lambanças que pratica os favelados, estes projetos de gente "
    "humana. [...]\n"
    "Olhou as crianças ao meu redor e perguntou:\n"
    "— Estes filhos são seus?\n"
    "Olhei as crianças. Meu, era apenas dois. Mas como todas eram da mesma "
    "cor, afirmei que sim.\n"
    "— Seu marido onde trabalha?\n"
    "— Não tenho marido, e nem quero! [...]\n"
    "— É muito filho para sustentar.\n"
    "Ele abriu a carteira. Pensei: agora ele vai dar dinheiro a qualquer uma "
    "destas crianças pensando que todas são meus filhos. Fui imprudente "
    "mentindo.\n"
    "Mas a minha filha Vera Eunice ergueu o braço e disse:\n"
    "— Dá, eu té. Compá papato.\n"
    "Eu disse:\n"
    "— Ela está dizendo que quer o dinheiro para comprar sapatos.\n"
    "Ele disse:\n"
    "— Dá para sua mãe. [...]\n"
    "Em poucos minutos o boato circulou que a Vera ganhou cem cruzeiros. E "
    "pensei na eficiência da língua humana para transmitir uma notícia. As "
    "crianças aglomerava-se. Eu levantei e fui sentar perto da casa de D. "
    "Mariana. E lhe pedir um pouco de café. Já habituei beber café na casa do "
    "Seu Lino. Tudo que eu peço a eles emprestado, eles empresta. Quando eu "
    "vou pagar, não recebem.\n\n"
    "JESUS, Carolina Maria de. *Quarto de despejo: diário de uma favelada*. "
    "10. ed. São Paulo: Ática, 2014. p. 23-24."
)
INTRO_13_14 = (
    "Língua e política estão intimamente relacionadas nas dinâmicas sociais, "
    "tanto que muitos dos pontos de vista que temos sobre a língua refletem "
    "nossa posição política em sociedade. É até difícil imaginar, mas há quem "
    "acredite que consiga controlar os usos da língua por seus falantes, "
    "inclusive por meios jurídicos, como é o caso do **Texto 13**, um "
    "**Projeto de Lei**. Ao mesmo tempo, há quem reflita de maneira mais "
    "consciente sobre a identidade linguística do brasileiro, como vemos no "
    "**Texto 14**, um trecho de **ensaio**. Ambos os textos circulam no "
    "**campo de atuação na vida pública**."
)
TEXTO13 = (
    "PROJETO DE LEI N. 5198, DE 2020\n\n"
    "Veda expressamente a instituições de ensino e bancas examinadoras de "
    "seleções e concursos públicos a utilização, em currículos escolares e "
    "editais, de novas formas de flexão de gênero e de número das palavras da "
    "língua portuguesa, em contrariedade às regras gramaticais consolidadas.\n\n"
    "O CONGRESSO NACIONAL decreta:\n"
    "Art. 1º É vedado a todas instituições de ensino no Brasil, "
    "independentemente do nível de atuação e da natureza pública ou privada, "
    "bem como a bancas examinadoras de seleções e concursos públicos, inovar, "
    "em seus currículos escolares e editais, novas formas de flexão de gênero "
    "e de número das palavras da língua portuguesa, em contrariedade às "
    "regras gramaticais consolidadas e nacionalmente ensinadas.\n"
    "Parágrafo único. Nos ambientes formais de ensino e educação, é vedado o "
    "emprego de linguagem que, corrompendo as regras gramaticais, pretendam "
    "se referir a gênero neutro, inexistente na língua portuguesa.\n"
    "Art. 2º Esta Lei entra em vigor na data da sua publicação.\n"
    "[...]\n\n"
    "Disponível em: https://www.camara.leg.br/proposicoesWeb/. Acesso em: 17 ago. 2024."
)
TEXTO14 = (
    "Enquanto isso, no Brasil dos anos 2020, acontece um surpreendente "
    "processo de negação identitária. Os próprios símbolos de nação impostos "
    "pelo colonialismo, como a bandeira nacional (que em qualquer republiqueta "
    "simboliza um baluarte de identidade), foram apropriados por um grupo de "
    "pessoas tão autoritárias que impedem que outros compartilhem deles. "
    "Trata-se de um clube com especial apreço por armas, uma série de "
    "preconceitos e toda sorte de fundamentalismos. Seria um novo escândalo "
    "capitalista essa privatização dos símbolos pátrios? Uma boa maneira de "
    "confrontá-los é questionando a verdade colonial: “Minha pátria, minha "
    "língua”. Caetano Veloso tem uma canção que diz: “A língua é minha pátria/ "
    "E eu não tenho pátria, tenho mátria/ E eu quero frátria”. Então, como "
    "quéchua é uma língua continental, viva a Pacha Mama e abaixo os "
    "nacionalismos! *Estamos cambiando, hay que cambiar el mundo*, mesmo que "
    "essa mudança também passe pelas experiências limitadas da democracia.\n\n"
    "KRENAK, Ailton. *Futuro ancestral*. São Paulo: Companhia das Letras, "
    "2022. p. 87-88."
)
INTRO_15_16 = (
    "Língua também é palavra. E a palavra significa muito na vida do ser "
    "humano, que estabelece com ela múltiplas relações. Na literatura, isso se "
    "potencializa, como vamos ler nos **Textos 15 e 16**, excertos de "
    "**romances**, do **campo artístico-literário**."
)
TEXTO15 = (
    "O tempo passava, a menina crescia e não se acostumava com o próprio "
    "nome. Continuava achando o nome vazio, distante. Quando aprendeu a ler e "
    "a escrever, foi pior ainda, ao descobrir o acento agudo de Ponciá. Às "
    "vezes num exercício de autoflagelo ficava a copiar o nome e a repeti-lo, "
    "na tentativa de se achar, de encontrar o seu eco. E era tão doloroso "
    "quando grafava o acento. Era como se estivesse lançando sobre si mesma "
    "uma lâmina afiada a torturar-lhe o corpo. Ponciá Vicêncio sabia que o "
    "sobrenome dela tinha vindo desde antes do avô de seu avô, o homem que "
    "ela havia copiado de sua memória para o barro e que a mãe não gostava de "
    "encarar. O pai, a mãe, todos continuavam Vicêncio. Na assinatura dela a "
    "reminiscência do poderio do senhor, um tal coronel Vicêncio. O tempo "
    "passou deixando a marca daqueles que se fizeram donos das terras e dos "
    "homens. E Ponciá? De onde teria surgido Ponciá? Por quê? Em que memória "
    "do tempo estaria escrito o significado do nome dela? Ponciá Vicêncio era "
    "para ela um nome que não tinha dono.\n\n"
    "EVARISTO, Conceição. *Ponciá Vicêncio*. 3. ed. Rio de Janeiro: Pallas, "
    "2021. p. 26-27."
)

TEXTO17_ESP = (
    "**Machirulo, no binario, VAR y perreo entre las nuevas palabras que "
    "incluyó la RAE**\n"
    "Redacción Clarín – 29/11/23\n\n"
    "El Diccionario de la Lengua Española (DLE) presentó una actualización "
    "desde este martes al incorporar 4.381 operaciones, entre palabras "
    "nuevas, artículos, variaciones o supresiones. Por primera vez, además, "
    "se incorporaron sinónimos y antónimos.\n"
    "Según la actualización presentada por el director de la Real Academia "
    "Española (RAE), machirulo, big data, cookie, no binario, VAR y perreo; "
    "son algunas de las nuevas palabras incorporadas a la versión electrónica "
    "23.7 del Diccionario, que sumó por primera vez en la historia sinónimos "
    "y antónimos.\n"
    "Las nuevas voces que incorporó la RAE a su diccionario proceden de "
    "ámbitos tan diversos como la ciencia, las nuevas tecnologías, la "
    "gastronomía, el deporte o el derecho. La RAE define a **machirulo** como "
    "\"una persona, especialmente hombre, que exhibe una actitud machista\". "
    "Dicha palabra había tomado notoriedad cuando Cristina Kirchner la usó en "
    "2018 para responderle a Mauricio Macri luego del mensaje presidencial "
    "para que los legisladores peronistas no se dejen llevar por \"las locuras "
    "que impulsa\" la por entonces senadora.\n"
    "En el ámbito de la sexualidad agrega los términos ***no binario*** "
    "(dicho de una persona, que no percibe su identidad de género en términos "
    "binarios de hombre o mujer) y **disforia de género** (angustia o "
    "malestar persistente en una persona causados por la falta de "
    "correspondencia entre su sexo biológico y su identidad de género).\n"
    "También se incorporó un término ya conocido en ámbito deportivo como "
    "**videoarbitraje** o su acrónimo **VAR** (sistema de vídeo empleado como "
    "ayuda del árbitro, que permite volver a ver una jugada que acaba de "
    "ocurrir); mientras que de la música llegan los términos **chundachunda** "
    "(música fuerte) y **perreo** (baile que se ejecuta a ritmo de reguetón, "
    "con eróticos movimientos de caderas, y en el que, cuando se baila por "
    "parejas, el hombre se coloca habitualmente detrás de la mujer con los "
    "cuerpos muy juntos).\n"
    "Algunas curiosidades de palabras nuevas destacadas por el director de la "
    "RAE en la rueda de prensa de presentación de esta actualización son "
    "*crack*, en la acepción de persona que destaca especialmente en algo, "
    "**tóxico** (influencia nociva sobre alguien).\n\n"
    "Disponible en: https://www.clarin.com/cultura/. Acceso en: 10 mayo 2024. Adaptado."
)
TEXTO18_ESP = (
    "El 12 de octubre de 1492, Cristóbal Colón escribió en su diario que él "
    "quería llevarse algunos indios a España *para que aprendan a hablar* "
    "(“que deprendan hablar”). Cinco siglos después, el 12 de octubre de "
    "1989, en una corte de justicia de los Estados Unidos, un indio mixteco "
    "fue considerado retardado mental (“mentally retarded”) porque no hablaba "
    "correctamente la lengua castellana. Ladislao Pastrana, mexicano de "
    "Oaxaca, bracero ilegal en los campos de California, iba a ser encerrado "
    "de por vida en un asilo público. Pastrana no se entendía con la "
    "intérprete española y el psicólogo diagnosticó un *claro déficit "
    "intelectual*. Finalmente, los antropólogos aclararon la situación: "
    "Pastrana se expresaba perfectamente en su lengua, la lengua mixteca, que "
    "hablan los indios herederos de una alta cultura que tiene más de dos mil "
    "años de antigüedad.\n\n"
    "GALEANO, Eduardo. **Ser como ellos y otros artículos**. Madrid: Siglo XXI "
    "de España Editores, 1992, p. 18, cursivas del autor. Adaptado"
)


def repairs_2025(text17_ing):
    """slot -> (prompt, options, correct, subject, secondary, materia_note)"""
    return {
        "q010": (
            f"{INTRO_11}\n\n**Texto 11**\n\n{TEXTO11}\n\n"
            "No **Texto 11**, excerto da novela *O recado do morro*, de "
            "Guimarães Rosa, há o momento em que o personagem Laudelim compõe "
            "uma cantiga para desvendar o mistério da história, o que causa "
            "reação de admiração pelo naturalista estrangeiro que acompanha o "
            "grupo viajante. A menção a várias línguas serve para",
            [
                "deixar o texto mais rico linguisticamente pelo uso dos estrangeirismos.",
                "caracterizar o personagem Ouquist como um homem de muita cultura.",
                "marcar a passagem do tempo pela inclusão de novos personagens.",
                "modificar o foco narrativo a partir da visão do personagem seo Jujuca.",
                "inserir novos fatos para desvendar o misterioso recado do morro.",
            ],
            1, "portugues", "literatura", "leitura editorial restrita à área (linguagens)",
        ),
        "q011": (
            f"{INTRO_12}\n\n**Texto 12**\n\n{TEXTO12}\n\n"
            "É muito comum encontrarmos obras literárias sendo adaptadas para "
            "outros formatos, no teatro, no cinema, em quadrinhos. Foi o caso "
            "da obra reproduzida no **Texto 12**, que ganhou uma versão em "
            "quadrinhos elaborada por artistas negras, num processo denominado "
            "*quadrinização literária*. O trecho que acabamos de ler foi "
            "transformado em HQ na cena que vemos a seguir:\n\n"
            f"{HQ_Q11}\n\n"
            "Disponível em: https://www.terra.com.br/byte/quarto-de-despejo-"
            "ganha-versao-em-hq-ilustrada-por-artistas-negras Acesso em: 18 ago. 2024.\n\n"
            "Sobre o processo de retextualização do **Texto 12** para os "
            "quadrinhos, assinale a alternativa **CORRETA**.",
            [
                "Na leitura da versão original, a indicação do espaço da narrativa, feita logo no início do texto, é suficiente para ambientar os fatos, enquanto, na adaptação, a ambientação é percebida pelo enquadre da cena nos elementos externos ao diálogo.",
                "Na narrativa adaptada nos quadrinhos, podemos acompanhar o direcionamento do olhar da autora-personagem, que muda da leitura do livro para o diálogo com o vizinho, o que fica marcado, no texto original, pela troca dos sinais de pontuação.",
                "Na versão em quadrinhos, há o preenchimento de algumas lacunas que não são fornecidas na versão original, como as expressões faciais da protagonista-autora e suas vestimentas, o que corresponde a uma intervenção na leitura dos fatos narrados.",
                "Na versão original, temos acesso aos diálogos na íntegra, facilitando o entendimento da cena, o que não acontece na versão dos quadrinhos, na qual cortes de falas prejudicam a compreensão de que a filha da protagonista ganhou uma ajuda financeira.",
                "Na versão retextualizada para os quadrinhos, a narração de Carolina Maria de Jesus é fielmente mantida, sem cortes, mostrando a fidelidade da adaptação ao texto original e ajudando o leitor a entender melhor a transição dos fatos narrados no diário.",
            ],
            2, "portugues", "literatura", "leitura editorial restrita à área (linguagens)",
        ),
        "q012": (
            f"{INTRO_13_14}\n\n**Texto 13**\n\n{TEXTO13}\n\n"
            "Apesar de apresentar problemas no que se refere à norma de "
            "referência da língua e dispor sobre uma matéria que não pode ser "
            "controlada por lei, o **Texto 13** foi escrito cumprindo as "
            "regularidades de seu gênero, um Projeto de Lei. Por ser um texto "
            "normativo da esfera política, há, nesse Projeto, algumas "
            "estruturas gramaticais que expressam uma modalidade de obrigação, "
            "como, por exemplo,",
            [
                "o verbo “Veda” e o adjetivo “consolidadas”.",
                "o advérbio “expressamente” e o verbo “decreta”.",
                "o pronome “todas” e o advérbio “independentemente”.",
                "o substantivo “contrariedade” e o pronome “Esta”.",
                "o adjetivo “inexistente” e o substantivo “vigor”.",
            ],
            1, "portugues", None, "leitura editorial restrita à área (linguagens)",
        ),
        "q013": (
            f"{INTRO_13_14}\n\n**Texto 14**\n\n{TEXTO14}\n\n"
            "Nesse trecho da obra *Futuro ancestral*, o imortal da ABL Ailton "
            "Krenak apresenta-se contrário a uma posição ideológica que ele "
            "considera negação identitária. Para combater essa visão de mundo, "
            "o autor do **Texto 14** propõe o/a",
            [
                "ressignificação dos símbolos de nacionalidade.",
                "ampliação das experiências locais com a democracia.",
                "incorporação de ideais estrangeiros pela sociedade.",
                "oposição rígida entre o colonialismo e o nacionalismo.",
                "resgate de alguns dos símbolos da nação brasileira.",
            ],
            0, "portugues", None, "leitura editorial restrita à área (linguagens)",
        ),
        "q014": (
            f"{INTRO_15_16}\n\n**Texto 15**\n\n{TEXTO15}\n\n"
            "A leitura do **Texto 15** nos apresenta questionamentos que "
            "perfazem todo o enredo do romance *Ponciá Vicêncio*, de Conceição "
            "Evaristo. Nessa passagem, temos acesso aos sentimentos da "
            "protagonista a respeito dos significados de seu nome, "
            "constituindo-se num discurso de invisibilização que orienta o "
            "enredo da história. Em perspectiva afrocentrada, ou seja, tendo "
            "como foco nossas matrizes culturais negro-africanas, esses "
            "questionamentos significam o/a",
            [
                "reconhecimento de um passado ancestral de Ponciá.",
                "pertencimento da herança cultural de matriz africana.",
                "autoafirmação da personagem sobre seu lugar de fala.",
                "busca pela verdadeira raiz identitária da protagonista.",
                "descoberta de seus antepassados na cena narrativa.",
            ],
            3, "literatura", "portugues", "leitura editorial restrita à área (linguagens)",
        ),
        "ingles-q018": (
            f"{text17_ing}\n\nDe acordo com o **Text 17**, é **CORRETO** afirmar que,",
            [
                "no mundo inteiro, homens e mulheres chegaram a um grande desenvolvimento no âmbito profissional, mas há um alto percentual de mulheres que trabalham um turno extra para se manter em seu posto de trabalho.",
                "nos países desenvolvidos, principalmente, as mulheres obtiveram mais progressos que os homens, por isso são elas que respondem pelas decisões mais difíceis no gerenciamento de crises dentro das empresas.",
                "nos locais de trabalho, em todo o mundo, as mulheres dominam carreiras que exigem uma enorme quantidade de trabalho emocional, tarefa não aclamada e quase invisível de administrar, pois envolve sentimentos de outras pessoas.",
                "em alguns locais de trabalho, a exemplo de escolas, hospitais e empresas de cosméticos, as mulheres se tornaram líderes em razão da capacidade comprovada que elas têm de lidar melhor com as emoções.",
                "nas empresas chamadas “melhor local para trabalhar”, são as mulheres que suportam o maior peso do trabalho, administrando, em turnos extras, setores que vão do financeiro aos recursos humanos.",
            ],
            2, "ingles", None, "faixa estrutural do caderno",
        ),
        "ingles-q020": (
            f"{text17_ing}\n\n"
            "In the excerpt ‘(...) *but on television or in a book you're "
            "being read as a child, **who is the nurse? Who is the teacher? "
            "Who's the scientist and the firefighter?***’ (6th paragraph), "
            "the questions were asked in order to",
            [
                "show satisfaction and acknowledgment.",
                "bring about urgent change in today's society.",
                "compare carriers and strength of the women.",
                "find out answers that only good readers have.",
                "stimulate a reflection and support the argument.",
            ],
            4, "ingles", None, "faixa estrutural do caderno",
        ),
        "ingles-q022": (
            "Informações importantes para a leitura das tiras cômicas a seguir.\n\n"
            f"{PERSONAGENS}\n\n**Text 18**\n\n{TEXT18}\n\n"
            "Disponível em: https://br.pinterest.com/pin/51439620723132363/. "
            "Acesso em: 20 jun. 2024.\n\n"
            f"**Text 19**\n\n{TEXT19}\n\n"
            "Disponível em: https://www.reddit.com/r/dilbert/comments/618brj/"
            "wally_gets_promoted_dilbert_comic_strip_on/. Acesso em: 20 jun. 2024.\n\n"
            "A partir da leitura das tiras cômicas (**Text 18** e **Text 19**), "
            "infere-se que",
            [
                "Dilbert e Wally são exemplos de profissionais produtivos na empresa, que compartilham suas melhores ideias e projetos, porém enfrentam, de modo arrogante, as colegas engenheiras.",
                "Alice supera o colega Wally na entrega de projetos à empresa onde trabalham, porém, em outra situação, é Wally quem se vangloria de ter sido promovido a um cargo de liderança e de obter privilégios.",
                "Os engenheiros dessa empresa disputam, sem nenhum recato, cargos e vantagens salariais, porém Dilbert supera Wally na falta de ética profissional, enquanto Alice desacata o chefe.",
                "Dilbert é um engenheiro competente, entretanto revela grande frustração por não concluir os projetos encomendados em tempo hábil, motivando uma possível demissão por falta de pontualidade.",
                "Wally é o tipo de funcionário que age com esperteza inaceitável na empresa, mas é sempre fiel a Dilbert, seu melhor amigo, com o objetivo de sabotar Alice nos projetos desenhados por ela.",
            ],
            1, "ingles", None, "faixa estrutural do caderno",
        ),
        "ingles-q023": (
            f"**Text 20** (for question 23)\n\n{TEXT20}\n\n"
            "Disponível em: https://br.pinterest.com/pin/51439620723132363/ "
            "Acesso em: 20 jun. 2024.\n\n"
            "Da leitura dessa tira cômica (**Text 20**), infere-se que Dilbert",
            [
                "está interessado em iniciar um relacionamento afetivo, assim mantém-se firme e persuasivo em sua abordagem.",
                "é extrovertido e cortês em sua abordagem, causando na jovem uma impressão positiva em termos de vida social e profissional.",
                "se mostra ao mesmo tempo franco e gentil em sua interpelação, mas a jovem o surpreende com uma indagação hostil.",
                "demonstra certa firmeza em sua abordagem, contudo, diante da primeira indagação de sua interactante, reage com fina ironia.",
                "se mostra interessado em conhecer uma nova colega, convidando-a, de modo muito sutil, para integrar seu time de trabalho.",
            ],
            3, "ingles", None, "faixa estrutural do caderno",
        ),
        "espanhol-q018": (
            f"**Texto 17** (para las cuestiones 18 y 19)\n\n{TEXTO17_ESP}\n\n"
            "Tras la lectura de la noticia presentada por el periódico Clarín, "
            "elija la opción **CORRECTA**.",
            [
                "La incorporación de nuevas palabras al diccionario de la RAE es un intento de la Academia de ofrecer a los usuarios del español seguridad para hablar y escribir correctamente las palabras que ya utilizan en el cotidiano.",
                "La incorporación de nuevas palabras al diccionario de la RAE tiene que ver con los intentos de la Academia para actualizarse frente a nuevos usos lexicales de los hablantes.",
                "La incorporación de nuevas palabras al diccionario de la RAE, como *machirulo*, objetiva obligar los hablantes de español a incorporar léxicos específicos a su cotidiano, llevando en cuenta que la sociedad cambia constantemente.",
                "La incorporación de nuevas palabras al diccionario de la RAE, como *crack* y *cookie*, representan una contradicción, ya que extranjerismos no deberían estar en un diccionario de la lengua española.",
                "La incorporación de nuevas palabras al diccionario de la RAE, como *perreo*, representa un equívoco de la Academia, ya que esta palabra es derivada de la acción de bailar un ritmo musical notablemente informal.",
            ],
            1, "espanhol", None, "faixa estrutural do caderno",
        ),
        "espanhol-q019": (
            f"**Texto 17** (para las cuestiones 18 y 19)\n\n{TEXTO17_ESP}\n\n"
            "Elija la alternativa que mejor presenta el sentido global del "
            "tercer párrafo del texto 17.",
            [
                "Son diversos los ámbitos que fueron incorporados por la RAE a su diccionario, aunque la institución tenga dado énfasis a voces femeninas.",
                "La diversidad de nuevas voces incorporadas por la RAE a su diccionario garantiza el uso correcto de palabras en distintos contextos.",
                "Cristina Kirchner fue la creadora de una palabra incorporada al diccionario de la RAE.",
                "A pesar originarias de diversos ámbitos, las voces oídas por la RAE notoriamente son de dimensión política.",
                "Entre las palabras que fueron incorporadas al diccionario de la RAE, machirulo ganó notoriedad a causa de un episodio entre Mauricio Macri y Cristina Kirchner.",
            ],
            4, "espanhol", None, "faixa estrutural do caderno",
        ),
        "espanhol-q020": (
            f"**Texto 18**\n\n{TEXTO18_ESP}\n\n"
            "Sobre el sentido global del texto del escritor uruguayo Eduardo "
            "Galeano, elija la opción **CORRECTA**:",
            [
                "La violencia de la colonización española sobre los pueblos originarios de América también se concretó a través del prejuicio lingüístico.",
                "La herencia lingüística de la colonización española en América está concretada hasta hoy en los pueblos originarios de esta región.",
                "Los españoles querían que los pueblos originarios aprendieran a hablar el idioma del colonizador para que los cambios lingüísticos fuesen facilitados.",
                "Los españoles impusieron su idioma materno a los indígenas porque no sabían hablar la lengua de los pueblos originarios.",
                "Tras cinco siglos desde el inicio de la colonización en América, los españoles comprendieron que los indígenas no necesitaban aprender a hablar el castellano.",
            ],
            0, "espanhol", None, "faixa estrutural do caderno",
        ),
    }


def repairs_2026():
    eq = (
        "Ca₅(PO₄)₃OH₍ₛ₎ ⇌ 5Ca²⁺₍ₐq₎ + 3PO₄³⁻₍ₐq₎ + OH⁻₍ₐq₎"
    )
    return {
        "q026": (
            "A hidroxiapatita, de fórmula Ca₅(PO₄)₃OH, é o principal mineral "
            "que compõe o esmalte dentário. Ela se encontra em equilíbrio com "
            "íons presentes na saliva. Esse equilíbrio pode ser representado "
            f"simplificadamente pela equação:\n\n{eq}\n\n"
            "Alice, uma menina de 10 anos de idade, adora comer doces. Porém, "
            "em uma consulta odontológica, o dentista disse que ela deveria "
            "parar imediatamente o consumo desses alimentos, pois um dos "
            "dentes estava com uma pequena cárie.\n\n"
            "Sabendo que a ingestão frequente de alimentos ricos em açúcares "
            "pode levar à acidificação da boca, pode-se afirmar que tal "
            "processo provoca o deslocamento do equilíbrio para a",
            [
                "direita, na equação química, devido à diminuição do pH. Assim, favorece a dissolução da hidroxiapatita, aumentando o risco de cáries.",
                "esquerda, na equação química, devido à diminuição do pH. Assim, favorece a dissolução da hidroxiapatita, aumentando o risco de cáries.",
                "direita, na equação química, devido à diminuição do pH. Assim, favorece a formação da hidroxiapatita, aumentando o risco de cáries.",
                "direita, na equação química, devido ao aumento do pH. Assim, favorece a dissolução da hidroxiapatita, aumentando o risco de cáries.",
                "direita, na equação química, devido ao aumento do pH. Assim, favorece a formação da hidroxiapatita, aumentando o risco de cáries.",
            ],
            0, "quimica", None, "leitura editorial restrita à área (natureza)",
        ),
        "q028": (
            "Durante o desenvolvimento de tecnologias de propulsão térmica em "
            "um laboratório de engenharia aeroespacial, uma equipe testa uma "
            "máquina térmica que opera com um gás ideal monoatômico por um "
            "ciclo de três etapas, conforme o gráfico de pressão *versus* "
            "volume ao lado, descrito por uma expansão adiabática desde o "
            "volume inicial de 1 litro até o volume máximo de 27 litros, "
            "seguida por uma contração à pressão constante que retorna o gás "
            "ao volume inicial, e, finalmente, um aquecimento a volume "
            "constante que restaura o estado termodinâmico original do "
            f"sistema.\n\n{GRAFICO_Q28}\n\n"
            "Qual é, aproximadamente, o rendimento desenvolvido pela "
            "máquina?\n\nDados: se precisar use constante geral dos gases: "
            "R = 0,082 atm.L/(mol.K)",
            ["0,6", "0,7", "0,8", "0,9", "1,0"],
            2, "fisica", None, "leitura editorial restrita à área (natureza)",
        ),
        "q034": (
            "A hipófise tem grande influência sobre o crescimento e todo o "
            "funcionamento do corpo. A neuro-hipófise acumula e libera dois "
            "hormônios produzidos no hipotálamo (A e B). A adeno-hipófise "
            "produz diferentes classes de hormônios (1-5): trópicos, que "
            "atuam sobre outras glândulas endócrinas, e não trópicos.\n\n"
            f"Analise a figura a seguir.\n\n{HIPOFISE_Q34}\n\n"
            "Disponível em: https://www.anatomiaemfoco.com.br/sistema-"
            "endocrino/hipofise-sistema-endocrino/. Acesso em: 21 jun. 2025. "
            "Adaptada.\n\n"
            "Assinale a alternativa que relaciona **CORRETAMENTE** os números "
            "arábicos e as letras com os hormônios da adeno e da "
            "neuro-hipófise e suas funções, respectivamente.",
            [
                "A prolactina (A) e a oxitocina (1) atuam estimulando a secreção e a eliminação de leite, bem como as contrações uterinas durante o parto.",
                "Os gonadotrópicos (2) atuam sobre as gônadas masculinas e femininas, sendo eles, respectivamente, o estrogênio e o testosterona.",
                "O tireoideo estimulante (3) é trópico e, juntamente com a vasopressina (B), reduz o nível de cálcio no sangue, diminuindo o volume e a pressão sanguínea.",
                "O adrenocorticotrópico (ACTH) (4) atua sobre a medula da suprarrenal estimulando a secreção de adrenalina e cortisol, ambos relacionados ao estresse.",
                "A somatotropina (5) é não trópico e promove o crescimento; por sua vez, o antidiurético (B) aumenta a permeabilidade dos túbulos renais à água.",
            ],
            None, "biologia", None, "leitura editorial restrita à área (natureza)",
        ),
        "q036": (
            "Um motor a combustão interna converte a energia química do "
            "combustível em calor, que é então parcialmente transformado em "
            "trabalho mecânico. Como a eficiência desses motores é "
            "naturalmente limitada pelas leis da termodinâmica, engenheiros e "
            "mecânicos da Fórmula 1 buscam constantemente aprimorar o "
            "desempenho deles, visando maximizar a conversão de energia em "
            "movimento e reduzir ao mínimo as perdas energéticas. Diante "
            "disso,",
            [
                "de acordo com a 2ª Lei da Termodinâmica, é possível atingir 100% de eficiência térmica nos motores, desde que se utilize um sistema de refrigeração avançado e combustíveis de alta octanagem.",
                "de acordo com a 1ª Lei da Termodinâmica, é possível atingir 100% de eficiência térmica nos motores, desde que se utilize um sistema de refrigeração avançado e combustíveis de alta octanagem.",
                "de acordo com a 2ª Lei da Termodinâmica, parte da energia liberada na queima do combustível é inevitavelmente dissipada como calor, sendo impossível o desenvolvimento de um motor com 100% de eficiência.",
                "de acordo com a 1ª Lei da Termodinâmica, parte da energia liberada na queima do combustível é inevitavelmente dissipada como calor, sendo impossível o desenvolvimento de um motor com 100% de eficiência.",
                "a eficiência de um motor a combustão independe das leis da termodinâmica e pode ser aumentada indefinidamente com avanços tecnológicos.",
            ],
            2, "fisica", None, "leitura editorial restrita à área (natureza)",
        ),
    }


SLOT_RE = re.compile(
    r"^official:upe-(\d{4})-ssa(\d)-dia(\d)(?:-(ingles|espanhol))?-q(\d{3})-"
)


def slot_key(row):
    m = SLOT_RE.match(row[1])
    return (m.group(1), m.group(2), m.group(3), m.group(4), int(m.group(5)))


def booklet_sort_key(row):
    year, ssa, day, variant, num = slot_key(row)
    # dia1 order in chunk: base 1..17, ingles 18..23,
    # espanhol 18..23, base 24..45.
    if variant == "ingles":
        band = 1
    elif variant == "espanhol":
        band = 2
    elif num >= 24:
        band = 3
    else:
        band = 0
    return (band, num)


def make_row(template, prefix, prompt, options, correct, subject, secondary, note):
    h = hashlib.sha256((prompt + "|".join(options)).encode()).hexdigest()[:8]
    row = list(template[:18])
    row[1] = f"{prefix}-{h}"
    row[3] = prompt
    row[5] = list(options) + [correct]
    row[11] = subject
    row[16] = note
    row[17] = secondary
    if correct is None:
        row = row + [None, "annulled"]
    return row


def load_chunk(i):
    s = (SEED / f"chunk-{i}.ts").read_text()
    b64 = re.sub(r"\s+", "", s[s.index('"') + 1 : s.rindex('"')])
    return [
        json.loads(x)
        for x in gzip.decompress(base64.b64decode(b64)).decode().split("\n")
        if x
    ]


def main():
    rows = load_chunk(17)
    before = len(rows)
    by_slot = {}
    for i, r in enumerate(rows):
        by_slot[slot_key(r)] = i

    def group(year, ssa, day):
        return [r for r in rows if slot_key(r)[:3] == (year, ssa, day)]

    counts_before = {
        k: len(group(*k))
        for k in [("2026", "2", "2"), ("2025", "3", "1"), ("2022", "2", "2")]
    }

    cand_2026 = json.load(open(WS / "upe-retry-2026-ssa2-dia2/candidate-rows.json"))
    cand_2025 = json.load(open(WS / "upe-retry-2025-ssa3-dia1/candidate-rows.json"))
    cand_2022_doc = json.load(
        open(WS / "upe-retry-2022-ssa2-dia2/candidate-rows-q31-46.json")
    )
    keep_2022 = {31, 33, 36, 39, 41, 42, 46}
    cand_2022 = [
        r for m, r in zip(cand_2022_doc["meta"], cand_2022_doc["rows"])
        if m["number"] in keep_2022
    ]
    assert len(cand_2022) == 7
    for r in cand_2022:
        r[16] += (
            "; caderno ainda parcial (37/46; slots 32, 34, 35, 37, 38, 40, "
            "43, 44 e 45 dependentes de figura pendentes de crop do espelho "
            "oficial, binário inacessível deste egress)"
        )

    # Text 17 (Ingles) base = candidate Q19 prompt up to its stem.
    q019 = next(r for r in cand_2025 if "-ingles-q019-" in r[1])
    text17_ing = q019[3].split("\n\nObserve a fala")[0]

    repaired = []
    for booklet, repairs, note_tpl in [
        (("2025", "3", "1"), repairs_2025(text17_ing), NOTE_2025),
        (("2026", "2", "2"), repairs_2026(), NOTE_2026),
    ]:
        for slot, (prompt, options, correct, subject, secondary, materia) in repairs.items():
            variant = None
            num = slot
            if "-" in slot:
                variant, num = slot.split("-")
            key = (*booklet, variant, int(num[1:]))
            idx = by_slot[key]
            template = rows[idx]
            prefix = template[1].rsplit("-", 1)[0]
            note = note_tpl.format(materia=materia)
            if correct is None:
                note += "; questão anulada oficialmente"
            rows[idx] = make_row(
                template, prefix, prompt, options, correct, subject, secondary, note
            )
            repaired.append(rows[idx][1])

    # Completed booklets: drop the now-false partial clause.
    for r in rows:
        if slot_key(r)[:3] in [("2025", "3", "1"), ("2026", "2", "2")]:
            r[16] = r[16].replace(
                "; caderno parcial, slots não recuperados via OCR ausentes", ""
            )
    for r in cand_2025 + cand_2026:
        r[16] = r[16].replace(
            "; caderno parcial, slots não recuperados via OCR ausentes", ""
        )

    added = cand_2026 + cand_2025 + cand_2022
    existing_ids = {r[1] for r in rows}
    existing_slots = {slot_key(r) for r in rows}
    for r in added:
        assert r[1] not in existing_ids, r[1]
        assert slot_key(r) not in existing_slots, r[1]
    rows = rows + added

    # Re-sort each touched booklet group in place (contiguous).
    for booklet in [("2026", "2", "2"), ("2025", "3", "1"), ("2022", "2", "2")]:
        idxs = [i for i, r in enumerate(rows) if slot_key(r)[:3] == booklet]
        grp = sorted((rows[i] for i in idxs), key=booklet_sort_key)
        # keep group at its first position, shifting nothing else:
        rest = [r for i, r in enumerate(rows) if i not in set(idxs)]
        pos = min(idxs)
        rows = rest[:pos] + grp + rest[pos:]

    # ---- validation: every slot vs official gabarito
    def expected_key(booklet, variant, num):
        raw = GABARITO[f"{booklet[0]}-ssa{booklet[1]}-dia{booklet[2]}"][str(num)]
        if ";" in raw:
            parts = dict(p.split("=") for p in raw.split(";"))
            return parts["ING" if variant == "ingles" else "ESP"]
        return raw

    report = {}
    for booklet, total, variants in [
        (("2026", "2", "2"), 45, [None]),
        (("2025", "3", "1"), 45, ["ingles", "espanhol"]),
        (("2022", "2", "2"), 46, [None]),
    ]:
        grp = group(*booklet) if False else [
            r for r in rows if slot_key(r)[:3] == booklet
        ]
        present = {(slot_key(r)[3], slot_key(r)[4]) for r in grp}
        missing = []
        for variant in variants:
            for num in range(1, total + 1):
                v = variant if (variant and 18 <= num <= 23) else None
                if (v, num) not in present:
                    missing.append(f"{variant or ''}q{num}")
        for r in grp:
            _, _, _, variant, num = slot_key(r)
            exp = expected_key(booklet, variant, num)
            got = r[5][-1]
            if exp == "NULA":
                assert got is None and r[19] == "annulled", (r[1], exp, got)
            elif "/" in exp:
                assert got == ord(exp[0]) - 65, (r[1], exp, got)
            else:
                assert got == ord(exp) - 65, (r[1], exp, got)
            assert len(r[5]) == 6, r[1]
            assert all(isinstance(o, str) and o.strip() for o in r[5][:-1]), r[1]
            if r[1] in repaired or r in added:
                assert "ver figura da questão" not in str(r[5][:-1]), r[1]
        report["-".join(booklet)] = {
            "rows": len(grp),
            "missing": missing,
        }

    # figures referenced by added/repaired rows exist locally
    fig_refs = set()
    for r in added + [r for r in rows if r[1] in repaired]:
        fig_refs.update(re.findall(r"/([0-9a-f]{64})\.webp", r[3]))
    missing_figs = [s for s in fig_refs if not (FIGDIR / f"{s}.webp").exists()]
    assert not missing_figs, missing_figs

    ids = [r[1] for r in rows]
    assert len(ids) == len(set(ids))
    print("chunk17 before", before, "after", len(rows))
    print("counts before", counts_before)
    print("report", json.dumps(report, ensure_ascii=False))
    print("repaired", len(repaired), repaired)
    print("added", len(added), [r[1] for r in added])
    print("figure refs added/repaired", len(fig_refs))

    if "--write" not in sys.argv:
        print("dry-run")
        return
    text = "\n".join(
        json.dumps(r, ensure_ascii=False, separators=(",", ":")) for r in rows
    )
    b64 = base64.b64encode(gzip.compress(text.encode(), compresslevel=9)).decode()
    (SEED / "chunk-17.ts").write_text(
        "// Generated seed data (base64 gzip, tuple rows). Do not edit; see docs/IMAGE-CACHE.md.\n"
        + f'export const SEED_CHUNK_17 =\n  "{b64}";\n'
    )
    # manifest: 2022 duration from mirror cover + honest retry note
    man_path = Path(__file__).parent / "manifest.json"
    man = json.load(open(man_path))
    for e in man:
        if e["key"] == "2022-ssa2-dia2":
            e["durationMinutes"] = 240
            e["mirrorUrl"] = cand_2022_doc["sourceMirror"]
            e["notes"] = (
                "PDF oficial do processo2022 truncado no servidor "
                "(Content-Length 1327104, sem %%EOF; páginas 20-32 sem "
                "texto/render em branco no PyMuPDF). Retry 2026-12-26: "
                "texto integral recuperado do espelho oficial UPE "
                "(ppgpeh.upe.br, mirrorUrl) via fetch de texto; capa do "
                "espelho: 46 questões, 4 horas (durationMinutes=240). "
                "Binário do espelho inacessível deste egress (empty reply "
                "em *.upe.br), sem crops: integrados só os 7 slots "
                "textuais Q31, Q33, Q36, Q39 (NULA), Q41, Q42, Q46 "
                "(37/46); pendentes de figura Q32, Q34, Q35, Q37, Q38, "
                "Q40, Q43, Q44, Q45."
            )
    json.dump(man, open(man_path, "w"), ensure_ascii=False, indent=1)
    print("written")


if __name__ == "__main__":
    main()
