from PIL import Image, ImageDraw, ImageChops
import math
S=3; W=1024*S
def bez(p0,p1,p2,p3,n=120):
    return [((1-t)**3*p0[0]+3*(1-t)**2*t*p1[0]+3*(1-t)*t*t*p2[0]+t**3*p3[0],
             (1-t)**3*p0[1]+3*(1-t)**2*t*p1[1]+3*(1-t)*t*t*p2[1]+t**3*p3[1]) for t in [i/n for i in range(n+1)]]
def stroke(d,pts,w,color=255):
    r=w*S/2
    for x,y in pts: d.ellipse([x*S-r,y*S-r,x*S+r,y*S+r],fill=color)
def grad(mask,c1,c2):
    small=Image.new('RGB',(256,256))
    for y in range(256):
        for x in range(256):
            t=(x+y)/510; small.putpixel((x,y),tuple(int(c1[i]+(c2[i]-c1[i])*t) for i in range(3)))
    g=small.resize((W,W),Image.BILINEAR)
    out=Image.new('RGBA',(W,W),(0,0,0,0)); out.paste(g,(0,0),mask); return out
def paths():
    s=bez((795,350),(730,250),(560,250),(560,375))+bez((560,375),(560,490),(795,490),(795,610))+bez((795,610),(795,740),(580,750),(510,645))
    bowl=[(340+155*math.cos(math.radians(a)),425+155*math.sin(math.radians(a))) for a in range(-50,311,2)]
    stem=[(495,285+i*3) for i in range(120)]+bez((495,645),(495,775),(390,800),(310,765))+bez((310,765),(240,735),(245,660),(310,635))
    return s,bowl,stem
def render(bg=(11,7,20,255),mono=None,fg=False,scale=1.0):
    img=Image.new('RGBA',(W,W),(0,0,0,0) if fg else bg)
    s,bowl,stem=paths(); w=96
    ms=Image.new('L',(W,W),0); stroke(ImageDraw.Draw(ms),s,w)
    mg=Image.new('L',(W,W),0); d=ImageDraw.Draw(mg); stroke(d,bowl,w); stroke(d,stem,w)
    gap=Image.new('L',(W,W),0); d=ImageDraw.Draw(gap); stroke(d,bowl,w+30); stroke(d,stem,w+30)
    if mono:
        combined=ImageChops.lighter(ImageChops.subtract(ms,gap),mg)
        img.paste(Image.new('RGBA',(W,W),mono+(255,)),(0,0),combined)
    else:
        img.alpha_composite(grad(ms,(255,140,0),(255,45,110)))
        if fg:
            img.putalpha(ImageChops.subtract(img.split()[3],gap))
        else:
            img.paste(Image.new('RGBA',(W,W),bg),(0,0),gap)
        img.alpha_composite(grad(mg,(255,45,150),(145,60,255)))
        d=ImageDraw.Draw(img); cx,cy,r=838*S,255*S,30*S
        d.polygon([(cx,cy-r),(cx+r*.3,cy-r*.3),(cx+r,cy),(cx+r*.3,cy+r*.3),(cx,cy+r),(cx-r*.3,cy+r*.3),(cx-r,cy),(cx-r*.3,cy-r*.3)],fill=(255,255,255,240))
    out=img.resize((1024,1024),Image.LANCZOS)
    if scale!=1:
        inner=out.resize((int(1024*scale),)*2,Image.LANCZOS)
        canvas=Image.new('RGBA',(1024,1024),(0,0,0,0) if fg or mono else bg)
        canvas.alpha_composite(inner,((1024-inner.width)//2,)*2); out=canvas
    return out

# --- definitive asset generation (run: python3 tools/icon-art.py --write) ---
import os, sys
if '--write' in sys.argv:
    root=os.path.join(os.path.dirname(__file__),'..','apps','mobile','assets')
    os.makedirs(root,exist_ok=True)
    dark=(11,7,20,255); light=(250,247,255,255)
    render(bg=dark).convert('RGB').save(f'{root}/icon.png')
    render(bg=dark).convert('RGB').save(f'{root}/icon-ios-dark.png')
    render(bg=light).convert('RGB').save(f'{root}/icon-ios-light.png')
    render(bg=(0,0,0,255),mono=(255,255,255)).convert('RGB').save(f'{root}/icon-ios-tinted.png')
    render(fg=True,scale=0.72).save(f'{root}/adaptive-icon.png')
    render(mono=(255,255,255),fg=True,scale=0.72).save(f'{root}/monochrome-icon.png')
    render(bg=dark).resize((48,48),Image.LANCZOS).convert('RGB').save(f'{root}/favicon.png')
    splash=Image.new('RGB',(1284,2778),dark[:3])
    ic=render(fg=True).resize((640,640),Image.LANCZOS)
    splash.paste(ic,((1284-640)//2,(2778-640)//2),ic); splash.save(f'{root}/splash.png')
    print('assets written to',root)
