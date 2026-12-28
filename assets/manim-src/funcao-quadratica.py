"""Microanimação goStudy (piloto B) — função quadrática: o que a, b e c fazem.

Manim Community 0.22.1, SEM LaTeX: só `Text` (Pango/Noto Sans) e fórmula
em texto Unicode (x², ·, →). Vertical 720x1280 @30fps: celular em retrato,
sem girar a tela, texto grande o bastante para ler sem zoom.

Identidade gS: fundo noite #0B0714, rosa-violeta + laranja.
Render (a partir desta pasta):
  ~/workspace/tools/media-motion/.venv/bin/python -m manim render \
      --media_dir /tmp/manim-piloto funcao-quadratica.py FuncaoQuadratica
Depois otimizar com tools/optimize-asset.py do goStudy (H.264 CRF 28,
faststart, pôster WebP/JPEG) — ver manim.md.
"""

import numpy as np
from manim import (
    BOLD, DOWN, LEFT, RIGHT, UP, Arrow, Create, Dot, FadeIn, FadeOut,
    Line, RoundedRectangle, Scene, Text, Transform, VMobject, VGroup,
    ValueTracker, always_redraw, config,
)

config.pixel_width = 720
config.pixel_height = 1280
config.frame_rate = 30
config.frame_width = 8.0
config.frame_height = 14.2222
config.background_color = "#0B0714"

NOITE = "#0B0714"
ROSA = "#F472B6"      # coeficiente a / curva
VIOLETA = "#C084FC"   # coeficiente c
LARANJA = "#FB923C"   # coeficiente b / destaques
BRANCO = "#FFF7ED"
MUTED = "#B8A9D9"
GRADE = "#2A1B45"
EIXO = "#8B7BB8"
FONTE = "Noto Sans"

# Janela de dados do gráfico e onde ela cai na tela (unidades Manim).
X_MIN, X_MAX = -3.0, 3.0
Y_MIN, Y_MAX = -3.5, 5.5
TELA_X = 3.2                      # meia-largura do gráfico
TELA_Y0, TELA_Y1 = -3.35, 2.75    # base e topo do gráfico


def para_tela(x: float, y: float) -> np.ndarray:
    sx = x / X_MAX * TELA_X
    sy = TELA_Y0 + (y - Y_MIN) / (Y_MAX - Y_MIN) * (TELA_Y1 - TELA_Y0)
    return np.array([sx, sy, 0.0])


def curva(a: float, b: float, c: float) -> VMobject:
    """Parábola recortada na janela de dados (sai pelo topo/base, sem vazar)."""
    xs = np.linspace(X_MIN, X_MAX, 300)
    ys = a * xs**2 + b * xs + c
    dentro = (ys >= Y_MIN + 0.02) & (ys <= Y_MAX - 0.02)
    # Maior trecho contíguo dentro da janela.
    melhor, atual = [], []
    for x, y, ok in zip(xs, ys, dentro):
        atual = atual + [(x, y)] if ok else []
        if len(atual) > len(melhor):
            melhor = atual
    pontos = [para_tela(x, y) for x, y in melhor]
    brilho = VMobject().set_points_smoothly(pontos)
    brilho.set_stroke(ROSA, width=16, opacity=0.16)
    linha = VMobject().set_points_smoothly(pontos)
    linha.set_stroke(ROSA, width=7, opacity=1.0)
    return VGroup(brilho, linha)


def texto(s: str, tamanho: float, cor: str = BRANCO, peso=BOLD) -> Text:
    return Text(s, font=FONTE, font_size=tamanho, color=cor, weight=peso)


