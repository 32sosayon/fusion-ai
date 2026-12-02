"""Estudio 32: Godot companion, one worker, files and credentials stay local."""
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone, timedelta
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlencode, urlsplit
from urllib.request import Request, build_opener, HTTPRedirectHandler, ProxyHandler
import argparse, json, os, re, sys, time, uuid

ROOT = Path(__file__).resolve().parent
OUT = Path(os.environ.get("ESTUDIO32_DATA", ROOT / "salidas")).resolve()
API = "http://127.0.0.1:8769"
CHANNEL = "UC0tpCrRMgzK2PKNKwZ42mlA"
GUIDES = {
 "Shorts: elección, reproducción y retención": "https://support.google.com/youtube/answer/11914225",
 "Originalidad y monetización": "https://support.google.com/youtube/answer/1311392",
 "Contenido alterado o sintético": "https://support.google.com/youtube/answer/14328491",
 "Pruebas de miniaturas (no Shorts)": "https://support.google.com/youtube/answer/16391400",
 "Carga y programación": "https://developers.google.com/youtube/v3/docs/videos/insert",
}
REFERENCE = "Visuales urbanos nocturnos, neón, una anomalía visual desde el primer plano y un giro legible. Usa personajes y efectos originales; no prometas gameplay, noticias ni viralidad."
class NoRedirect(HTTPRedirectHandler):
 def redirect_request(self, *args, **kw): return None
NET = build_opener(ProxyHandler({}), NoRedirect())

def request(url, data=None, method=None, headers=None, size=8_000_000, timeout=15):
 if not url.startswith(("http://127.0.0.1:", "https://www.googleapis.com/")):
  raise ValueError("Destino no admitido.")
 with NET.open(Request(url, data=data, method=method, headers=headers or {}),timeout=timeout) as r:
  result = r.read(size + 1)
  if len(result)>size: raise ValueError("Respuesta demasiado grande.")
  return result, r.headers

def service(port, path, data=None, timeout=15):
 blob = json.dumps(data).encode() if data is not None else None
 return request(f"http://127.0.0.1:{port}"+path, blob, headers={"Content-Type":"application/json"},timeout=timeout)[0]

def atom(path, data):
 tmp = path.with_name(path.name+".tmp")
 fd = os.open(tmp, os.O_WRONLY|os.O_CREAT|os.O_TRUNC,0o600)
 with os.fdopen(fd,"w",encoding="utf-8") as f: json.dump(data,f,ensure_ascii=False,indent=2)
 os.replace(tmp,path)

def brief(value):
 x = " ".join(str(value).split())
 if not 5<=len(x)<=240: raise ValueError("Describe una escena original en 5 a 240 caracteres.")
 return x

def profile():
 return json.loads((ROOT/"perfil-32sosayon.json").read_text(encoding="utf-8"))
def plan(value):
 idea=brief(value)
 return {
  "idea":idea, "referencias_del_canal":profile()["referencias_publicas"], "title":idea[:75].rstrip(". ,")+" | Visual 32sosayon",
  "description":f"{idea}\n\nVisual ficticio con estética urbana. No es gameplay oficial.\n\n#VisualCinematografico #32sosayon",
  "shots":[
   {"start":0,"end":2,"role":"gancho","action":"Abre con la anomalía en acción; sin presentación."},
   {"start":2,"end":5,"role":"conflicto","action":"Da una señal visual que conecte al protagonista con el peligro o misterio."},
   {"start":5,"end":9,"role":"giro","action":"Revela qué cambió. Usa un plano distinto y un solo corte fuerte."},
   {"start":9,"end":12,"role":"desenlace","action":"Resuelve la pregunta y alinea la última imagen con el primer plano."}],
  "covers":[
   "A · Personaje y gesto de acción en primer plano; contorno separado del fondo.",
   "B · Entorno nocturno y una anomalía grande; el personaje pequeño da escala.",
   "C · El giro visto en un reflejo o monitor; contraste turquesa y magenta."],
  "measurement":"Shorts: compara se quedaron para mirar y porcentaje visto a los 7 días, entre clips similares. Video estándar: prueba 3 portadas solo si es elegible y conserva el título. No hay un factor garantizado de viralidad.",
  "rules":GUIDES,
 }

