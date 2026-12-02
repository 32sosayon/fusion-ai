"""Original motion graphics demo: moving runner, reflection, articulated figure and ambient score."""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
import hashlib, math, random, subprocess, wave, array
W,H,FPS,SECONDS=540,960,24,12
FONT="/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
def font(s):
 try:return ImageFont.truetype(FONT,s)
 except OSError:return ImageFont.load_default(size=s)
F,FM,FS=map(font,(49,27,17))
def glow(d, x,y,c,s=20):
 for i in range(s,1,-4):
  f=1-i/(s+6)
  d.ellipse((x-i,y-i,x+i,y+i),fill=tuple(int(22+v*.48*f) for v in c))
def runner(d,x,y,phase,scale,color):
 def p(a,b):return (round(x+a*scale),round(y+b*scale))
 j=math.sin(phase);k=math.cos(phase)
 d.ellipse((*p(-9,-82),*p(9,-62)),fill=color)
 d.polygon((p(-9,-60),p(11,-61),p(14,-26),p(-10,-25)),fill=color)
 for side in [-1,1]:
  w=max(2,round(scale*6))
  d.line((p(side*7,-53),p(side*17+j*17,-41),p(side*10+j*24,-32)),fill=color,width=w)
  d.line((p(side*6,-29),p(side*11+side*k*19,-12),p(side*13+side*j*20,0)),fill=color,width=w+1)
