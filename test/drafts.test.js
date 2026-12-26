import test from 'node:test';
import assert from 'node:assert/strict';
import visit from '../public/visit.json' with {type:'json'};
import {localPlan,prepare} from '../public/workflow.js';
import {packet,runAgent} from '../lib/agent.js';
import {resolveState} from '../public/state.js';
import {score,style} from '../eval/holdout/score.js';

const ctx=prepare(visit);
test('本地草稿：要能转发的具体请求，不要标题、多个问句或重复追问留空',()=>{
  const [owner,partner]=localPlan(ctx).drafts;
  for (const d of [owner,partner]) assert.deepEqual(Object.values(style(d.text)),Array(5).fill(true));
  assert.match(owner.text,/接缝照片.*资料室/);
  assert.match(owner.text,/同事.*位置/);
  assert.match(partner.text,/我先.*估.*清理费.*空着/);
  assert.doesNotMatch(partner.text,/结算口径|清理.{0,8}吗/);
});

test('起草只看收件人可见的摘要，去掉内部提示但不改变计划、来源与资料限制',()=>{
  const state=resolveState(ctx.current);
  const plan={
    actions:[{to:'owner',text:'发资料清单，不含公司介绍。',due:'12月23日下午',kind:'销售承诺',refs:['W2']}],
    facts:[{topic:'资料限制',status:'明确',text:'旧照在资料室看，整套不能外发。',refs:['W8']},
      {topic:'另一个人',text:'贺工询问估算。',refs:['W12']}],
  };
  const original=structuredClone(plan);
  const pack=packet('owner',plan,state);
  assert.deepEqual(plan,original);
  assert.deepEqual(pack.actions,[{text:'发资料清单。',refs:['W2']}]);
  assert.equal(pack.facts.length,1);
  assert.match(pack.facts[0].text,/整套不能外发/);
  assert.doesNotMatch(JSON.stringify(pack),/W12|销售承诺|公司介绍|12月23日/);
});

test('模型称呼只加一次，仍拒绝要求外发原片的消息',async()=>{
  for (const text of ['您好，麻烦您找一下上次拍的接缝照片。','邱主任，请把整套原片发我。']) {
    const plan=await runAgent(visit,async (_,data)=>data.evidence?
      {actions:[{to:'owner',text:'发资料清单。',refs:['W2']}],facts:[]}:
      {to:'owner',text,refs:['W2']});
    if(text.includes('发我')) assert.equal(plan.drafts.length,0);
    else assert.equal(plan.drafts[0].text,'邱主任，麻烦您找一下上次拍的接缝照片。');
  }
});

test('评分器不会把缺稿算作风格通过，能识别编号、内部口吻和连环问',()=>{
  const {writing}=score({input:visit,owner:['12月23日下午','W2']},{drafts:[]});
  assert.equal(Object.values(writing.owner).filter(Boolean).length,0);
  const flags=style('邱主任，清单：\n1. 内部口径确认了吗？\n2. 能提供资料吗？');
  assert.equal(flags['无编号或汇报标题'],false);
  assert.equal(flags['无内部口径'],false);
  assert.equal(flags['至多一问'],false);
});

test('不把代理希望收到估算的时间写成销售给出的承诺',async()=>{
  const plan=await runAgent(visit,async (_,data)=>data.evidence?
    {actions:[{to:'partner',text:'回复估算。',refs:['W12']}],facts:[]}:
    {to:'partner',text:'我先把查坝费用单独估一下。周五中午前我给您一个大概的数。',refs:['W12']});
  assert.equal(plan.actions[0].due,'12月25日中午前');
  assert.equal(plan.drafts[0].text,'贺工，我先把查坝费用单独估一下。');
});
