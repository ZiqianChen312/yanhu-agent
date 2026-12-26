import {resolveState, govern, due} from './state.js';
import { indexVisit } from './materials.js';

export const roles = { owner: '业主', partner: '代理', team: '内部' };
const otherProject = /望桐|北洄河|桥梁|桥墩|桥上|桥的|[7七]号(墩|的?(?:那个)?表)/;

// 留住混合消息中的本项目句子，例如“周四的会要我去吗？贺工说的7号表，是桥上那张？”
export function prepare(input) {
  const rows = indexVisit(input);
  const current = [], parked = [];
  for (const row of rows) {
    if (!otherProject.test(row.text)) { current.push(row); continue; }
    const parts = row.text.split(/(?<=[。！？；])/u);
    const keep = parts.filter(s => !otherProject.test(s)).join('').trim();
    const aside = parts.filter(s => otherProject.test(s)).join('');
    parked.push({ text: aside, refs: [row.id] });
    if (keep) current.push({ ...row, text: keep });
  }
  return { rows, current, parked };
}

// 本次拜访的联系人别名。先核实在当前材料中仍能找到对应身份，再允许生成对外文案。
const ownerName = /邱主任|吕师傅|邱总/;
const partnerName = /贺工|贺旭|贺总/;
export function contacts(rows) {
  const unit = (name, fallback) => rows.find(r => r.source === 'card' && r.text.startsWith(name))?.text
    ?? rows.find(r => r.source === 'chat' && fallback.test(r.text))?.text ?? '';
  const owner = unit('业主单位', /邱主任.*运行中心/);
  const partner = unit('代理单位', /贺旭.*沅砺/);
  return { owner, partner };
}

function route(item) {
  if (item.to === 'team') return 'team';
  const owner = ownerName.test(item.text), partner = partnerName.test(item.text);
  if (owner !== partner) return owner ? 'owner' : 'partner';
  return item.to;
}

// 两种模式共用引用检查和草稿出口。引用存在并不等于原文一定支持结论。
export function validatePlan(plan, current, people = contacts(current)) {
  const ids = new Set(current.map(r => r.id));
  const check = (items, kind) => !Array.isArray(items) ? [] : items.flatMap(item => {
    if (typeof item?.text !== 'string' || !item.text.trim() || !Array.isArray(item.refs)) return [];
    const refs = [...new Set(item.refs)].filter(id => ids.has(id)).slice(0,5);
    if (!refs.length || otherProject.test(item.text)) return [];
    const base = { text: item.text.trim(), refs };
    if (kind === 'facts') {
      if (typeof item.topic !== 'string' || !item.topic.trim()) return [];
      return [{ ...base, topic: item.topic, status: ['明确','待核','分歧','变更'].includes(item.status) ? item.status : '待核' }];
    }
    if (!Object.hasOwn(roles, item.to)) return [];
    if (kind === 'actions') return [{ ...base, to: route(item), due: typeof item.due === 'string' ? item.due : '待确认' }];
    if (item.to === 'team') return [];
    if (item.to === 'owner' && (!/邱主任/.test(people.owner) || !/^邱主任/.test(base.text) || /报价|价格|结算|贺总|吕师傅[，, ]?您好/.test(base.text))) return [];
    if (item.to === 'partner' && (!partnerName.test(people.partner) || !/^贺(旭|工|总)/.test(base.text) || ownerName.test(base.text))) return [];
    const unsafe = /(?:\d|[一二三四五六七八九十百千万])\s*(?:万|元)|保证清[理干]|肯定能[清捞]|已确定中标|已锁定排期|已经排好|请.{0,10}(?:外发|发我)整套/;
    if (/联系方式|微信号|加.{0,5}微信|(?:旧照|原片|老照片|整套).{0,10}(?:发我|传我|发来)|(?:发我|传我|发来).{0,8}(?:旧照|原片|整套)/.test(item.text)) return [];
    if (unsafe.test(item.text) || (item.to === 'owner' && /贺[工总旭]|维修框架|内部估价/.test(item.text))) return [];
    return [{ ...base, to: item.to }];
  }).slice(0, 12);
  return { facts: check(plan?.facts, 'facts'), actions: check(plan?.actions, 'actions'), drafts: check(plan?.drafts, 'drafts') };
}

