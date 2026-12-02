from pathlib import Path
import csv, hashlib, json, math, subprocess, sys, tempfile, threading, unittest, wave
from PIL import Image, ImageDraw
import numpy as np
root=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(root/'linux'))
import engine, radar
class Tests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory();self.addCleanup(self.tmp.cleanup);self.base=Path(self.tmp.name)
        self.audio=self.base/'audio-prueba.wav';self.photo=self.base/'imagen-prueba.jpg'
        with wave.open(str(self.audio),'wb') as w:
            w.setparams((1,2,16000,0,'NONE','not compressed'))
            t=np.arange(16000*9)/16000;ping=.12+.45*(t>3)*np.exp(-7*(t%.50))
            s=t*2*np.pi
            w.writeframes((np.sin(s*196)*ping*28000).astype('<i2').tobytes())
        im=Image.new('RGB',(480,680),'#020f29');d=ImageDraw.Draw(im)
        d.ellipse((100,90,380,440),fill='#b3a794')
        d.rectangle((87,400,395,678),fill='#405ca2');im.save(self.photo)
    def test_analyze(self):
        res=engine.analyze(self.audio,3)
        self.assertGreaterEqual(res['start'],2)
        self.assertGreater(res['features']['onsets'],1)
        self.assertGreaterEqual(res['duration'],2.99)
    def test_cancel(self):
        e=threading.Event();e.set()
        with self.assertRaises(InterruptedError):
            engine.visual(self.audio,self.photo,'test','',self.base/'cancel',3,task=engine.Task(cancel=e))
        self.assertFalse((self.base/'cancel/Videoclip-32.mp4').exists())
    def test_silent(self):
        with wave.open(str(self.audio),'wb') as w:
            w.setparams((1,2,16000,0,'NONE','not compressed'));w.writeframes(b'\0'*(16000*2))
        with self.assertRaisesRegex(ValueError,'sin señal|no tiene señal'):
            engine.analyze(self.audio,1)
    def test_radar(self):
        f=self.base/'datos.csv'
        f.write_text('Título del video;Vistas;Formato;Duración;Porcentaje promedio visto\nUn Short;200;Short;0:10;88,5\nOtro;75;Short;0:11;56\nTercero;70;Short;0:19;70\nUn largo;50000;Video;3:21;53\n',encoding='utf8')
        r=radar.read_csv(f);self.assertEqual(r[0]['lectura'],'destaca en vistas');self.assertEqual(r[-1]['lectura'],'muestra insuficiente');self.assertIn('arranque',r[1]['sugerencia'])
    def test_real_render_and_audio(self):
        d=self.base/'resultado'
        p,info=engine.visual(self.audio,self.photo,'Título de ensayo','noche',d,3.5,width=480)
        j=json.loads(subprocess.check_output(['ffprobe','-v','error','-show_streams','-of','json',str(p)]))['streams']
        self.assertEqual((j[0]['width'],j[0]['height'],j[0]['r_frame_rate'],j[0]['codec_name']),(480,853,'24/1','h264') if 480*16//9%2==0 else (480,854,'24/1','h264'))
        self.assertEqual(j[1]['codec_name'],'aac')
        a=engine.mono(p,0,2)
        b=engine.mono(self.audio,info['start'],2)
        self.assertGreater(np.corrcoef(a[:30000],b[:30000])[0,1],.9)
        c=(d/'Portada-A.jpg');e=(d/'Portada-B.jpg')
        self.assertNotEqual(hashlib.sha256(c.read_bytes()).digest(),hashlib.sha256(e.read_bytes()).digest())
        with Image.open(c) as im:self.assertEqual(im.size,(1080,1920))
        with Image.open(e) as im:self.assertEqual(im.size,(1080,1920))
        t=engine.trim(p,.4,2,self.base/'recorte.mp4')
        self.assertTrue(t.stat().st_size>1000)
if __name__=='__main__':unittest.main(verbosity=2)
