'use strict';
const {FileSystemAdapter,Plugin,PluginSettingTab,Setting,Notice,FuzzySuggestModal,TFile,normalizePath}=require('obsidian');
const {spawn}=require('child_process');
const fs=require('fs'),fsp=fs.promises,path=require('path');
const core=require('./notes.cjs');
const PYTHON_BRIDGE=__PYTHON_BRIDGE__;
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
