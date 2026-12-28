"""Microanimação goStudy (Piloto D) — gráficos de MRU × MRUV.

Manim Community 0.22.1, SEM LaTeX: só `Text` (Pango/Noto Sans) e fórmulas
em texto Unicode (t², Δs, ×, →). Vertical 720x1280 @30fps, sem áudio,
legenda pt-BR queimada na imagem (+ WebVTT ao lado).

Exemplo único e conferível: os dois partem da origem.
  MRU : v = 2 m/s constante        -> s = 2t
  MRUV: a = 1 m/s², v0 = 0         -> v = t, s = t²/2
Em t = 4 s os dois estão em s = 8 m, mas com v = 2 m/s (MRU) e
v = 4 m/s (MRUV). Área sob v × t até 4 s: MRU 2·4 = 8 m;
MRUV (4·4)/2 = 8 m — o mesmo deslocamento, como deve ser.

Identidade gS: fundo noite #0B0714, violeta (MRU) + laranja (MRUV),
rosa nos destaques. Arte original, simplificada, rotulada
"não é figura oficial de prova". Uso previsto: só explicação
pós-tentativa, verso de flashcard ou apoio de aula.

Render (a partir desta pasta):
  ~/workspace/tools/media-motion/.venv/bin/python -m manim render \
      --media_dir /tmp/manim-piloto-d mru-mruv-graficos.py MruMruvGraficos
Depois otimizar com FFmpeg (H.264 CRF 28, faststart, pôster WebP/JPEG)
— comandos exatos em manim.md.
"""

import numpy as np
from manim import (
    BOLD, DOWN, LEFT, Arrow, Create, DashedLine, Dot, FadeIn, FadeOut,
    Line, Polygon, RoundedRectangle, Scene, Text, Transform, VMobject,
    VGroup, ValueTracker, always_redraw, config,
)

config.pixel_width = 720
config.pixel_height = 1280
config.frame_rate = 30
config.frame_width = 8.0
config.frame_height = 14.2222
config.background_color = "#0B0714"

NOITE = "#0B0714"
ROSA = "#F472B6"      # destaques (tangente, encontro)
VIOLETA = "#C084FC"   # MRU
LARANJA = "#FB923C"   # MRUV
BRANCO = "#FFF7ED"
MUTED = "#B8A9D9"
GRADE = "#2A1B45"
EIXO = "#8B7BB8"
FONTE = "Noto Sans"

# Dados: t de 0 a 4 s; s de 0 a 8 m; v de 0 a 4 m/s.
# Painel s × t: y de tela 1.15 (s=0) a 4.05 (s=8).
# Painel v × t: y de tela -2.55 (v=0) a 0.25 (v=4).
# Eixo t comum: x de tela -3.1 (t=0) a 3.1 (t=4).
def tela_x(t: float) -> float:
    return -3.1 + t / 4.0 * 6.2


def map_s(t: float, s: float) -> np.ndarray:
    return np.array([tela_x(t), 1.15 + s / 8.0 * 2.9, 0.0])


def map_v(t: float, v: float) -> np.ndarray:
    return np.array([tela_x(t), -2.55 + v / 4.0 * 2.8, 0.0])


def curva(pontos, cor: str) -> VGroup:
    brilho = VMobject().set_points_smoothly(pontos)
    brilho.set_stroke(cor, width=15, opacity=0.16)
    linha = VMobject().set_points_smoothly(pontos)
    linha.set_stroke(cor, width=7, opacity=1.0)
    return VGroup(brilho, linha)


def texto(s: str, tamanho: float, cor: str = BRANCO, peso=BOLD) -> Text:
    return Text(s, font=FONTE, font_size=tamanho, color=cor, weight=peso)


