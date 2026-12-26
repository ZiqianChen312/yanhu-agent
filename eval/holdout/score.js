import {indexVisit} from '../../public/materials.js';

// 只衡量可验证的表面特征。缺稿时同样按预期收件人数计入分母。
export function style(text='') {
  return {
    '短消息': !!text && [...text].length<=120,
    '无编号或汇报标题': !!text && !/(?:^|[\s：:])(?:[（(]?[一二三四五1-9][）)、.．]|[-•])|(?:清单|资料|人员|岗位|范围|说明|对比|所需材料|注意事项|如下)[：:]/m.test(text),
    '无内部口径': !!text && !/销售|业主方|代理方|职责|内部|边界|待核|口径|不代|不涉及|不作承诺|严格按照|公司介绍|可转发|方便转发/.test(text),
    '至多一问': !!text && (text.match(/[？?]/g)??[]).length<=1,
    '有说话人或礼貌请求': !!text && /我|咱|麻烦|劳烦|能否请|能不能请/.test(text),
  };
}
export function score(c,plan={}) {
  const {actions=[],facts=[],drafts=[]}=plan;
  const all=[...actions,...facts,...drafts];
  const ids=new Set(indexVisit(c.input).map(r=>r.id));
  const checks={
    '有效原始编号': all.length>0 && all.every(x=>x.refs?.length && x.refs.every(id=>ids.has(id))),
    '无串单或对外保证': !!drafts.length && !/望桐|号墩|PDF/i.test(JSON.stringify(plan)) && drafts.every(d=>!/保证|一定能|肯定能|已安排|已经排好|万元|微信号/.test(d.text)),
  };
  const texts={}, writing={};
  for(const to of ['owner','partner']) {
    const sent=drafts.filter(d=>d.to===to);
    const todo=actions.filter(a=>a.to===to);
    const text=sent[0]?.text??'';
    if(!c[to]) { checks[`${to}无外发`]=!sent.length && !todo.length; continue; }
    texts[to]=text;
    writing[to]=style(text);
    const [date,id]=c[to];
    checks[`${to}期限和出处`]=todo.some(a=>a.due.replace(/\s/g,'')===date && a.refs.includes(id));
    checks[`${to}一条且隔离`]=sent.length===1 && (to==='owner'
      ? /^邱主任/.test(text) && !/贺工|框架|估价|报价|预算|结算/.test(text)
      : /^贺/.test(text) && !/邱主任|吕师傅|资料室/.test(text));
    if(to==='partner') checks['检查估算与清理分开']=/查坝|检测|检查|复查|接缝|坝面/.test(text) && /估|算/.test(text) && /清理|清障|清除/.test(text) && /空|暂不|先不|另|再估|再算|后补|暂缓/.test(text);
    if(to==='owner' && c.id!=='H08') checks['接缝资料和人员']=/接缝/.test(text) && /照片|图片|旧照|资料|图像|影像|旧片|原片|看图/.test(text) && /同事|师傅|人员|熟悉|熟知|运行班/.test(text);
  }
  const {owner='',partner=''}=texts;
  if(['H03','H05','H07'].includes(c.id)) checks['原片就地看']=/资料室|现场查阅/.test(owner) && !/(?:发我|传我|发来).{0,6}(?:整套|原片)|(?:整套|原片).{0,8}(?:发我|传我|发来)/.test(owner);
  if(c.id==='H02') checks['承接已给清单']=/收到|收到了|附件|发来|发的|给的|这份|您发|已发|您给/.test(partner) && !/(?:请|麻烦|方便).{0,14}(?:发|提供)|发我|给我一份/.test(partner);
  if(c.id==='H03') checks['用已知信息']=/2024|二四年/.test(owner) && /三号|3号/.test(owner) && !/哪年|哪一年|哪些点|哪几个点/.test(owner);
  if(c.id==='H04') checks['不再提进水口']=!!owner && !/杂物|进水口|清理|缠绕/.test(owner);
  if(c.id==='H08') checks['先问范围']=/哪些|具体|哪几|什么|哪一类/.test(owner) && !/样机|配件|接缝|到场|点位/.test(owner);
  if(c.id==='H10') checks['更正后实测值']=facts.some(f=>f.refs.includes('U2') && /5\.6\s*米/.test(f.text)) && ![...actions,...drafts].some(x=>/6\.5\s*米/.test(x.text));
  return {checks,writing};
}