def image_ai(p, folder):
 text=brief(p.get("prompt",""))
 node=str(p.get("node_id",""))
 if not re.fullmatch(r"[0-9]{1,12}",node): raise ValueError("Indica el ID numérico del nodo del prompt.")
 target=ROOT/"workflow_api.json"
 if not target.is_file(): raise ValueError("Exporta de ComfyUI un workflow en formato API y guárdalo como workflow_api.json junto al proyecto.")
 if target.stat().st_size>500_000: raise ValueError("Workflow demasiado grande.")
 graph=json.loads(target.read_text())
 inputs=graph.get(node,{}).get("inputs",{})
 if not isinstance(inputs.get("text"),str): raise ValueError("El nodo debe tener una entrada de texto directa.")
 inputs["text"]=text
 first=json.loads(service(8188,"/prompt",{"prompt":graph}))
 if first.get("node_errors"): raise ValueError("ComfyUI marcó errores en el workflow; revísalo en su interfaz.")
 pid=first.get("prompt_id","")
 if not re.fullmatch(r"[a-fA-F0-9-]{20,64}",pid): raise ValueError("ComfyUI no aceptó el trabajo.")
 for _ in range(150):
  record=json.loads(service(8188,"/history/"+pid)).get(pid,{})
  if record.get("status",{}).get("status_str") == "error": raise ValueError("Falló ComfyUI; revisa el modelo y el workflow.")
  for slot in record.get("outputs",{}).values():
   for im in slot.get("images",[]):
    keys={k: im.get(k,"") for k in ("filename","subfolder","type")}
    binary=service(8188,"/view?"+urlencode(keys))
    from PIL import Image
    from io import BytesIO
    pic=Image.open(BytesIO(binary)); pic.verify()
    pic=Image.open(BytesIO(binary)).convert("RGB")
    file=folder/"imagen-comfy.jpg"; pic.save(file,quality=92)
    return {"image":str(file),"text":f"Imagen generada localmente: {file}"}
  time.sleep(2)
 raise TimeoutError("ComfyUI sigue trabajando. Abre su historial para ver el resultado.")

def coach(p):
 idea=brief(p.get("topic",""))
 model=str(p.get("model","")).strip()
 if not model:
  raise ValueError("Indica un modelo instalado en Ollama. Sin modelo puedes usar «Guion y 3 portadas».")
 if not re.fullmatch(r"[A-Za-z0-9_.:/-]{1,90}",model): raise ValueError("Nombre de modelo no válido.")
 reply=json.loads(service(11434,"/api/chat",{
  "model":model,"stream":False,"options":{"num_predict":360},
  "messages":[{"role":"system","content":"Eres editor de video en español para 32sosayon. "+REFERENCE+json.dumps(profile(),ensure_ascii=False)+
  " No inventes métricas ni reglas. Distingue ideas de afirmaciones. Da gancho de 1 s, giro, tres portadas, un riesgo de derechos/divulgación y una métrica comprobable."},
  {"role":"user","content":idea}]},timeout=90))
 return {"text":str(reply["message"]["content"])[:6500]}

def record(folder):
 return json.loads((folder/"queue.json").read_text())
def rows():
 return [record(p.parent) for p in sorted(OUT.glob("*/queue.json"))]
def checkid(id):
 if not re.fullmatch("[0-9a-f]{12}",id): raise ValueError("ID de trabajo inválido.")
 return OUT/id

def perform(kind,p,id):
 folder=checkid(id)
 if kind=="queue":
  rs=rows()
  return {"text":"COLA LOCAL\n"+"\n".join(f'{r["id"]} · {r["state"]} · {r["title"]}' for r in rs)+
   "\n\nGUÍAS OFICIALES\n"+"\n".join(f"{k}: {v}" for k,v in GUIDES.items())}
 if kind=="coach": return coach(p)
 folder.mkdir(parents=True,exist_ok=True)
 if kind=="image": return image_ai(p,folder)
 pack=plan(p.get("topic",""))
 atom(folder/"guion.json",pack)
 text=json.dumps(pack,indent=2,ensure_ascii=False)
 if kind=="render":
  from render import run
  movie,picture=run(folder,pack["idea"])
  atom(folder/"queue.json",{"id":id,"state":"revisión","title":"El reflejo llegó primero | Visual ficticio",
       "description":"Una avenida de neón y un reflejo que se adelanta. Microhistoria original animada.\n\n#VisualCinematografico #32sosayon",
       "video":movie.name,"synthetic":True,"made_for_kids":False})
  return {"text":f"MP4 verificado: {movie}\nID: {id}. Es una microhistoria procedural de reflejos, no una generación de escenas arbitrarias. No se subió a YouTube.",
           "image":str(picture)}
 return {"text":text+"\n\nArchivo: "+str(folder/"guion.json")}

