#!/usr/bin/env python3
import argparse, csv, datetime, json, os, pathlib, queue, re, subprocess, sys, threading, tkinter as tk
from tkinter import ttk,filedialog,messagebox
import engine,radar
try:
    from PIL import Image,ImageTk
except ImportError as e:raise SystemExit('Instala python3-pil.imagetk o Pillow con soporte Tk.') from e
P=pathlib.Path
WINDOW='Clip Studio 32'
class Studio:
    bg='#0d1521';panel='#172438';fg='#fbfbff';muted='#9cb2c7';cyan='#69eced';accent='#1b6473'
    def __init__(self,root):
        self.w=root;root.title(WINDOW);root.geometry('985x740');root.minsize(780,600);root.configure(bg=self.bg)
        self.events=queue.Queue();self.busy=False;self.job=None;self.dest=None
        self.stop=threading.Event();self.audio=tk.StringVar();self.image=tk.StringVar();self.video=tk.StringVar();self.consent=tk.BooleanVar(value=False)
        self.out=tk.StringVar(value=str(P.home()/'Videos'/'32sosayon'));self.title=tk.StringVar();self.prompt=tk.StringVar(value='Haz un Short nocturno de 15 segundos con mi canción')
        self.start=tk.StringVar(value='Auto');self.seconds=tk.StringVar(value='15');self.res=tk.StringVar(value='720');self.model=tk.StringVar()
        self.send_auto=tk.BooleanVar();self.oauth=tk.StringVar();self.mode=tk.StringVar(value='Videoclip');self.status=tk.StringVar(value='Listo. Selecciona tu canción y tu retrato para empezar.')
        self.setup();root.after(100,self.poll);root.protocol("WM_DELETE_WINDOW",self.close)
    def lab(self,p,text,bold=False,color=None,size=10,**kw):
        return tk.Label(p,text=text,font=('DejaVu Sans',size,'bold' if bold else 'normal'),bg=self.bg,fg=color or self.fg,**kw)
    def btn(self,p,text,cmd,primary=False):
        return tk.Button(p,text=text,command=cmd,bg=self.accent if primary else self.panel,fg=self.fg,activebackground='#28788a',activeforeground='white',bd=0,padx=12,pady=8,cursor='hand2',font=('DejaVu Sans',10,'bold'))
    def entry(self,p,var,width=0):
        return tk.Entry(p,textvariable=var,width=width,bd=0,bg=self.panel,fg=self.fg,insertbackground=self.fg,highlightthickness=1,highlightbackground='#2b3e57',highlightcolor='#39bec4',font=('DejaVu Sans',10))
    def setup(self):
        wrap=tk.Frame(self.w,bg=self.bg,padx=20,pady=14);wrap.pack(fill='both',expand=True)
        self.lab(wrap,'32SOSAYON  /  EDITOR LOCAL',True,self.cyan,11).pack(anchor='w')
        self.lab(wrap,'Clip Studio 32',True,size=26).pack(anchor='w')
        self.lab(wrap,'Tu audio. Tu rostro. Dos portadas. Sin sustituir tu voz.',color=self.muted).pack(anchor='w',pady=(0,12))
        body=tk.Frame(wrap,bg=self.bg);body.pack(fill='both',expand=True)
        left=tk.Frame(body,bg=self.bg,padx=2);left.pack(side='left',fill='both',expand=True)
        right=tk.Frame(body,bg=self.bg,width=265,padx=10);right.pack(side='right',fill='y');right.pack_propagate(False)
        self.lab(right,'VISTA DE PORTADA',True,self.cyan).pack(anchor='w')
        self.thumb=self.lab(right,'Sin retrato',color=self.muted,height=18);self.thumb.pack(fill='x',pady=7)
        self.log=tk.Text(right,height=5,width=26,bg=self.panel,fg=self.fg,bd=0,padx=7,pady=7,wrap='word',font=('DejaVu Sans',9));self.log.pack(fill='both',expand=True)
        self.log.insert('end','El radar de audio propone un corte; las vistas reales se consultan por CSV.')
        starter=tk.Frame(left,bg=self.bg);starter.pack(fill='x',pady=3)
        for name in ['Videoclip','Recortar MP4','Solo portadas']:
            tk.Radiobutton(starter,text=name,variable=self.mode,value=name,bg=self.bg,fg=self.fg,activebackground=self.bg,activeforeground='white',selectcolor=self.accent).pack(side='left',padx=3)
        self.row(left,'Qué quieres hacer',self.prompt)
        self.row(left,'Título de la canción',self.title)
        self.row(left,'Audio propio',self.audio,lambda:self.pick(self.audio,[('Audio o MP4','*.wav *.flac *.mp3 *.m4a *.aac *.ogg *.opus *.mp4'),('Todos','*')]))
        self.row(left,'Retrato / arte',self.image,lambda:self.pick(self.image,[('Imagen','*.jpg *.jpeg *.png *.webp')]))
        self.row(left,'Video original',self.video,lambda:self.pick(self.video,[('Video','*.mp4 *.mov *.webm *.mkv')]))
        self.row(left,'Carpeta de salida',self.out,self.dir)
        f=tk.Frame(left,bg=self.bg);f.pack(fill='x',pady=8)
        for name,var,w in [('Inicio, s / Auto',self.start,6),('Duración, s',self.seconds,4),('Ancho, px',self.res,5)]:
            self.lab(f,name,color=self.muted).pack(side='left',padx=(0,5));self.entry(f,var,w).pack(side='left',ipady=4,padx=(0,8))
        self.row(left,'Modelo Ollama opcional',self.model)
        self.row(left,'Cliente OAuth opcional',self.oauth,lambda:self.pick(self.oauth,[('OAuth JSON','*.json')]))
        tk.Checkbutton(left,text='Subir al canal de 32sosayon como PRIVADO al terminar',variable=self.send_auto,bg=self.bg,fg=self.fg,activebackground=self.bg,activeforeground='white',selectcolor=self.accent).pack(anchor='w')
        tk.Checkbutton(left,text='Marcar que el video contiene material sintético realista (si corresponde)',variable=self.consent,bg=self.bg,fg=self.fg,activebackground=self.bg,activeforeground='white',selectcolor=self.accent).pack(anchor='w')
        actions=tk.Frame(left,bg=self.bg);actions.pack(fill='x',pady=9)
        self.btn(actions,'Crear automáticamente',self.make,True).pack(side='left',padx=(0,4))
        self.btn(actions,'Cancelar',self.cancel).pack(side='left',padx=4)
        opts=tk.Frame(left,bg=self.bg);opts.pack(fill='x')
        self.btn(opts,'Radar CSV',self.csv_in).pack(side='left',padx=(0,5));self.btn(opts,'Abrir resultado',self.open_dest).pack(side='left');self.btn(opts,'Ayuda',self.help).pack(side='left',padx=5)
        s=tk.Frame(wrap,bg=self.bg);s.pack(fill='x',pady=(11,0))
        self.bar=ttk.Progressbar(s,maximum=100);self.bar.pack(fill='x')
        tk.Label(s,textvariable=self.status,bg=self.bg,fg=self.cyan,anchor='w',wraplength=910,justify='left').pack(fill='x',pady=3)
    def row(self,parent,label,var,action=None):
        f=tk.Frame(parent,bg=self.bg);f.pack(fill='x',pady=4)
        self.lab(f,label,color=self.muted,width=17,anchor='w').pack(side='left')
        self.entry(f,var).pack(side='left',fill='x',expand=True,ipady=6)
        if action:self.btn(f,'Elegir',action).pack(side='right',padx=(5,0))
    def pick(self,v,types):
        x=filedialog.askopenfilename(filetypes=types)
        if not x:return
        v.set(x)
        if v is self.audio and not self.title.get().strip(): self.title.set(P(x).stem)
        if v is self.image:self.preview(x)
    def dir(self):
        a=filedialog.askdirectory()
        if a:self.out.set(a)
    def preview(self,p):
        try:
            from PIL import ImageOps
            with Image.open(p) as raw: im=ImageOps.contain(ImageOps.exif_transpose(raw).convert('RGB'),(228,316))
            self.showimg=ImageTk.PhotoImage(im)
            self.thumb.configure(image=self.showimg,text='',height=316)
        except Exception:self.thumb.configure(text='Sin vista previa')
    def cancel(self):self.stop.set();self.status.set('Cancelación pedida. Conservando archivos ya terminados.')
    def close(self):
        if self.busy:
            self.cancel()
            if messagebox.askyesno(WINDOW,'¿Cerrar la ventana? Los archivos ya terminados se conservan.'):self.w.destroy()
        else:self.w.destroy()
    def open_dest(self):
        if self.dest and self.dest.exists():
            try:subprocess.Popen(['xdg-open',str(self.dest)],stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
            except OSError:messagebox.showinfo(WINDOW,str(self.dest))
        else:messagebox.showinfo(WINDOW,'Todavía no hay una carpeta de resultados.')
    def help(self):
        messagebox.showinfo(WINDOW,'Importa tu MP3/WAV/MP4 y una foto propia. En «Auto» se analizan hasta tres minutos en busca de un arranque con energía. Las dos portadas no se aplican como prueba A/B de Shorts. La app no descarga YouTube ni publica automáticamente en público. Ollama local es opcional; escribe el nombre de un modelo que ya tengas.')
    def csv_in(self):
        if self.busy:return
        f=filedialog.askopenfilename(filetypes=[('Datos de Studio','*.csv')])
        if not f:return
        try:
            rows=radar.read_csv(f)
            out=P(self.out.get()).expanduser();out.mkdir(parents=True,exist_ok=True)
            p=out/('Radar-'+datetime.datetime.now().strftime('%Y%m%d-%H%M%S-%f')+'.csv')
            with p.open('x',newline='',encoding='utf-8-sig') as b:
                w=csv.DictWriter(b,fieldnames=list(rows[0]));w.writeheader();w.writerows({k:("'"+v if isinstance(v,str) and v.lstrip().startswith(('=','+','-','@')) else v) for k,v in row.items()} for row in rows)
            self.dest=out
            self.status.set(f'Radar exportado: {len(rows)} filas comparables por formato y duración.')
            self.log.delete('1.0','end')
            for row in [x for x in rows if x['lectura']=='destaca en vistas'][:4]:
                self.log.insert('end',row['titulo']+' · '+str(row['relacion_con_mediana'])+'× mediana\n')
            self.log.insert('end','No compara períodos distintos ni garantiza resultados.')
        except Exception as e:messagebox.showerror(WINDOW,str(e))
    def make(self):
        if self.busy:return
        prompt=self.prompt.get().strip();title=self.title.get().strip()
        if not title:title=P(self.audio.get() or self.video.get()).stem or 'Video de 32sosayon'
        mode=self.mode.get(); p=prompt.lower()
        if any(x in p for x in ('solo portada','dos portada','solo miniatura')):mode='Solo portadas'
        elif p.startswith('recorta'):mode='Recortar MP4'
        try:
            dura=re.search(r'(\d{1,2}(?:[.,]\d+)?)\s*(?:segundos|seg\b|s\b)',p)
            length=float(dura.group(1).replace(',','.')) if dura else float(self.seconds.get())
            if not 1<=length<=60:raise ValueError('Duración entre 1 y 60 s.')
            start=None if self.start.get().strip().lower()=='auto' else float(self.start.get())
            if start is not None and not 0<=start<7200:raise ValueError('Inicio inválido.')
            width=int(self.res.get())
            if mode!='Recortar MP4':engine.file(self.image.get())
            if mode=='Videoclip':engine.file(self.audio.get())
            if mode=='Recortar MP4':engine.file(self.video.get())
            if self.send_auto.get() and mode!='Solo portadas':engine.file(self.oauth.get())
        except Exception as e:messagebox.showerror(WINDOW,str(e));return
        opts=(prompt,title,mode,length,start,width,self.audio.get(),self.image.get(),self.video.get(),self.out.get(),self.model.get(),self.oauth.get(),self.send_auto.get(),self.consent.get())
        self.busy=True;self.stop.clear();self.status.set('Analizando tus archivos…');self.bar['value']=0
        threading.Thread(target=self.work,args=(opts,),daemon=True).start()
    def post(self,k,v):self.events.put((k,v))
    def work(self,opts):
        prompt,title,mode,length,start,width,audio,img,video,out,model,oauth,send,synthetic=opts
        dest=P(out).expanduser()/datetime.datetime.now().strftime('32sosayon-%Y%m%d-%H%M%S-%f')
        try:
            dest.mkdir(parents=True)
            mp=None; result={}
            if mode=='Videoclip':
                mp,result=engine.visual(audio,img,title,prompt,dest,length,start,width,engine.Task(self.stop,lambda x:self.post('progress',x*100)))
            elif mode=='Solo portadas':
                engine.make_cover_pair(img,title,prompt,dest,'horizontal' in prompt.lower())
            else:
                if self.stop.is_set():raise InterruptedError('Cancelado.')
                mp=engine.trim(video,start or 0,length,dest/'Recorte-32.mp4',audio or None,'horizontal' in prompt.lower())
                if img:engine.make_cover_pair(img,title,prompt,dest,'horizontal' in prompt.lower())
            self.post('files',(dest,result))
            txt=engine.adviser(prompt,title,result)
            if model and not self.stop.is_set():
                self.post('status','Consultando al asistente local Ollama…')
                try:txt=engine.adviser(prompt,title,result,model)
                except Exception:txt+='\nOllama no respondió: se conservaron las sugerencias locales por reglas.'
            self.post('note',txt)
            if send and mp and not self.stop.is_set():
                from youtube import connect,upload
                self.post('status','Espera la autorización de Google en tu navegador para subir en privado.')
                service,channel=connect(oauth)
                if self.stop.is_set():raise InterruptedError('Cancelado antes de subir.')
                self.post('status',f'Subiendo en privado al canal verificado {channel}…')
                short=mode=='Videoclip' or 'horizontal' not in prompt.lower()
                cov=dest/'Portada-A.jpg'
                r=upload(service,mp,title[:100],f'{title}\nVisual de 32sosayon.\n#32sosayon',cov if cov.exists() else None,synthetic=synthetic,short=short)
                self.post('note',txt+'\nYouTube: '+r['enlace']+' ('+r['privacidad']+').')
            self.post('finish','Render terminado. Nada se hizo público.')
        except InterruptedError as e:self.post('finish',str(e))
        except Exception as e:self.post('error',f'{e}')
    def poll(self):
        while True:
            try:k,v=self.events.get_nowait()
            except queue.Empty:break
            if k=='progress':self.bar['value']=v
            if k=='status':self.status.set(v)
            if k=='files':
                self.dest,r=v
                p=self.dest/'Portada-A.jpg'
                if p.exists():self.preview(p)
                if r:self.status.set(f"Audio elegido: {r['start']:.2f} s • {r['duration']:.2f} s • {r['features']['onsets']} golpes detectados")
            if k=='note':self.log.delete('1.0','end');self.log.insert('end',v)
            if k=='finish':self.busy=False;self.status.set(v);self.bar['value']=100
            if k=='error':self.busy=False;self.status.set('No se completó toda la tarea. Si el render terminó, quedó en su carpeta.');messagebox.showerror(WINDOW,v)
        self.w.after(100,self.poll)
def main():
    p=argparse.ArgumentParser(description=WINDOW)
    p.add_argument('--render',action='store_true');p.add_argument('--audio');p.add_argument('--photo');p.add_argument('--title',default='Videoclip');p.add_argument('--prompt',default='Short nocturno');p.add_argument('--seconds',type=float,default=5);p.add_argument('--width',type=int,default=720);p.add_argument('--out')
    a=p.parse_args()
    if a.render:
        if not a.audio or not a.photo or not a.out:p.error('Se requieren --audio, --photo y --out')
        print(engine.visual(a.audio,a.photo,a.title,a.prompt,P(a.out),a.seconds,width=a.width)[0]);return
    root=tk.Tk();Studio(root);root.mainloop()
if __name__=='__main__':main()
