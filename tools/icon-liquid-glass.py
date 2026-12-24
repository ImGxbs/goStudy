#!/usr/bin/env python3
"""Liquid Glass (.icon) layers + preview for goStudy. Run: python3 tools/icon-liquid-glass.py"""
import os, sys, json, base64, hashlib
sys.path.insert(0, os.path.dirname(__file__))
os.chdir(os.path.join(os.path.dirname(__file__), '..'))
# reuse geometry from icon-art without running its --write block
src = open('tools/icon-art.py').read().split('# --- definitive')[0]
exec(src)
from PIL import Image, ImageDraw, ImageFilter, ImageChops

def layer_masks():
    s, bowl, stem = paths(); w = 96
    ms = Image.new('L', (W, W), 0); stroke(ImageDraw.Draw(ms), s, w)
    mg = Image.new('L', (W, W), 0); d = ImageDraw.Draw(mg); stroke(d, bowl, w); stroke(d, stem, w)
    gap = Image.new('L', (W, W), 0); d = ImageDraw.Draw(gap); stroke(d, bowl, w+30); stroke(d, stem, w+30)
    ms = ImageChops.subtract(ms, gap)  # transparent interlace cut, not painted bg
    return ms, mg

def spark_mask():
    m = Image.new('L', (W, W), 0); d = ImageDraw.Draw(m)
    cx, cy, r = 838*S, 255*S, 30*S
    d.polygon([(cx,cy-r),(cx+r*.3,cy-r*.3),(cx+r,cy),(cx+r*.3,cy+r*.3),(cx,cy+r),(cx-r*.3,cy+r*.3),(cx-r,cy),(cx-r*.3,cy-r*.3)], fill=255)
    return m

def down(img): return img.resize((1024, 1024), Image.LANCZOS)

ms, mg = layer_masks()
s_layer = down(grad(ms, (255,140,0), (255,45,110)))
g_layer = down(grad(mg, (255,45,150), (145,60,255)))
spark = Image.new('RGBA', (W, W), (0,0,0,0))
spark.paste(Image.new('RGBA', (W, W), (255,255,255,255)), (0,0), spark_mask())
spark = down(spark)

pkg = 'apps/mobile/assets/AppIcon.icon'
os.makedirs(f'{pkg}/Assets', exist_ok=True)
s_layer.save(f'{pkg}/Assets/s-layer.png')
g_layer.save(f'{pkg}/Assets/g-layer.png')
spark.save(f'{pkg}/Assets/spark-layer.png')

icon = {
  "fill-specializations": [
    {"value": {"linear-gradient": ["srgb:0.04314,0.02745,0.07843,1.00000", "srgb:0.12157,0.04314,0.21961,1.00000"]}},
    {"appearance": "dark", "value": {"solid": "srgb:0.00000,0.00000,0.00000,1.00000"}}
  ],
  "groups": [
    {"name": "S", "lighting": "individual", "specular": True,
     "shadow": {"kind": "layer-color", "opacity": 0.35},
     "translucency": {"enabled": True, "value": 0.35},
     "layers": [{"name": "S", "glass": True, "image-name": "s-layer.png"}]},
    {"name": "g", "lighting": "individual", "specular": True,
     "shadow": {"kind": "layer-color", "opacity": 0.4},
     "translucency": {"enabled": True, "value": 0.3},
     "layers": [{"name": "g", "glass": True, "image-name": "g-layer.png"},
                {"name": "Spark", "glass": True, "image-name": "spark-layer.png"}]}
  ],
  "supported-platforms": {"circles": ["watchOS"], "squares": "shared"}
}
json.dump(icon, open(f'{pkg}/icon.json', 'w'), indent=2)

# --- simulated preview (approximation; real render is by iOS) ---
def rounded(img, rad=225):
    m = Image.new('L', img.size, 0)
    ImageDraw.Draw(m).rounded_rectangle([0,0,img.width,img.height], rad*img.width//1024, fill=255)
    out = Image.new('RGBA', img.size, (0,0,0,0)); out.paste(img, (0,0), m); return out

def glassify(layer, tint=None, alpha=235):
    """specular top edge + slight translucency approximation"""
    a = layer.split()[3]
    edge = ImageChops.subtract(a, a.filter(ImageFilter.MaxFilter(15)).point(lambda v: v))
    # top highlight: alpha shifted down subtracted
    shifted = Image.new('L', a.size, 0); shifted.paste(a, (0, 10))
    hi = ImageChops.subtract(a, shifted).filter(ImageFilter.GaussianBlur(4))
    base = layer.copy()
    if tint:
        solid = Image.new('RGBA', layer.size, tint+(255,))
        solid.putalpha(a); base = solid
    base.putalpha(a.point(lambda v: v*alpha//255))
    glow = Image.new('RGBA', layer.size, (255,255,255,255)); glow.putalpha(hi.point(lambda v: v*200//255))
    base.alpha_composite(glow); return base

def wallpaper(c1, c2, size=512):
    small = Image.new('RGB', (64,64))
    for y in range(64):
        for x in range(64):
            t=(x+y)/126; small.putpixel((x,y), tuple(int(c1[i]+(c2[i]-c1[i])*t) for i in range(3)))
    return small.resize((size,size), Image.BILINEAR).convert('RGBA')

def tile(mode, wp):
    size = 512
    bg = wallpaper(*wp, size)
    if mode == 'default':
        bg = Image.alpha_composite(bg, Image.new('RGBA',(size,size),(11,7,20,255)))
        layers = [glassify(s_layer), glassify(g_layer), glassify(spark)]
    elif mode == 'dark':
        bg = Image.alpha_composite(bg, Image.new('RGBA',(size,size),(0,0,0,255)))
        layers = [glassify(s_layer), glassify(g_layer), glassify(spark)]
    elif mode == 'clear':
        layers = [glassify(s_layer, tint=(255,255,255), alpha=110),
                  glassify(g_layer, tint=(255,255,255), alpha=140),
                  glassify(spark, alpha=180)]
    else:  # tinted
        layers = [glassify(s_layer, tint=(255,120,60), alpha=200),
                  glassify(g_layer, tint=(200,80,255), alpha=200),
                  glassify(spark, alpha=220)]
    for l in layers:
        bg.alpha_composite(l.resize((size,size), Image.LANCZOS))
    return rounded(bg)

modes = [('default',(60,40,120),(20,10,50)), ('dark',(30,30,40),(5,5,10)),
         ('clear',(0,180,200),(120,60,220)), ('clear',(255,140,80),(200,40,120)),
         ('tinted',(40,60,90),(10,20,40)), ('tinted',(90,90,100),(30,30,35))]
sheet = Image.new('RGBA', (512*3+80, 512*2+60), (24,24,28,255))
for i,(mode,*wp) in enumerate(modes):
    sheet.alpha_composite(tile(mode, wp), (20+(i%3)*532, 20+(i//3)*532))
sheet.convert('RGB').save(os.path.expanduser('~/workspace/imagine_media/gostudy-icon-liquid-glass-preview.png'))
print('liquid glass package + preview written')
