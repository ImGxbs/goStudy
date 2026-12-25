#!/usr/bin/env python3
"""Integrate prior-audit figure rescues (151 absent FIGURE_QUARANTINE rows).
Reads staging results.json per group, validates rows/figures, appends to seed,
copies figures to figures/, merges manifest, updates counts/test/docs inputs,
prepares b64 hosting bundle. Hosting push is separate (authorized)."""
import base64, collections, gzip, hashlib, json, re, shutil, sys
from pathlib import Path
ROOT=Path(__file__).resolve().parent.parent
SEED_DIR=ROOT/"apps/mobile/src/practice/question-seed"
GROUPS=["fuvest-enem","obmep-obf-upe-unicamp","vestibulinho-cefet","pas-military-other"]
HOST="https://raw.githubusercontent.com/ImGxbs/goStudy/main/"
SUBJECTS={"matematica","portugues","fisica","quimica","biologia","historia","geografia","ingles","espanhol","frances","literatura","filosofia","sociologia","artes","ciencias","administracao","economia","contabilidade","direito-civil","direito-penal","direito-constitucional","direito-administrativo","computacao"}
def decode_seed():
 files=sorted(SEED_DIR.glob("chunk-*.ts"),key=lambda f:int(re.search(r"chunk-(\d+)",f.name).group(1)))
 rows=[]
 for f in files:
  b64=re.search(r'"([A-Za-z0-9+/=]+)"',f.read_text()).group(1)
  rows+=[json.loads(x) for x in gzip.decompress(base64.b64decode(b64)).decode().splitlines() if x.strip()]
 return files,rows
