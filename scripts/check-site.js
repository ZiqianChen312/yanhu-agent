// 只访问指定站点，不读取或传送本机密钥。部署后使用不带登录态的请求验收。
import assert from 'node:assert/strict';
import visit from '../public/visit.json' with {type:'json'};

const site = new URL(process.argv[2] ?? 'http://127.0.0.1:3180');
assert.ok(site.protocol==='https:' || ['127.0.0.1','localhost'].includes(site.hostname),'公网必须使用 HTTPS');
assert.ok(!site.username && !site.password && !site.search && site.pathname==='/', '请提供站点根地址，不要包含令牌或查询串');
async function get(path,body) {
  const res = await fetch(new URL(path,site), {
    redirect:'error',signal:AbortSignal.timeout(body?96000:12000),
    ...(body ? {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)} : {}),
  });
  assert.equal(res.status,200,`${path} 返回 ${res.status}，请检查部署权限、配置和请求限额`);
  return res;
}
assert.match(await (await get('/')).text(),/砚湖水库/);
for (const file of ['app.js','materials.js','workflow.js','state.js','style.css']) {
  const res=await get('/'+file);
  assert.match(res.headers.get('content-type'),file.endsWith('.css')?/css/:/javascript/);
}
assert.deepEqual(await (await get('/visit.json')).json(),visit,'线上材料版本与仓库不同');
console.log('✓ 首页、资源和原始材料无需登录即可读取');
assert.equal((await (await get('/api/analyze')).json()).enabled,true,'服务端没有启用模型');
console.log('✓ 分析接口已启用');
if (process.argv.includes('--live')) {
  const update='贺旭：估算先不用发了，等我确认范围再联系，暂时不用回复。';
  const result=await (await get('/api/analyze',{...visit,update})).json();
  assert.ok(result.changes.some(x=>x.key==='partner' && x.after==='暂停'));
  assert.ok(![...result.actions,...result.drafts].some(x=>x.to==='partner'),'暂停后仍建议联系代理');
  assert.ok(result.drafts.some(x=>x.to==='owner' && /^邱主任/.test(x.text)),'业主草稿缺失，请核查生成结果');
  console.log('✓ 真实重跑：保留业主草稿，停止代理跟进');
} else console.log('未调用模型；加 --live 可运行一次付费分析。');