// “明天下午发那个单子”能确定时间，但单凭这句话推不出清单的内容。
// 在两条路径共同的出口处理，避免模型或本地模板把已经删掉的需求重新写回去。
export function finishPlan(checked,current,state) {
  const result = govern(checked,current,state);
  const {owner,archive} = state.slots;
  if (!owner || owner.hold) return result;
  const request = current.find(r=>r.id===owner.id);
  if (!/(?:那个|这个|那份|这份)?(?:单子|清单)/.test(request.text)) return result;
  const scope = current.some(r=>{
    const direct = ['chat','update'].includes(r.source) && /^(?:\d{1,2}:\d\d\s*)?邱主任/.test(r.text);
    if (!direct && r.source!=='recording') return false;
    if (state.pending.some(p=>p.id===r.id)) return false;
    return /(?:材料|资料|人员|到场|图纸|设备|点位|接缝|影像)(?:的)?(?:单子|清单)|(?:清单|单子).{0,12}(?:列出|包括|包含|是指|就是|只要)|哪一年的资料|要资料的东西/.test(r.text);
  });
  if (scope) return result;

  const refs=[owner.id];
  result.facts.unshift({topic:'清单范围',status:'待核',text:'能确认对方要收到一份清单，但材料没有说明需要列哪些内容。',refs});
  result.actions=result.actions.filter(a=>{
    if (a.to==='team' && a.refs.includes(owner.id) && /清单|单子/.test(a.text)) return false;
    return a.to!=='owner' || !/清单|单子|资料|点位|拍摄|到场|照片|对照|查阅/.test(a.text);
  });
  result.actions.unshift({to:'owner',due:owner.value,clarify:true,kind:'先澄清',text:'先向邱主任确认清单范围，再按要求整理。所示时间是对方希望收到清单的时间。',refs});
  result.drafts=result.drafts.filter(d=>d.to!=='owner');
  const archiveText = current.find(r=>r.id===archive?.id)?.text ?? '';
  const onsite = /资料室/.test(archiveText) && /不能.*发|不准.*发/.test(archiveText);
  const text='邱主任，您说的单子具体需要列哪些内容？'+(onsite?'旧片我们到资料室看就行。':'');
  const draft=validatePlan({drafts:[{to:'owner',text,refs:onsite?[owner.id,archive.id]:refs}]},current).drafts[0];
  if (draft) result.drafts.unshift({...draft,kind:'澄清模板'});
  return result;
}

