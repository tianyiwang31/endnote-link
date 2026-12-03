#!/usr/bin/env python3
"""Read-only EndNote metadata + a user-installed pdfannots2json extractor.
Only this plugin's cache is written. EndNote databases and PDFs are never edited.
"""
import shutil
import sys,json,sqlite3,hashlib,os,subprocess,tempfile,xml.etree.ElementTree as ET
from pathlib import Path

def digest(obj):
    return hashlib.sha256(json.dumps(obj,ensure_ascii=False,sort_keys=True).encode()).hexdigest()

def load_library(library):
    library=Path(library).expanduser().resolve()
    if not library.is_file() or library.suffix.lower()!='.enl':
        raise ValueError('找不到 EndNote .enl 文献库，请在插件设置中选择正确路径。')
    data=library.with_suffix('.Data');db=data/'sdb'/'sdb.eni'
    if not db.is_file():raise ValueError('找不到同名 .Data/sdb/sdb.eni 文件。请将 .enl 与 .Data 放在一起。')
    conn=sqlite3.connect(db.as_uri()+'?mode=ro',uri=True,timeout=3)
    conn.row_factory=sqlite3.Row
    key=hashlib.sha256(str(library).encode()).hexdigest()[:16]
    try:
        # One read transaction gives metadata, PDF mappings and groups a consistent view.
        conn.execute('BEGIN')
        pdfs={}
        for f in conn.execute('select refs_id,file_path from file_res where file_type=1 order by refs_id,file_pos'):
            raw=f['file_path']
            if raw.startswith('file://'):
                from urllib.parse import urlparse,unquote
                path=Path(unquote(urlparse(raw).path))
            else:
                path=Path(raw)
                if not path.is_absolute():path=data/'PDF'/path
            if path.suffix.lower()!='.pdf':continue
            try:
                stat=path.stat();exists=path.is_file();fingerprint=[stat.st_mtime_ns,stat.st_size]
            except OSError:exists=False;fingerprint=None
            pdfs.setdefault(f['refs_id'],[]).append({'path':str(path),'name':path.name,'exists':exists,'fingerprint':fingerprint,'key':hashlib.sha256(str(path).encode()).hexdigest()[:16]})
        group_names={}
        import struct
        for g in conn.execute('select spec,members from groups'):
            try:
                root=ET.fromstring(g['spec']);name=root.findtext('ids/name') or '';blob=g['members']
                if len(blob)>=8:
                    for rid in struct.unpack('<'+'I'*((len(blob)-8)//4),blob[8:]):group_names.setdefault(rid,[]).append(name)
            except (ValueError,ET.ParseError,TypeError,struct.error):continue
        records=[]
        for row in conn.execute('select id,title,author,year,secondary_title,electronic_resource_number,abstract from refs where trash_state=0 order by id'):
            r=dict(row);r['authors']=[s.strip() for s in (r.pop('author') or '').split('\r') if s.strip()];r['journal']=r.pop('secondary_title');r['doi']=r.pop('electronic_resource_number')
            r['library']=str(library);r['libraryKey']=key;r['bridgeId']=key+':'+str(r['id']);r['pdfs']=pdfs.get(r['id'],[]);r['groups']=group_names.get(r['id'],[]);records.append(r)
        conn.rollback()
    finally:conn.close()
    return records

def extract_pdf(pdf,binary,cache,force=False):
    key=pdf['path'];stamp=pdf['fingerprint'];prior=cache.get(key)
    if not force and prior and prior.get('fingerprint')==stamp:return prior
    if not pdf['exists']:raise ValueError('PDF 本地文件不存在：'+pdf['name'])
    before=os.stat(pdf['path'])
    result=subprocess.run([binary,pdf['path'],'--no-write'],stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True,timeout=120)
    if result.returncode:raise ValueError('PDF 批注提取失败：'+pdf['name']+'；'+result.stderr[-350:])
    annotations=json.loads(result.stdout)
    if not isinstance(annotations,list):raise ValueError('PDF 批注工具返回格式异常。')
    after=os.stat(pdf['path'])
    if (before.st_mtime_ns,before.st_size)!=(after.st_mtime_ns,after.st_size):raise ValueError('PDF 正在保存，请保存完成后重新同步：'+pdf['name'])
    allowed={'highlight','text','underline','strikeout','strike','squiggly','freetext','freeText','caret'}
    parsed=[]
    for a in annotations:
        if a.get('type') not in allowed:continue
        if not (a.get('annotatedText') or a.get('comment')):continue
        item={k:a[k] for k in ('annotatedText','comment','color','colorCategory','id','page','pageLabel','type','x','y') if k in a}
        item['attachmentKey']=pdf['key'];item['attachmentName']=pdf['name'];parsed.append(item)
    value={'fingerprint':stamp,'annotations':parsed};cache[key]=value;return value

def atomic_cache(path,cache):
    path=Path(path);path.parent.mkdir(parents=True,exist_ok=True)
    fd,tmp=tempfile.mkstemp(prefix='bridge-cache-',dir=str(path.parent))
    try:
        with os.fdopen(fd,'w') as f:json.dump(cache,f,ensure_ascii=False)
        os.replace(tmp,path)
    finally:
        if os.path.exists(tmp):os.unlink(tmp)

def run(request):
    mode=request.get('mode','catalog');records=load_library(request['library'])
    if mode=='catalog':
        for r in records:r.pop('abstract',None)
        return {'records':records,'total':len(records),'localPDFs':sum(p['exists'] for r in records for p in r['pdfs'])}
    binary=str(Path(request['annotationTool']).expanduser())
    binary=shutil.which(binary) or binary
    if not os.path.isfile(binary):raise ValueError('找不到 PDF 批注提取工具，请检查插件设置。')
    if mode=='check':return {'ok':True}
    cachefile=request.get('cache');cache={}
    if cachefile:
        try:
            payload=json.loads(Path(cachefile).read_text());cache=payload.get('pdfs',{}) if payload.get('version')==1 else {}
        except (OSError,ValueError):pass
    wanted={int(x) for x in request.get('ids',[])};tracked=set(request.get('trackedIds',[]));out=[];errors=[]
    for r in records:
        if mode=='extract' and r['id'] not in wanted:continue
        if mode=='scan' and not any(p['exists'] for p in r['pdfs']) and r['bridgeId'] not in tracked:continue
        anns=[];issues=[]
        for p in r['pdfs']:
            if not p['exists']:
                issues.append('本地 PDF 缺失：'+p['name']);continue
            try:anns.extend(extract_pdf(p,binary,cache,request.get('force',False))['annotations'])
            except Exception as e:issues.append(str(e))
        r['annotations']=sorted(anns,key=lambda a:(a['attachmentKey'],a.get('page',0),-float(a.get('y',0)),float(a.get('x',0))))
        r['warnings']=issues;r['complete']=not issues
        r['revision']=digest({k:r[k] for k in ('title','authors','journal','year','doi','groups','annotations','warnings')})
        if issues:errors.append({'id':r['id'],'messages':issues})
        if mode=='extract' or anns or r['bridgeId'] in tracked:out.append(r)
    if cachefile:atomic_cache(cachefile,{'version':1,'pdfs':cache})
    return {'records':out,'errors':errors,'total':len(records),'localPDFs':sum(p['exists'] for r in records for p in r['pdfs'])}

if __name__=='__main__':
    try:print(json.dumps(run(json.load(sys.stdin)),ensure_ascii=False))
    except Exception as exc:
        print(json.dumps({'error':str(exc)},ensure_ascii=False));sys.exit(1)
