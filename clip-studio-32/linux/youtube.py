"""Explicit OAuth + YouTube Data API upload. No browser cookies or downloaded keys."""
from pathlib import Path
import json,os,stat,tempfile,fcntl,hashlib,datetime
SCOPES=['https://www.googleapis.com/auth/youtube.upload','https://www.googleapis.com/auth/youtube.readonly']
DEFAULT_CHANNEL='UC0tpCrRMgzK2PKNKwZ42mlA'
def connect(client_json,expected=DEFAULT_CHANNEL):
    try:
        from google_auth_oauthlib.flow import InstalledAppFlow
        from googleapiclient.discovery import build
    except ImportError as e:raise RuntimeError('Instala primero el complemento OAuth: ./instalar-youtube.sh') from e
    p=Path(client_json).expanduser().resolve(strict=True)
    conf=json.loads(p.read_text(encoding='utf-8'))
    if not conf.get('installed'):raise ValueError('Necesitas el JSON de un cliente OAuth de aplicación de escritorio, no una clave API.')
    flow=InstalledAppFlow.from_client_config(conf,SCOPES)
    creds=flow.run_local_server(host='127.0.0.1',port=0,timeout_seconds=180,open_browser=True,access_type='online')
    svc=build('youtube','v3',credentials=creds,cache_discovery=False)
    ch=svc.channels().list(part='id,snippet',mine=True,maxResults=50).execute()
    rows=ch.get('items',[])
    if len(rows)!=1 or rows[0].get('id')!=expected:
        raise ValueError('La cuenta conectada no confirma el canal de destino exacto; no se subió nada.')
    return svc,rows[0]['snippet']['title']
def upload(svc,path,title,description,cover=None,privacy='private',synthetic=False,channel=DEFAULT_CHANNEL,short=False):
    from googleapiclient.http import MediaFileUpload
    if privacy not in ('private','unlisted','public'):raise ValueError('Visibilidad inválida.')
    p=Path(path).resolve(strict=True)
    if p.suffix.lower()!='.mp4':raise ValueError('El archivo debe ser MP4.')
    if len(title)>100 or not title.strip():raise ValueError('Título requerido, máximo 100 caracteres.')
    with p.open('rb') as asset:
        digest=hashlib.file_digest(asset,'sha256').hexdigest()
    l=p.parent/'Subida-YouTube.json'
    with (p.parent/'Subida-YouTube.lock').open('a') as lock:
        fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
        if l.exists():raise ValueError('Esta carpeta ya tiene una subida confirmada o en curso. Comprueba Studio antes de volver a intentarlo.')
        with l.open('x',encoding='utf8') as f:
            json.dump({'sha256':digest,'estado':'en_curso','canal':channel},f,indent=2)
        body={'snippet':{'title':title,'description':description[:5000],'categoryId':'10'},'status':{'privacyStatus':privacy,'selfDeclaredMadeForKids':False}}
        if synthetic:body['status']['containsSyntheticMedia']=True
        req=svc.videos().insert(part='snippet,status',body=body,media_body=MediaFileUpload(str(p),mimetype='video/mp4',chunksize=2*1024*1024,resumable=True))
        res=None
        while res is None:
            _,res=req.next_chunk(num_retries=3)
        key=res.get('id')
        if not key:raise RuntimeError('YouTube no confirmó el ID. No se reintentará automáticamente.')
        result={'sha256':digest,'video_id':key,'enlace':'https://youtu.be/'+key,'estado':'subido','privacidad':res.get('status',{}).get('privacyStatus','sin confirmar'),'canal':channel}
        tmp=l.with_suffix('.tmp')
        tmp.write_text(json.dumps(result,indent=2),encoding='utf8');os.replace(tmp,l)
        if cover and not short:
            try:svc.thumbnails().set(videoId=key,media_body=MediaFileUpload(str(cover),mimetype='image/jpeg')).execute();result['portada']='aplicada'
            except Exception:result['portada']='pendiente: revisar en Studio'
        else:result['portada']='elegir en Studio' if short else 'sin portada personalizada'
        tmp.write_text(json.dumps(result,indent=2),encoding='utf8');os.replace(tmp,l)
    return result
