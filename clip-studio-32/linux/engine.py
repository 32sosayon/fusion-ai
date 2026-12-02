"""Offline composer: audio features -> cuts, motion and cover design."""
from pathlib import Path
from dataclasses import dataclass
from functools import lru_cache
import json, math, os, subprocess, re, tempfile, urllib.request, wave
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageOps, ImageFilter, ImageEnhance

FPS=24
RATE=16000
FONT='/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'
MONO='/usr/share/fonts/truetype/dejavu/DejaVuSansMono-Bold.ttf'
THEMES={'noche':((92,231,248),(254,153,96)), 'pulso':((254,105,185),(129,124,255)), 'dorado':((250,203,104),(123,222,189))}
def run(args):
    p=subprocess.run(args,stdout=subprocess.PIPE,stderr=subprocess.PIPE,check=False,timeout=150)
    if p.returncode: raise ValueError(p.stderr.decode(errors='replace')[-500:] or 'No se pudo leer el archivo.')
    return p.stdout
def file(p):
    if not p:raise ValueError('Selecciona un archivo.')
    q=Path(p).expanduser().resolve(strict=True)
    if not q.is_file():raise ValueError('Selecciona un archivo local.')
    return q
def mono(p,start=0,duration=180):
    p=file(p)
    return np.frombuffer(run(['ffmpeg','-nostdin','-v','error','-threads','1','-ss',str(start),'-i',str(p),'-map','0:a:0','-t',str(duration),'-ac','1','-ar',str(RATE),'-f','f32le','pipe:1']),dtype='<f4')
