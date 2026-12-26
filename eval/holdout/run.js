import {existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {mkdtemp, mkdir, readFile, writeFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {cases} from './cases.js';
import {score} from './score.js';

const root=new URL('../../',import.meta.url);
const here=new URL('./',import.meta.url);
const files=['public/materials.js','public/state.js','public/workflow.js','lib/agent.js'];
const baseline='4969431c86cae4ee651c9fe91649f6810c67d001';
const flags=new Set(process.argv.slice(2));
const live=flags.has('--live'), before=flags.has('--before'), replay=flags.has('--replay');
const file=new URL(`${before?'before':'after'}-${live?'model':'rules'}.local`,here);
if(flags.has('--save') && existsSync(file)) throw Error('已经存在同名快照，使用 --replay 回放，或移走原文件再保存');
const digest=async (base,paths)=>{
  const hash=createHash('sha256');
  for(const path of paths) hash.update((await readFile(new URL(path,base),'utf8')).replace(/\r\n/g,'\n'));
  return hash.digest('hex');
};
const frozen=await digest(here,['cases.js','score.js']);
if(frozen!==(await readFile(new URL('suite.sha256',here),'utf8')).trim()) throw Error('测试集或评分规则已变化，请另建版本');

async function run(base) {
  if(live && !process.env.DEEPSEEK_API_KEY) throw Error('未配置模型密钥');
  const {runAgent}=await import(new URL('lib/agent.js',base));
  const {localPlan,prepare}=await import(new URL('public/workflow.js',base));
  const data={suite:frozen,version:before?baseline:'working-tree',code:await digest(base,files),mode:live?(process.env.DEEPSEEK_MODEL||'deepseek-flash'):'rules',results:[]};
  for(const c of cases){
    try {
      const plan=live?await runAgent(c.input):localPlan(prepare(c.input));
      data.results.push({id:c.id,plan});
    } catch { data.results.push({id:c.id,error:'分析失败'}); }
    if(live) console.error(c.id,'完成');
  }
  if(flags.has('--save')) await writeFile(file,JSON.stringify(data,null,2),{flag:'wx'});
  return data;
}
async function load(){
  if(replay) return JSON.parse(await readFile(file,'utf8'));
  if(!before) return run(root);
  // 旧代码只在新建的临时目录加载，不切换用户工作树。
  const dir=await mkdtemp(join(tmpdir(),'yanhu-baseline-'));
  try {
    for(const name of ['lib','public']) await mkdir(join(dir,name));
    for(const path of ['package.json',...files]) {
      await writeFile(join(dir,path),execFileSync('git',['show',`${baseline}:${path}`],{cwd:root}));
    }
    return await run(pathToFileURL(dir+'/'));
  } finally { await rm(dir,{recursive:true,force:true}); }
}
const data=await load();
if(data.suite!==frozen) throw Error('回放记录与试题不匹配');
const totals={business:[],style:[],messages:0,complete:0,expected:0,errors:0};
const failures=obj=>Object.keys(obj).filter(k=>!obj[k]);
const summary=cases.map(c=>{
  const row=data.results.find(r=>r.id===c.id);
  const {checks,writing}=score(c,row?.plan);
  if(!row?.plan){totals.errors++;for(const k in checks) checks[k]=false;}
  const issues=failures(checks),style={};
  totals.business.push(...Object.values(checks));
  if(!issues.length) totals.complete++;
  for(const [to,tests] of Object.entries(writing)){
    totals.expected++;
    if(row?.plan?.drafts.some(d=>d.to===to && d.text)) totals.messages++;
    totals.style.push(...Object.values(tests));
    if(failures(tests).length) style[to]=failures(tests);
  }
  return {id:c.id,issues,style};
});
const ratio=a=>`${a.filter(Boolean).length}/${a.length}`;
const report={suite:frozen,version:data.version,code:data.code,mode:data.mode,business:ratio(totals.business),complete:`${totals.complete}/${cases.length}`,messages:`${totals.messages}/${totals.expected}`,style:ratio(totals.style),errors:totals.errors,summary};
console.log(JSON.stringify(report,null,2));
if(totals.errors) process.exitCode=1;
