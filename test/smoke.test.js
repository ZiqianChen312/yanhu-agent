import test from 'node:test';
import assert from 'node:assert/strict';
import sample from '../public/visit.json' with {type:'json'};
import {prepare, localPlan, validatePlan} from '../public/workflow.js';

test('同一条便签保留水库问题，切出桥梁事项', () => {
  const ctx = prepare(sample);
  assert.ok(ctx.current.some(r => r.text.includes('周四的会要我去吗')));
  assert.ok(ctx.parked.some(r => r.text.includes('望桐')));
  assert.ok(!ctx.current.some(r => r.text.includes('望桐')));
  const plan = localPlan(ctx);
  assert.deepEqual(plan.actions.slice(0,2).map(a => a.due), ['12月23日下午','12月25日中午前']);
  assert.deepEqual(plan.drafts.map(d => d.to), ['owner','partner']);
});

test('禁止把运行班吕师傅当成代理，不接受失效证据', () => {
  const {current} = prepare(sample);
  const valid = { to:'partner', text:'贺工您好，请补充框架范围。', refs:['W12'] };
  const {drafts} = validatePlan({drafts:[
    {...valid, text:'吕师傅，您好，请提供维修框架。'},
    {...valid, refs:['W999']},
    {...valid, text:'贺工您好，报价16万元。'},
    valid,
  ]}, current);
  assert.deepEqual(drafts,[valid]);
});