class MruMruvGraficos(Scene):
    def construct(self) -> None:
        t_varredura = ValueTracker(0.0)

        # ---------- topo: marca, título, chips ----------
        marca = texto("gS", 34, ROSA).move_to([-3.45, 6.62, 0])
        kicker = texto("CINEMÁTICA · GRÁFICOS", 25, LARANJA)
        kicker.move_to([0.35, 6.62, 0])
        titulo = texto("MRU × MRUV: lendo os gráficos", 42)
        if titulo.width > 7.3:
            titulo.scale_to_fit_width(7.3)
        titulo.move_to([0, 5.95, 0])

        def chip(rotulo: str, cor: str, x: float) -> VGroup:
            caixa = RoundedRectangle(
                width=3.5, height=0.82, corner_radius=0.4,
                fill_color="#1B0F30", fill_opacity=1.0,
                stroke_color=cor, stroke_width=3,
            )
            return VGroup(caixa, texto(rotulo, 28, cor)).move_to([x, 5.18, 0])

        chips = VGroup(
            chip("MRU · v = 2 m/s", VIOLETA, -1.82),
            chip("MRUV · a = 1 m/s²", LARANJA, 1.82),
        )

        # ---------- painéis: rótulos, grade, eixos ----------
        rotulo_s = texto("posição × tempo   s × t", 30, BRANCO)
        rotulo_s.move_to([-3.1 + rotulo_s.width / 2, 4.48, 0])
        rotulo_v = texto("velocidade × tempo   v × t", 30, BRANCO)
        rotulo_v.move_to([-3.1 + rotulo_v.width / 2, 0.68, 0])

        grade = VGroup()
        for tt in range(5):
            grade.add(Line(map_s(tt, 0), map_s(tt, 8),
                           color=GRADE, stroke_width=1.5))
            grade.add(Line(map_v(tt, 0), map_v(tt, 4),
                           color=GRADE, stroke_width=1.5))
        for ss in (2, 4, 6, 8):
            grade.add(Line(map_s(0, ss), map_s(4, ss),
                           color=GRADE, stroke_width=1.5))
        for vv in (1, 2, 3, 4):
            grade.add(Line(map_v(0, vv), map_v(4, vv),
                           color=GRADE, stroke_width=1.5))

        eixos = VGroup(
            Arrow(map_s(0, 0), map_s(4.18, 0), color=EIXO, stroke_width=3,
                  buff=0, max_tip_length_to_length_ratio=0.04),
            Arrow(map_s(0, 0), map_s(0, 8.55), color=EIXO, stroke_width=3,
                  buff=0, max_tip_length_to_length_ratio=0.045),
            Arrow(map_v(0, 0), map_v(4.18, 0), color=EIXO, stroke_width=3,
                  buff=0, max_tip_length_to_length_ratio=0.04),
            Arrow(map_v(0, 0), map_v(0, 4.35), color=EIXO, stroke_width=3,
                  buff=0, max_tip_length_to_length_ratio=0.045),
        )
        marcas = VGroup(
            texto("8", 23, MUTED).move_to(map_s(0, 8) + [-0.3, 0, 0]),
            texto("4", 23, MUTED).move_to(map_s(0, 4) + [-0.3, 0, 0]),
            texto("s (m)", 24, MUTED).move_to(map_s(0, 8) + [0.58, -0.08, 0]),
            texto("4", 23, MUTED).move_to(map_v(0, 4) + [-0.3, 0, 0]),
            texto("2", 23, MUTED).move_to(map_v(0, 2) + [-0.3, 0, 0]),
            texto("v (m/s)", 24, MUTED).move_to(map_v(0, 4) + [0.72, -0.08, 0]),
            texto("0", 23, MUTED).move_to(map_v(0, 0) + [-0.28, -0.3, 0]),
            texto("2", 23, MUTED).move_to(map_v(2, 0) + [0, -0.32, 0]),
            texto("4", 23, MUTED).move_to(map_v(4, 0) + [0, -0.32, 0]),
            texto("t (s)", 24, MUTED).move_to([3.48, -2.24, 0]),
        )

        # ---------- curvas ----------
        ts = np.linspace(0, 4, 160)
        mru_s = curva([map_s(t, 2 * t) for t in ts], VIOLETA)
        mruv_s = curva([map_s(t, t * t / 2) for t in ts], LARANJA)
        mru_v = curva([map_v(t, 2.0) for t in ts], VIOLETA)
        mruv_v = curva([map_v(t, t) for t in ts], LARANJA)

        rot_curvas = VGroup(
            texto("s = 2t", 28, VIOLETA).move_to(map_s(1.55, 3.1) + [-0.55, 0.42, 0]),
            texto("s = t²/2", 28, LARANJA).move_to(map_s(3.05, 4.65) + [0.62, -0.5, 0]),
            texto("v = 2", 28, VIOLETA).move_to(map_v(0.85, 2) + [0, 0.4, 0]),
            texto("v = t", 28, LARANJA).move_to(map_v(3.15, 3.15) + [0.55, -0.48, 0]),
        )

        # ---------- fase inclinação: tangente em t = 3 ----------
        # Tangente à parábola em t=3 (s=4,5; v=3): s = 4,5 + 3·(t-3).
        tangente = VGroup(
            DashedLine(map_s(2.15, 4.5 + 3 * (2.15 - 3)),
                       map_s(3.85, 4.5 + 3 * (3.85 - 3)),
                       color=ROSA, stroke_width=5, dash_length=0.14),
            Dot(map_s(3, 4.5), radius=0.11, color=ROSA),
            texto("incl. = v = 3 m/s", 27, ROSA).move_to(map_s(2.3, 7.35)),
        )

        # ---------- fase área sob v × t ----------
        area_mru = Polygon(map_v(0, 0), map_v(4, 0), map_v(4, 2), map_v(0, 2),
                           fill_color=VIOLETA, fill_opacity=0.30,
                           stroke_color=VIOLETA, stroke_width=2)
        area_mruv = Polygon(map_v(0, 0), map_v(4, 0), map_v(4, 4),
                            fill_color=LARANJA, fill_opacity=0.30,
                            stroke_color=LARANJA, stroke_width=2)
        rot_areas = VGroup(
            texto("2 × 4 = 8 m", 28, BRANCO).move_to(map_v(1.05, 1.0)),
            texto("(4 × 4) ÷ 2 = 8 m", 28, BRANCO).move_to(
                map_v(3.05, 0.85) + [0.1, 0, 0]),
        )

        # ---------- varredura t: 0 → 4 nos dois painéis ----------
        def varredura() -> VGroup:
            t = t_varredura.get_value()
            return VGroup(
                DashedLine(map_s(t, 0), map_s(t, 8), color=ROSA,
                           stroke_width=3, dash_length=0.12),
                DashedLine(map_v(t, 0), map_v(t, 4), color=ROSA,
                           stroke_width=3, dash_length=0.12),
                Dot(map_s(t, 2 * t), radius=0.12, color=VIOLETA),
                Dot(map_s(t, t * t / 2), radius=0.12, color=LARANJA),
                Dot(map_v(t, 2.0), radius=0.12, color=VIOLETA),
                Dot(map_v(t, t), radius=0.12, color=LARANJA),
            )

        pontos = always_redraw(varredura)
        encontro = VGroup(
            Dot(map_s(4, 8), radius=0.2, color=ROSA, fill_opacity=0.35),
            Dot(map_s(4, 8), radius=0.11, color=ROSA),
            texto("8 m", 30, ROSA).move_to(map_s(4, 8) + [-0.55, 0.3, 0]),
        )

        # ---------- legenda + faixa de fórmulas + rodapé ----------
        def legenda(s: str) -> VGroup:
            t = texto(s, 33)
            caixa = RoundedRectangle(
                width=7.3, height=1.65, corner_radius=0.35,
                fill_color="#150B26", fill_opacity=1.0,
                stroke_color=GRADE, stroke_width=2,
            ).move_to([0, -3.95, 0])
            t.move_to(caixa.get_center())
            if t.width > 6.9:
                t.scale_to_fit_width(6.9)
                t.move_to(caixa.get_center())
            return VGroup(caixa, t)

        formulas = texto("MRU: s = 2t    ·    MRUV: v = t,  s = t²/2",
                         27, MUTED)
        if formulas.width > 7.1:
            formulas.scale_to_fit_width(7.1)
        formulas.move_to([0, -5.55, 0])
        rodape = texto(
            "Diagrama original goStudy · simplificado · "
            "não é figura oficial de prova", 20, MUTED, peso="NORMAL")
        if rodape.width > 7.3:
            rodape.scale_to_fit_width(7.3)
        rodape.move_to([0, -6.68, 0])

        # ================= 1 · abertura (0–4 s) =================
        leg = legenda("Dois movimentos, dois gráficos:\n"
                      "posição e velocidade no tempo.")
        self.play(FadeIn(marca), FadeIn(kicker), FadeIn(titulo),
                  run_time=0.8)
        self.play(FadeIn(chips), FadeIn(rotulo_s), FadeIn(rotulo_v),
                  FadeIn(grade), Create(eixos), FadeIn(marcas),
                  FadeIn(leg), FadeIn(formulas), FadeIn(rodape),
                  run_time=1.2)
        self.wait(2.0)

        # ================= 2 · MRU (4–8 s) =================
        leg2 = legenda("MRU: velocidade constante.\n"
                       "s × t é reta; v × t é horizontal.")
        self.play(Create(mru_s), Create(mru_v), Transform(leg, leg2),
                  run_time=2.4)
        self.play(FadeIn(rot_curvas[0]), FadeIn(rot_curvas[2]),
                  run_time=0.6)
        self.wait(1.0)

        # ================= 3 · MRUV (8–12 s) =================
        leg3 = legenda("MRUV: aceleração constante.\n"
                       "s × t: parábola · v × t: reta inclinada.")
        self.play(Create(mruv_s), Create(mruv_v), Transform(leg, leg3),
                  run_time=2.4)
        self.play(FadeIn(rot_curvas[1]), FadeIn(rot_curvas[3]),
                  run_time=0.6)
        self.wait(1.0)

        # ================= 4 · inclinação em s × t (12–16 s) =================
        leg4 = legenda("Em s × t, a inclinação\n"
                       "da curva é a velocidade.")
        self.play(FadeIn(tangente), Transform(leg, leg4), run_time=1.0)
        self.wait(2.2)
        self.play(FadeOut(tangente), run_time=0.8)

        # ================= 5 · área em v × t (16–20,5 s) =================
        leg5 = legenda("Em v × t, a área sob a curva\n"
                       "é o deslocamento Δs.")
        self.play(FadeIn(area_mru), FadeIn(area_mruv), FadeIn(rot_areas),
                  Transform(leg, leg5), run_time=1.2)
        self.wait(2.3)
        self.play(FadeOut(area_mru), FadeOut(area_mruv),
                  FadeOut(rot_areas), run_time=1.0)

        # ================= 6 · varredura e encontro (20,5–28,5 s) =================
        leg6 = legenda("Acompanhe os pontos nos\n"
                       "dois gráficos ao mesmo tempo.")
        self.play(FadeIn(pontos), Transform(leg, leg6), run_time=0.8)
        self.play(t_varredura.animate.set_value(4.0), run_time=4.2)
        leg7 = legenda("Em t = 4 s, ambos estão em 8 m,\n"
                       "mas v = 2 m/s (MRU) e 4 m/s (MRUV).")
        self.play(FadeIn(encontro), Transform(leg, leg7), run_time=0.8)
        self.wait(2.2)

        # ================= 7 · resumo (28,5–32,5 s) =================
        resumo = VGroup(
            texto("MRU → v constante · s × t é reta", 31, VIOLETA),
            texto("MRUV → a constante · s × t é parábola", 31, LARANJA),
            texto("s × t: inclinação = v", 31, ROSA),
            texto("v × t: inclinação = a · área = Δs", 31, BRANCO),
        ).arrange(DOWN, aligned_edge=LEFT, buff=0.3)
        caixa_resumo = RoundedRectangle(
            width=7.3, height=2.9, corner_radius=0.35,
            fill_color="#150B26", fill_opacity=1.0,
            stroke_color=GRADE, stroke_width=2,
        ).move_to([0, -4.85, 0])
        resumo.move_to(caixa_resumo.get_center())
        if resumo.width > 6.9:
            resumo.scale_to_fit_width(6.9)
            resumo.move_to(caixa_resumo.get_center())
        self.play(Transform(leg, VGroup(caixa_resumo, resumo)),
                  FadeOut(formulas), run_time=1.0)
        self.wait(3.0)
