#!/usr/bin/env python3
"""Pipeline de assets do goStudy — fora do APK (docs/ASSET-PIPELINE.md).

Recebe uma imagem ou um vídeo e gera variantes leves para o app
(asset embutido pequeno ou pacote de conteúdo sob demanda):

  * pôster WebP e/ou JPEG (mostrado primeiro, sem autoplay);
  * vídeo MP4 H.264 otimizado para celular fraco (largura máxima,
    CRF, teto de fps, yuv420p, faststart) — só para entrada de vídeo;
  * report.json com tamanhos antes/depois, dimensões, duração e
    SHA-256 de entrada e de cada saída.

Somente biblioteca padrão do Python + FFmpeg/ffprobe via CLI
(argumentos em lista, nunca interpolação de shell). Nenhuma
dependência entra no app; só o resultado leve entra — e apenas com
licença conferida item a item (ver tools/assets.schema.json e o
registro assets.json ao lado dos assets).

Exemplos:
    python3 optimize_asset.py aula.mp4 --out-dir saida/
    python3 optimize_asset.py figura.png --out-dir saida/ --max-width 1080
    python3 optimize_asset.py aula.mp4 --out-dir saida/ \\
        --max-width 720 --crf 28 --max-fps 30 --poster-format both
"""

from __future__ import annotations

import argparse
import hashlib
import json
import shutil
import subprocess
import sys
from pathlib import Path

IMAGE_EXTS = {".png", ".jpg", ".jpeg", ".webp", ".bmp", ".tif", ".tiff", ".avif"}


def run(cmd: list[str]) -> subprocess.CompletedProcess:
    """Executa um comando externo sem shell; falha com a saída do FFmpeg."""
    proc = subprocess.run(cmd, capture_output=True, text=True)
    if proc.returncode != 0:
        tail = "\n".join((proc.stderr or proc.stdout).splitlines()[-25:])
        raise SystemExit(f"Falhou: {' '.join(cmd[:3])} ...\n{tail}")
    return proc


def probe(path: Path) -> dict:
    proc = run([
        "ffprobe", "-v", "error", "-show_format", "-show_streams",
        "-of", "json", str(path),
    ])
    return json.loads(proc.stdout)


def sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def describe(path: Path) -> dict:
    """Resumo verificável de um arquivo: tamanho, hash, dimensões, duração."""
    info = probe(path)
    video = next((s for s in info.get("streams", [])
                  if s.get("codec_type") == "video"), None)
    audio = next((s for s in info.get("streams", [])
                  if s.get("codec_type") == "audio"), None)
    fmt = info.get("format", {})
    duration = fmt.get("duration") or (video or {}).get("duration")
    return {
        "arquivo": path.name,
        "bytes": path.stat().st_size,
        "sha256": sha256(path),
        "formato": fmt.get("format_name"),
        "duracao_s": round(float(duration), 3) if duration else None,
        "video": None if video is None else {
            "codec": video.get("codec_name"),
            "largura": video.get("width"),
            "altura": video.get("height"),
            "fps": video.get("avg_frame_rate"),
            "pix_fmt": video.get("pix_fmt"),
        },
        "audio": None if audio is None else {
            "codec": audio.get("codec_name"),
            "canais": audio.get("channels"),
            "sample_rate": audio.get("sample_rate"),
        },
    }


def scale_filter(max_width: int) -> str:
    # Nunca amplia; largura par (exigência do yuv420p/H.264), altura par
    # proporcional (-2). Lanczos preserva melhor texto/diagrama ao reduzir.
    return f"scale='min({max_width},iw)':-2:flags=lanczos"


def make_poster(src: Path, out: Path, fmt: str, max_width: int,
                seek_s: float | None, quality: int) -> None:
    cmd = ["ffmpeg", "-v", "error", "-y"]
    if seek_s is not None:
        cmd += ["-ss", f"{seek_s:.3f}"]
    cmd += ["-i", str(src), "-frames:v", "1",
            "-vf", scale_filter(max_width), "-map_metadata", "-1"]
    if fmt == "webp":
        # quality 0-100 do libwebp; method 6 = compressão mais lenta/melhor.
        cmd += ["-c:v", "libwebp", "-quality", str(quality),
                "-compression_level", "6"]
    else:  # jpeg: -q:v 2 (melhor) .. 31 (pior); mapeia 100->2, 0->31.
        cmd += ["-c:v", "mjpeg", "-q:v", str(max(2, round(31 - quality * 0.29)))]
    cmd.append(str(out))
    run(cmd)


