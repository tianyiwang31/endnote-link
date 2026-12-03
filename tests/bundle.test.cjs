'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const vm=require('node:vm');
const {execFileSync}=require('node:child_process');
test('community main.js starts embedded Python without bridge.py',async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'endnote-link-test-'));
 try{
  const library=path.join(root,'Synthetic.enl');
  execFileSync('python3',['-c',`import sqlite3,sys\nfrom pathlib import Path\np=Path(sys.argv[1]);p.touch();db=p.with_suffix('.Data')/'sdb'/'sdb.eni';db.parent.mkdir(parents=True);c=sqlite3.connect(db);c.executescript("create table refs(id integer,title text,author text,year text,secondary_title text,electronic_resource_number text,abstract text,trash_state integer);insert into refs values(1,'Synthetic','Example','2026','Test','10.example/test','',0);create table file_res(refs_id integer,file_path text,file_type integer,file_pos integer);create table groups(spec text,members blob);");c.commit();c.close()`,library]);
  class Stub{}
  const exported={exports:{}};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../main.js'),'utf8'),{module:exported,require:id=>id==='obsidian'?{Plugin:Stub,PluginSettingTab:Stub,FuzzySuggestModal:Stub}:require(id),Buffer,process,window:{setTimeout,clearTimeout},console});
  const plugin=new exported.exports();plugin.settings={libraryPath:library,pythonPath:'python3',annotationToolPath:'pdfannots2json'};plugin.pluginDir=root;
  const result=await plugin.backend('catalog');assert.equal(result.total,1);assert.equal(result.records[0].title,'Synthetic');assert.equal(fs.existsSync(path.join(root,'bridge.py')),false);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