def write_seed(files,rows):
 per=-(-len(rows)//len(files))
 for i,f in enumerate(files):
  raw="\n".join(json.dumps(r,ensure_ascii=False) for r in rows[i*per:(i+1)*per])+"\n"
  b64=base64.b64encode(gzip.compress(raw.encode(),9)).decode()
  f.write_text("// Generated seed data (base64 gzip, tuple rows). Do not edit; see docs/IMAGE-CACHE.md.\n"+f'export const SEED_CHUNK_{i} =\n  "{b64}";\n')
def md(sha,w,h): return f"![figura|{w}x{h}]({HOST}{sha}.webp)"
def main():
 dry="--dry-run" in sys.argv
 inv=json.load(open(ROOT/"tools/figure-rescue-prior-audits/inventory-151.json"))["rows"]
 invby={x["id"]:x for x in inv}
 rescued=[]; remaining=[]; figures={}; seen=set()
 for group in GROUPS:
  d=json.loads((ROOT/"tools/figure-rescue-prior-audits"/group/"results.json").read_text())
  items=d.get("results") or d.get("items") or []
  for r in items:
   qid=r.get("id") or r.get("quarantineId")
   if qid in seen: raise SystemExit(f"dup {qid}")
   seen.add(qid)
   if qid not in invby: raise SystemExit(f"not in inventory {qid}")
   status=str(r.get("status",""))
   if any(k in status for k in ("not-recoverable","not_rescued","remaining","annulled","invalid")):
    remaining.append({"id":qid,"group":group,"status":status,"reason":r.get("reason") or r.get("exactReason")}); continue
   row=r.get("row") or r.get("seedTuple") or r.get("recovered_seed_row")
   if not row: raise SystemExit(f"no row {group} {qid} {status}")
   row=list(row)
   figs=[]
   for fig in (r.get("figures") or ([r["figure"]] if isinstance(r.get("figure"),dict) else [])):
    sha=fig.get("sha256") or Path(fig["file"]).stem
    cands=[ROOT/"tools/figure-rescue-prior-audits"/group/fig["file"],ROOT/"tools/figure-rescue-prior-audits"/group/Path(fig["file"]).name,ROOT/"tools/figure-rescue-prior-audits"/group/"crops"/Path(fig["file"]).name,ROOT/"tools/figure-rescue-prior-audits"/group/"figures"/Path(fig["file"]).name]
    src=next((c for c in cands if c.exists()),None)
    if src is None: raise SystemExit(f"figure missing {group} {qid} {fig}")
    data=src.read_bytes()
    if hashlib.sha256(data).hexdigest()!=sha: raise SystemExit(f"hash mismatch {src}")
    if data[:4]!=b"RIFF" or data[8:12]!=b"WEBP": raise SystemExit(f"not webp {src}")
    w,h=fig.get("width"),fig.get("height")
    if not w or not h: raise SystemExit(f"dims missing {qid} {fig}")
    figures.setdefault(sha,{"src":str(src),"width":w,"height":h,"bytes":len(data),"ids":[]})["ids"].append(qid)
    figs.append((sha,w,h))
   # normalize markdown
   row[3]=re.sub(r"!\[figura\|(\d+x\d+)\]\((?:crops/|figures/)?([0-9a-f]{64})\.webp\)",lambda m:f"![figura|{m.group(1)}]({HOST}{m.group(2)}.webp)",row[3])
   if isinstance(row[5],list):
    row[5]=[re.sub(r"!\[figura\|(\d+x\d+)\]\((?:crops/|figures/)?([0-9a-f]{64})\.webp\)",lambda m:f"![figura|{m.group(1)}]({HOST}{m.group(2)}.webp)",o) if isinstance(o,str) else o for o in row[5]]
   rescued.append((group,r,row,figs))
 if seen!=set(invby): raise SystemExit(f"coverage {len(seen)} vs {len(invby)} missing={sorted(set(invby)-seen)[:10]}")
 files,rows=decode_seed(); existing={r[1] for r in rows}; problems=[]
 for group,r,row,figs in rescued:
  if len(row)!=17: problems.append((row[1] if len(row)>1 else "?","len",len(row))); continue
  if row[1] in existing: problems.append((row[1],"already in seed"))
  if row[11] not in SUBJECTS: problems.append((row[1],"subject",row[11]))
  if not isinstance(row[3],str) or len(row[3].strip())<20 or len(row[3])>12000: problems.append((row[1],"prompt"))
  if row[2]==0:
   opts,ci=row[5][:-1],row[5][-1]
   if len(opts)<2 or any(not isinstance(o,str) or not o.strip() for o in opts): problems.append((row[1],"options"))
   if not isinstance(ci,int) or not (0<=ci<len(opts)): problems.append((row[1],"correctIndex",ci))
   if len(set(o.strip().lower() for o in opts))!=len(opts): problems.append((row[1],"dup options"))
  elif row[2]==1:
   if not isinstance(row[5],bool): problems.append((row[1],"tf payload"))
  else: problems.append((row[1],"type",row[2]))
  if "{{FIGURE" in row[3] or "crops/" in row[3]: problems.append((row[1],"placeholder"))
 print(f"rescued={len(rescued)} remaining={len(remaining)} figures={len(figures)} seed={len(rows)}->{len(rows)+len(rescued)}")
 print("by group",collections.Counter(g for g,_,_,_ in rescued)); print("remaining",remaining); print("problems",problems[:40])
 if problems: raise SystemExit(2)
 if dry: return
 rows2=rows+[row for _,_,row,_ in rescued]; write_seed(files,rows2)
 manifest=json.loads((ROOT/"tools/figure-rescue-manifest.json").read_text()); bysha={f["sha256"]:f for f in manifest["figures"]}
 newfig=0
 for sha,info in figures.items():
  dst=ROOT/"figures"/f"{sha}.webp"
  if not dst.exists(): shutil.copyfile(info["src"],dst); newfig+=1
  if sha not in bysha:
   bysha[sha]={"file":f"{sha}.webp","sha256":sha,"width":info["width"],"height":info["height"],"bytes":info["bytes"],"questions":[{"externalId":i,"markdown":md(sha,info["width"],info["height"])} for i in sorted(set(info["ids"]))]}
  else:
   have={q["externalId"] for q in bysha[sha]["questions"]}
   for i in sorted(set(info["ids"])-have): bysha[sha]["questions"].append({"externalId":i,"markdown":md(sha,info["width"],info["height"])})
 manifest["figures"]=sorted(bysha.values(),key=lambda f:f["sha256"]); manifest["figureCount"]=len(manifest["figures"]); manifest["questionCount"]=sum(len(f["questions"]) for f in manifest["figures"]); manifest["totalBytes"]=sum(f["bytes"] for f in manifest["figures"])
 (ROOT/"tools/figure-rescue-manifest.json").write_text(json.dumps(manifest,ensure_ascii=False,indent=1))
 # b64 bundle for hosting push (only figures referenced by rescued rows)
 bundle=ROOT/"tools/figure-rescue-prior-audits/hosting-b64"; bundle.mkdir(exist_ok=True)
 for sha in figures:
  data=(ROOT/"figures"/f"{sha}.webp").read_bytes()
  (bundle/f"{sha}.webp.b64.txt").write_text(base64.b64encode(data).decode())
 official=sum(1 for r in rows2 if r[13]==0); unofficial=len(rows2)-official
 imaged=sum(1 for r in rows2 if "![" in r[3]); refs=sum(len(re.findall(r"!\[[^\]]*\]\([^)]+\)",r[3])) for r in rows2)
 vest={"ETEC","COTUCA","COTIL","Colégio Pedro II","CEFET-MG","IFES","IFSC","IFFar","IFPA","IFG","IFPE"}
 pool=sum(1 for r in rows2 if r[9] in vest); etec=sum(1 for r in rows2 if r[9]=="ETEC")
 summary={"rescued":len(rescued),"remaining":remaining,"newFigureFiles":newfig,"figuresReferenced":len(figures),"seed":len(rows2),"official":official,"unofficial":unofficial,"imagedRows":imaged,"promptRefs":refs,"vestibulinhoPool":pool,"etecOwn":etec}
 (ROOT/"tools/figure-rescue-prior-audits/summary.json").write_text(json.dumps(summary,ensure_ascii=False,indent=1))
 print(json.dumps(summary,ensure_ascii=False,indent=1))
if __name__=="__main__": main()