class FuncaoQuadratica(Scene):
    def construct(self) -> None:
        a = ValueTracker(1.0)
        b = ValueTracker(0.0)
        c = ValueTracker(0.5)

        # ---------- topo: marca, título, fórmula ----------
        marca = texto("gS", 34, ROSA).move_to([-3.45, 6.62, 0])
        kicker = texto("FUNÇÃO QUADRÁTICA", 25, LARANJA)
        kicker.move_to([0.35, 6.62, 0])
        titulo = texto("O que cada coeficiente faz?", 44)
        if titulo.width > 7.3:
            titulo.scale_to_fit_width(7.3)
        titulo.move_to([0, 5.82, 0])
        formula = Text(
            "f(x) = a·x² + b·x + c", font=FONTE, font_size=42,
            color=BRANCO, weight=BOLD,
            t2c={"a": ROSA, "b": LARANJA, "c": VIOLETA},
        ).move_to([0, 4.98, 0])
        pill = RoundedRectangle(
            width=5.6, height=0.95, corner_radius=0.45,
            fill_color="#1B0F30", fill_opacity=1.0,
            stroke_color=GRADE, stroke_width=2,
        ).move_to(formula.get_center())

        # ---------- chips a / b / c ----------
        def chip(rotulo: str, cor: str, x: float, ativo: bool) -> VGroup:
            caixa = RoundedRectangle(
                width=2.25, height=0.82, corner_radius=0.4,
                fill_color="#241239" if ativo else "#150B26",
                fill_opacity=1.0,
                stroke_color=cor if ativo else GRADE,
                stroke_width=4 if ativo else 2,
            )
            return VGroup(caixa, texto(rotulo, 34, cor)).move_to([x, 3.95, 0])

        chips = {
            "a": chip("a = 1,0", ROSA, -2.5, False),
            "b": chip("b = 0,0", LARANJA, 0.0, False),
            "c": chip("c = 0,5", VIOLETA, 2.5, False),
        }

        # ---------- grade + eixos ----------
        grade = VGroup()
        for gx in range(-3, 4):
            grade.add(Line(para_tela(gx, Y_MIN), para_tela(gx, Y_MAX),
                           color=GRADE, stroke_width=1.5))
        for gy in range(-3, 6):
            grade.add(Line(para_tela(X_MIN, gy), para_tela(X_MAX, gy),
                           color=GRADE, stroke_width=1.5))
        eixo_x = Arrow(para_tela(X_MIN, 0), para_tela(X_MAX + 0.15, 0),
                       color=EIXO, stroke_width=3, buff=0,
                       max_tip_length_to_length_ratio=0.035)
        eixo_y = Arrow(para_tela(0, Y_MIN), para_tela(0, Y_MAX + 0.15),
                       color=EIXO, stroke_width=3, buff=0,
                       max_tip_length_to_length_ratio=0.03)
        rotulos = VGroup(
            texto("x", 30, MUTED).move_to(
                para_tela(X_MAX, 0) + [0.05, -0.42, 0]),
            texto("y", 30, MUTED).move_to(
                para_tela(0, Y_MAX) + [0.34, 0.05, 0]),
            texto("0", 24, MUTED).move_to(para_tela(0, 0) + [-0.28, -0.3, 0]),
            texto("2", 24, MUTED).move_to(para_tela(2, 0) + [0, -0.32, 0]),
            texto("-2", 24, MUTED).move_to(para_tela(-2, 0) + [0, -0.32, 0]),
            texto("4", 24, MUTED).move_to(para_tela(0, 4) + [-0.32, 0, 0]),
        )

        grafico = always_redraw(
            lambda: curva(a.get_value(), b.get_value(), c.get_value()))
        vertice = always_redraw(lambda: Dot(
            para_tela(-b.get_value() / (2 * a.get_value()),
                      c.get_value() - b.get_value()**2 / (4 * a.get_value())),
            radius=0.11, color=LARANJA))
        cruzamento = always_redraw(lambda: Dot(
            para_tela(0, c.get_value()), radius=0.11, color=VIOLETA))

        # ---------- legenda (parte de baixo) ----------
        def legenda(s: str) -> VGroup:
            t = texto(s, 33)
            caixa = RoundedRectangle(
                width=7.3, height=1.55, corner_radius=0.35,
                fill_color="#150B26", fill_opacity=1.0,
                stroke_color=GRADE, stroke_width=2,
            ).move_to([0, -4.55, 0])
            t.move_to(caixa.get_center())
            if t.width > 6.9:
                t.scale_to_fit_width(6.9)
            return VGroup(caixa, t)

        rodape = texto("Diagrama original goStudy · simplificado",
                       22, MUTED, peso="NORMAL").move_to([0, -6.62, 0])

        def trocar_chip(chave: str, rotulo: str, cor: str, x: float,
                        ativo: bool):
            novo = chip(rotulo, cor, x, ativo)
            anim = Transform(chips[chave], novo)
            return anim

        # ================= 1 · abertura (~4,5 s) =================
        leg = legenda("A parábola vem de\nf(x) = a·x² + b·x + c.")
        self.play(FadeIn(marca), FadeIn(kicker), FadeIn(titulo),
                  run_time=0.9)
        self.play(FadeIn(pill), FadeIn(formula), run_time=0.7)
        self.play(FadeIn(VGroup(*chips.values())), FadeIn(grade),
                  Create(eixo_x), Create(eixo_y), FadeIn(rotulos),
                  run_time=1.1)
        self.play(Create(grafico), FadeIn(vertice), FadeIn(leg),
                  FadeIn(rodape), run_time=1.3)
        self.wait(0.5)

        # ================= 2 · coeficiente a (~9,5 s) =================
        leg2 = legenda("a manda na abertura:\nmaior |a|, mais estreita.")
        self.play(trocar_chip("a", "a = 1,8", ROSA, -2.5, True),
                  Transform(leg, leg2), a.animate.set_value(1.8),
                  run_time=2.2)
        self.wait(0.7)
        leg3 = legenda("a menor:\na parábola abre mais.")
        self.play(trocar_chip("a", "a = 0,4", ROSA, -2.5, True),
                  Transform(leg, leg3), a.animate.set_value(0.4),
                  run_time=2.2)
        self.wait(0.7)
        leg4 = legenda("a negativo: a concavidade\nvira para baixo.")
        self.play(trocar_chip("a", "a = -0,8", ROSA, -2.5, True),
                  Transform(leg, leg4), a.animate.set_value(-0.8),
                  run_time=2.4)
        self.wait(0.8)

        # ================= 3 · coeficiente b (~7,5 s) =================
        leg5 = legenda("b desloca o vértice para o lado\ne também muda a altura dele.")
        self.play(trocar_chip("a", "a = 1,0", ROSA, -2.5, False),
                  trocar_chip("b", "b = 2,0", LARANJA, 0.0, True),
                  Transform(leg, leg5),
                  a.animate.set_value(1.0), b.animate.set_value(2.0),
                  run_time=2.6)
        rotulo_vertice = texto("vértice", 28, LARANJA)
        rotulo_vertice.move_to(para_tela(-1, -0.5) + [-0.95, 0.62, 0])
        self.play(FadeIn(rotulo_vertice), run_time=0.5)
        self.wait(0.6)
        self.play(trocar_chip("b", "b = -2,0", LARANJA, 0.0, True),
                  b.animate.set_value(-2.0),
                  rotulo_vertice.animate.move_to(
                      para_tela(1, -0.5) + [0.95, 0.62, 0]),
                  run_time=2.6)
        self.wait(0.7)

        # ================= 4 · coeficiente c (~6,5 s) =================
        leg6 = legenda("c é o cruzamento com o eixo y:\nf(0) = c.")
        self.play(trocar_chip("b", "b = 0,0", LARANJA, 0.0, False),
                  trocar_chip("c", "c = 2,5", VIOLETA, 2.5, True),
                  Transform(leg, leg6), FadeOut(rotulo_vertice),
                  FadeIn(cruzamento),
                  b.animate.set_value(0.0), c.animate.set_value(2.5),
                  run_time=2.6)
        self.wait(0.7)
        self.play(trocar_chip("c", "c = -1,5", VIOLETA, 2.5, True),
                  c.animate.set_value(-1.5), run_time=2.4)
        self.wait(0.8)

        # ================= 5 · exemplo + resumo (~7 s) =================
        leg7 = legenda("Exemplo: f(x) = x² - 2x + 1\nvértice em (1, 0).")
        self.play(trocar_chip("a", "a = 1,0", ROSA, -2.5, True),
                  trocar_chip("b", "b = -2,0", LARANJA, 0.0, True),
                  trocar_chip("c", "c = 1,0", VIOLETA, 2.5, True),
                  Transform(leg, leg7),
                  b.animate.set_value(-2.0), c.animate.set_value(1.0),
                  run_time=2.6)
        self.wait(1.0)
        resumo = VGroup(
            texto("a → abertura e concavidade", 32, ROSA),
            texto("b → posição do vértice", 32, LARANJA),
            texto("c → cruza o eixo y em f(0) = c", 32, VIOLETA),
        ).arrange(DOWN, aligned_edge=LEFT, buff=0.28)
        caixa_resumo = RoundedRectangle(
            width=7.3, height=2.35, corner_radius=0.35,
            fill_color="#150B26", fill_opacity=1.0,
            stroke_color=GRADE, stroke_width=2,
        ).move_to([0, -4.9, 0])
        resumo.move_to(caixa_resumo.get_center())
        if resumo.width > 6.9:
            resumo.scale_to_fit_width(6.9)
            resumo.move_to(caixa_resumo.get_center())
        self.play(Transform(leg, VGroup(caixa_resumo, resumo)), run_time=0.9)
        self.wait(2.4)