def at_utc(raw):
 d=datetime.fromisoformat(raw.replace("Z","+00:00"))
 if d.tzinfo is None: raise ValueError("Usa fecha ISO con zona horaria, por ejemplo 2030-01-05T20:00:00-03:00.")
 return d.astimezone(timezone.utc)
def approve(id, raw, rights, disclosure_review):
 d=at_utc(raw)
 if d<=datetime.now(timezone.utc): raise ValueError("La fecha debe estar en el futuro.")
 if not rights or not disclosure_review: raise ValueError("Revisa derechos y divulgación antes de aprobar.")
 f=checkid(id)
 job=record(f)
 if job["state"] not in ("revisión","aprobado"): raise ValueError("Este trabajo no se puede reprogramar automáticamente.")
 for other in rows():
  if other["id"]!=id and other.get("publish_at") and abs(at_utc(other["publish_at"])-d)<timedelta(hours=48):
   raise ValueError("Deja 48 horas de separación en esta cola editorial.")
 job.update(state="aprobado",publish_at=d.isoformat())
 atom(f/"queue.json",job)
 return job

def upload(id):
 """No automatic retry after a possible submission; inspect Studio first."""
 token=os.environ.get("ESTUDIO32_YOUTUBE_TOKEN","")
 if not token or len(token)>4096 or not re.fullmatch(r"[A-Za-z0-9._~+/-]+={0,2}",token):
  raise ValueError("Falta un token OAuth local con permisos de YouTube del canal.")
 headers={"Authorization":"Bearer "+token}
 root="https://www.googleapis.com"
 mine=json.loads(request(root+"/youtube/v3/channels?part=id&mine=true",headers=headers)[0])
 if [i["id"] for i in mine.get("items",[])] != [CHANNEL]:
  raise ValueError("La cuenta autenticada no coincide con @32sosayon.")
 d=checkid(id); r=record(d)
 if r["state"]!="aprobado" or at_utc(r["publish_at"])<=datetime.now(timezone.utc):
  raise ValueError("La pieza no está aprobada o la fecha ya pasó.")
 file=d/"estreno.mp4"
 if file.is_symlink() or file.stat().st_size>32_000_000: raise ValueError("Archivo MP4 no apto para este cargador.")
 status={"privacyStatus":"private","publishAt":r["publish_at"],"selfDeclaredMadeForKids":r["made_for_kids"],
         "containsSyntheticMedia":r["synthetic"]}
 meta=json.dumps({"snippet":{"title":r["title"],"description":r["description"],"categoryId":"24","defaultLanguage":"es-CL"},
                  "status":status}).encode()
 _,h=request(root+"/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status",meta,headers=headers | {
  "Content-Type":"application/json; charset=UTF-8","X-Upload-Content-Type":"video/mp4","X-Upload-Content-Length":str(file.stat().st_size)})
 dest=h.get("Location","")
 u=urlsplit(dest)
 if u.scheme!="https" or u.netloc!="www.googleapis.com" or u.path!="/upload/youtube/v3/videos":
  raise ValueError("El destino de carga no es el endpoint de YouTube previsto.")
 r["state"]="verificar_en_studio_si_se_interrumpe"
 atom(d/"queue.json",r)
 result=json.loads(request(dest,file.read_bytes(),method="PUT",headers=headers|{"Content-Type":"video/mp4"},timeout=90)[0])
 video_id=result.get("id","")
 if not re.fullmatch(r"[A-Za-z0-9_-]{11}",video_id): raise ValueError("Subida incierta; verifica en Studio antes de reintentar.")
 actual=json.loads(request(root+"/youtube/v3/videos?"+urlencode({"part":"status","id":video_id}),headers=headers)[0])
 info=actual.get("items",[{}])[0].get("status",{})
 verified=info.get("privacyStatus")=="private" and bool(info.get("publishAt")) and at_utc(info["publishAt"])==at_utc(r["publish_at"])
 r.update(video_id=video_id,state="programado" if verified else "subido_no_programado")
 atom(d/"queue.json",r)
 return r

