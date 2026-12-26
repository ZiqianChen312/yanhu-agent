import {visitDate} from './materials.js';

// 本场拜访内的相对日期，录音的片内时间码不参与日历计算。
export function day(offset) {
  const date = new Date(visitDate + 'T00:00:00Z');
  date.setUTCDate(date.getUTCDate() + offset);
  return `${date.getUTCMonth()+1}月${date.getUTCDate()}日`;
}
const weekday = (new Date(visitDate).getUTCDay()+6)%7;
export const calendar = {今天:day(0),明天:day(1),后天:day(2)};
for (const [i,name] of [...'一二三四五六日'].entries()) {
  calendar['周'+name] = day(i-weekday);
  calendar['下周'+name] = day(i-weekday+7);
}
export function due(text) {
  const match = text.replace(/星期/g,'周').match(/(\d{1,2}月\d{1,2}日|今天|明天|后天|下?周[一二三四五六日])\s*((?:上午|下午|中午|午饭|晚上|下班)?(?:\d{1,2}点)?前?)/);
  if (!match) return '待确认';
  return (calendar[match[1]] ?? match[1])+match[2];
}

const unsure = /不一定|未实测|可能|据说|听说|猜|转述|没核实|未核|好像|或许|不确定|没确认|未确认|似乎/;
const actor = /^(?:\d{1,2}:\d\d\s*)?(邱主任|吕师傅|贺旭|贺工|贺总)(?=[\s：:,，]|补充|确认|说|通知|回复|要求|刚)/;
const paused = /不用(?:再)?(?:发|回复|给)|不必(?:发|回复)|先别|暂缓|暂停|取消|先不(?:发|用|给)|不需要(?:发|回复)/;
const targets = {owner:'业主清单',partner:'代理估算',depth:'进水口水深'};

// 只对能识别发言对象和事项的直接消息更新状态。不认识的句式留给模型或人工。
export function resolveState(rows) {
  const slots = {}, changes = [], pending = [];
  const record = (key,row,value,hold=false) => {
    const old = slots[key];
    const before = old?.value ?? '待确认';
    slots[key] = {id:row.id,value,hold};
    if (row.source==='update' && before!==value) {
      changes.push({key,label:targets[key],before,after:value,refs:[...new Set([old?.id,row.id].filter(Boolean))]});
    }
  };
  for (const row of rows) {
    if (!['chat','update'].includes(row.source)) continue;
    let who;
    for (const line of row.text.split(/(?<=[。！？；])/).map(t=>t.trim()).filter(Boolean)) {
      const name = line.match(actor)?.[1];
      if (name || /^[^：:]{1,12}[：:]/.test(line)) who = name;
      const owner = who==='邱主任', partner = who?.startsWith('贺');
      const depth = line.match(/(?:水深|实测深度)[约为是：: ]*(\d+(?:\.\d+)?)\s*米/);
      const task = owner && /清单|单子|资料清单/.test(line) ? 'owner'
        : partner && /估算|大概的数|估价|报价|不用回复/.test(line) ? 'partner' : null;
      if (unsure.test(line) || (!who && row.source==='update') || (row.source==='update' && /[？?]|是否/.test(line) && !/能不能|可否|可以吗/.test(line))) {
        if (row.source==='update') pending.push({id:row.id,text:line});
        continue;
      }
      if (depth && (owner || who==='吕师傅') && /实测|测得|确认/.test(line) && !/[？?]|是不是|是否/.test(line)) {
        record('depth',row,depth[1]+' 米');
      }
      if (owner && /交接班|短会/.test(line)) slots.meeting={id:row.id,skip:/不用专门|不用来|不必到场|无需到场/.test(line)};
      if (owner && /资料室|整套/.test(line) && /不.*外发|不能.*发|现场查阅/.test(line)) slots.archive={id:row.id};
      if (!task) continue;
      const hold = paused.test(line) && !/清理.{0,5}(?:不用|先不|暂停|暂缓|取消)/.test(line);
      if (hold || due(line)!=='待确认' || /改到|改为|恢复|再定|待定/.test(line)) record(task,row,hold?'暂停':due(line),hold);
    }
  }
  return {slots,changes,pending};
}

// 约束施加在行动之前，而不是仅在草稿里提醒“请注意”。新承诺须有销售自己的依据。
export function govern(plan,rows,state) {
  const {slots,changes,pending} = state;
  const evidence = new Map(rows.map(r=>[r.id,r.text]));
  const skipMeeting = x => slots.meeting?.skip && /交接班|调班短会|周四.*碰面/.test(x.text+(x.due??''));
  const controls = [];
  for (const key of ['owner','partner']) {
    const slot = slots[key];
    if (slot?.hold) controls.push({topic:targets[key],text:'已暂停对外跟进，等待对方重新确认。',refs:[slot.id],status:'变更'});
  }
  if (slots.depth) controls.push({topic:'水深记录',text:`进水口实测水深 ${slots.depth.value}。水深不能单独证明工具适用。`,refs:[slots.depth.id],status:'明确'});
  for (const p of pending.slice(-3)) controls.push({topic:'未采纳为变更',text:p.text,status:'待核',refs:[p.id]});
  const actions = [];
  for (const item of plan.actions) {
    const x={...item};
    if (skipMeeting(x) || slots[x.to]?.hold) continue;
    if (x.to==='team') {
      x.kind='内部建议';
      if (/月|周[一二三四五六日]|今天|明天|后天/.test(x.due) && !x.refs.some(id=>/工程|研发/.test(evidence.get(id)) && due(evidence.get(id))===x.due)) x.due='待内部确认';
    } else {
      const slot=slots[x.to];
      const matches = x.to==='owner' ? /清单|单子|资料与到场/.test(x.text)
        : /估算|估价|报价|大概的?数|分项/.test(x.text) || (slot && x.refs.includes(slot.id) && /检查项|查坝|费用/.test(x.text));
      if (x.to==='partner' && matches && slot && !/估|报价|金额/.test(x.text)) x.text='回应初步估算请求：'+x.text;
      // 一条动作中可能夹着内部金额或另一方姓名。不能原样下发，也不应丢掉独立成立的估算请求。
      if (matches && slot && x.to==='partner' && /万|邱主任|吕师傅|资料室/.test(x.text)) {
        const split=rows.findLast(r=>/^.*贺(?:旭|工).*清.{0,12}(?:空着|留空)/.test(r.text));
        x.text='回复代理的初步估算请求，先核对可估范围。'+(split?'清理项估不了可留空。':'');
        x.refs=split?[slot.id,split.id]:[slot.id];
      }
      if (matches && slot) {
        x.due=slot.value;
        x.refs=[...new Set([slot.id,...x.refs])].slice(0,5);
      }
      const agreed = x.to==='owner' && matches && rows.find(r=>/我列个清单发您|林可.{0,8}确认.{0,10}清单/.test(r.text) && due(r.text)===x.due && x.due!=='待确认');
      x.kind = agreed ? '销售承诺' : matches && slot ? '对方请求' : '跟进建议';
      if (agreed) x.refs=[...new Set([x.refs[0],agreed.id,...x.refs])].slice(0,5);
    }
    actions.push(x);
  }
  const drafts = plan.drafts.filter(d=>!slots[d.to]?.hold && !skipMeeting(d) && actions.some(x=>x.to===d.to));
  return {facts:[...controls,...plan.facts],actions,drafts,changes};
}