def world(t,seed):
 rng=random.Random(seed)
 im=Image.new("RGB",(W,H),(18,10,34))
 d=ImageDraw.Draw(im)
 shift=int(13*math.sin(t*0.65))
 roadY=382 if t<5 else 426
 for y in range(0,roadY,3):
  d.rectangle((0,y,W,y+2),fill=(14+y//24,10+y//35,32+y//9))
 for side in (-1,1):
  for i in range(11):
   width=rng.randint(31,76); left=(270+side*(190-i*14)-width//2+shift)
   top=rng.randint(155,335)+i*4
   d.rectangle((left,top,left+width,roadY+15),fill=(20+i,17+i,41+i))
   for yy in range(top+12,roadY,17):
    for xx in range(left+5,left+width-4,12):
     if rng.random()<.43: d.rectangle((xx,yy,xx+3,yy+5), fill=rng.choice([(75,50,105),(167,84,143),(66,152,166)]))
 d.polygon(((253+shift,roadY),(285+shift,roadY),(W,H),(0,H)),fill=(22,19,42))
 for i in range(16):
  frac=((i/16+t*.66)%1)**2
  yy=roadY+int(frac*(H-roadY))
  half=int(frac*94)
  d.line((270+shift-half,yy,270+shift+half,yy),fill=(38+int(frac*40),32,71+int(frac*30)),width=1)
 for i in range(84):
  x=(rng.randrange(W)+int(t*(i%9+15)))%W
  y=(rng.randrange(H)+int(t*(i%17+60)))%H
  if y>335:d.line((x,y,x-3,y+11),fill=(66,89,111),width=1)
 for i in range(28):
  x=rng.randrange(37,503); y=rng.randrange(roof:=roadY+25,H)
  if abs(x-270)>(y-roof)*.42:continue
  length=5+int((y-roadY)*.13)
  d.line((x,y,x+length,y),fill=rng.choice([(80,27,78),(40,80,96),(64,37,96)]),width=1)
 return im,d,shift
def draw_frame(n,seed):
 t=n/FPS
 im,d,s=world(t,seed)
 face=(158,225,224); pink=(243,91,176); gold=(255,195,91)
 if t<2:
  d.line((412,178,412,486),fill=(66,60,89),width=13)
  d.rounded_rectangle((380,170,441,299),radius=10,fill=(29,24,44),outline=(88,74,118),width=2)
  glow(d,411,197,pink,35);d.ellipse((396,182,426,212),fill=pink)
  runner(d,256+s,756,18*t,2.15,face)
  headline="CORRE ANTES\nQUE YO"
 elif t<5:
  x=270+s+int(24*math.sin(t*5))
  runner(d,x-43,745,18*t,2.1,face)
  runner(d,x+53,545,18*(t+.5),1.28,pink)
  d.line((244,743,348,557),fill=(164,81,171),width=3)
  headline="EL REFLEJO\nSE ADELANTA"
 elif t<9:
  d.rounded_rectangle((30,213,510,719),radius=30,outline=(70,120,160),width=4)
  radius=170+int(17*math.sin(t*3))
  for i in range(4):
   a=math.degrees(t*2.7)+i*39
   d.arc((270-radius,491-radius,270+radius,491+radius),a,a+130,fill=(74+i*37,89+i*16,171+i*15),width=4)
  runner(d,260,694,18*t,2.35,pink)
  runner(d,320,648,10*t,1.15,face)
  headline="YA CRUZASTE"
 else:
  x=268+int(math.sin(t*4)*16)
  d.arc((132,351,405,646),t*115,t*115+170,fill=gold,width=6)
  runner(d,x,753,18*t,2.1,face)
  runner(d,x+20,568,18*t,1.0,(100,113,154))
  headline="AHORA ESTÁ\nEN MI LADO"
 d.rounded_rectangle((28,32,W-28,72),radius=15,fill=(23,20,40),outline=(99,76,142),width=1)
 d.text((48,45),f"32SOSAYON   /   VISUAL FICTICIO     {n:03d}",fill=(178,234,237),font=FS)
 d.rounded_rectangle((27,785,513,929),radius=19,fill=(19,14,37))
 d.multiline_text((50,803),headline,font=F,fill=(251,243,255),spacing=0)
 return im
def sound(path):
 rate=32000
 result=array.array("h")
 for j in range(rate*SECONDS):
  t=j/rate
  s=t%0.5
  kick=0.18*math.sin(2*math.pi*(53*s+3*(1-math.exp(-28*s))))*math.exp(-12*s)
  bass=0.075*math.sin(2*math.pi*(45 if int(t/2)%2==0 else 51)*t)
  chime=0.06*math.sin(2*math.pi*(220+(int(t*2)%6)*34)*t)*math.exp(-7*s)
  rise=0.045*math.sin(2*math.pi*132*t)*(1+math.sin(6*t))*.5
  envelope=min(1,t*10,(SECONDS-t)*5)
  result.append(int(32767*(kick+bass+chime+rise)*envelope))
 with wave.open(str(path),"wb") as f:
  f.setnchannels(1); f.setsampwidth(2); f.setframerate(rate); f.writeframes(result.tobytes())
def run(folder,idea):
 seed=int.from_bytes(hashlib.sha256(idea.encode()).digest()[:4],"big")
 wav=folder/"score.wav"; sound(wav)
 dest=folder/"estreno.mp4"; tmp=folder/"render.tmp.mp4"
 pic=folder/"portada.jpg"
 draw_frame(1,seed).save(pic,quality=92)
 args=["ffmpeg","-hide_banner","-loglevel","error","-y","-f","rawvideo","-pix_fmt","rgb24","-s",f"{W}x{H}","-r",str(FPS),"-i","-","-i",str(wav),"-c:v","libx264","-threads","2","-preset","veryfast","-crf","20","-pix_fmt","yuv420p","-c:a","aac","-movflags","+faststart","-shortest",str(tmp)]
 with subprocess.Popen(args,stdin=subprocess.PIPE) as proc:
  try:
   for n in range(FPS*SECONDS):proc.stdin.write(draw_frame(n,seed).tobytes())
  finally:proc.stdin.close()
  if proc.wait():raise RuntimeError("FFmpeg no produjo el MP4.")
 subprocess.run(["ffprobe","-v","error",str(tmp)],check=True)
 tmp.replace(dest)
 return dest,pic
