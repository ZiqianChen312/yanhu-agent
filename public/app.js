import { sources, product } from './materials.js';
import { roles, prepare, localPlan } from './workflow.js';

const $ = id => document.getElementById(id);
const views = {actions:'跟进计划', facts:'项目判断', drafts:'微信草稿'};
const node = (tag, text, cls) => {
  const el = document.createElement(tag);
  if (text !== undefined) el.textContent = text;
  if (cls) el.className = cls;
  return el;
};
function button(text, fn, cls) {
  const el = node('button',text,cls);
  el.onclick = fn;
  return el;
}

let sample, input, snapshot, active = 'card', view = 'actions', busy = false, toastTimer;
const dirty = () => Object.keys(sources).some(key => input[key] !== snapshot.input[key]);
function toast(text) {
  $('toast').textContent = text;
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('toast').hidden = true, 2800);
}

function showSource(key) {
  active = key;
  $('editor').value = input[key];
  $('editor').scrollTop = 0;
  $('editor').setAttribute('aria-label', '编辑'+sources[key][0]);
  for (const tab of $('sources').children) tab.setAttribute('aria-pressed', tab.dataset.key === key);
  $('length').textContent = input[key].length+' 字';
}

function sync() {
  const model = $('mode').value === 'model';
  const changed = dirty();
  const status = $('status');
  status.textContent = busy ? '正在分析材料…' : changed ? '已修改 · 等待重跑' : snapshot.label;
  status.className = busy ? 'busy' : changed ? 'warn' : '';
  $('run').textContent = busy ? '分析中…' : model ? '运行 AI 分析' : '运行规则分析';
  for (const id of ['run','editor','update','restore','example','mode']) $(id).disabled = busy;
  for (const btn of document.querySelectorAll('.copy')) btn.disabled = busy || changed;
  $('privacy').textContent = model ? '运行后将材料发送至 DeepSeek。请仅使用虚构数据。' : '仅在浏览器中匹配业务规则，不调用大模型。';
  const message = busy ? '正在提取证据并起草消息，以下仍是上一次的结果。'
    : changed ? '下方仍显示修改前的结果。请重新运行分析以更新判断和引用。' : snapshot.result.notice;
  $('notice').textContent = message || '';
  $('notice').hidden = !message;
}

function openDialog(title, text, locate) {
  $('heading').textContent = title;
  $('quote').textContent = text;
  $('locate').hidden = !locate;
  $('locate').onclick = locate ?? null;
  $('modal').showModal();
}

function inspect(row) {
  const title = `${sources[row.source][0]} · ${row.id}`;
  const original = snapshot.input[row.source].split('\n').slice(row.line-1, row.end).join('\n');
  if (dirty() || busy) return openDialog('上次分析 · '+title,original);
  openDialog(title,original,() => {
    $('modal').close();
    if (row.source !== 'update') showSource(row.source);
    const el = $(row.source === 'update' ? 'update' : 'editor');
    const offset = el.value.split('\n').slice(0, row.line-1).reduce((sum,line) => sum+line.length+1,0);
    el.focus();
    el.setSelectionRange(offset,offset+original.length);
    // 真实换行高度包含 textarea 自动折行，不能用行号乘固定行高来定位。
    const copy = el.cloneNode();
    copy.removeAttribute('id');
    copy.setAttribute('aria-hidden','true');
    copy.className = 'measure';
    copy.value = el.value.slice(0,offset)+' ';
    el.after(copy);
    el.scrollTop = Math.max(0, copy.scrollHeight - el.clientHeight/2);
    copy.remove();
    el.scrollIntoView({block:'center'});
  });
}

function chips(refs) {
  const div = node('div',undefined,'chips');
  for (const id of refs) {
    const row = snapshot.rows.find(r => r.id === id);
    if (!row) continue;
    const time = row.text.match(/^\d\d:\d\d(?::\d\d)?/)?.[0];
    const btn = button(sources[row.source][0]+' '+(time || id),() => inspect(row));
    btn.title = row.text;
    div.append(btn);
  }
  return div;
}

async function copyDraft(text) {
  if (dirty()) return;
  try {
    await navigator.clipboard.writeText(text);
    toast('草稿已复制，请核对后再发送');
  } catch { openDialog('请手动复制草稿',text); }
}

