#!/usr/bin/env python3
"""CEFET-MG 2026 full repair (pack v5 candidate, NOT published).
Source: Scribd doc 945637141 text layer (complete copy) cross-checked with
local reconstructed PDF renders + official key in rows-v4.
Fixes missing first lines (white gaps in reconstructed copy), garbled
tables, wrong math option, subject of Q39-44 (geografia), Q43 climograms
as figure options. Keys/externalIds unchanged."""
import json, copy

rows=[json.loads(l) for l in open('rows-v4.jsonl')]
orig=copy.deepcopy(rows)
by={}
for r in rows:
    if '-2026-' in r[1]:
        q=int(r[1].split('-q')[1][:3]); by[q]=r
assert len(by)==50
man=json.load(open('figures-v5-crops/manifest.json'))
def fig(k):
    m=man[k]; return f"![figura|{m['w']}x{m['h']}](https://raw.githubusercontent.com/ImGxbs/goStudy/main/figures/{m['hash']}.webp)"
def stem(q,old,new):
    assert old in by[q][3],(q,old[:60]); by[q][3]=by[q][3].replace(old,new)
def opt(q,i,new): by[q][5][i]=new

# Q1-15 portugues
stem(1,'Neste prefácio','Nesse prefácio')
opt(1,0,'apresentar as diversas facetas profissionais do autor e expor seu modo plural de compreender o Brasil.')
opt(2,0,'“Mário era poeta, romancista, contista, ensaísta, músico, musicólogo”.')
opt(2,2,'“Era pesquisador da cultura popular, mas desconfiava de regionalismos fechados”.')
stem(3,'ampliar bastante número','ampliar bastante o número')
stem(3,'[recurso eletrônico]: Mário de Andrade [recurso eletrônico]:','Mário de Andrade [recurso eletrônico]:')
opt(3,2,'“Chamado pelo diretor, lá veio o marista, irmão Bicudo o chamávamos, trazendo na mão um burro de Virgílio em francês, igualzinho ao que me servira na cola. Meio que turtuviei mas foi um nada.” (“Frederico Paciência”, p. 23)')
opt(3,3,by[3][5][3].replace('barba-azul?”','barba-azul…”'))
stem(4,'[recurso eletrônico]: Mário de Andrade [recurso eletrônico]:','Mário de Andrade [recurso eletrônico]:')
stem(4,'ampliar bastante número','ampliar bastante o número')
# Q5 ok
stem(6,'AGUIAR, Sophia et al. (seleção e organização). [recurso eletrônico]:\nMário de Andrade\n','AGUIAR, Sophia et al. (seleção e organização). Mário de Andrade [recurso eletrônico]: contos selecionados. Belo Horizonte: LED, 2025. p. 11.\n')
opt(6,0,'funciona como um dispositivo memorialista, já que desencadeia recordações que extrapolam a imagem visual representada.')
opt(7,3,'experimentava uma fase de profunda má sorte, por ter perdido os cachos, após seu pai ter ordenado que cortassem o seu cabelo.')
opt(8,3,'ironia refinada que cria um efeito de ambivalência sentimental na postura do narrador.')
opt(9,3,'condena o Brasil, ao explicitar a tendência nacional de se render ao plágio e se subordinar à imitação da arte estrangeira.')
stem(10,'“Brasília”:\n','Este fragmento evidencia alguns anseios do narrador do conto “Brasília”:\n')
opt(10,2,'a mulher com quem imaginara viver uma autêntica experiência brasileira era, na verdade, francesa como ele.')
# Q11 rebuild association table
i=by[11][3].index('\n\n1. Relação')
by[11][3]=by[11][3][:i]+"""

Associe as relações semânticas da primeira coluna às ocorrências das expressões destacadas na segunda:

| Relação semântica | Ocorrência |
|---|---|
| 1. Relação de temporalidade | ( ) “Enquanto, na Europa, a definição da cultura popular como saber tradicional […] no Brasil se verificou empenho em fundar a identidade jovem da nação brasileira na mestiçagem” |
| 2. Relação de alternância | ( ) “Os primeiros estudos no país procuravam detectar as contribuições específicas de uma ou de outra raça” |
| 3. Relação de finalidade | ( ) “de modo a deslindar a composição mestiça preconizada” |
| 4. Relação de comparação | ( ) “como ficou conhecido o esforço dos intelectuais brasileiros nesse campo” |
| 5. Relação de conformidade | ( ) “durante o movimento modernista brasileiro” |

A sequência correta é"""
# Q12
stem(12,'— Eu não','— Você conhece?\n— Eu não')
by[12][3]+='\n\nNo trecho do conto "Nelson", o termo destacado que expressa a ideia de ênfase é:'
opt(12,0,'“O indivíduo chamava a atenção mesmo, embora não mostrasse nada de berrantemente extraordinário.”')
opt(12,2,'“[...] mas acabou indo sentar no outro lado da sala vazia.”')
opt(12,3,'“E estes fingiram que não o examinavam mais, envergonhados da curiosidade.”')
# Q13
stem(13,'— Isso 19\n\n— Mas conta','— Isso eu também sei garantido que ele é novo ainda, o Basílio viu a caderneta dele... Tem vinte e sete, vinte e oito anos.\n\n— Mas conta')
stem(13,'?... diz','—... diz')
opt(13,2,'“Quando viram que não se aguentavam mais, a munição estava acabando, decidiram furar pra banda do rio.”')
# Q14 punctuation
by[14][3]=by[14][3].replace('caçoando de mim?','caçoando de mim…').replace('Me leve!? Teu?','Me leve!… Teu…').replace('me cham” ahm”','me cham… ahm…')
opt(14,1,'“— Me largue, moço! Que é isso agora!”')
opt(14,2,'“— Amélia, não te lembras!”')
opt(14,3,'“Debatia-se nas mãos do rapaz.”')
# Q15 source line
stem(15,'\n\nA charge','\n\nFonte da charge: acesso em 30 jul. 2025 (URL truncada na cópia-fonte: “…-brigas”).\n\nA charge')
# math
by[16][3]+='\nNesse instante, a distância entre a Terra e a Lua, em UA, era igual a'
# Q17 ok; Q18 labels note (D/E unlabeled in source copy)
stem(18,'A medida de x+y','(Na figura, B, C, D e E estão sobre a mesma reta, nessa ordem.)\n\nA medida de x+y')
# Q19 Q20 ok
stem(21,'Com base nesse gráfico','Países das barras, da esquerda para a direita: Brasil, França, Austrália, China, Suíça, Inglaterra e Portugal.\n\nCom base nesse gráfico')
# Q22 Q23 ok
stem(24,'competição acadêmica. Em','competição acadêmica em que cada integrante realizava individualmente uma prova. Em')
stem(25,'sem diferenciar maiúsculas (Celio','sem diferenciar maiúsculas de minúsculas, com ou sem repetição. Para homenagear os filhos (Celio')
# Q26 ok
opt(27,0,'4√10 + 4√5 + 6√2')
# Q28-34 ok except Q32 quotes
by[32][3]=by[32][3].replace('conto — Tempo da Camisolinha ?,','conto “Tempo da Camisolinha”,')
# Q35 table rebuild
i=by[35][3].index('Estudantes Explicações')
by[35][3]=by[35][3][:i]+"""| Estudantes | Explicações |
|---|---|
| Ana | Permite a transmissão de calor no vácuo. |
| Bianca | É responsável pela transmissão de calor nos líquidos e gases. |
| Carlos | É a transmissão de calor por meio da movimentação do próprio material. |
| Davi | Explica a transmissão de calor nos sólidos. |
| Eva | Ocorre quando o ar aquecido sobe enquanto o ar frio desce. |

Estão corretas somente as explicações dos estudantes:"""
# Q36-38 ok; Q39-44 geografia
for q in range(39,45): by[q][11]='geografia'
opt(39,1,'intensidade dos ventos, que determina o movimento das turbinas.')
# Q40 URL slug truncated in every copy: keep, flag in report
# Q41 Q42 ok (subject fixed)
stem(42,'(adaptado) De acordo','(adaptado)\n\nDe acordo')
# Q43
by[43][3]+='\n\nOs gráficos que representam as características climáticas das regiões dos biomas I e II são, respectivamente:'
for i,k in enumerate('ABCD'): opt(43,i,fig(k))
stem(44,'Fundação Heinrich','＊ Em milhões de hectares. ＊＊ Milhões de cabeça de gado.\n\nFundação Heinrich')
# Q45 ok
# Q46 restore missing pieces
stem(46,'Auto Viação','A questão (46) refere-se aos textos I e II.\n\nTexto I\n\nAuto Viação')
stem(46,'encabulante mas e assim também as O que','encabulante mas e assim também as delícias do automóvel trazem os seus inconvenientes.\n\nO que')
stem(46,'\n\num automóvel rugidor','\n4. Afirmamos que a magnificência do mundo se enriqueceu de uma beleza nova: a beleza da velocidade. Um carro de corrida adornado de grossos tubos semelhantes a serpentes de hálito explosivo...\n\num automóvel rugidor')
stem(46,'III- O automóvel passou a ser um dos principais símbolos de pertencimento ao mundo moderno.\nEstão','III- O automóvel passou a ser um dos principais símbolos de pertencimento ao mundo moderno.\nIV- O automóvel passou a ser a encarnação dos valores democráticos de liberdade e de solidariedade.\n\nEstão')
# Q47
by[47][3]=by[47][3].replace('Irritavame','Irritava-me').replace('p. 38 Esse texto','p. 38.\n\nEsse texto')
# Q48
i=by[48][3].index('FONSECA,')
by[48][3]=by[48][3][:i]+'FONSECA, Maria Nazareth Soares. À guisa de apresentação. Resenha. In: Literafro. Disponível em: <http://www.letras.ufmg.br/literafro/resenhas/ensaio/1160-oswaldo-de-camargo-negro-drama-ao-redor-da-cor-duvidosa-de-mario-de-andrade>. Acesso em 24/08/2025 (adaptado).\n\nA manchete sobre os escritores brasileiros cujo tema NÃO é abordado nesse texto é:'
opt(48,2,'“Pesquisador reúne textos de Machado de Assis contra o racismo e escravidão”.')
# Q49
by[49][3]='A questão (49) refere-se aos textos I e II.\n\nTexto I\n\n'+by[49][3]
# Q50
opt(50,2,'à moeda que estabeleceu a economia brasileira no período da hiperinflação, quando ocorreu o choque da crise do petróleo.')
opt(50,3,'à primeira das moedas criadas no período republicano brasileiro, que contou com várias crises inflacionárias ao longo das décadas.')

changed=[q for q in range(1,51) if by[q]!=orig[[r[1] for r in orig].index(by[q][1])]]
# asserts: ids/keys/order
assert [r[1] for r in rows]==[r[1] for r in orig]
assert [r[5][-1] for r in rows]==[r[5][-1] for r in orig]
with open('rows-v5.jsonl','w') as f:
    for r in rows: f.write(json.dumps(r,ensure_ascii=False)+'\n')
print('changed 2026 rows:',changed,len(changed))
