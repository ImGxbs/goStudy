#!/usr/bin/env python3
"""Reintegrate 2026-12-25 figure-quarantine rescues (Gabriel authorized
one-by-one rescue + hosting). Reads the six staging results.json files,
validates every rescued row/figure, appends rows to the seed, shrinks
the exact quarantine list to what remains, copies figures into
figures/, merges the manifest and prepares the b64 hosting bundle.
Hosting itself is a separate authorized push of figures/*.b64.txt.
"""
import base64, collections, gzip, hashlib, json, re, shutil, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SEED_DIR = ROOT / "apps/mobile/src/practice/question-seed"
GROUPS = ["pas-unb","fuvest-unicamp-uerj","enem-encceja-cefet","military","obmep-obf-upe","vestibulinho"]
HOST = "https://raw.githubusercontent.com/ImGxbs/goStudy/main/"
SUBJECTS = {"matematica","portugues","fisica","quimica","biologia","historia","geografia","ingles","espanhol","frances","literatura","filosofia","sociologia","artes","ciencias","administracao","economia","contabilidade","direito-civil","direito-penal","direito-constitucional","direito-administrativo","computacao","geral"}

def decode_seed():
    files = sorted(SEED_DIR.glob("chunk-*.ts"), key=lambda f:int(re.search(r"chunk-(\d+)",f.name).group(1)))
    rows=[]
    for f in files:
        b64=re.search(r'"([A-Za-z0-9+/=]+)"',f.read_text()).group(1)
        raw=gzip.decompress(base64.b64decode(b64)).decode()
        rows += [json.loads(x) for x in raw.splitlines() if x.strip()]
    return files,rows