def envelope(x):
    hop=RATE//40
    z=x[:len(x)//hop*hop].reshape(-1,hop)
    if len(z)<16:raise ValueError('Audio demasiado corto o sin señal.')
    rms=np.sqrt(np.mean(z*z,axis=1))
    peak=max(.00001,float(np.quantile(rms,.95)))
    onset=np.maximum(0,np.diff(rms,prepend=rms[0]))/peak
    return np.clip(rms/peak,0,1.35),onset
def analyze(p,length=15.0,start=None):
    if not 1<=length<=60:raise ValueError('Duración entre 1 y 60 segundos.')
    x=mono(p,0,180) if start is None else mono(p,start,length)
    e,o=envelope(x)
    if max(np.abs(x))<.00001:raise ValueError('Este tramo no tiene señal de audio.')
    real=min(float(length),len(x)/RATE)
    if start is None:
        n=int(real*40)
        scores=[]
        for i in range(0,max(1,len(e)-n+1),10):
            v=e[i:i+n];m=o[i:i+n]
            head=v[:min(48,len(v))]
            decay=max(0,float(np.mean(v[:20])-.88))
            score=.54*float(np.mean(head))+.33*float(np.mean(v))+.25*float(np.quantile(m,.85))-.11*decay
            scores.append((round(score,6),i))
        best=max(scores,key=lambda pair:(pair[0],-pair[1]))[1]
        start=best/40
        x=x[round(RATE*start):round(RATE*(start+real))]
    else: start=float(start)
    e,o=envelope(x)
    thr=max(.065,float(np.quantile(o,.90))*.8)
    hits=[]
    for i in range(1,len(o)-1):
        if o[i]>thr and o[i]>=o[i-1] and o[i]>=o[i+1] and (not hits or i/40-hits[-1]>.23):
            hits.append(i/40)
    strong=[t for t in hits if t>.25]
    cuts=[0.]
    for t in strong:
        if t-cuts[-1]>1.35 and t<real-.48:cuts.append(t)
    if len(cuts)==1 and real>3:cuts.append(real*.53)
    return dict(start=round(start,3),duration=round(len(x)/RATE,3),features={'energy':round(float(np.mean(e)),3),'onsets':len(hits),'peaks_per_second':round(len(hits)/real,2)},cuts=cuts,hits=hits,samples=x)
@lru_cache(None)
def font(size,mono_font=False):return ImageFont.truetype(MONO if mono_font else FONT,size)
def fit(im,size,centering=(.5,.5)):return ImageOps.fit(im,size,Image.Resampling.BICUBIC,centering=centering)
def portrait(p):
    with Image.open(file(p)) as im:
        im=ImageOps.exif_transpose(im)
        if im.width*im.height>50_000_000: raise ValueError('Foto demasiado grande.')
        return fit(im.convert('RGB'),(720,1280),(.5,.39))
def mix(a,b,v):return tuple(int((1-v)*x+v*y) for x,y in zip(a,b))
def clip01(x):return max(0.,min(1.,float(x)))
def clean(s,n=110):return re.sub(r'[\x00-\x1f\x7f]+',' ',s).strip()[:n]
def wrap(draw,text,maxw,sz,limit=2):
    text=clean(text,80)
    for size in range(sz,18,-2):
        f=font(size); lines=[]; line=''
        for word in text.split():
            nxt=(line+' '+word).strip()
            if draw.textlength(nxt,font=f)>maxw and line:lines.append(line);line=word
            else:line=nxt
        if line:lines.append(line)
        if len(lines)<=limit and all(draw.textlength(l,font=f)<=maxw for l in lines):return lines,f
    return [text[:25]],font(20)
def theme_for(prompt,metrics):
    p=prompt.lower()
    if any(y in p for y in ('dorado','cálido','atardecer')):return 'dorado'
    if any(y in p for y in ('baile','rápido','fiesta','dembow')):return 'pulso'
    if any(y in p for y in ('noche','nocturno','oscuro','calle')):return 'noche'
    return 'pulso' if metrics['peaks_per_second']>=.8 else 'noche'
@dataclass
class Task:
    cancel: object=None
    progress: object=None
    def tick(self,v):
        if self.cancel is not None and self.cancel.is_set():raise InterruptedError('Cancelado. No se publicaron archivos parciales.')
        if self.progress:self.progress(v)
def decorate(im,title,brand,color,variant):
    d=ImageDraw.Draw(im,'RGBA');w,h=im.size
    for i in range(h//3):
        y=h-1-i;d.line((0,y,w,y),fill=(8,11,28,int(200*(1-i/(h//3)))))
    if variant=='B':
        d.rectangle((22,22,w-23,h-23),outline=(*color,185),width=2)
        tx=32;y=h-int(h*.22);d.line((tx,y-12,w-36,y-12),fill=(*color,230),width=3)
    else:
        tx=26;y=h-int(h*.25);d.rectangle((0,y-9,9,h),fill=(*color,255))
    d.text((tx,y),brand,font=font(max(11,w//29),True),fill=color)
    lines,f=wrap(d,title,w-tx-32,int(w*.105))
    for j,line in enumerate(lines):d.text((tx,y+int(w*.06)+j*int(f.size*1.12)),line,font=f,fill='white',stroke_width=1,stroke_fill='#13182b')
    return im
def cover(p,title,theme,out,key,landscape=False):
    a,b=THEMES[theme];s=(1280,720) if landscape else (1080,1920)
    w,h=s
    if key=='A':
        im=fit(p,s,(.5,.34))
        im=ImageEnhance.Contrast(im).enhance(1.13)
        im=Image.blend(im,Image.new('RGB',s,mix(a,(6,12,30),.73)),.10)
    else:
        backdrop=ImageEnhance.Brightness(fit(p,s).filter(ImageFilter.GaussianBlur(29))).enhance(.4)
        sz=(int(w*.70),int(h*.74)); pic=fit(ImageEnhance.Color(p).enhance(.75),sz,(.5,.2))
        x=w-sz[0]-int(w*.08); y=int(h*.06);d=ImageDraw.Draw(backdrop)
        d.rectangle((x-6,y-6,x+sz[0]+6,y+sz[1]+6),outline=b,width=4)
        backdrop.paste(pic,(x,y));im=backdrop
    return decorate(im,title,'32SOSAYON',a if key=='A' else b,key).save(out,quality=91,subsampling=0)
def make_cover_pair(img,title,prompt,out,landscape=False):
    out=Path(out);out.mkdir(parents=True,exist_ok=True)
    p=portrait(img);theme=theme_for(prompt,{'peaks_per_second':0})
    for k in ('A','B'):cover(p,title,theme,out/f'Portada-{k}.jpg',k,landscape)
    return [out/'Portada-A.jpg',out/'Portada-B.jpg']
def vframe(p,bg,k,j,section,transition,e,peak,band,title,a,b):
    w,h=bg.size; d0=bg.copy();d=ImageDraw.Draw(d0,'RGBA')
    col=a if section%2==0 else b
    for n in range(4):
        off=(k*1.3+n*37)%100
        d.line((0,h*.49+off*3,w,h*.23+off*3),fill=(*col,32),width=2)
    fr=[(0.91,.49,.42),(.73,.37,.37),(.86,.57,.43)][section%3]
    pw=int(w*(fr[0]+.026*e+.011*peak));ph=int(h*.76)
    if section%3==1:ph=int(h*.66)
    plate=fit(p,(pw,ph),(fr[1],fr[2]))
    x=int((w-pw)*.50+math.sin(k/42)*w*.013); y=int(h*.045+math.sin(k/61)*h*.012)
    d0.paste(plate,(x,y)); d=ImageDraw.Draw(d0,'RGBA')
    d.rectangle((x-1,y-1,x+pw+1,y+ph+1),outline=(*col,112+int(90*peak)),width=2)
    if transition>0:
        d.rectangle((0,0,w,h),fill=(*col,int(36*transition)))
    base=int(h*.873); spacing=int(w/29)
    for q,v in enumerate(band):
        v=clip01(v); dx=15+q*spacing
        d.rounded_rectangle((dx,base-int((4+v*h*.056)),dx+max(2,spacing-4),base),radius=2,fill=(*mix(col,(245,249,255),.24+v*.40),215))
    d.text((20,base+10),'32SOSAYON  /  VIDEOCLIP',font=font(max(11,w//30),True),fill=col)
    lines,ft=wrap(d,title,w-36,max(20,w//13),2)
    for i,txt in enumerate(lines):d.text((20,base+30+i*int(ft.size*1.12)),txt,font=ft,fill='white')
    return d0
def visual(audio,img,title,prompt,out,length=15,start=None,width=720,task=Task()):
    audio=file(audio);p=portrait(img);out=Path(out)
    if width not in (480,720,1080):raise ValueError('Resolución inválida.')
    info=analyze(audio,length,start);x=info['samples'];e,on=envelope(x);duration=float(info['duration'])
    title=clean(title) or 'Videoclip'
    theme=theme_for(prompt,info['features']);a,b=THEMES[theme]
    rw=360;rh=640
    bg=ImageEnhance.Brightness(fit(p,(rw,rh)).filter(ImageFilter.GaussianBlur(15))).enhance(.46)
    bg=Image.blend(bg,Image.new('RGB',(rw,rh),mix(a,(6,10,25),.83)),.60)
    out.mkdir(parents=True,exist_ok=True)
    target=out/'Videoclip-32.mp4'
    if target.exists():raise ValueError('Ya hay un MP4 en ese destino. Elige otra carpeta.')
    task.tick(.02)
    with tempfile.TemporaryDirectory(prefix='clip32-',dir=out) as tmp:
        d=Path(tmp);stage=d/'video.mp4';err=d/'ffmpeg.log'
        nf=max(1,math.floor(duration*FPS))
        cmd=['ffmpeg','-nostdin','-v','error','-y','-filter_threads','1','-f','rawvideo','-pix_fmt','rgb24','-s',f'{rw}x{rh}','-r',str(FPS),'-i','pipe:0','-ss',str(info['start']),'-i',str(audio),'-map','0:v:0','-map','1:a:0','-t',str(nf/FPS),'-vf',f'scale={width}:{2*round(width*8/9)}:flags=lanczos','-c:v','libx264','-preset','veryfast','-crf','20','-threads','2','-pix_fmt','yuv420p','-c:a','aac','-b:a','144k','-movflags','+faststart',str(stage)]
        edges=np.unique(np.geomspace(2,256,27).astype(int))
        while len(edges)<26:edges=np.sort(np.unique(np.append(edges,edges[1:][np.argmax(np.diff(edges))]-1)))
        edges=edges[:26]
        win=np.hanning(512)
        with err.open('w+b') as ef:
            proc=subprocess.Popen(cmd,stdin=subprocess.PIPE,stderr=ef)
            try:
                for k in range(nf):
                    t=k/FPS;j=int(t*40);tr=[v for v in info['cuts'] if v<=t]
                    f=x[int(t*RATE):int(t*RATE)+512];f=np.pad(f,(0,512-len(f)))
                    mag=np.abs(np.fft.rfft(f*win))
                    vals=[min(1,.31*math.log1p(float(max(mag[edges[q]:edges[q+1]],default=0)))) for q in range(25)]
                    amp=e[min(j,len(e)-1)]
                    pk=max([max(0,1-(t-hit)*8) for hit in info['hits'] if 0<=t-hit<.15]+[0])
                    trans=max(0,1-9*(t-tr[-1])) if len(tr)>1 else 0
                    im=vframe(p,bg,k,j,len(tr)-1,trans,amp,pk,vals,title,a,b)
                    proc.stdin.write(im.tobytes())
                    if k%8==0:task.tick(.06+.83*k/nf)
                proc.stdin.close()
                if proc.wait(timeout=70):
                    ef.seek(0);raise ValueError(ef.read().decode(errors='replace')[-400:])
                task.tick(.92)
                for k in ('A','B'):cover(p,title,theme,d/f'Portada-{k}.jpg',k)
                result={k:v for k,v in info.items() if k!='samples'};result.update(title=title,tema=theme,encargo=clean(prompt,250))
                (d/'Plan-del-clip.json').write_text(json.dumps(result,ensure_ascii=False,indent=2))
                for n in ('Portada-A.jpg','Portada-B.jpg','Plan-del-clip.json'):os.replace(d/n,out/n)
                os.replace(stage,target)
                task.tick(1.0)
            except BaseException:
                if proc.poll() is None:
                    proc.terminate()
                    try:proc.wait(5)
                    except subprocess.TimeoutExpired:proc.kill();proc.wait()
                raise
    return target,result
def trim(p,start,duration,out,audio=None,landscape=False):
    p=file(p);out=Path(out)
    if out.exists():raise ValueError('El destino ya existe.')
    if not 0<=start<7200 or not 1<=duration<=60:raise ValueError('Tramo inválido.')
    wh=(1280,720) if landscape else (720,1280)
    with tempfile.TemporaryDirectory(prefix='clip32-',dir=out.parent) as d:
        dst=Path(d)/'clip.mp4'
        cmd=['ffmpeg','-nostdin','-v','error','-filter_threads','1','-ss',str(start),'-i',str(p)]
        if audio:cmd+=['-i',str(file(audio))]
        cmd+=['-map','0:v:0','-map','1:a:0' if audio else '0:a:0?','-t',str(duration),'-vf',f'scale={wh[0]}:{wh[1]}:force_original_aspect_ratio=increase,crop={wh[0]}:{wh[1]},setsar=1,fps=24','-c:v','libx264','-preset','veryfast','-crf','21','-threads','2','-pix_fmt','yuv420p','-c:a','aac','-movflags','+faststart',str(dst)]
        run(cmd);os.replace(dst,out)
    return out
def adviser(prompt,title,result,model=None):
    base="Usa el primer golpe para mostrar el retrato. Mantén el título descriptivo y prueba la portada A (rostro) frente a la B (atmósfera). No inventes letras ni cifras."
    if not model:return base
    data={'model':model,'stream':False,'options':{'temperature':.3,'num_predict':130},'prompt':f'Responde en español con 3 sugerencias cortas para edición musical. Usa SOLO estos metadatos, no se oyó la letra ni se miraron métricas. Título: {clean(title)}. Encargo: {clean(prompt,220)}. Características: {result.get("features",{})}. No prometas viralidad ni ejecutes ninguna acción.'}
    req=urllib.request.Request('http://127.0.0.1:11434/api/generate',data=json.dumps(data).encode(),headers={'Content-Type':'application/json'})
    with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(req,timeout=24) as res:
        j=json.loads(res.read(65536))
    return clean(j.get('response',''),1000) or base
