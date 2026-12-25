import {runAgent} from '../lib/agent.js';
import {indexVisit} from '../public/materials.js';

// 只限制当前进程中的推理请求；公开部署还需要在托管端单独设限与预算。
let busy = 0;
let requests = [];

async function bodyOf(req) {
  if (req.body !== undefined) return typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
  let body = '';
  req.setEncoding('utf8');
  for await (const part of req) {
    body += part;
    if (body.length > 90000) throw new Error('输入过长');
  }
  return JSON.parse(body);
}

export default async function handler(req, res) {
  const send = (status, result) => {
    res.writeHead(status, {'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});
    res.end(JSON.stringify(result));
  };
  const enabled = Boolean(process.env.DEEPSEEK_API_KEY?.trim());
  if (req.method === 'GET') return send(200, {enabled});
  if (req.method !== 'POST') return send(405, {error:'请求方法错误'});
  if (!enabled) return send(503, {error:'服务端未配置模型'});
  if (!req.headers['content-type']?.startsWith('application/json')) return send(415,{error:'只支持 JSON'});
  if (req.headers['sec-fetch-site'] === 'cross-site') return send(403,{error:'请从本站提交'});
  let input;
  try {
    input = await bodyOf(req);
    indexVisit(input);
  } catch {
    return send(400, {error:'请检查材料格式、长度及内容'});
  }
  requests = requests.filter(t => Date.now()-t < 60000);
  if (busy >= 2 || requests.length >= 8) return send(429,{error:'请求较多，请稍后重试'});
  busy++;
  requests.push(Date.now());
  try {
    return send(200, await runAgent(input));
  } catch {
    // 不向客户端透传第三方响应、密钥或客户材料。
    return send(502, {error:'本次未取得有效的模型结果，请重试'});
  } finally {
    busy--;
  }
}