def make_video(src: Path, out: Path, max_width: int, crf: int,
               max_fps: int, preset: str, audio_kbps: int,
               has_audio: bool) -> None:
    vf = f"{scale_filter(max_width)},fps={max_fps}"
    cmd = [
        "ffmpeg", "-v", "error", "-y", "-i", str(src),
        "-map", "0:v:0",
    ]
    if has_audio:
        cmd += ["-map", "0:a:0"]
    cmd += [
        "-vf", vf,
        "-c:v", "libx264", "-profile:v", "high", "-level", "4.0",
        "-pix_fmt", "yuv420p", "-crf", str(crf), "-preset", preset,
        # GOP de ~2 s a 30 fps: seek rápido sem custar muito tamanho.
        "-g", str(max_fps * 2), "-keyint_min", str(max_fps),
        "-movflags", "+faststart", "-map_metadata", "-1",
    ]
    if has_audio:
        cmd += ["-c:a", "aac", "-b:a", f"{audio_kbps}k", "-ac", "2",
                "-ar", "48000"]
    else:
        cmd += ["-an"]
    cmd.append(str(out))
    run(cmd)


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(
        description="Gera pôster(es) + vídeo H.264 leve + report.json.")
    ap.add_argument("entrada", type=Path, help="imagem ou vídeo de entrada")
    ap.add_argument("--out-dir", type=Path, required=True,
                    help="pasta de saída (criada se não existir)")
    ap.add_argument("--max-width", type=int, default=720,
                    help="largura máxima em px, sem ampliar (padrão: 720)")
    ap.add_argument("--crf", type=int, default=28,
                    help="CRF do x264, 0-51; maior = menor arquivo "
                         "(padrão: 28; 23-28 é a faixa usual p/ aula)")
    ap.add_argument("--max-fps", type=int, default=30,
                    help="teto de fps do vídeo (padrão: 30)")
    ap.add_argument("--preset", default="medium",
                    choices=["ultrafast", "superfast", "veryfast", "faster",
                             "fast", "medium", "slow", "slower"],
                    help="preset x264: mais lento = menor arquivo "
                         "(padrão: medium)")
    ap.add_argument("--audio-kbps", type=int, default=64,
                    help="bitrate AAC estéreo em kbps (padrão: 64)")
    ap.add_argument("--poster-format", default="both",
                    choices=["webp", "jpeg", "both"],
                    help="formato do pôster (padrão: both)")
    ap.add_argument("--poster-quality", type=int, default=82,
                    help="qualidade do pôster 0-100 (padrão: 82)")
    ap.add_argument("--name", default=None,
                    help="nome-base das saídas (padrão: nome da entrada; "
                         "com --name, o pôster sai como <name>.webp/.jpg "
                         "em vez de <entrada>-poster.*)")
    ap.add_argument("--poster-seek", type=float, default=None,
                    help="segundo do pôster no vídeo "
                         "(padrão: min(1s, metade da duração))")
    args = ap.parse_args(argv)

    for tool in ("ffmpeg", "ffprobe"):
        if shutil.which(tool) is None:
            raise SystemExit(f"{tool} não encontrado no PATH.")
    if not args.entrada.is_file():
        raise SystemExit(f"Entrada não encontrada: {args.entrada}")
    if not (16 <= args.max_width <= 7680):
        raise SystemExit("--max-width fora da faixa 16..7680.")
    if not (0 <= args.crf <= 51):
        raise SystemExit("--crf fora da faixa 0..51.")
    if not (0 <= args.poster_quality <= 100):
        raise SystemExit("--poster-quality fora da faixa 0..100.")

    args.out_dir.mkdir(parents=True, exist_ok=True)
    stem = args.name or args.entrada.stem
    before = describe(args.entrada)
    is_image = args.entrada.suffix.lower() in IMAGE_EXTS
    duration = before["duracao_s"]

    outputs: list[Path] = []
    poster_seek = None
    if not is_image:
        poster_seek = args.poster_seek
        if poster_seek is None:
            poster_seek = min(1.0, (duration or 2.0) / 2)

    formats = ["webp", "jpeg"] if args.poster_format == "both" \
        else [args.poster_format]
    for fmt in formats:
        ext = "webp" if fmt == "webp" else "jpg"
        poster = args.out_dir / (f"{stem}.{ext}" if args.name
                                 else f"{stem}-poster.{ext}")
        make_poster(args.entrada, poster, fmt, args.max_width,
                    poster_seek, args.poster_quality)
        outputs.append(poster)

    if not is_image:
        video_out = args.out_dir / (f"{stem}.mp4" if args.name else
                                    f"{stem}-720p.mp4" if args.max_width == 720
                                    else f"{stem}-video.mp4")
        make_video(args.entrada, video_out, args.max_width, args.crf,
                   args.max_fps, args.preset, args.audio_kbps,
                   has_audio=before["audio"] is not None)
        outputs.append(video_out)

    after = [describe(p) for p in outputs]
    total_after = sum(a["bytes"] for a in after)
    report = {
        "entrada": before,
        "parametros": {
            "max_width": args.max_width, "crf": args.crf,
            "max_fps": args.max_fps, "preset": args.preset,
            "audio_kbps": args.audio_kbps,
            "poster_format": args.poster_format,
            "poster_quality": args.poster_quality,
            "poster_seek_s": poster_seek, "name": args.name,
            "tipo_entrada": "imagem" if is_image else "video",
        },
        "saidas": after,
        "resumo": {
            "bytes_antes": before["bytes"],
            "bytes_depois_total": total_after,
            "razao_depois_sobre_antes": round(
                total_after / before["bytes"], 4) if before["bytes"] else None,
            "reducao_percentual": round(
                100 * (1 - total_after / before["bytes"]), 2)
            if before["bytes"] else None,
        },
        "nota": ("Pôster primeiro, sem autoplay com som. Só publicar "
                 "(embutido ou pacote) com origem/licença conferidas "
                 "item a item (tools/assets.schema.json) e "
                 "alt text/transcrição."),
    }
    report_path = args.out_dir / "report.json"
    report_path.write_text(json.dumps(report, ensure_ascii=False, indent=2)
                           + "\n", encoding="utf-8")

    print(json.dumps(report["resumo"], ensure_ascii=False))
    for a in after:
        v = a["video"] or {}
        print(f"  {a['arquivo']}: {a['bytes']} bytes "
              f"{v.get('largura')}x{v.get('altura')} "
              f"dur={a['duracao_s']}s sha256={a['sha256'][:12]}…")
    print(f"Relatório: {report_path}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
