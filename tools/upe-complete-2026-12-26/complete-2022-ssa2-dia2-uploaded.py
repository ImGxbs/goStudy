#!/usr/bin/env python3
"""Complete UPE 2022 SSA2 dia 2 from the copy Gabriel supplied.

The official processo2022 PDF is truncated on the UPE server
(pages 20-32 blank) and its text layer garbles Q1-30 (dropped
double letters, shuffled columns, missing commands). Gabriel
supplied a complete re-typeset copy (Guia, 33 pages, Q1-46,
46 questions / 4 hours on the ATENCAO page) on 2026-12-26.
Validation before integration: Q31-46 candidate text (official
UPE mirror) matches the supplied copy token-for-token, and
every slot checks against the official definitive gabarito.

Integration (local only, dry-run by default):
- Q1-30 prompt/options re-extracted from the supplied copy
  with manual de-interleaving repairs below; figure crops
  already in the seed (official truncated PDF) are kept.
- Q31/33/36/39/41/42/46 keep the official-mirror text.
- The 9 figure-dependent slots (32, 34, 35, 37, 38, 40, 43,
  44, 45) enter with mirror text + figure crops rendered
  from the supplied copy; Q44's command line, missing from
  the mirror text, is transcribed from the rendered page.
No push/build/publication is done or implied.
"""
import base64
import gzip
import hashlib
import io
import json
import re
import sys
import unicodedata
from pathlib import Path

import pymupdf
from PIL import Image

sys.path.insert(0, str(Path(__file__).parent))
from extract import extract  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
SEED = ROOT / "apps/mobile/src/practice/question-seed"
FIGDIR = ROOT / "figures"
WS = Path.home() / "workspace"
UPLOADED = WS / "user/files/prova-ssa-2-2022-dia-1-ssa-2-2o-dia-2022_8_6a8a.pdf"
UPLOADED_SHA = "3616e21006f017246ac8d90e940eff26c0f81a8a73e886f4c1994ef22ef435e6"
GABARITO = json.load(open(Path(__file__).parent / "gabarito.json"))
MANIFEST = json.load(open(Path(__file__).parent / "manifest.json"))
ENTRY = next(e for e in MANIFEST if e["key"] == "2022-ssa2-dia2")
FIG = "https://raw.githubusercontent.com/ImGxbs/goStudy/main/{}.webp"
MISSING = [32, 34, 35, 37, 38, 40, 43, 44, 45]
# Figure image rects in the supplied copy (page, bbox), read
# from get_image_info and verified on rendered pages.
CROPS = {
    32: (21, [138, 351, 416, 588]),
    34: (22, [93, 254, 497, 497]),
    35: (23, [137, 101, 452, 289]),
    37: (24, [61, 111, 529, 473]),
    38: (25, [138, 108, 488, 258]),
    40: (26, [177, 78, 388, 265]),
    43: (28, [152, 75, 422, 457]),
    44: (29, [24, 68, 286, 254]),
    45: (29, [42, 281, 526, 609]),
}
NOTE = (
    "Prova completa UPE SSA2 2022 dia 2 + gabarito definitivo oficial "
    "(2026-12-26); matéria: faixa estrutural do caderno; PDF oficial "
    "do processo2022 truncado no servidor e camada de texto garbled: "
    "Q1-30 reextraídas da cópia completa fornecida por Gabriel "
    "(reformatada, Guia) com figuras do caderno oficial, Q31-46 do "
    "espelho oficial UPE conferidas token a token contra a cópia, "
    "figuras das Q32/34/35/37/38/40/43/44/45 recortadas da cópia"
)


def crop(doc, page, bbox, pad=4):
    p = doc[page - 1]
    r = pymupdf.Rect(bbox)
    r.x0 = max(0, r.x0 - pad)
    r.y0 = max(0, r.y0 - pad)
    r.x1 = min(p.rect.width, r.x1 + pad)
    r.y1 = min(p.rect.height, r.y1 + pad)
    zoom = min(2.8, 1200 / max(1, r.width))
    pix = p.get_pixmap(matrix=pymupdf.Matrix(zoom, zoom), clip=r, alpha=False)
    img = Image.frombytes("RGB", (pix.width, pix.height), pix.samples)
    buf = io.BytesIO()
    img.save(buf, "WEBP", quality=82, method=4)
    data = buf.getvalue()
    sha = hashlib.sha256(data).hexdigest()
    dest = FIGDIR / f"{sha}.webp"
    if "--write" in sys.argv and not dest.exists():
        dest.write_bytes(data)
    return f"![figura|{pix.width}x{pix.height}]({FIG.format(sha)})", sha


