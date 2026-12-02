import math,wave,sys
from pathlib import Path
import numpy as np
from PIL import Image,ImageDraw,ImageFont
d=Path(sys.argv[1]);d.mkdir(exist_ok=True,parents=True)
w,h=680,1000
im=Image.new('RGB',(w,h));v=ImageDraw.Draw(im)
for y in range(h):
 t=y/h;v.line((0,y,w,y),fill=(int(13+16*t),int(22+18*t),int(51+19*t)))
v.ellipse((148,108,529,489),fill='#db825e',outline='#ffc68a',width=3)
for i in range(20):
 x=i*41-38;y=580-(i*79)%260
 v.rectangle((x,y,x+38,659),fill='#102438',outline='#2e4959')
 for j in range(6):
  if (i+j)%3 and y+18*j<610:v.line((x+5,y+18*j+6,x+25,y+18*j+6),fill='#406d78',width=2)
for j in range(9):
 y=650+j*j*4;v.line((0,y,w,y),fill='#274558',width=2)
for j in range(-8,9):v.line((w/2+j*11,620,w/2+j*127,h),fill='#2e6675',width=2)
v.polygon([(83,1000),(103,755),(177,668),(276,642),(392,643),(505,682),(570,785),(620,1000)],fill='#0a2138',outline='#61d7e6',width=5)
v.polygon([(217,498),(250,391),(341,346),(426,378),(482,480),(449,606),(399,701),(332,758),(259,700),(224,615)],fill='#263453',outline='#fa9573',width=5)
v.polygon([(206,514),(212,421),(280,350),(384,340),(462,387),(495,472),(430,467),(381,436),(333,479),(279,490)],fill='#103354',outline='#6be3ed',width=4)
v.line((249,540,298,526,322,542),fill='#86eff2',width=6)
v.line((359,540,402,526,438,540),fill='#86eff2',width=6)
v.line((335,542,321,609,348,615),fill='#9c8271',width=5)
v.line((296,654,334,665,375,653),fill='#e88b79',width=5)
im.save(d/'Retrato-de-prueba.jpg',quality=94)
sr=22050;t=np.arange(sr*14)/sr
y=np.sin(t*2*np.pi*49)*.032
s=np.random.default_rng(42)
for i,at in enumerate(np.arange(0,14,.37)):
 m=t-at;mask=(m>=0)&(m<.38);x=m[mask]
 y[mask]+=(.10+.3*(i>=10))*np.sin(2*np.pi*(50*x+3*(1-np.exp(-21*x))))*np.exp(-11*x)*np.minimum(1,230*x)
 b=int(at*sr);n=min(1300,len(y)-b);x=np.arange(n)/sr
 y[b:b+n]+=.056*s.normal(0,1,n)*np.exp(-42*x)*np.minimum(1,300*x)
for i,at in enumerate(np.arange(.11,13.9,.74)):
 m=t-at;k=(m>=0)&(m<.47);x=m[k]
 y[k]+=.11*np.sin((240+[0,72,40,105][i%4])*2*np.pi*x)*np.exp(-6*x)*np.minimum(1,88*x)
with wave.open(str(d/'Audio-de-prueba.wav'),'wb') as a:
 a.setparams((1,2,sr,0,'NONE','not compressed'))
 a.writeframes((np.clip(y,-.94,.94)*32767).astype('<i2').tobytes())
