"""Compare only comparable rows from an optional Studio CSV export."""
import csv,statistics,re,unicodedata
def norm(s):
    s=unicodedata.normalize('NFKD',s).encode('ascii','ignore').decode().casefold()
    return re.sub(r'[^a-z0-9]','',s)
def value(s):
    s=(s or '').strip().replace('%','').replace('\u202f','').replace(' ','')
    if ':' in s:
        p=s.split(':')
        if all(x.isdigit() for x in p):return sum(int(x)*60**j for j,x in enumerate(reversed(p)))
    if ',' in s and '.' in s:
        s=s.replace('.','').replace(',','.') if s.rindex(',')>s.rindex('.') else s.replace(',','')
    elif ',' in s:s=s.replace(',','.')
    try:
        v=float(s)
        return v if 0<=v<float('inf') else None
    except ValueError:return None
FIELDS={
 'title':['titulo','titulodelvideo','videotitle','title'],'views':['vistas','views','visualizaciones'],
 'duration':['duracion','duration'],'engagement':['porcentajequesequedaronparamirar','stayedtowatch','viewedvswipedaway','se quedaron para mirar'],
 'retention':['porcentajepromediovisto','porcentajepromedioreproducido','averagepercentageviewed'],
 'ctr':['impressionsclickthroughrate','tasadeclicsdelasimpresiones','porcentajedeclicsdelasimpresiones'],
 'impressions':['impressions','impresiones'],'kind':['formato','tipo','contenttype','format']
}
def read_csv(path):
    with open(path,encoding='utf-8-sig',newline='') as f:
        sample=f.read(5000);f.seek(0)
        try: dialect=csv.Sniffer().sniff(sample,delimiters=',;\t')
        except csv.Error:dialect=csv.excel
        r=csv.DictReader(f,dialect=dialect)
        cols={norm(x):x for x in r.fieldnames or []}
        fk={k:next((cols[norm(x)] for x in opts if norm(x) in cols),None) for k,opts in FIELDS.items()}
        if not fk['title'] or not fk['views']:raise ValueError('El CSV necesita Título del video (o Título) y Vistas.')
        if not fk['kind']:raise ValueError('Agrega una columna Formato (Short o Video) antes de comparar.')
        groups={}
        for i,row in enumerate(r):
            if i>=10000:break
            if None in row:continue
            title=(row.get(fk['title']) or '').strip()
            vv=value(row.get(fk['views']))
            if not title or norm(title) in ('total','totales') or vv is None:continue
            kind=norm(row.get(fk['kind']) or '')
            if kind in ('short','shorts','videocorto','videoscortos'):kind='Short'
            elif kind in ('video','videos','long','longform','videolargo','videonormal'):kind='Video'
            else:continue
            sec=value(row.get(fk['duration']))
            bucket='sin duración' if sec is None else '0–30 s' if sec<=30 else '31–59 s' if sec<60 else '1–2:59' if sec<180 else '3 min+'
            nums={k:value(row.get(fk[k])) for k in ('impressions','ctr','engagement','retention')}
            groups.setdefault((kind,bucket),[]).append((title,vv,nums))
    if not groups:raise ValueError('No hay filas de Shorts o Videos con vistas válidas.')
    out=[]
    for (kind,bucket),rows in groups.items():
        med=statistics.median(x[1] for x in rows)
        metrics=['ctr','retention'] if kind=='Video' else ['engagement','retention']
        comparisons={k:statistics.median(v) for k in metrics if (v:=[x[2][k] for x in rows if x[2][k] is not None]) and len(v)>=3}
        for title,views,n in rows:
            ratio=round(views/med,2) if med else None
            label='muestra insuficiente' if len(rows)<3 or med==0 else 'destaca en vistas' if ratio>=1.5 else 'por debajo en vistas' if ratio<=.67 else 'en rango'
            tips=[]
            if kind=='Video' and 'ctr' in comparisons and n['impressions'] and n['impressions']>=100 and n['ctr'] is not None and n['ctr']<comparisons['ctr']:tips.append('Revisar portada/título: CTR inferior al grupo.')
            if any(k in comparisons and n[k] is not None and n[k]<comparisons[k] for k in ('retention','engagement')):tips.append('Revisar el arranque: retención inferior al grupo.')
            out.append({'titulo':title,'formato':kind,'duracion':bucket,'vistas':views,'relacion_con_mediana':ratio,'lectura':label,'sugerencia':' '.join(tips)})
    return out