function render() {
  const {result, parked} = snapshot;
  $('views').replaceChildren();
  for (const [key,title] of Object.entries(views)) {
    const tab = button(title,() => {view = key; render();});
    tab.append(node('span',result[key].length));
    tab.setAttribute('aria-pressed',view === key);
    $('views').append(tab);
  }
  $('body').replaceChildren();
  if (!result[view].length) $('body').append(node('p',view === 'drafts' ? '没有通过检查的草稿，请确认收件人、任务和原文依据。' : '未找到足够的本项目依据，请补充材料再运行。','empty'));
  for (const item of result[view]) {
    const card = node('article');
    const header = node('div',undefined,'row');
    const title = node('h3',undefined,'task-top');
    const flag = node('span',item.status ?? roles[item.to],'flag');
    flag.dataset.state = item.status ?? item.to;
    title.append(flag, item.topic ?? item.due ?? (item.to === 'owner' ? '致邱主任' : '致贺工'));
    header.append(title);
    if (view === 'drafts') header.append(button('复制草稿',() => copyDraft(item.text),'link copy'));
    card.append(header,node('p',item.text),chips(item.refs));
    $('body').append(card);
  }
  $('other').hidden = !parked.length;
  $('aside-title').textContent = `另案跟进 · ${parked.length} 段桥梁相关内容未并入砚湖`;
  $('aside-content').replaceChildren();
  for (const item of parked) $('aside-content').append(node('p',item.text),chips(item.refs));
  sync();
}

function reset() {
  input = {...sample};
  const ctx = prepare(input);
  snapshot = {...ctx,input:{...input},result:localPlan(ctx),label:'本地规则预览'};
  view = 'actions';
  $('update').value = input.update;
  $('other').open = false;
  showSource('card');
  render();
}

async function run() {
  if (busy) return;
  const data = {...input};
  let ctx;
  try { ctx = prepare(data); } catch (e) { toast(e.message); return; }
  busy = true;
  sync();
  if (matchMedia('(max-width:820px)').matches) $('results').scrollIntoView({block:'start'});
  let result, label;
  try {
    if ($('mode').value === 'model') {
      const response = await fetch('./api/analyze',{
        method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data),
        signal:AbortSignal.timeout(96000),
      });
      const payload = await response.json();
      if (!response.ok || !Array.isArray(payload.facts)) throw new Error(payload.error);
      result = payload;
      label = 'DeepSeek · 已分析';
    } else {
      result = localPlan(ctx);
      label = '本地规则结果';
    }
  } catch {
    result = localPlan(ctx);
    result.notice = 'AI 服务本次未返回有效结果，以下为本地有限规则整理，可重试 AI 分析。';
    label = '已切换到本地规则';
  } finally { busy = false; }
  snapshot = {...ctx,input:data,result,label};
  $('other').open = false;
  render();
}

async function start() {
  const response = await fetch('./visit.json');
  sample = await response.json();
  for (const [key,[title]] of Object.entries(sources)) {
    if (key === 'update') continue;
    const tab = button(title,() => showSource(key));
    tab.dataset.key = key;
    $('sources').append(tab);
  }
  $('editor').oninput = e => {
    input[active] = e.target.value;
    $('length').textContent = input[active].length+' 字';
    sync();
  };
  $('update').oninput = e => {input.update = e.target.value; sync();};
  $('example').onclick = () => {
    const demo = '邱主任补充：资料清单改到周四上午发我。吕师傅确认，进水口实测水深 8 米。';
    if (!input.update.includes(demo)) input.update = [input.update,demo].filter(Boolean).join('\n');
    $('update').value = input.update;
    $('update').focus();
    sync();
  };
  $('restore').onclick = () => {
    if (JSON.stringify(input) === JSON.stringify(sample) || confirm('恢复示例将清除本次编辑，是否继续？')) reset();
  };
  $('close').onclick = () => $('modal').close();
  $('about').onclick = () => openDialog('沧汀水下科技 · 销售边界',`${product}\n\n业务时间固定在 2026 年 12 月 22 日拜访后，所有时间均为北京时间。录音内时间码不是钟点，说话人编号为自动生成。\n\n当前仅面向砚湖水库这一场虚构拜访。每次运行以当前页面材料为准，刷新页面即恢复原始示例。`);
  $('mode').onchange = sync;
  $('run').onclick = run;
  reset();
  try {
    const config = await fetch('./api/analyze',{signal:AbortSignal.timeout(5000)});
    if (config.ok && (await config.json()).enabled) {
      $('mode').add(new Option('DeepSeek','model',true,true));
      sync();
    }
  } catch { /* 纯静态托管时只提供本地规则，不请求用户密钥。 */ }
}
start().catch(() => $('status').textContent = '材料加载失败，请刷新');
