// 阅读和编辑共用同一份材料。引用 ID 仅在一次分析快照内有效。
export const sources = {
  card: ['原项目卡', 'K'], recording: ['录音转写', 'R'],
  notes: ['销售随记', 'N'], chat: ['微信消息', 'W'], update: ['跟进补充', 'U'],
};

export const visitDate = '2026-12-22';
export const product = '汐眼 S2 是带缆水下观察机器人。标配主机、控制端、照明和可见光相机，支持录像、拍照、回看。图像声呐、特定相机、定位附件和定制工具需按项目选配。销售能登记需求，工程团队决定样机与人员排期，定制工具由研发评估。';

export function indexVisit(input) {
  const rows = [];
  let total = 0;
  for (const [source, [, prefix]] of Object.entries(sources)) {
    const text = input?.[source] ?? '';
    if (typeof text !== 'string') throw new Error('材料必须是文本');
    total += text.length;
    if (total > 20000) throw new Error('材料请控制在 20,000 字以内');
    // 一条微信的时间、发送人和正文必须一起交给模型，避免只引用一句“好”。
    const lines = text.split('\n');
    for (let i = 0; i < lines.length; i++) {
      const line = i + 1;
      let value = lines[i].trim();
      if (!value) continue;
      if (source === 'chat' && /^\d{1,2}:\d\d\s+\S+$/.test(value) && lines[i+1]?.trim()
          && !/^\d{1,2}:\d\d/.test(lines[i+1])) value += '：' + lines[++i].trim();
      rows.push({ id: prefix + line, source, line, end: i + 1, text: value });
    }
  }
  if (!rows.length) throw new Error('请先输入至少一条拜访材料');
  if (rows.length > 350) throw new Error('请合并过短的段落，最多 350 条');
  return rows;
}
