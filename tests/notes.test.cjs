'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const core=require('../src/notes.cjs');
const r={bridgeId:'synthetic:1',id:1,revision:'one',complete:true,title:'Synthetic title',authors:['A. Example'],journal:'Test journal',year:'2026',doi:'10.example/test',annotations:[{annotatedText:'A < B & C',colorCategory:'green'}]};
test('minimal properties and escaped highlights without internal numbers',()=>{
 const text=core.newNote(r);
 assert.match(text,/Authors: "A. Example"/);assert.match(text,/A &lt; B &amp; C/);assert.doesNotMatch(text,/EN-1|synthetic:1|endnote-bridge:/);
});
test('updates preserve personal tail byte for byte and custom properties',()=>{
 const tail='## 我的笔记\n\nMy own notes\n- [ ] work\n';
 const old=core.newNote(r).replace('DOI:', 'Custom: "retain"\nDOI:').split('## 我的笔记')[0]+tail;
 const changed=core.updateNote(old,{...r,annotations:[{annotatedText:'New excerpt'}]});
 assert.equal(changed.slice(changed.indexOf('## 我的笔记')),tail);assert.match(changed,/Custom: "retain"/);assert.doesNotMatch(changed,/A &lt;/);
});
test('ambiguous heading or failed PDF never replaces notes',()=>{
 assert.throws(()=>core.updateNote(core.newNote(r),{...r,complete:false}));
 assert.throws(()=>core.updateNote(core.newNote(r)+'## 我的笔记\n',r));
 assert.throws(()=>core.updateNote('Handwritten unrelated note',r));
});
test('safe filenames stay within UTF-8 limit',()=>{
 assert.equal(core.safeName('../a:b?'), 'a b');assert.ok(Buffer.byteLength(core.safeName('测试'.repeat(200)))<=180);
});