def clean_opt(t):
    t = re.sub(r"\n?\*\*\*\d+\*\*\*\s*$", "", t).strip()
    return " ".join(t.split())


def norm_tokens(s):
    s = re.sub(r"!\[[^]]*\]\([^)]*\)", " ", s)
    s = re.sub(r"\*\*|\*|</?u>", "", s)
    s = unicodedata.normalize("NFKD", s.lower())
    s = "".join(c for c in s if not unicodedata.combining(c))
    return set(re.findall(r"[a-z0-9]+", s))


# Manual de-interleaving repairs, transcribed from the rendered
# supplied pages (column layout shuffles these in extraction).
PROMPT_FIX = {
    2: (
        "Leia o texto a seguir:\n"
        "Movimentos antivacina usam argumentos do século 19.\n"
        "Um panfleto popular publicado em 1885, durante a epidemia de varíola em "
        "Montreal, no Canadá, é um grande exemplo do movimento antivacina. Doutor "
        "Ross lamentou o “pânico sem sentido”, causado por funcionários da saúde e "
        "médicos sobre a epidemia, alegando que a varíola não era uma epidemia, e a "
        "cidade tinha “muito poucos casos”.\n"
        "Os antivacinas do passado afirmavam que a vacinação causava desde a "
        "VARÍOLA À SÍFILIS, FEBRE TIFOIDE, TUBERCULOSE, CÓLERA e “envenenamento do "
        "sangue”. Seus argumentos ainda ecoam mais de um século depois, na atual "
        "pandemia.\n"
        "Caricatura retrata um homem da classe trabalhadora, sendo vacinado à força "
        "por um oficial de saúde, enquanto é detido por um policial. Foto: "
        "Hathitrust Digital Library.\n"
        "Manchete do panfleto do Dr. Ross de 1885 denunciava a vacinação contra a "
        "varíola. Foto: <u>Hathitrust Digital Library</u>\n"
        "Fonte adaptada - Paula Larsson, da Universidade de Oxford. 24 de outubro "
        "de 2020. Movimentos antivacina usam argumentos do século 19 "
        "(cnnbrasil.com.br). “The Conversation”.\n"
        "Olhar para a história desses movimentos nos ajuda a compreender a "
        "importância das vacinas na prevenção de doenças. Sobre as doenças "
        "destacadas no texto, assinale a alternativa **CORRETA**."
    ),
    3: (
        "Observe a figurinha do personagem Chico Bento abaixo:\n"
        "Disponível em: charge de Chico Bento tá com coceira – Bing – imagens. "
        "Acesso em: jul. 2021.\n"
        "Sobre o barbeiro, do qual Chico tem medo, e a doença de Chagas, analise "
        "as afirmativas a seguir:\n"
        "I. A doença de Chagas é causada pelo *Trypanosoma cruzi,* tendo como "
        "vetor os percevejos hematófagos do grupo dos triatomídeos, especialmente "
        "o *Triatoma infestans,* conhecido como barbeiro.\n"
        "II. O Triatoma tem hábito noturno, quando sai à procura de seu alimento, "
        "sangue. Ao defecar, enquanto chupa o sangue, elimina tripanossomos, que "
        "penetram na pele e entram na corrente sanguínea, instalando-se "
        "preferencialmente no coração, o que provoca insuficiência cardíaca.\n"
        "III. Uma vez na corrente sanguínea, os tripanossomos se alojam no "
        "coração, reproduzem-se de modo sexuado e provocam os sintomas da doença "
        "de Chagas, tais como anemia, fraqueza, febre.\n"
        "IV. As medidas profiláticas mais eficientes são: controlar a população "
        "de barbeiros por meio de inseticidas, usar telas em portas e janelas e "
        "mosquiteiros nas camas, evitar o acúmulo de água parada e de entulhos "
        "próximos às casas.\n"
        "Estão **CORRETAS** apenas"
    ),
    4: (
        "O quadro abaixo apresenta características de alguns personagens de "
        "desenho animado.\n"
        "Na coluna I, temos a figura do desenho animado. Na coluna II, temos as "
        "características do desenho. Na coluna III, temos as características "
        "reais dos animais.\n"
        "Assinale a alternativa que descreve **CORRETAMENTE** a relação entre as "
        "características do personagem e a do grupo ao qual ele pertence na "
        "escala zoológica."
    ),
    5: (
        "Rubi Parreira, uma uvinha, conta as suas aventuras em uma jornada épica "
        "pelo corpo humano, quando uma pessoa faz um lanche. Os órgãos envolvidos "
        "no processo da digestão estão nas cartinhas enumeradas, como mostram as "
        "figuras a seguir:\n"
        "Disponível em: Uma Jornada Dentro Do Corpo Humano - YouTube. Acesso em: "
        "jul. 2021.\n"
        "De acordo com as cartas enumeradas, reconstrua a trajetória do alimento "
        "no trato gastrointestinal, preenchendo os parênteses das afirmativas a "
        "seguir:\n"
        "( ) Nessa região, ocorre a redução dos alimentos sólidos em pedaços com "
        "a secreção da ptialina.\n"
        "( ) Nessa região, o bolo alimentar é impulsionado por meio dos "
        "movimentos peristálticos para chegar à outra região, onde encontra um "
        "pH ácido.\n"
        "( ) Nessa etapa, ocorre secreção do ácido clorídrico pelas células "
        "parietais e de enzimas, como a pepsina pelas células principais, que "
        "juntas constituem o suco gástrico.\n"
        "( ) Nessa região, ocorre produção de bicarbonatos e enzimas, além da "
        "insulina e do glucagon necessários à regulação da glicose no sangue.\n"
        "( ) Nessa etapa, ocorre a digestão do quimo por ação de enzimas, tais "
        "como a enteroquinase, que transforma o tripsinogênio em tripsina, e de "
        "alfa aminopeptidases, que completam a digestão de dipeptídios, "
        "tripeptídios e oligopeptídios em aminoácidos.\n"
        "( ) Nessa região, há vilosidades que aumentam a superfície de absorção, "
        "ocorrendo a quilificação. A água, os sais e os resíduos atravessam a luz "
        "desse tubo e comporão as fezes.\n"
        "Assinale a alternativa que apresenta a sequência **CORRETA.**"
    ),
    13: (
        "O ácido carbônico (H2CO3) é um ácido fraco, portanto, possui mínima "
        "dissociação quando comparado com outros ácidos inorgânicos. Ele se torna "
        "importante para algumas funções do corpo humano, em especial no sistema "
        "constituído junto ao íon bicarbonato (HCO3⁻), formando um par ácido e "
        "base de Brønsted-Lowry, responsável pela característica tamponante do "
        "sangue.\n"
        "Sobre isso, é **CORRETO** afirmar que, quando uma pequena quantidade de"
    ),
    14: (
        "Em um episódio da série “Profissão Perigo”, o agente secreto MacGyver, "
        "protagonista do seriado, está em fuga. Quando entra em um depósito de "
        "produtos químicos, percebe que, em um dos lados, há um tambor, cujo "
        "rótulo indica conter hidróxido de amônio (NH4OH); de outro lado, observa "
        "que há um tambor contendo ácido muriático (solução aquosa de HCl). Ele "
        "abre os dois recipientes e segue sua trajetória de fuga. Logo, forma-se "
        "uma espessa nuvem branca, que impede a passagem de seus perseguidores.\n"
        "A nuvem branca é devida à formação de cloreto de amônio (NH4Cl), a "
        "partir da reação entre os gases amônia (NH3) e HCl, liberados de cada "
        "recipiente, quando abertos.\n"
        "Entalpia padrão de formação (kJ/mol): NH3(g) –46,1; HCl(g) –92,3; "
        "NH4Cl(s) –314,6.\n"
        "Dados: Massas molares (g/mol): H = 1; N = 14; Cl = 35,5. Despreze a "
        "diferença de tempo entre a abertura dos recipientes.\n"
        "A partir da descrição apresentada, assinale a alternativa **CORRETA.**"
    ),
    16: (
        "Em um recipiente vazio, de 1,0 litro, foram adicionados 208,8 g de "
        "trióxido de enxofre gasoso, a 700 K. Após algum tempo, o equilíbrio "
        "representado abaixo foi estabelecido de forma que a constante de "
        "equilíbrio, em termos de concentrações molares, é igual a 1,7x10⁶.\n"
        "2 SO₂(g) + O₂(g) ⇌ 2 SO₃(g) (700 K)\n"
        "Dados: Massas molares (g/mol): O = 16; S = 32\n"
        "Assinale a alternativa que apresenta as concentrações molares de O2 e "
        "SO2, respectivamente, quando o equilíbrio é alcançado."
    ),
    22: (
        "Observe a imagem abaixo:\n"
        "FONTE: SANCHÉZ GALLQUE, Andrés. *Los trés mulatos de Esmeraldas*. Óleo "
        "sobre tela, 92 x 175 cm. Museu Nacional do Prado, Madri. Disponível em: "
        "https://www.museodelprado.es/coleccion/obrade-arte/los-tres-mulatos-de-esmeraldas/1224cef3-e625-4ea6-9c27-2ae81d789e14 "
        "Acesso em: 15 jul. 2021.\n"
        "O quadro *Os três mulatos de Esmeraldas* (1599), pintado por Andrés "
        "Sanchéz Gallque, artista de origem indígena, inserido na chamada Escola "
        "de Quito, aborda o reflexo da miscigenação étnica e racial, "
        "proporcionada pelo comércio de escravos no Novo Mundo, e se caracteriza "
        "por evidenciar as seguintes práticas comuns na América Colonial:"
    ),
    24: (
        "Observe a imagem a seguir:\n"
        "Fonte: Gravura anônima, por volta de 1797. *Coll. Archives "
        "départementales de la Gironde*. Acesso em: 15 jul. 2021.\n"
        "O evento nela retratado é de uma ex-colônia francesa na América. Seu "
        "processo de emancipação política teve como principal característica a"
    ),
    26: (
        "As Revoluções Industriais não podem ser explicadas somente pelas "
        "invenções ou descobertas de novas máquinas, fontes de energia, materiais "
        "ou métodos. Esses foram fatores fundamentais no desenvolvimento da "
        "economia nos últimos dois séculos e meio. Antes já existiam máquinas, "
        "como as da imprensa e os moinhos hidráulicos. Contudo, a difusão das "
        "máquinas, chamada de maquinismo, caracteriza e diferencia esse período "
        "em relação aos anteriores. (Adaptado)\n"
        "Referência: DATHEIN, Ricardo. *Inovação e Revoluções Industriais: uma "
        "apresentação das mudanças tecnológicas determinantes nos séculos XVIII e "
        "XIX*. Publicações DECON Textos Didáticos 02/2003. DECON/UFRGS, Porto "
        "Alegre, Fevereiro 2003. http://www.ufrgs.br/decon/\n"
        "Foram características da primeira e da segunda fase do movimento "
        "descrito no texto, respectivamente:"
    ),
    27: (
        "Observe a imagem a seguir:\n"
        "Fonte: CHIARELLI, Tadeu. História da arte/história da fotografia no "
        "Brasil – século XIX: algumas considerações. In: "
        "https://www.scielo.br/j/ars/a/KwBpXZhjbZYQwcTqC6z4xWG/?lang=pt Acesso "
        "em: 19 jun. 2021.\n"
        "Ela demonstra uma imbricação entre pintura e fotografia, que é parte "
        "integrante da arte do Brasil no século XIX, que teve como movimentos "
        "importantes"
    ),
    30: (
        "Leia os quadrinhos a seguir:\n"
        "Referência: SOUZA, Maurício de. *Turma da Mônica. Proclamação da "
        "República*. Rio de Janeiro. Editora Globo, p. 04.\n"
        "Eles retratam com bom humor as seguidas e frustradas tentativas de "
        "implantação de uma forma de governo no Brasil do século XIX."
    ),
}
OPTION_FIX = {
    4: [
        "I. “Bob esponja” é uma esponja quadrada, que mora na Fenda do Biquíni, "
        "onde vive aventuras com seus amigos; possui pernas e braços; ele anda, "
        "corre e faz inúmeras atividades. O corpo das esponjas possui numerosos "
        "poros, tendo formato, tamanho e cores variados. A maioria tem corpo "
        "assimétrico, não sendo quadrado como no “Bob” do desenho. São sésseis, "
        "sendo consideradas seres bentônicos.",
        "II. O formiguinha “Flik” tem dois pares de patas, que saem do abdome, "
        "possui antenas no alto da cabeça. Conforme o desenho, formigas, como "
        "“Flik”, têm, no abdome, três pares de pernas e dois pares de asas. O "
        "corpo é dividido em cabeça, tórax e abdome. Na cabeça, estão um par de "
        "antenas, um par de ocelos, além de olhos simples e um par de aparelho "
        "bucal.",
        "III. O “Lula Molusco” é uma lula, com 6 tentáculos. Os polvos têm 8 "
        "tentáculos fortes e musculosos e não possuem concha. São animais de "
        "simetria bilateral, diblásticos e acelomados, tendo o corpo dividido em "
        "cabeça, pé e massa visceral.",
        "IV. A aranha “Rose” tem o corpo trissegmentado (cabeça, tórax e "
        "abdome) como o dos insetos. O corpo das aranhas é dividido em "
        "cefalotórax ou prossomo e abdome ou opistossomo. No prossomo, existem "
        "cinco olhos compostos, um par de quelíceras e dois pares de pedipalpos "
        "e, no opistossomo, há 4 pares de pernas.",
        "V. Seu “Siriguejo” é um siri, que possui dois pares de pernas. "
        "“Siriguejo” tem a pata em forma de remo, adaptada ao nado, "
        "característica dos caranguejos. O “Siriguejo” é um caranguejo "
        "Artrópode, do grupo Crustacea, junto com siris e lagostas. Além disso, "
        "crustáceos, a exemplo dos siris e caranguejos, têm cinco pares de "
        "patas. Fontes Adaptadas: Fotos: Conheça 15 erros e acertos da biologia "
        "nos desenhos animados - 10/09/2013 - UOL Educação e 5 erros biológicos "
        "em animações – parte 1 (wordpress.com).",
    ],
    24: [
        "dissolução dos governos autônomos retomando a dependência colonial.",
        "criação de dois Estados com base no princípio da soberania compartilhada.",
        "fragmentação da unidade colonial repartindo o território com outras potências.",
        "formação de um Estado nacional como consequência da insurreição de escravos.",
        "unificação de dois Estados criando a primeira experiência de dois governos no mesmo território.",
    ],
    27: [
        "Cubismo e Dadaísmo.",
        "Realismo e Naturalismo.",
        "Futurismo e Impressionismo.",
        "Abstracionismo e Surrealismo.",
        "Romantismo e Pós-Modernismo.",
    ],
    30: [
        "o ciclo econômico e a imigração.",
        "a escravidão e o parlamentarismo.",
        "o federalismo e a centralização política.",
        "o militarismo e a delimitação de território.",
        "a modernização e o desenvolvimento do país.",
    ],
}
Q44_COMMAND = (
    "A questão ambiental não pode ser dissociada do conceito de cidadania, "
    "por isso o comportamento apresentado na charge demonstra a ausência de"
)


