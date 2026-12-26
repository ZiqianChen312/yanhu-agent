// 只读本地快照，不调用模型。逐条并排，防止只挑好看的例子。
import {readFile} from 'node:fs/promises';
import {cases} from './cases.js';
import {style} from './score.js';

const mode=process.argv.includes('--live')?'model':'rules';
const load=async name=>JSON.parse(await readFile(new URL(`${name}-${mode}.local`,import.meta.url),'utf8'));
const [before,after]=await Promise.all([load('before'),load('after')]);
const frozen=(await readFile(new URL('suite.sha256',import.meta.url),'utf8')).trim();
if(before.suite!==frozen || after.suite!==frozen || before.mode!==after.mode) throw Error('请使用同一套试题及相同模式');
const get=(data,id,to)=>data.results.find(r=>r.id===id)?.plan?.drafts.find(d=>d.to===to)?.text??'';
const lines=cases.flatMap(c=>['owner','partner'].filter(to=>c[to]).map(to=>({
  label:`${c.id} ${c.name} · ${to==='owner'?'邱主任':'贺工'}`,
  before:get(before,c.id,to),after:get(after,c.id,to),
})));
console.log(`# 微信逐条对读 · ${after.mode}\n`);
console.log(`两版代码指纹：${before.code.slice(0,12)} → ${after.code.slice(0,12)}。字数含标点和换行，不含缺稿；风格检查包含缺稿。\n`);
console.log('| 指标 | 原版 | 新版 |\n|---|---:|---:|');
const average=key=>{
  const present=lines.map(l=>l[key]).filter(Boolean);
  return present.length?(present.reduce((n,s)=>n+[...s].length,0)/present.length).toFixed(1):'—';
};
console.log(`| 平均字数 | ${average('before')} | ${average('after')} |`);
for(const label of Object.keys(style())){
  const count=key=>lines.filter(l=>style(l[key])[label]).length;
  console.log(`| ${label} | ${count('before')}/${lines.length} | ${count('after')}/${lines.length} |`);
}
for(const line of lines){
  console.log(`\n## ${line.label}`);
  for(const key of ['before','after']) console.log(`\n${key==='before'?'原版':'新版'}：\n\n> ${(line[key]||'（缺稿）').replaceAll('\n','\n> ')}`);
}
