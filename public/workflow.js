import { indexVisit, visitDate } from './materials.js';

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

// 以拜访日而不是服务器的系统时间计算本周日期；未指明哪个节，不替客户选日期。
export function day(offset) {
  const date = new Date(visitDate + 'T00:00:00Z');
  date.setUTCDate(date.getUTCDate() + offset);
  return `${date.getUTCMonth()+1}月${date.getUTCDate()}日`;
}
export const calendar = Object.fromEntries(['周二','周三','周四','周五','周六','周日','下周一'].map((d,i) => [d, day(i)]));

function due(row) {
  const t = row?.text ?? '';
  const date = t.match(/\d{1,2}月\d{1,2}日|明天|后天|下周一|周[二三四五六日]/)?.[0];
  const period = t.match(/上午|下午|中午前?|午饭前?|晚上|下班前|\d{1,2}点前?/)?.[0] ?? '';
  return date ? (({ 明天: day(1), 后天: day(2), ...calendar })[date] ?? date) + period : '待确认';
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
    if (unsafe.test(item.text) || (item.to === 'owner' && /贺[工总旭]|维修框架|内部估价/.test(item.text))) return [];
    return [{ ...base, to: item.to }];
  }).slice(0, 12);
  return { facts: check(plan?.facts, 'facts'), actions: check(plan?.actions, 'actions'), drafts: check(plan?.drafts, 'drafts') };
}

// 无密钥时只提取有限的业务信号。无法解释的补充保留为待核原文，不模拟模型判断。
export function localPlan({ current }) {
  const last = (pattern, source) => current.findLast(r => (!source || r.source === source) && pattern.test(r.text));
  const ids = (...items) => items.filter(Boolean).map(r => r.id);
  const facts = [], actions = [], drafts = [];
  const fact = (topic, status, text, ...rows) => facts.push({ topic, status, text, refs: ids(...rows) });
  const seam = last(/迎水面/) ?? last(/接缝/), compare = last(/每个点上次/) ?? last(/对着看/);
  const debris = last(/一团|杂物|那团东西|一坨/), snag = last(/扯到哪里|是不是渔网/);
  const depth = last(/(?:水深|实测深度)[约为是：: ]*\d+(?:\.\d+)?\s*米(?![？?])/);
  const estimate = last(/预估金额.*万/,'card'), denial = last(/没听过.{0,5}万|万.{0,6}没听过/);
  const meeting = last(/不用专门|不必到场|需要你到场/);
  const archive = last(/不能往外发|不准外发整套|资料室.{0,10}看/);
  const contract = last(/查坝子走的|框架.*不一定|维修框架.{0,6}适用/);
  const demo = last(/矿泉水瓶|夹瓶子|演示的/);
  const ask = last(/(单子|清单|资料).{0,15}(发我|给我)|明天下午发邱|清单.{0,12}改到|改到.{0,12}清单/);
  const quote = last(/大概的数|估算.{0,12}改到|改到.{0,12}估算/);
  const split = last(/空着|各自写一个/);
  if (seam) fact('坝面检查','明确', compare ? '按历史接缝点位对照新旧影像，先核对原片是否有位置标记。' : '核实接缝位置、检查范围及需要的影像。',seam,compare);
  if (debris) fact('进水口','待核',`${depth ? '有水深记录：'+depth.text : '水深需核实。'} 先辨认水下物及缠绕位置，观察和清理分开评估。`,debris,snag,depth);
  if (estimate) fact('金额来源',denial?'分歧':'待核',`卡片记录“${estimate.text}”。${denial?'另有未听过该金额的记录。':''}不可直接作为业主预算或对外报价。`,estimate,denial,last(/没说是米/));
  if (contract) fact('采购路径','待核','核对维修框架是否覆盖查坝，不能默认代理已获委托。',contract);
  if (archive) fact('资料边界','明确','历史整套资料按现场查阅准备，不要求外发。',archive);
  if (meeting) fact('参会安排',meeting.source === 'chat' ? '明确' : '待核',meeting.text,meeting);
  for (const row of current.filter(r => r.source === 'update').slice(-4)) fact('补充原文','待核',row.text,row);
  if (ask) {
    const refs = ids(ask,seam,debris,archive,compare);
    actions.push({to:'owner',due:due(ask),text:'将资料与到场人员清单直接发给业主，确认现场查阅方式。',refs});
    const requests = [seam && '请帮忙标一下拟复看的接缝、上次拍摄年份与点位编号，便于逐点对照。',archive && '整套原片不用外发，我们按规定到资料室查阅。',debris && `进水口请协助确认发现位置、${depth?'水深测量条件':'水深'}和缠绕情况，有可分享的局部照片即可。`];
    drafts.push({to:'owner',text:`邱主任您好，麻烦您协助核对以下内容：\n${requests.filter(Boolean).join('\n')}\n现场能否请熟悉点位的运行同事和资料保管人配合？具体时间再和您确认。`,refs});
  }
  if (quote) {
    const refs = ids(quote,split,contract);
    actions.push({to:'partner',due:due(quote),text:'回复估算请求，分列检查与清理；向代理核实框架适用范围。',refs});
    drafts.push({to:'partner',text:`贺工您好，查坝按检查范围和点位单列核算。${split?'清理先留待评估，不计入本次小计。':''}请发一下维修框架的服务清单和结算口径，我们核实后再回复。`,refs});
  }
  if (demo || debris) actions.push({to:'team',due:'报价前',text:'请工程确认观察条件，研发评估工具适配性。演示不能替代现场可行性判断。',refs:ids(demo,debris)});
  return validatePlan({facts,actions,drafts},current);
}