def write_seed(files,rows):
    per=-(-len(rows)//len(files))
    for i,f in enumerate(files):
        raw="\n".join(json.dumps(r,ensure_ascii=False) for r in rows[i*per:(i+1)*per])+"\n"
        b64=base64.b64encode(gzip.compress(raw.encode(),9)).decode()
        f.write_text("// Generated seed data (base64 gzip, tuple rows). Do not edit; see docs/IMAGE-CACHE.md.\n"+f'export const SEED_CHUNK_{i} =\n  "{b64}";\n')

def md(sha,w,h): return f"![figura|{w}x{h}]({HOST}{sha}.webp)"

def parse_options(text):
    # Split trailing a) ... e) ... alternatives from dataset text.
    m=list(re.finditer(r"(?m)^\s*\(?([a-eA-E])\)\s*",text))
    # choose longest suffix sequence starting at a/A
    best=None
    for start in range(len(m)):
     for n in range(2,6):
        seq=m[start:start+n]
        if len(seq)==n and [x.group(1).lower() for x in seq]==[chr(97+i) for i in range(len(seq))]:
            prompt=text[:seq[0].start()].strip()
            opts=[]
            for i,x in enumerate(seq):
                end=seq[i+1].start() if i+1<len(seq) else len(text)
                opts.append(re.sub(r"\s+"," ",text[x.end():end]).strip())
            opts[-1]=re.sub(r"\s*[a-eA-E]\)\s*$","",opts[-1]).strip()
            if len(prompt)>20 and all(opts) and (best is None or n>=len(best[1])):
                best=(prompt,opts)
    return best or (text.strip(),[])

def main():
    dry="--dry-run" in sys.argv
    quarantine=json.loads((ROOT/"tools/figure-quarantine-2026-12-25.json").read_text())
    qby={q["id"]:q for q in quarantine["quarantine"]}
    rescued=[]; remaining=[]; figures={}  # sha -> (srcpath,w,h,bytes,ids)
    seen=set()
    def add_figure(group,fig,qid):
        if not fig: return None
        sha=fig.get("sha256") or Path(fig["file"]).stem
        # locate file
        cands=[ROOT/"tools"/f"figure-rescue-2026-12-25-{group}"/fig["file"],
               ROOT/"tools"/f"figure-rescue-2026-12-25-{group}"/Path(fig["file"]).name,
               ROOT/"tools"/f"figure-rescue-2026-12-25-{group}"/"crops"/Path(fig["file"]).name,
               ROOT/"tools"/f"figure-rescue-2026-12-25-{group}"/"figures"/Path(fig["file"]).name]
        src=next((c for c in cands if c.exists()),None)
        if src is None: raise SystemExit(f"figure file missing {group} {qid} {fig['file']}")
        data=src.read_bytes(); digest=hashlib.sha256(data).hexdigest()
        if digest!=sha: raise SystemExit(f"hash mismatch {src} {digest} != {sha}")
        if data[:4]!=b"RIFF" or data[8:12]!=b"WEBP": raise SystemExit(f"not webp {src}")
        w,h=fig.get("width"),fig.get("height")
        if not w or not h:
            # parse from markdown in row later; fail loudly
            raise SystemExit(f"figure dims missing {group} {qid} {fig}")
        figures.setdefault(sha,{"src":str(src),"width":w,"height":h,"bytes":len(data),"ids":[]})["ids"].append(qid)
        return sha,w,h
    def collect_figs(group,r,qid):
        out=[]
        figs=[]
        if isinstance(r.get("figures"),list): figs+=r["figures"]
        if isinstance(r.get("figure"),dict): figs.append(r["figure"])
        for fig in figs:
            got=add_figure(group,fig,qid)
            if got: out.append(got)
        return out
    for group in GROUPS:
        d=json.loads((ROOT/"tools"/f"figure-rescue-2026-12-25-{group}"/"results.json").read_text())
        items=d.get("results") or d.get("items")
        for r in items:
            qid=r.get("quarantineId") or r["id"]
            if qid not in qby and ("expanded:"+qid) in qby:
                qid="expanded:"+qid
            if qid in seen: raise SystemExit(f"dup {qid}")
            seen.add(qid)
            if qid not in qby: raise SystemExit(f"not quarantined {qid}")
            status=r.get("status","")
            if "not-recoverable" in status or "not_rescued" in status or status=="remaining":
                remaining.append({"id":qid,"group":group,"status":status,"reason":r.get("reason") or r.get("exactReason")})
                continue
            figs=collect_figs(group,r,qid)
            row=None
            if group=="military": row=list(r["seedTuple"])
            elif group in ("obmep-obf-upe","vestibulinho"): row=list(r["row"]) if r.get("row") else None
            elif group=="pas-unb":
                row=list(r["recovered_seed_row"])
                # replace placeholders with hosted markdown
                prompt=row[3]
                for sha,w,h in figs:
                    prompt=re.sub(r"\{\{FIGURE:[^}]*"+sha[:12]+r"[^}]*\}\}",md(sha,w,h),prompt)
                    prompt=prompt.replace("{{FIGURE:"+sha+".webp}}",md(sha,w,h))
                # any remaining placeholder: append figures in order
                if "{{FIGURE:" in prompt:
                    prompt=re.sub(r"\{\{FIGURE:[^}]*\}\}","",prompt).rstrip()+"\n\n"+"\n\n".join(md(s,w,h) for s,w,h in figs)
                row[3]=prompt
            elif group=="enem-encceja-cefet":
                x=r["row"]; prompt=x["prompt"]
                prompt=re.sub(r"!\[figura\|(\d+x\d+)\]\(crops/([0-9a-f]{64})\.webp\)",lambda m:f"![figura|{m.group(1)}]({HOST}{m.group(2)}.webp)",prompt)
                diff=0 if x.get("nivel")=="ingresso_tecnico" else 1
                row=[0,qid,0,prompt,diff,list(x["options"])+[x["correctIndex"]],x["attribution"],2,x["sourceUrl"],x["banca"],x["year"],x["subject"],x.get("area"),0,x["banca"],None,None]
            elif group=="fuvest-unicamp-uerj":
                texto=r["rowRecovery"]["textoHf"]
                prompt,opts=parse_options(texto)
                prompt=re.sub(r"^\d{1,3}\s+","",prompt)
                repair=r.get("promptRepair") or {}
                if repair.get("alternativesCleaned"): opts=repair["alternativesCleaned"]
                if repair.get("baseText"):
                    title=repair.get("baseTextTitle") or "Texto-base"
                    prompt=f"{title}\n\n{repair['baseText']}\n\n{prompt}"
                extra=[]
                if repair.get("emphasis"): extra.append(str(repair["emphasis"]))
                if repair.get("equations"): extra.append("\n".join(repair["equations"]))
                if repair.get("table"):
                    t=repair["table"]; extra.append("| "+" | ".join(t["headers"])+" |\n| "+" | ".join("---" for _ in t["headers"])+" |\n" + "\n".join("| "+" | ".join(row)+" |" for row in t["rows"]))
                if extra: prompt=prompt.rstrip()+"\n\n"+"\n\n".join(extra)
                if figs: prompt=prompt.rstrip()+"\n\n"+"\n\n".join(md(s,w,h) for s,w,h in figs)
                gab=r["verification"]["gabarito"]; ci=ord(gab.upper())-65
                diff=2 if r["banca"] in ("FUVEST","UNICAMP") else 1
                row=[0,qid,0,prompt,diff,opts+[ci],f"{r['banca']} {r['year']}",2,r["source"]["officialUrl"],r["banca"],r["year"],r["subject"],None,0,r["banca"],None,None]
            if row is None: raise SystemExit(f"no row {group} {qid} {status}")
            # known subject corrections noted by rescuers
            SUBJECT_FIX={"expanded:unicamp-2015-f12015qw-q021":"matematica"}
            if qid in SUBJECT_FIX: row[11]=SUBJECT_FIX[qid]
            row[3]=re.sub(r"^\\+t/\d+\s+","",row[3])
            if qid=="expanded:unicamp-2015-f12015qw-q021":
                row[3]="Considere o sistema linear nas variáveis x, y e z:\n\nx + 2y + 3z = 20\n7x + 8y − mz = 26\n\nonde m é um número real. Sejam a < b < c números inteiros consecutivos tais que (x, y, z) = (a, b, c) é uma solução desse sistema. O valor de m é igual a"
            _m=re.search(r"q0*(\d+)$",qid)
            if _m:
                _n=int(_m.group(1))
                row[3]=re.sub(rf"(?im)^\s*quest[aã]o\s*0*{_n}\s*[.:]?\s*\n?","",row[3])
                row[3]=re.sub(rf"(?i)\n\s*quest[aã]o\s*0*{_n}\s*[.:]\s+","\n\n",row[3])
            # strip neighbour bleed / range headers / footer tails
            row[3]=re.sub(r"(?i)TEXTO PARA AS QUESTÕES \d+ E \d+","Texto-base",row[3])
            row[3]=re.sub(r"(?i)As questões de \d+ a \d+ referem-se ao texto destacado:","Texto destacado:",row[3])
            if isinstance(row[5],list):
                row[5]=[re.sub(r"\s*(?:Texto para as questões|AS QUESTÕES \d+ A \d+|PAG \d+/\d+|• \d+ •).*$","",o,flags=re.I|re.S).strip() if isinstance(o,str) else o for o in row[5]]
            if qid=="expanded:fuvest-2018-1fase-prova-v-q050":
                row[3]="Países europeus, como França e Alemanha, têm valorizado, principalmente nas duas últimas décadas, o estabelecimento da menor distância possível entre as áreas de produção agrícola e de consumo, o que se denomina circuito curto. Na França, o circuito curto é reconhecido por integrar, no máximo, um intermediário entre o produtor e o consumidor, quando não se trata de venda direta. No Brasil, ainda que não haja uma definição oficial, o circuito curto é identificado pela proximidade entre produtor e consumidor.\n\nMoacir R. Darolt et al. A diversidade dos circuitos curtos de alimentos ecológicos: ensinamentos do caso brasileiro e francês. Agriculturas, v.10, n.2. Adaptado.\n\nConsidere a definição apresentada e analise as três afirmações:\n\nI. A proximidade entre área de produção agrícola e de consumo pode contribuir para a redução da emissão de CO₂.\nII. O objetivo fundamental do circuito curto é a ampliação da lucratividade das grandes indústrias alimentícias, com ganhos advindos da redução dos custos de transporte.\nIII. Com o circuito curto, são geradas novas relações sociais, pelas quais se pode atingir o preço justo das mercadorias, tanto para o consumidor como para o produtor.\n\nEstá correto apenas o que se afirma em"
                row[5]=["I.","II.","I e II.","II e III.","I e III.",4]; row[11]="geografia"
            # normalize figure markdown urls (relative crops -> hosted)
            row[3]=re.sub(r"!\[figura\|(\d+x\d+)\]\((?:crops/|figures/)?([0-9a-f]{64})\.webp\)",lambda m:f"![figura|{m.group(1)}]({HOST}{m.group(2)}.webp)",row[3])
            if isinstance(row[5],list):
                row[5]=[re.sub(r"!\[figura\|(\d+x\d+)\]\((?:crops/|figures/)?([0-9a-f]{64})\.webp\)",lambda m:f"![figura|{m.group(1)}]({HOST}{m.group(2)}.webp)",o) if isinstance(o,str) else o for o in row[5]]
            rescued.append((group,r,row,figs))
    if seen!=set(qby):
        raise SystemExit(f"coverage {len(seen)} vs {len(qby)} missing={sorted(set(qby)-seen)[:5]} extra={sorted(seen-set(qby))[:5]}")
    # validate rows
    files,rows=decode_seed(); existing={r[1] for r in rows}
    problems=[]
    for group,r,row,figs in rescued:
        if len(row)!=17: problems.append((row[1],"len",len(row)))
        if row[1] in existing: problems.append((row[1],"already in seed"))
        if not isinstance(row[3],str) or not row[3].strip() or len(row[3])>10000: problems.append((row[1],"prompt",len(row[3]) if isinstance(row[3],str) else type(row[3])))
        if row[11] not in SUBJECTS or row[11]=="geral": problems.append((row[1],"subject",row[11]))
        if row[2]==0:
            if not isinstance(row[5],list) or len(row[5])<3: problems.append((row[1],"payload",row[5]))
            else:
                opts,ci=row[5][:-1],row[5][-1]
                if any(not isinstance(o,str) or not o.strip() for o in opts): problems.append((row[1],"empty option",opts))
                if not isinstance(ci,int) or not (0<=ci<len(opts)): problems.append((row[1],"correctIndex",ci,len(opts)))
                if len(set(opts))!=len(opts): problems.append((row[1],"dup options",opts))
        elif row[2]==1:
            if not isinstance(row[5],bool): problems.append((row[1],"tf payload",row[5]))
        else: problems.append((row[1],"type",row[2]))
        if "{{FIGURE" in row[3] or "crops/" in row[3]: problems.append((row[1],"placeholder left"))
    print(f"rescued={len(rescued)} remaining={len(remaining)} figures={len(figures)} seed={len(rows)} -> {len(rows)+len(rescued)}")
    print("by group",collections.Counter(g for g,_,_,_ in rescued))
    print("remaining",remaining)
    print("problems",len(problems))
    for p in problems[:40]: print(" ",p)
    if problems: raise SystemExit(2)
    if dry: return
    rows2=rows+[row for _,_,row,_ in rescued]
    write_seed(files,rows2)
    # copy figures + manifest merge
    manifest=json.loads((ROOT/"tools/figure-rescue-manifest.json").read_text())
    bysha={f["sha256"]:f for f in manifest["figures"]}
    for sha,info in figures.items():
        dst=ROOT/"figures"/f"{sha}.webp"
        if not dst.exists(): shutil.copyfile(info["src"],dst)
        if sha not in bysha:
            bysha[sha]={"file":f"{sha}.webp","sha256":sha,"width":info["width"],"height":info["height"],"bytes":info["bytes"],
                        "questions":[{"externalId":i,"markdown":md(sha,info["width"],info["height"])} for i in sorted(set(info["ids"]))]}
        else:
            have={q["externalId"] for q in bysha[sha]["questions"]}
            for i in sorted(set(info["ids"])-have):
                bysha[sha]["questions"].append({"externalId":i,"markdown":md(sha,info["width"],info["height"])})
    manifest["figures"]=sorted(bysha.values(),key=lambda f:f["sha256"])
    manifest["figureCount"]=len(manifest["figures"])
    manifest["questionCount"]=sum(len(f["questions"]) for f in manifest["figures"])
    manifest["totalBytes"]=sum(f["bytes"] for f in manifest["figures"])
    (ROOT/"tools/figure-rescue-manifest.json").write_text(json.dumps(manifest,ensure_ascii=False,indent=1))
    # quarantine shrink + ids file
    rem_ids={x["id"] for x in remaining}
    quarantine["quarantine"]=[q for q in quarantine["quarantine"] if q["id"] in rem_ids]
    quarantine["quarantineCount"]=len(rem_ids)
    quarantine["rescuedCount"]=quarantine.get("rescuedCount",47)+len(rescued)
    quarantine["rescuedIds"]=sorted(set(quarantine.get("rescuedIds",[]))|{row[1] for _,_,row,_ in rescued})
    quarantine["seedAfter"]=len(rows2)
    quarantine["rescue2026_12_25_evening"]={"rescued":len(rescued),"remaining":remaining,"newFigures":len(figures)}
    (ROOT/"tools/figure-quarantine-2026-12-25.json").write_text(json.dumps(quarantine,ensure_ascii=False,indent=1))
    ids=sorted(rem_ids)
    (ROOT/"apps/mobile/src/practice/figure-quarantine-ids.ts").write_text(
      "/**\n * Exact figure-quarantine list (full-seed audit 2026-12-25,\n"
      " * docs/QUESTION-FIGURE-AUDIT-2026-12-25.md), after Gabriel's\n"
      " * authorized one-by-one rescue the same evening: 458 of 459\n"
      " * rows were rescued (official figure / prompt repair) and are\n"
      " * back in the seed; only the rows below remain out (annulled\n"
      " * by the banca). Saved copies never draw in Praticar.\n */\n"
      "export const FIGURE_QUARANTINE_IDS: ReadonlySet<string> = new Set([\n"
      + "".join(f'  "{i}",\n' for i in ids) + "]);\n")
    # counts
    official=sum(1 for r in rows2 if r[13]==0)
    refs=[]; imaged=0
    for r in rows2:
        urls=re.findall(r"!\[[^\]]*\]\(([^)\s]+)\)",r[3])
        if isinstance(r[5],list):
            for o in r[5]:
                if isinstance(o,str): urls+=re.findall(r"!\[[^\]]*\]\(([^)\s]+)\)",o)
        if urls: imaged+=1; refs+=urls
    print(f"seed={len(rows2)} official={official} unofficial={len(rows2)-official} imaged={imaged} refs={len(refs)} unique={len(set(refs))}")
    # b64 bundle for hosting (all referenced)
    b64dir=Path.home()/"workspace/gostudy-figures-2026-12-25-b64"; b64dir.mkdir(exist_ok=True)
    for u in set(refs):
        name=Path(u).name; src=ROOT/"figures"/name
        if src.exists():
            (b64dir/(name+".b64.txt")).write_text(base64.b64encode(src.read_bytes()).decode())
    print("b64 bundle",len(list(b64dir.glob('*.txt'))))

if __name__=="__main__": main()
