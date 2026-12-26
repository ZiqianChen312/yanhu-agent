import test from 'node:test';
import assert from 'node:assert/strict';
import visit from '../public/visit.json' with {type:'json'};
import {prepare,localPlan} from '../public/workflow.js';
import {resolveState,due} from '../public/state.js';
import {runAgent} from '../lib/agent.js';

const withUpdate = update=>prepare({...visit,update});
test('一条补充可更新两个字段，日期修订不是新的销售承诺',()=>{
  const result=localPlan(withUpdate('邱主任：清单改为下周三下午。吕师傅确认水深 7.5 米。'));
  assert.equal(result.actions[0].kind,'对方请求');
  assert.deepEqual(result.changes.map(x=>[x.before,x.after,x.refs]),[
    ['12月23日下午','12月30日下午',['W2','U1']],['待确认','7.5 米',['U1']],
  ]);
  assert.equal(result.actions[1].due,'12月25日中午前');
  assert.equal(due('过完节'),'待确认');
});
test('不让第三方猜测改期；删除原微信后不保留旧截止期',()=>{
  const {slots,pending}=resolveState(withUpdate('贺工猜测：邱主任可能要把清单改到明早。').current);
  assert.equal(slots.owner.id,'W2');
  assert.equal(pending.length,1);
  assert.equal(resolveState(prepare({notes:visit.notes}).current).slots.owner,undefined);
  assert.equal(localPlan(prepare(visit)).actions[0].kind,'销售承诺');
});
test('恢复跟进与暂停顺序生效，恢复本身不沿用旧日期',()=>{
  const {slots}=resolveState(withUpdate('贺旭：估算暂停。\n贺工：恢复估算，时间待定。').current);
  assert.deepEqual(slots.partner,{id:'U2',hold:false,value:'待确认'});
});
const response={facts:[{topic:'资料',text:'旧片在资料室查阅。',refs:['W8']},{topic:'估算',text:'贺工要分项估算。',refs:['W12']}],actions:[
  {text:'向邱主任发送资料清单。',to:'owner',refs:['W2']},
  {text:'向贺旭回复估算。',to:'partner',refs:['W12']},
  {text:'请研发评估贺工提到的工具。',to:'team',due:'12月24日下午',refs:['N6']},
  {text:'和邱主任交接班碰面。',to:'owner',refs:['W4']},
]};
test('暂停时不调用代理起草；内部提及贺工不改变任务归属',async()=>{
  const calls=[];
  const result=await runAgent({...visit,update:'贺旭：估算暂缓，先不用回复。'},async (_,data)=>{
    if (data.evidence) return response;
    calls.push(data.to);
    assert.doesNotMatch(JSON.stringify(data),/贺工|贺旭|W12/);
    return {to:data.to,text:'旧片我们在资料室查阅。',refs:['W8']};
  });
  assert.deepEqual(calls,['owner']);
  assert.deepEqual(result.actions.map(x=>x.to),['owner','team']);
  assert.equal(result.actions[1].due,'待内部确认');
  assert.equal(result.drafts.length,1);
});
test('两个独立请求；代理超时不丢业主结果，跨包引用整条拒收',async()=>{
  for (const invalid of [true,false]) {
    const result=await runAgent(visit,async (_,data)=>{
      if (data.evidence) return response;
      if (data.to==='partner') {
        assert.doesNotMatch(JSON.stringify(data),/邱主任|资料室|W8/);
        throw Error('timeout');
      }
      return {to:'owner',text:'请核对清单。',refs:invalid?['W2','W12']:['W2']};
    });
    assert.equal(result.drafts.length,invalid?0:1);
    assert.match(result.notice,/代理/);
  }
});
test('生成协议明确写入本包代号，姓名不能代替机器字段',async()=>{
  const result=await runAgent(visit,async (instructions,data)=>{
    if (data.evidence) return response;
    assert.ok(instructions.includes(`"to":"${data.to}"`));
    return {to:data.to==='owner'?'邱主任':'partner',text:'请核对服务范围。',refs:[data.actions[0].refs[0]]};
  });
  assert.deepEqual(result.drafts.map(d=>d.to),['partner']);
  assert.match(result.notice,/业主/);
});
test('内部金额混入估算任务时，从有效请求重建最小动作，不把金额交给草稿模型',async()=>{
  const mixed={facts:[],actions:[{to:'partner',text:'给贺工估算，说明16万元未经邱主任确认。',refs:['W12','K8']}]};
  let pack;
  const result=await runAgent(visit,async (_,data)=>{
    if (data.evidence) return mixed;
    pack=data;
    return {to:'partner',text:'我先估算检查费用，清理项等确认后补。',refs:['W12']};
  });
  assert.deepEqual(pack.actions[0].refs,['W12','W14']);
  assert.doesNotMatch(JSON.stringify(pack),/邱主任|16万|K8/);
  assert.equal(result.drafts.length,1);
});
