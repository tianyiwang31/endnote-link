'use strict';
const {FileSystemAdapter,Plugin,PluginSettingTab,Setting,Notice,FuzzySuggestModal,TFile,normalizePath}=require('obsidian');
const {spawn}=require('child_process');
const fs=require('fs'),fsp=fs.promises,path=require('path');
const core=(()=>{const module={exports:{}};
'use strict';
const START='<!-- endnote-bridge:highlights:start -->';
const END='<!-- endnote-bridge:highlights:end -->';
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function safeName(s){
 let result=Array.from(String(s)).filter(c=>c.charCodeAt(0)>31).join('').replace(/[\\/:*?"<>|#[\]]/g,' ').replace(/\s+/g,' ').trim().replace(/^\.+/,'').trim().replace(/[. ]+$/,'');
 while(Buffer.byteLength(result,'utf8')>180)result=Array.from(result).slice(0,-1).join('');
 return result||'Untitled';
}
function color(a){const palette={gray:'#B2B2B2A6',grey:'#B2B2B2A6',yellow:'#FFF965A6',green:'#A5F742A6',blue:'#2EA8E5A6',purple:'#A28AE5A6',red:'#FF5582A6',orange:'#FFB86CA6',pink:'#FFB8EBA6'};return palette[String(a.colorCategory||'').toLowerCase()]||(/^#[0-9a-f]{6}$/i.test(a.color||'')?a.color+'A6':palette.yellow);}
function readIdentity(text){
 const m=text.match(/^<!-- endnote-bridge:identity (\{[^\n]+\}) -->$/m);
 if(m){try{const d=JSON.parse(m[1]);if(d.id&&Number(d.record)>0)return {id:d.id,record:Number(d.record),revision:d.revision,format:d.format};}catch{/* A malformed legacy identity is ignored. */}}
 if(text.startsWith('---\n')){
  const end=text.indexOf('\n---',4);if(end<0)return null;
  const fm=text.slice(0,end),get=k=>{const m=fm.match(new RegExp('^'+k+':\\s*(.+)$','m'));if(!m)return null;try{return JSON.parse(m[1]);}catch{return m[1].trim();}};
  const id=get('endnote_bridge_id'),record=Number(get('endnote_record'));if(id&&record)return {id,record,revision:get('endnote_revision'),format:1};
 }
 return null;
}
function highlights(r){
 const paragraphs=[];
 for(const a of r.annotations){if(a.annotatedText)paragraphs.push(`<mark style="background: ${color(a)};">${esc(a.annotatedText).replace(/\r?\n/g,' ')}</mark>`);}
 return paragraphs.join('\n\n');
}
function properties(r,text=''){
 let extra='';
 if(text.startsWith('---\n')){const end=text.indexOf('\n---',4);if(end>=0)extra=text.slice(4,end).replace(/^(Authors|Journal|Date|DOI):[^\n]*(?:\n[ \t]+[^\n]*)*/gm,'').trim();}
 const q=s=>JSON.stringify(String(s??''));
 return '---\nAuthors: '+q(r.authors.join('; '))+'\nJournal: '+q(r.journal)+'\nDate:\n  - '+q(r.year)+'\nDOI: '+q(r.doi)+(extra?'\n'+extra:'')+'\n---\n\n';
}
function bodyOf(text){if(!text.startsWith('---\n'))return text;const end=text.indexOf('\n---',4);return end>=0?text.slice(end+4).replace(/^\n+/,''):text;}
function hasProperties(text){if(!text.startsWith('---\n'))return false;const end=text.indexOf('\n---',4);if(end<0)return false;const fm=text.slice(0,end);return ['Authors','Journal','Date','DOI'].every(k=>new RegExp('^'+k+':','m').test(fm));}
function newNote(r){return properties(r)+(highlights(r)?highlights(r)+'\n\n':'')+'## My notes\n\n';}
function isMinimal(text){const body=bodyOf(text);return !body.includes('endnote-bridge:')&&(body.match(/^## (?:My notes|我的笔记)[ \t]*$/gm)||[]).length===1;}
function replaceManaged(text,start,end,value){
 const i=text.indexOf(start),j=text.indexOf(end);
 if(i<0||j<i||text.indexOf(start,i+start.length)!==-1||text.indexOf(end,j+end.length)!==-1)throw new Error('笔记自动区块标记缺失或重复；已保留原文，请先检查笔记。');
 return text.slice(0,i)+value+text.slice(j+end.length);
}
function legacyPersonal(text){
 const end=text.indexOf('\n---',4);let body=text.slice(end+4);
 body=replaceManaged(body,'<!-- endnote-bridge:metadata:start -->','<!-- endnote-bridge:metadata:end -->','');
 body=replaceManaged(body,START,END,'');
 body=body.replace(/^Take home message\s*$/m,'').replace(/^%% begin notes %%\s*$/m,'').replace(/^%% end notes %%\s*$/m,'').replace(/^在这里写固定批注\s*$/m,'');
 // Remove only the exact generated legend, retaining anything the user added after it.
 body=body.replace(/^### Highlight template\s*\n<mark style="background: #B2B2B2A6;">gray: Research gap and key findings<\/mark>[^\n]*\n<mark style="background: #FFF965A6;">yellow: Key points<\/mark>[^\n]*\n<mark style="background: #A5F742A6;">green：Useful points<\/mark>[^\n]*/m,'');
 return body.trim();
}
function updateNote(text,r){
 const id=readIdentity(text);if(id&&id.id!==r.bridgeId)throw new Error('文献标识不匹配；拒绝覆盖其他笔记。');
 if(!r.complete)throw new Error('部分 PDF 缺失或读取失败，已保留原高亮和笔记。');
 if(id&&id.format!==2){const personal=legacyPersonal(text);return newNote(r)+(personal?personal+'\n':'');}
 if(id&&id.format===2){
  const end=text.indexOf(END);if(end<0)throw new Error('原高亮标记缺失，已保留原文。');
  const tail=text.slice(end+END.length);const heading=tail.search(/^## (?:My notes|我的笔记)[ \t]*$/m);
  if(heading<0)throw new Error('个人笔记标题缺失，已保留原文。');
  return properties(r)+(highlights(r)?highlights(r)+'\n\n':'')+tail.slice(heading).replace(/^## 我的笔记[ \t]*$/m,'## My notes');
 }
 if(!isMinimal(text))throw new Error('“我的笔记”标题缺失或重复，已保留原文。');
 const index=text.search(/^## (?:My notes|我的笔记)[ \t]*$/m);
 return properties(r,text)+(highlights(r)?highlights(r)+'\n\n':'')+text.slice(index).replace(/^## 我的笔记[ \t]*$/m,'## My notes');
}
module.exports={newNote,updateNote,safeName,highlights,START,END,readIdentity,legacyPersonal,isMinimal,hasProperties};

return module.exports;})();
const PYTHON_BRIDGE="#!/usr/bin/env python3\n\"\"\"Read-only EndNote metadata + a user-installed pdfannots2json extractor.\nOnly this plugin's cache is written. EndNote databases and PDFs are never edited.\n\"\"\"\nimport shutil\nimport sys,json,sqlite3,hashlib,os,subprocess,tempfile,xml.etree.ElementTree as ET\nfrom pathlib import Path\n\ndef digest(obj):\n    return hashlib.sha256(json.dumps(obj,ensure_ascii=False,sort_keys=True).encode()).hexdigest()\n\ndef load_library(library):\n    library=Path(library).expanduser().resolve()\n    if not library.is_file() or library.suffix.lower()!='.enl':\n        raise ValueError('\u627e\u4e0d\u5230 EndNote .enl \u6587\u732e\u5e93\uff0c\u8bf7\u5728\u63d2\u4ef6\u8bbe\u7f6e\u4e2d\u9009\u62e9\u6b63\u786e\u8def\u5f84\u3002')\n    data=library.with_suffix('.Data');db=data/'sdb'/'sdb.eni'\n    if not db.is_file():raise ValueError('\u627e\u4e0d\u5230\u540c\u540d .Data/sdb/sdb.eni \u6587\u4ef6\u3002\u8bf7\u5c06 .enl \u4e0e .Data \u653e\u5728\u4e00\u8d77\u3002')\n    conn=sqlite3.connect(db.as_uri()+'?mode=ro',uri=True,timeout=3)\n    conn.row_factory=sqlite3.Row\n    key=hashlib.sha256(str(library).encode()).hexdigest()[:16]\n    try:\n        # One read transaction gives metadata, PDF mappings and groups a consistent view.\n        conn.execute('BEGIN')\n        pdfs={}\n        for f in conn.execute('select refs_id,file_path from file_res where file_type=1 order by refs_id,file_pos'):\n            raw=f['file_path']\n            if raw.startswith('file://'):\n                from urllib.parse import urlparse,unquote\n                path=Path(unquote(urlparse(raw).path))\n            else:\n                path=Path(raw)\n                if not path.is_absolute():path=data/'PDF'/path\n            if path.suffix.lower()!='.pdf':continue\n            try:\n                stat=path.stat();exists=path.is_file();fingerprint=[stat.st_mtime_ns,stat.st_size]\n            except OSError:exists=False;fingerprint=None\n            pdfs.setdefault(f['refs_id'],[]).append({'path':str(path),'name':path.name,'exists':exists,'fingerprint':fingerprint,'key':hashlib.sha256(str(path).encode()).hexdigest()[:16]})\n        group_names={}\n        import struct\n        for g in conn.execute('select spec,members from groups'):\n            try:\n                root=ET.fromstring(g['spec']);name=root.findtext('ids/name') or '';blob=g['members']\n                if len(blob)>=8:\n                    for rid in struct.unpack('<'+'I'*((len(blob)-8)//4),blob[8:]):group_names.setdefault(rid,[]).append(name)\n            except (ValueError,ET.ParseError,TypeError,struct.error):continue\n        records=[]\n        for row in conn.execute('select id,title,author,year,secondary_title,electronic_resource_number,abstract from refs where trash_state=0 order by id'):\n            r=dict(row);r['authors']=[s.strip() for s in (r.pop('author') or '').split('\\r') if s.strip()];r['journal']=r.pop('secondary_title');r['doi']=r.pop('electronic_resource_number')\n            r['library']=str(library);r['libraryKey']=key;r['bridgeId']=key+':'+str(r['id']);r['pdfs']=pdfs.get(r['id'],[]);r['groups']=group_names.get(r['id'],[]);records.append(r)\n        conn.rollback()\n    finally:conn.close()\n    return records\n\ndef extract_pdf(pdf,binary,cache,force=False):\n    key=pdf['path'];stamp=pdf['fingerprint'];prior=cache.get(key)\n    if not force and prior and prior.get('fingerprint')==stamp:return prior\n    if not pdf['exists']:raise ValueError('PDF \u672c\u5730\u6587\u4ef6\u4e0d\u5b58\u5728\uff1a'+pdf['name'])\n    before=os.stat(pdf['path'])\n    result=subprocess.run([binary,pdf['path'],'--no-write'],stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True,timeout=120)\n    if result.returncode:raise ValueError('PDF \u6279\u6ce8\u63d0\u53d6\u5931\u8d25\uff1a'+pdf['name']+'\uff1b'+result.stderr[-350:])\n    annotations=json.loads(result.stdout)\n    if not isinstance(annotations,list):raise ValueError('PDF \u6279\u6ce8\u5de5\u5177\u8fd4\u56de\u683c\u5f0f\u5f02\u5e38\u3002')\n    after=os.stat(pdf['path'])\n    if (before.st_mtime_ns,before.st_size)!=(after.st_mtime_ns,after.st_size):raise ValueError('PDF \u6b63\u5728\u4fdd\u5b58\uff0c\u8bf7\u4fdd\u5b58\u5b8c\u6210\u540e\u91cd\u65b0\u540c\u6b65\uff1a'+pdf['name'])\n    allowed={'highlight','text','underline','strikeout','strike','squiggly','freetext','freeText','caret'}\n    parsed=[]\n    for a in annotations:\n        if a.get('type') not in allowed:continue\n        if not (a.get('annotatedText') or a.get('comment')):continue\n        item={k:a[k] for k in ('annotatedText','comment','color','colorCategory','id','page','pageLabel','type','x','y') if k in a}\n        item['attachmentKey']=pdf['key'];item['attachmentName']=pdf['name'];parsed.append(item)\n    value={'fingerprint':stamp,'annotations':parsed};cache[key]=value;return value\n\ndef atomic_cache(path,cache):\n    path=Path(path);path.parent.mkdir(parents=True,exist_ok=True)\n    fd,tmp=tempfile.mkstemp(prefix='bridge-cache-',dir=str(path.parent))\n    try:\n        with os.fdopen(fd,'w') as f:json.dump(cache,f,ensure_ascii=False)\n        os.replace(tmp,path)\n    finally:\n        if os.path.exists(tmp):os.unlink(tmp)\n\ndef run(request):\n    mode=request.get('mode','catalog');records=load_library(request['library'])\n    if mode=='catalog':\n        for r in records:r.pop('abstract',None)\n        return {'records':records,'total':len(records),'localPDFs':sum(p['exists'] for r in records for p in r['pdfs'])}\n    binary=str(Path(request['annotationTool']).expanduser())\n    binary=shutil.which(binary) or binary\n    if not os.path.isfile(binary):raise ValueError('\u627e\u4e0d\u5230 PDF \u6279\u6ce8\u63d0\u53d6\u5de5\u5177\uff0c\u8bf7\u68c0\u67e5\u63d2\u4ef6\u8bbe\u7f6e\u3002')\n    if mode=='check':return {'ok':True}\n    cachefile=request.get('cache');cache={}\n    if cachefile:\n        try:\n            payload=json.loads(Path(cachefile).read_text());cache=payload.get('pdfs',{}) if payload.get('version')==1 else {}\n        except (OSError,ValueError):pass\n    wanted={int(x) for x in request.get('ids',[])};tracked=set(request.get('trackedIds',[]));out=[];errors=[]\n    for r in records:\n        if mode=='extract' and r['id'] not in wanted:continue\n        if mode=='scan' and not any(p['exists'] for p in r['pdfs']) and r['bridgeId'] not in tracked:continue\n        anns=[];issues=[]\n        for p in r['pdfs']:\n            if not p['exists']:\n                issues.append('\u672c\u5730 PDF \u7f3a\u5931\uff1a'+p['name']);continue\n            try:anns.extend(extract_pdf(p,binary,cache,request.get('force',False))['annotations'])\n            except Exception as e:issues.append(str(e))\n        r['annotations']=sorted(anns,key=lambda a:(a['attachmentKey'],a.get('page',0),-float(a.get('y',0)),float(a.get('x',0))))\n        r['warnings']=issues;r['complete']=not issues\n        r['revision']=digest({k:r[k] for k in ('title','authors','journal','year','doi','groups','annotations','warnings')})\n        if issues:errors.append({'id':r['id'],'messages':issues})\n        if mode=='extract' or anns or r['bridgeId'] in tracked:out.append(r)\n    if cachefile:atomic_cache(cachefile,{'version':1,'pdfs':cache})\n    return {'records':out,'errors':errors,'total':len(records),'localPDFs':sum(p['exists'] for r in records for p in r['pdfs'])}\n\nif __name__=='__main__':\n    try:print(json.dumps(run(json.load(sys.stdin)),ensure_ascii=False))\n    except Exception as exc:\n        print(json.dumps({'error':str(exc)},ensure_ascii=False));sys.exit(1)\n";
const DEFAULTS={libraryPath:'',pythonPath:process.platform==='win32'?'python':'python3',annotationToolPath:'pdfannots2json',notesFolder:'EndNote',autoStartup:false,autoFocus:false,autoCreate:true,copyPDF:false};
class ReferencePicker extends FuzzySuggestModal{
 constructor(app,records,choose){super(app);this.records=records;this.choose=choose;this.setPlaceholder('搜索 EndNote 文献标题、作者、年份或记录号…');}
 getItems(){return this.records;}
 getItemText(r){return `${r.title} — ${r.authors[0]||''} ${r.year} · #${r.id}${r.pdfs.some(p=>p.exists)?' · PDF':' · 本地 PDF 缺失'}`;}
 onChooseItem(item){this.choose(item);}
}
module.exports=class EndNoteHighlights extends Plugin{
 async onload(){
  if(!(this.app.vault.adapter instanceof FileSystemAdapter))throw new Error('Endnote link requires a local desktop vault.');
  const saved=await this.loadData()||{};this.settings=Object.assign({},DEFAULTS,saved.settings||{});this.notePaths=saved.notePaths||{};this.noteRevisions=saved.noteRevisions||{};this.busy=false;this.lastScan=0;
  const vaultRoot=this.app.vault.adapter.getBasePath();this.pluginDir=path.join(vaultRoot,this.manifest.dir||(this.app.vault.configDir+'/plugins/'+this.manifest.id));

  this.addCommand({id:'import-reference',name:'选择 EndNote 文献并生成/更新笔记',callback:()=>this.chooseReference()});
  this.addCommand({id:'update-current-note',name:'更新当前文献的 Highlights',callback:()=>this.updateCurrent()});
  this.addCommand({id:'sync-highlights',name:'同步全部已标注 PDF 和已有笔记',callback:()=>this.syncAll(false)});
  this.addCommand({id:'diagnostics',name:'检查连接与本地 PDF',callback:()=>this.diagnostics()});
  this.addRibbonIcon('highlighter','EndNote：导入文献高亮',()=>this.chooseReference());
  this.status=this.addStatusBarItem();this.status.setText('EndNote · 就绪');
  this.addSettingTab(new BridgeSettings(this.app,this));
  this.registerEvent(this.app.vault.on('rename',(file,old)=>{
   for(const [id,p] of Object.entries(this.notePaths))if(p===old)this.notePaths[id]=file.path;
   void this.saveState();
  }));
  this.app.workspace.onLayoutReady(async()=>{
   await this.rebuildIndex();
   await this.migrateNoteNames();
   if(this.settings.autoStartup)this.startTimer=window.setTimeout(()=>this.syncAll(true),2500);
   this.registerDomEvent(window,'focus',()=>{
    if(this.settings.autoFocus&&Date.now()-this.lastScan>20000){window.clearTimeout(this.focusTimer);this.focusTimer=window.setTimeout(()=>this.syncAll(true),1500);}
   });
  });
 }
 onunload(){window.clearTimeout(this.startTimer);window.clearTimeout(this.focusTimer);if(this.activeChild)this.activeChild.kill();}
 async saveState(){await this.saveData({settings:this.settings,notePaths:this.notePaths,noteRevisions:this.noteRevisions});}
 async rebuildIndex(){
 const files=this.app.vault.getMarkdownFiles();
 for(const file of files){const id=core.readIdentity(await this.app.vault.cachedRead(file));if(id)this.notePaths[id.id]=file.path;}
 for(const [id,oldPath] of Object.entries(this.notePaths)){
  if(this.app.vault.getAbstractFileByPath(oldPath))continue;
  const matches=files.filter(f=>f.name===oldPath.split('/').pop());if(matches.length===1)this.notePaths[id]=matches[0].path;
 }
 }
 async migrateNoteNames(){
  for(const [id,oldPath] of Object.entries(this.notePaths)){
   const file=this.app.vault.getAbstractFileByPath(oldPath);if(!(file instanceof TFile))continue;
   const clean=file.basename.replace(/\s+\[EN-(?:[a-z0-9]+-)?\d+\]$/i,'');if(clean===file.basename)continue;
   const folder=file.parent?.path||'';let destination=normalizePath(`${folder}/${clean}.md`),n=2;
   while(this.app.vault.getAbstractFileByPath(destination))destination=normalizePath(`${folder}/${clean} (${n++}).md`);
   await this.app.fileManager.renameFile(file,destination);this.notePaths[id]=destination;
  }
  await this.saveState();
 }
 async backend(mode,extra={}){
  if(!this.settings.libraryPath)throw new Error('请先在 Endnote link 设置中选择 EndNote 文献库。');
  const request={mode,library:this.settings.libraryPath,annotationTool:this.settings.annotationToolPath,cache:path.join(this.pluginDir,'pdf-cache.json'),...extra};
  return await new Promise((resolve,reject)=>{
   const child=spawn(this.settings.pythonPath,['-c',PYTHON_BRIDGE],{stdio:['pipe','pipe','pipe'],windowsHide:true});this.activeChild=child;let output='',error='',settled=false;
   const finish=(err,data)=>{if(settled)return;settled=true;window.clearTimeout(timer);if(this.activeChild===child)this.activeChild=null;err?reject(err):resolve(data);};
   const timer=window.setTimeout(()=>{child.kill();finish(new Error('同步超时，请先保存 EndNote PDF，再重新同步。'));},300000);
   child.stdout.on('data',x=>{output+=x;if(output.length>64*1024*1024){child.kill();finish(new Error('文献库返回数据过大。'));}});
   child.stderr.on('data',x=>{error=(error+x).slice(-4000);});child.on('error',e=>finish(new Error('无法启动本地读取工具：'+e.message)));
   child.on('close',code=>{try{const data=JSON.parse(output);if(code!==0||data.error)finish(new Error(data.error||error||'本地读取失败'));else finish(null,data);}catch{finish(new Error(error||'本地读取工具没有返回有效数据。'));}});
   child.stdin.on('error',()=>{});child.stdin.end(JSON.stringify(request));
  });
 }
 async task(fn,quiet=false){
  if(this.busy){if(!quiet)new Notice('EndNote 同步正在进行，请稍候。');return;}
  this.busy=true;this.status.setText('EndNote · 同步中');
  try{return await fn();}catch(e){console.error('[Endnote link]',e);this.status.setText('EndNote · 需检查');if(!quiet)new Notice(e.message,10000);}
  finally{this.busy=false;if(this.status.textContent==='EndNote · 同步中')this.status.setText('EndNote · 就绪');}
 }
 async chooseReference(){await this.task(async()=>{
  const data=await this.backend('catalog');
  new ReferencePicker(this.app,data.records,r=>this.task(async()=>{
   const extracted=await this.backend('extract',{ids:[r.id],force:true});const result=await this.importRecord(extracted.records[0]);
   await this.saveState();if(result.file)await this.app.workspace.getLeaf(false).openFile(result.file);
   new Notice(result.changed?'EndNote 文献笔记已生成/更新。':'笔记已是最新。');
  })).open();
 });}
 async updateCurrent(){
  const file=this.app.workspace.getActiveFile();let fm=file&&core.readIdentity(await this.app.vault.read(file));
  if(!fm&&file){const match=Object.entries(this.notePaths).find(([id,p])=>p===file.path);if(match)fm={id:match[0],record:Number(match[0].split(':').pop())};}
  if(!fm?.record||!fm?.id){new Notice('请先打开由 Endnote link 生成的笔记。');return;}
  await this.task(async()=>{
   const data=await this.backend('extract',{ids:[Number(fm.record)],force:true});const r=data.records.find(r=>r.bridgeId===String(fm.id));
   if(r&&!r.complete)throw new Error('PDF extraction incomplete; existing notes are preserved.');
  if(!r)throw new Error('当前笔记属于其他 EndNote 文献库，请切换插件的文献库设置。');
   this.notePaths[r.bridgeId]=file.path;const result=await this.importRecord(r);await this.saveState();new Notice(result.changed?'Highlights 已更新，手写笔记已保留。':'Highlights 已是最新。');
  });
 }
 async syncAll(quiet=false){await this.task(async()=>{
  this.lastScan=Date.now();await this.rebuildIndex();
  const data=await this.backend('scan',{trackedIds:Object.keys(this.notePaths)});let created=0,updated=0,failed=0;
  for(const r of data.records){
   if(!this.settings.autoCreate&&!this.notePaths[r.bridgeId])continue;
   // Automatic sync never creates a partial note or overwrites a note after a PDF error.
   if(!r.complete){failed++;continue;}
   try{const result=await this.importRecord(r);if(result.created)created++;else if(result.changed)updated++;}catch(e){failed++;console.warn('[Endnote link]',r.id,e.message);}
  }
  await this.saveState();this.status.setText(`EndNote · ${data.localPDFs} PDF${failed?' · '+failed+' 需检查':''}`);
  if(created||updated||!quiet)new Notice(`EndNote：新增 ${created} 篇，更新 ${updated} 篇${failed?'；'+failed+' 篇读取失败，原笔记已保留':''}。`,7000);
 });}
 async ensureFolder(folder){if(!folder||/^(?:[\\/]|[A-Za-z]:)/.test(folder)||folder.split(/[\\/]/).includes('..'))throw new Error('Choose a folder inside this vault.');folder=normalizePath(folder);if(folder&&!this.app.vault.getAbstractFileByPath(folder))await this.app.vault.createFolder(folder);}
 async preparePDFs(r){
  if(!this.settings.copyPDF)return;
  const folder=normalizePath(`${this.settings.notesFolder}/_PDF/${r.libraryKey}/${r.id}`);let made=false;
  for(const p of r.pdfs){if(!p.exists)continue;if(!made){await this.ensureFolder(folder);made=true;}
   const dest=normalizePath(`${folder}/${p.key}-${core.safeName(p.name.replace(/\.pdf$/i,''))}.pdf`);p.vaultPath=dest;
   const existing=this.app.vault.getAbstractFileByPath(dest);const sourceStat=await fsp.stat(p.path);
   if(existing instanceof TFile&&existing.stat.size===sourceStat.size&&existing.stat.mtime>=sourceStat.mtimeMs)continue;
   const raw=await fsp.readFile(p.path);const after=await fsp.stat(p.path);
   if(sourceStat.size!==after.size||sourceStat.mtimeMs!==after.mtimeMs)throw new Error('PDF 正在保存，请稍后更新。');
   const bytes=raw.buffer.slice(raw.byteOffset,raw.byteOffset+raw.byteLength);
   if(existing instanceof TFile)await this.app.vault.modifyBinary(existing,bytes);else if(existing)throw new Error('PDF 镜像路径已被其他文件占用。');else await this.app.vault.createBinary(dest,bytes);
  }
 }
 async importRecord(r){
  if(r&&!r.complete)throw new Error('PDF extraction incomplete; existing notes are preserved.');
  if(!r)throw new Error('未找到 EndNote 文献记录。');
  let existing=this.notePaths[r.bridgeId]&&this.app.vault.getAbstractFileByPath(this.notePaths[r.bridgeId]);
  if(existing&&!(existing instanceof TFile))throw new Error('笔记路径与目录冲突。');
  if(existing&&!r.complete)throw new Error('PDF 缺失或提取失败，原笔记已保留：'+r.warnings.join('；'));
  await this.preparePDFs(r);
  if(existing){
   const current=await this.app.vault.read(existing);
   if(core.isMinimal(current)&&core.hasProperties(current)&&this.noteRevisions[r.bridgeId]===r.revision)return {changed:false,file:existing};
   const before=core.updateNote(current,r); // Validate markers before creating a backup or touching the note.
   if(before===current)return {changed:false,file:existing};
   const backupDir=path.join(this.pluginDir,'backups',r.libraryKey);await fsp.mkdir(backupDir,{recursive:true});
   await fsp.writeFile(path.join(backupDir,`${r.id}-${Date.now()}.md`),current,{flag:'wx'});
   await this.app.vault.process(existing,text=>core.updateNote(text,r));
   this.noteRevisions[r.bridgeId]=r.revision;
   return {changed:true,file:existing};
  }
  await this.ensureFolder(this.settings.notesFolder);
  const base=normalizePath(`${this.settings.notesFolder}/${core.safeName(r.title)}`);let name=base+'.md',n=2;
  while(this.app.vault.getAbstractFileByPath(name))name=`${base} (${n++}).md`;
  const file=await this.app.vault.create(name,core.newNote(r));this.notePaths[r.bridgeId]=name;this.noteRevisions[r.bridgeId]=r.revision;
  return {changed:true,created:true,file};
 }
 async diagnostics(){await this.task(async()=>{
  const data=await this.backend('catalog');await this.backend('check');const tool=true;
  new Notice(`EndNote 连接成功：${data.total} 条文献，${data.localPDFs} 个本地 PDF。批注工具${tool?'正常':'缺失'}。笔记目录：${this.settings.notesFolder}。`,12000);
  this.status.setText(`EndNote · ${data.localPDFs} PDF`);
 });}
};
class BridgeSettings extends PluginSettingTab{
 constructor(app,plugin){super(app,plugin);this.plugin=plugin;}
 display(){
  const p=this.plugin;this.containerEl.empty();
  this.containerEl.createEl('p',{text:'正文只显示高亮段落，末尾“My notes”供你在 Obsidian 手动输入；同步不会改动个人笔记。'});
  const field=(name,key,desc)=>new Setting(this.containerEl).setName(name).setDesc(desc).addText(t=>t.setValue(p.settings[key]).onChange(async value=>{p.settings[key]=value.trim();await p.saveState();}));
  field('EndNote 文献库','libraryPath','选择日常使用的 .enl 文献库完整路径。');
  new Setting(this.containerEl).setName('选择文献库文件').addButton(b=>b.setButtonText('选择 .enl').onClick(async()=>{
   const input=activeDocument.createElement('input');input.type='file';input.accept='.enl';input.onchange=async()=>{const f=input.files?.[0];if(!f)return;let selected=f.path;try{if(!selected)selected=require('electron').webUtils.getPathForFile(f);}catch{/* Older Electron versions expose file.path instead. */}if(selected){p.settings.libraryPath=selected;await p.saveState();this.update();}};input.click();
  }));
  field('笔记文件夹','notesFolder','相对于当前 Obsidian 仓库；默认 EndNote。');
  const toggle=(name,key,desc)=>new Setting(this.containerEl).setName(name).setDesc(desc).addToggle(t=>t.setValue(p.settings[key]).onChange(async value=>{p.settings[key]=value;await p.saveState();}));
  toggle('打开 Obsidian 时同步','autoStartup','读取已保存的 PDF 批注。');
  toggle('返回 Obsidian 时同步','autoFocus','从 EndNote 切回 Obsidian 后自动检查更新。');
  toggle('为新标注文献自动建笔记','autoCreate','只为有文字高亮或评论的 PDF 自动建笔记，不批量生成空笔记。');
  toggle('保留 PDF 阅读副本','copyPDF','可选：在 _PDF 文件夹保留阅读副本；默认关闭，不影响高亮同步。');
  new Setting(this.containerEl).setName('本地工具').setHeading();
  field('Python 路径','pythonPath','使用系统 Python 3，仅需标准库，不访问网络。');
  field('PDF 批注工具路径','annotationToolPath','手动安装 pdfannots2json，然后填写可执行文件完整路径；也支持 PATH 中的命令。不会自动下载或安装。');
  new Setting(this.containerEl).setName('检查连接').addButton(b=>b.setButtonText('检查').onClick(()=>p.diagnostics()));
  this.containerEl.createEl('p',{text:'请在 EndNote 保存 PDF 后再同步。手绘、图片批注和扫描件 OCR 不转换为文字，可在 PDF 阅读副本中查看。尚未下载或本地缺失的 PDF 无法提取。'});
 }
}