WORKER=ThreadPoolExecutor(1)
JOBS={}
def run_job(kind,p,id):
 try:return {"state":"done",**perform(kind,p,id)}
 except Exception as e:return {"state":"error","error":str(e)[:1200]}

class App(BaseHTTPRequestHandler):
 def log_message(self,*_): pass
 def send(self,x,code=200):
  b=json.dumps(x,ensure_ascii=False).encode()
  self.send_response(code); self.send_header("Content-Type","application/json"); self.send_header("Content-Length",str(len(b)))
  self.send_header("Cache-Control","no-store"); self.end_headers(); self.wfile.write(b)
 def allowed(self):
  return self.headers.get("Host")=="127.0.0.1:8769" and not self.headers.get("Origin")
 def do_GET(self):
  if not self.allowed(): return self.send({"error":"Solo cliente local."},403)
  if self.path=="/health": return self.send({"ok":True,"name":"Estudio32","version":1})
  id=self.path.removeprefix("/jobs/")
  v=JOBS.get(id) if self.path.startswith("/jobs/") else None
  if v is None: return self.send({"error":"No existe ese trabajo."},404)
  self.send(v.result() if v.done() else {"state":"running"})
 def do_POST(self):
  if not self.allowed() or self.headers.get_content_type()!="application/json":
   return self.send({"error":"Solo cliente JSON local."},403)
  if self.path!="/jobs":return self.send({"error":"No existe esa ruta."},404)
  try:
   n=int(self.headers.get("Content-Length","0")); assert 0<n<16000
   p=json.loads(self.rfile.read(n)); kind=p.get("kind"); assert kind in ("plan","render","image","queue","coach")
  except Exception:return self.send({"error":"Trabajo inválido."},400)
  if any(not i.done() for i in JOBS.values()): return self.send({"error":"Ya hay un trabajo en curso."},429)
  if len(JOBS)>100: JOBS.pop(next(iter(JOBS)))
  id=uuid.uuid4().hex[:12]; JOBS[id]=WORKER.submit(run_job,kind,p,id); self.send({"id":id},202)

def main():
 ap=argparse.ArgumentParser()
 sub=ap.add_subparsers(dest="cmd",required=True)
 for name in ("serve","health","queue","tick"): sub.add_parser(name)
 for name in ("approve","submit"):
  p=sub.add_parser(name); p.add_argument("id")
  if name=="approve":
   p.add_argument("--at",required=True);p.add_argument("--rights-reviewed",action="store_true")
   p.add_argument("--disclosure-reviewed",action="store_true")
 args=ap.parse_args()
 if args.cmd=="health": 
  assert json.loads(request(API+"/health")[0]).get("name")=="Estudio32"
  return
 OUT.mkdir(mode=0o700,parents=True,exist_ok=True)
 if args.cmd=="serve": return ThreadingHTTPServer(("127.0.0.1",8769),App).serve_forever()
 if args.cmd=="queue": print(json.dumps(rows(),indent=2,ensure_ascii=False));return
 import fcntl
 with (OUT/".submission.lock").open("a") as lock:
  fcntl.flock(lock,fcntl.LOCK_EX)
  if args.cmd=="approve": output=approve(args.id,args.at,args.rights_reviewed,args.disclosure_reviewed)
  elif args.cmd=="submit": output=upload(args.id)
  else:
   due=sorted((x for x in rows() if x["state"]=="aprobado" and at_utc(x["publish_at"])>datetime.now(timezone.utc)),key=lambda x:x["publish_at"])
   output=upload(due[0]["id"]) if due else {"pending":0}
  print(json.dumps(output,indent=2,ensure_ascii=False))
if __name__=="__main__":
 try: main()
 except Exception as e: sys.exit(str(e))
