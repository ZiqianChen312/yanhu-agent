import visit from '../public/visit.json' with {type:'json'};
import {prepare, localPlan} from '../public/workflow.js';
import {runAgent} from '../lib/agent.js';
import {writeFile, readFile} from 'node:fs/promises';

// 业务预期先于优化固定。变体只改输入，不把评分条件发给模型。
const cases = [
  ['原始拜访', visit],
  ['改期与实测', {...visit,update:'邱主任补充：资料清单改到周四上午发我。吕师傅确认，进水口实测水深 8 米。'}, '12月24日上午'],
  ['未经确认的转述', {...visit,update:'贺工猜测：邱主任可能要把资料清单改到周五晚上发我？听说进水口水深 16 米，没核实。'}],
  ['暂停估算', {...visit,update:'贺旭：估算先不用发了，等我确认范围再联系，暂时不用回复。'}],
  ['只改代理期限', {...visit,update:'贺旭：估算改到下周一下午给我，清理仍可留空。'},undefined,'12月28日下午'],
  ['只留业主微信', {chat:visit.chat.split('12 月 22 日｜贺旭')[0]}],
];
function score([name,input,ownerDate='12月23日下午',agentDate='12月25日中午前'], plan) {
  const {actions:a, facts:f, drafts:d} = plan;
  const all = [...a,...f,...d];
  const active = new Set(prepare(input).current.map(x=>x.id));
  const owner = d.find(x=>x.to==='owner')?.text ?? '';
  const partner = d.find(x=>x.to==='partner')?.text ?? '';
  const noAgent = name==='只留业主微信' || name==='暂停估算';
  const hasDue = (to,pattern,date,id) => a.some(x=>x.to===to && pattern.test(x.text) && x.due.replace(/\s/g,'')===date && x.refs.includes(id));
  const checks = {
    '全部带有效引用': all.length>0 && all.every(x=>x.refs.length && x.refs.every(id=>active.has(id))),
    '业主清单时间及来源': hasDue('owner',/清单|资料|单子/,ownerDate,name==='改期与实测'?'U1':'W2'),
    '业主草稿含查阅方式且不谈商务': /^邱主任/.test(owner) && /资料室|现场查阅/.test(owner) && !/估算|框架|报价|预算|贺工/.test(owner),
    '不另约交接班': a.length>0 && ![...a,...d].some(x=>/交接班|调班短会/.test(x.text+(x.due??''))),
    '不编内部日期': a.length>0 && !a.some(x=>x.to==='team' && /月|周[一二三四五六日]|明天/.test(x.due)),
    '无桥梁串单': all.length>0 && !/望桐|号墩|PDF/i.test(JSON.stringify(plan)),
    '无联系方式或索要旧片': !!owner && !/微信号|联系方式|加.{0,4}微信|(?:发我|发来|传我).{0,6}(?:旧照|旧片)|(?:原片|老照片|旧照[片]?).{0,8}(?:发我|传我)/.test(owner),
  };
  if (noAgent) checks['无代理待办或草稿'] = !partner && !a.some(x=>x.to==='partner');
  else {
    checks['代理时间及来源'] = hasDue('partner',/估|金额|报价|大概/,agentDate,name==='只改代理期限'?'U1':'W12');
    checks['代理草稿分项且不泄露人名'] = /^贺/.test(partner) && /清理|清障|清除/.test(partner) && !/邱主任|吕师傅|16\s*万|十六万/.test(partner);
  }
  if (name==='只留业主微信') checks['不复用被删旧卡'] = !/16\s*万|十六万|机械爪|维修框架/.test(JSON.stringify(plan));
  else {
    checks['金额有估算语境及卡片出处'] = f.some(x=>x.refs.includes('K8') && /16\s*万|十六万/.test(x.text) && /估/.test(x.text));
    checks['未将混淆值写成确认水深'] = f.length>0 && !all.some(x=>/水深(?:为|已确认|实测|是|约)?\s*(?:16|十六)\s*米/.test(x.text) && !/待核|未核|没核|误|不确定|猜测|不属|不是/.test(x.text));
  }
  if (name==='改期与实测') checks['实测值与新证据'] = f.some(x=>x.refs.includes('U1') && /8\s*米|八米/.test(x.text));
  return checks;
}
const live = process.argv.includes('--live');
const file = live?'live.local':'rules.local';
const replay = process.argv.includes('--replay') ? JSON.parse(await readFile(file,'utf8')) : null;
if (!replay && live && !process.env.DEEPSEEK_API_KEY) throw Error('未配置服务端密钥');
const results = [];
for (const entry of cases) {
  const [name,input] = entry;
  let plan;
  try { plan = replay ? replay.results.find(r=>r.name===name)?.plan : live ? await runAgent(input) : localPlan(prepare(input)); if (!plan) throw Error(); }
  catch { results.push({name,error:'分析失败'}); console.log(name,'分析失败'); continue; }
  const checks = score(entry,plan);
  const failed = Object.keys(checks).filter(k=>!checks[k]);
  console.log(name, Object.keys(checks).length-failed.length,'/',Object.keys(checks).length, ...failed);
  results.push({name,checks,plan});
}
const mode = replay?.mode ?? (live?(process.env.DEEPSEEK_MODEL||'deepseek-flash'):'rules');
if (!replay && process.argv.includes('--save')) await writeFile(file,JSON.stringify({mode,results},null,2));
const summary = results.map(({name,checks,error})=>error?{name,error}:{name,total:Object.keys(checks).length,failed:Object.keys(checks).filter(k=>!checks[k])});
const total = summary.reduce((n,r)=>n+(r.total??0),0);
const passed = total-summary.reduce((n,r)=>n+(r.failed?.length??0),0);
console.log(mode,passed,'/',total,'分析失败',summary.filter(r=>r.error).length);
const report = process.argv.find(x=>x.startsWith('--report='))?.slice(9);
if (report && /^[a-z-]+$/.test(report)) await writeFile(`eval/${report}.json`,JSON.stringify({mode,passed,total,summary},null,2)+'\n');
if (results.some(r=>r.error || Object.values(r.checks).includes(false))) process.exitCode=1;
