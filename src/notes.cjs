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