// 无密钥时只提取有限的业务信号。无法解释的补充保留为待核原文，不模拟模型判断。
export function localPlan({ current }) {
  const state = resolveState(current);
  const {slots} = state;
  const source = key => current.find(r=>r.id===slots[key]?.id);
  const last = (pattern, source) => current.findLast(r => (!source || r.source === source) && pattern.test(r.text));
  const ids = (...items) => items.filter(Boolean).map(r => r.id);
  const facts = [], actions = [], drafts = [];
  const fact = (topic, status, text, ...rows) => facts.push({ topic, status, text, refs: ids(...rows) });
  const seam = last(/迎水面/) ?? last(/接缝/), compare = last(/每个点上次/) ?? last(/对着看/);
  const debris = last(/一团|杂物|那团东西|一坨/), snag = last(/扯到哪里|是不是渔网/);
  const depth = source('depth');
  const estimate = last(/预估金额.*万/,'card'), denial = last(/没听过.{0,5}万|万.{0,6}没听过/);
  const meeting = last(/不用专门|不必到场|需要你到场/);
  const archive = last(/不能往外发|不准外发整套|资料室.{0,10}看/);
  const contract = last(/查坝子走的|框架.*不一定|维修框架.{0,6}适用/);
  const demo = last(/矿泉水瓶|夹瓶子|演示的/);
  const ask = source('owner') ?? last(/明天下午发邱|列个清单发您/);
  const quote = source('partner');
  const split = last(/清.{0,14}(?:空着|留空)|各自写一个/);
  if (seam) fact('坝面检查',compare?'明确':'待核', compare ? '按历史接缝点位对照新旧影像，先核对原片是否有位置标记。' : '核实接缝位置、检查范围及需要的影像。',seam,compare);
  if (debris) fact('进水口','待核',`${depth ? '水深已有记录。' : '水深需核实。'} 先辨认水下物及缠绕位置，观察和清理分开评估。`,debris,snag,depth);
  if (estimate) fact('金额来源',denial?'分歧':'待核',`卡片记录“${estimate.text}”。${denial?'另有未听过该金额的记录。':''}不可直接作为业主预算或对外报价。`,estimate,denial,last(/没说是米/));
  if (contract) fact('采购路径','待核','核对维修框架是否覆盖查坝，不能默认代理已获委托。',contract);
  if (archive) fact('资料边界','明确','历史整套资料按现场查阅准备，不要求外发。',archive);
  if (meeting) fact('参会安排',meeting.source === 'chat' ? '明确' : '待核',meeting.text,meeting);
  for (const row of current.filter(r => r.source === 'update' && !Object.values(slots).some(s=>s.id===r.id) && !state.pending.some(p=>p.id===r.id)).slice(-4)) fact('补充原文','待核',row.text,row);
  if (ask) {
    const refs = ids(ask,seam,debris,archive,compare);
    actions.push({to:'owner',due:due(ask.text),text:'将资料与到场人员清单直接发给业主，确认现场查阅方式。',refs});
    // 用销售自己的下一步串起资料、人员和现场工作；不要求客户再做一份清单。
    const lines=[];
    if (seam && compare) lines.push('麻烦您找一下上次拍的接缝照片，最好能看出是哪年、在哪儿拍的，方便我们逐个点对照。');
    else if (seam) lines.push('麻烦您帮忙在图上指一下这次要看的接缝。');
    if (archive) lines.push(/资料室/.test(archive.text) ? '原片我们到资料室看就行。' : '原片我们在现场看就行。');
    if (seam || debris) {
      const location = seam ? '接缝的位置' : '进水口的位置';
      lines.push('\n到时能请位熟悉现场的同事帮我们指一下'+location+'吗？');
      if (debris) lines.push((seam?'进水口那团东西，':'')+'我们先看看是什么、缠在哪儿。');
    }
    if (!lines.length) lines.push('这份清单里，您希望我把哪些内容列进去？');
    drafts.push({to:'owner',text:'邱主任，'+lines.join('').trim(),refs});
  }
  if (quote) {
    const refs = ids(quote,split,contract,seam,debris);
    actions.push({to:'partner',due:due(quote.text),text:'回复估算请求。'+(split?'分列检查与清理。':'')+(contract?'向代理核实框架适用范围。':''),refs});
    const lines=[seam?'查坝这块，我先按要复看的接缝给您估个数。':'我先把能估的部分算给您。'];
    if (split) {
      const reason=debris?'进水口那团东西还没看清，':'';
      lines.push(reason+(/空着|留空/.test(split.text)?'清理费就按您说的先空着。':'清理费我再单独估。'));
    }
    if (contract) lines.push('\n您方便把维修框架里的服务清单发我一份吗？我看看里面包不包括查坝。');
    drafts.push({to:'partner',text:'贺工，'+lines.join(''),refs});
  }
  if (demo || debris) actions.push({to:'team',due:'报价前',text:'请工程确认观察条件，研发评估工具适配性。演示不能替代现场可行性判断。',refs:ids(demo,debris)});
  return finishPlan(validatePlan({facts,actions,drafts},current),current,state);
}
