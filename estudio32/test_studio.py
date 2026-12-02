import io,json,os,tempfile, unittest
from datetime import datetime,timedelta,timezone
from pathlib import Path
from unittest.mock import patch
from PIL import Image
import studio as s

class StudioTest(unittest.TestCase):
 def setUp(self):
  self.tmp=tempfile.TemporaryDirectory()
  self.folder=Path(self.tmp.name)
  self.out=patch.object(s,"OUT",self.folder);self.out.start()
 def tearDown(self):
  self.out.stop();self.tmp.cleanup()
 def job(self,id):
  d=s.checkid(id);d.mkdir()
  (d/"estreno.mp4").write_bytes(b"test")
  s.atom(d/"queue.json",{"id":id,"state":"revisión","title":"El reflejo","description":"Visual ficticio","synthetic":True,"made_for_kids":False})
  return d
 def test_plan_has_three_choices(self):
  item=s.plan("Puerta en avenida nocturna")
  self.assertEqual(len(set(item["covers"])),3)
  self.assertEqual([(x["start"],x["end"]) for x in item["shots"]],[(0,2),(2,5),(5,9),(9,12)])
  with self.assertRaises(ValueError):s.plan("  ")
 def test_rights_and_cadence(self):
  a,b="a"*12,"b"*12;self.job(a);self.job(b)
  x=datetime.now(timezone.utc)+timedelta(days=3)
  with self.assertRaises(ValueError):s.approve(a,x.isoformat(),False,True)
  with self.assertRaises(ValueError):s.approve(a,"2000-01-01T20:00:00Z",True,True)
  s.approve(a,x.isoformat(),True,True)
  with self.assertRaises(ValueError):s.approve(b,(x+timedelta(hours=47)).isoformat(),True,True)
  self.assertEqual(s.approve(b,(x+timedelta(hours=48)).isoformat(),True,True)["state"],"aprobado")
 def test_youtube_account_guard(self):
  with patch.dict(os.environ,{"ESTUDIO32_YOUTUBE_TOKEN":"dummy"},clear=False),patch.object(s,"request",return_value=(b'{"items":[{"id":"other"}]}',{})) as api:
   with self.assertRaisesRegex(ValueError,"no coincide"):s.upload("a"*12)
   self.assertEqual(api.call_count,1)
 def test_youtube_schedule_confirmed(self):
  key="a"*12;self.job(key)
  future=(datetime.now(timezone.utc)+timedelta(days=3)).isoformat()
  s.approve(key,future,True,True)
  data=[(json.dumps({"items":[{"id":s.CHANNEL}]}).encode(),{}),
        (b"",{"Location":"https://www.googleapis.com/upload/youtube/v3/videos?upload_id=fake"}),
        (b'{"id":"ab012345678"}',{}),
        (json.dumps({"items":[{"status":{"privacyStatus":"private","publishAt":future}}]}).encode(),{})]
  with patch.dict(os.environ,{"ESTUDIO32_YOUTUBE_TOKEN":"dummy"},clear=False),patch.object(s,"request",side_effect=data) as api:
   out=s.upload(key)
   self.assertEqual(out["state"],"programado")
   self.assertEqual(api.call_count,4)
   self.assertTrue(json.loads(api.call_args_list[1].args[1])["status"]["containsSyntheticMedia"])
 def test_ollama_local_contract(self):
  with patch.object(s,"service",return_value=b'{"message":{"content":"Abrir con el giro"}}') as api:
   self.assertEqual(s.coach({"topic":"Portal nocturno","model":"qwen2.5:1.5b"})["text"],"Abrir con el giro")
   self.assertEqual(api.call_args.args[:2],(11434,"/api/chat"))
 def test_comfy_local_contract(self):
  folder=self.folder/"root";folder.mkdir()
  (folder/"workflow_api.json").write_text(json.dumps({"6":{"inputs":{"text":"old"}}}))
  fake="ab8cdef00-2354-4998-9801-51afbf6bcfff"
  b=io.BytesIO();Image.new("RGB",(32,16)).save(b,"PNG")
  responses=[json.dumps({"prompt_id":fake}).encode(),json.dumps({fake:{"outputs":{"9":{"images":[{"filename":"img.png","type":"output"}]}}}}).encode(),b.getvalue()]
  with patch.object(s,"ROOT",folder),patch.object(s,"service",side_effect=responses) as api:
   out=s.image_ai({"prompt":"Calle chilena con portal","node_id":"6"},folder)
   self.assertTrue(Path(out["image"]).exists())
   self.assertEqual(api.call_args_list[0].args[2]["prompt"]["6"]["inputs"]["text"],"Calle chilena con portal")
if __name__=="__main__":unittest.main()