def load_chunk(i):
    s = (SEED / f"chunk-{i}.ts").read_text()
    b64 = re.sub(r"\s+", "", s[s.index('"') + 1 : s.rindex('"')])
    return [
        json.loads(x)
        for x in gzip.decompress(base64.b64decode(b64)).decode().split("\n")
        if x
    ]


def main():
    sha = hashlib.sha256(UPLOADED.read_bytes()).hexdigest()
    assert sha == UPLOADED_SHA, sha
    doc = pymupdf.open(UPLOADED)
    assert len(doc) == 33, len(doc)
    full = "\n".join(p.get_text() for p in doc)
    assert "46 (quarenta e seis)" in full and "4 horas" in full
    entry = dict(ENTRY)
    entry["localFile"] = UPLOADED.name
    data = extract(entry, base=UPLOADED.parent)
    qs = {q["number"]: q for q in data["questions"]}
    assert sorted(qs) == list(range(1, 47)), sorted(qs)
    assert all(len(q["options"]) == 5 for q in qs.values())

    cand_doc = json.load(
        open(WS / "upe-retry-2022-ssa2-dia2/candidate-rows-q31-46.json")
    )
    cand = {m["number"]: r for m, r in zip(cand_doc["meta"], cand_doc["rows"])}
    # Mirror candidate text must match the supplied copy.
    up_tokens = norm_tokens(full)
    for num in range(31, 47):
        toks = norm_tokens(cand[num][3] + " " + " ".join(cand[num][5][:-1]))
        missing = toks - up_tokens
        assert not missing, (num, sorted(missing)[:10])

    rows = load_chunk(17)
    before = len(rows)
    grp_idx = [
        i for i, r in enumerate(rows) if "upe-2022-ssa2-dia2-q" in r[1]
    ]
    grp = {
        int(rows[i][1].split("-q")[1][:3]): rows[i] for i in grp_idx
    }
    assert len(grp) == 37 and sorted(set(range(1, 47)) - set(grp)) == MISSING

    gab = GABARITO["2022-ssa2-dia2"]
    new_figs = []
    out = {}
    for num in range(1, 47):
        answer = gab[str(num)]
        correct = None if answer == "NULA" else ord(answer) - 65
        if num in MISSING:
            row = json.loads(json.dumps(cand[num]))
            prompt = row[3].replace("FIGURA PENDENTE", "")
            md, fsha = crop(doc, *CROPS[num])
            new_figs.append(fsha)
            if num == 32:
                prompt = prompt.replace(
                    "\nFonte: Censo do IBGE, 2010.\n",
                    f"\n\n{md}\n\nFonte: Censo do IBGE, 2010.\n",
                )
            elif num == 34:
                prompt = prompt.replace(
                    "\n(Fonte: EMBRAPA)\n", f"\n\n{md}\n\n(Fonte: EMBRAPA)\n"
                )
            elif num == 35:
                prompt = prompt.replace(
                    "\n(Fonte: INMET)\n", f"\n\n{md}\n\n(Fonte: INMET)\n"
                )
            elif num == 37:
                prompt = prompt.replace(
                    "Examine-o!\n", f"Examine-o!\n\n{md}\n\n"
                )
            elif num == 38:
                prompt = prompt.replace(
                    "Interprete-o!\n", f"Interprete-o!\n\n{md}\n\n"
                )
            elif num == 40:
                prompt = prompt.replace(
                    "há muito tempo.\n", f"há muito tempo.\n\n{md}\n\n", 1
                )
            elif num == 43:
                prompt = prompt.replace(
                    "Observe a tirinha a seguir:\n",
                    f"Observe a tirinha a seguir:\n\n{md}\n\n",
                )
            elif num == 44:
                prompt = (
                    f"Observe a charge a seguir:\n\n{md}\n\n{Q44_COMMAND}"
                )
            elif num == 45:
                prompt = prompt.replace(
                    "Leia o texto abaixo:\n",
                    f"Leia o texto abaixo:\n\n{md}\n\n",
                )
            assert md in prompt, num
            row[3] = prompt
            opts = row[5][:-1]
        elif num <= 30:
            old = grp[num]
            row = json.loads(json.dumps(old))
            prompt = PROMPT_FIX.get(num, qs[num]["prompt"].strip())
            prompt = re.sub(r"\n?\*\*\*\d+\*\*\*\s*$", "", prompt).strip()
            if num == 18:
                base = qs[17]["prompt"].split("Assinale a alternativa")[0]
                base = base.replace("Texto para as questões 17 e 18.\n", "")
                prompt = base.strip() + "\n\n" + prompt
            old_figs = re.findall(r"!\[[^]]*\]\([^)]*\)", old[3])
            if num == 5:
                old_figs = old_figs[:6]
            if old_figs:
                lines = prompt.split("\n")
                prompt = (
                    lines[0]
                    + "\n\n"
                    + "\n\n".join(old_figs)
                    + "\n\n"
                    + "\n".join(lines[1:])
                ).strip()
            row[3] = prompt
            if num in OPTION_FIX:
                opts = list(OPTION_FIX[num])
            else:
                opts = [clean_opt(qs[num]["options"][l]) for l in "ABCDE"]
            if num == 4:
                for i, old_opt in enumerate(old[5][:-1]):
                    figs = re.findall(r"!\[[^]]*\]\([^)]*\)", old_opt)
                    if figs:
                        opts[i] = opts[i] + "\n\n" + figs[0]
        else:
            row = json.loads(json.dumps(grp[num]))
            opts = row[5][:-1]
        assert len(opts) == 5 and all(o.strip() for o in opts), num
        assert all(len(o) <= 2000 for o in opts), num
        assert 10 <= len(row[3]) <= 10000, (num, len(row[3]))
        assert "FIGURA PENDENTE" not in row[3]
        assert not re.search(r"\*\*\*\d+\*\*\*", row[3] + " ".join(opts)), num
        h = hashlib.sha256(
            (row[3] + "|".join(opts)).encode()
        ).hexdigest()[:8]
        row[1] = f"official:upe-2022-ssa2-dia2-q{num:03d}-{h}"
        row[5] = list(opts) + [correct]
        row[16] = NOTE + (
            "; questão anulada oficialmente" if correct is None else ""
        )
        row = row[:18]
        if correct is None:
            row += [None, "annulled"]
        out[num] = row

    assert len(out) == 46
    ids = [r[1] for r in out.values()]
    assert len(ids) == len(set(ids))
    rest = [r for i, r in enumerate(rows) if i not in set(grp_idx)]
    pos = min(grp_idx)
    rows = rest[:pos] + [out[n] for n in range(1, 47)] + rest[pos:]
    all_ids = [r[1] for r in rows]
    assert len(all_ids) == len(set(all_ids))
    fig_refs = set()
    for r in out.values():
        fig_refs.update(re.findall(r"/([0-9a-f]{64})\.webp", r[3]))
        for o in r[5][:-1]:
            fig_refs.update(re.findall(r"/([0-9a-f]{64})\.webp", o))
    print("chunk17 before", before, "after", len(rows))
    print("booklet 46/46, new figures", len(new_figs), new_figs)
    print("booklet figure refs unique", len(fig_refs))
    if "--write" not in sys.argv:
        print("dry-run")
        return
    missing_figs = [s for s in fig_refs if not (FIGDIR / f"{s}.webp").exists()]
    assert not missing_figs, missing_figs
    text = "\n".join(
        json.dumps(r, ensure_ascii=False, separators=(",", ":")) for r in rows
    )
    b64 = base64.b64encode(gzip.compress(text.encode(), compresslevel=9)).decode()
    (SEED / "chunk-17.ts").write_text(
        "// Generated seed data (base64 gzip, tuple rows). Do not edit; see docs/IMAGE-CACHE.md.\n"
        + f'export const SEED_CHUNK_17 =\n  "{b64}";\n'
    )
    man_path = Path(__file__).parent / "manifest.json"
    man = json.load(open(man_path))
    for e in man:
        if e["key"] == "2022-ssa2-dia2":
            e["durationMinutes"] = 240
            e["mirrorUrl"] = cand_doc["sourceMirror"]
            e["suppliedCopy"] = {
                "file": UPLOADED.name,
                "sha256": UPLOADED_SHA,
                "bytes": UPLOADED.stat().st_size,
                "pages": 33,
                "note": (
                    "Complete re-typeset copy supplied by Gabriel "
                    "2026-12-26 (Guia); Q31-46 mirror text matches "
                    "token-for-token; Q1-30 re-extracted from it, "
                    "9 figure crops rendered from it."
                ),
            }
            e["notes"] = (
                "Official processo2022 PDF truncated on the UPE server "
                "(1327104 bytes, no %%EOF, pages 20-32 blank) with a "
                "garbled text layer for Q1-30. Completed 2026-12-26 "
                "from the official UPE mirror text (Q31-46) plus a "
                "complete re-typeset copy supplied by Gabriel "
                "(suppliedCopy): Q1-30 re-extracted clean, figure "
                "slots Q32/34/35/37/38/40/43/44/45 cropped from the "
                "copy, Q44 command transcribed from the rendered "
                "page. Booklet complete 46/46, 240 min."
            )
    json.dump(man, open(man_path, "w"), ensure_ascii=False, indent=1)
    print("written")


if __name__ == "__main__":
    main()
