import sys, unittest, tempfile, types, json
from pathlib import Path
from unittest.mock import patch
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'linux'))
from youtube import upload, DEFAULT_CHANNEL
class FakeRequest:
    def __init__(self,result):self.result=result
    def next_chunk(self,**kw):return None,self.result
class FakeService:
    def __init__(self):self.thumbnail_calls=0;self.kw=None
    def videos(self):return self
    def insert(self,**kw):
        self.kw=kw
        return FakeRequest({'id':'fixtureID00','status':{'privacyStatus':'private'}})
    def thumbnails(self):return self
    def set(self,**kwargs):self.thumbnail_calls+=1;return self
    def execute(self):return {}
class Tests(unittest.TestCase):
    def test_private_upload_and_lock(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/'test.mp4';p.write_bytes(b'fake bytes for the mock')
            stub=FakeService()
            mod=types.ModuleType('googleapiclient.http');mod.MediaFileUpload=lambda *a,**k:'fixture'
            with patch.dict(sys.modules,{'googleapiclient.http':mod}):
                r=upload(stub,p,'Título','Descripción',cover='A.jpg',short=True)
                self.assertEqual(r['privacidad'],'private')
                self.assertEqual(stub.kw['body']['status']['privacyStatus'],'private')
                self.assertEqual(stub.thumbnail_calls,0)
                self.assertEqual(json.loads((p.parent/'Subida-YouTube.json').read_text())['canal'],DEFAULT_CHANNEL)
                with self.assertRaises(ValueError):upload(stub,p,'Título','Descripción')
if __name__=='__main__':unittest.main(verbosity=2)
