// 全部为独立编写的虚构消息，不继承 visit.json 中的对话、便签或录音。
const owner = '12 月 22 日｜邱主任（砚湖水库运行中心）';
const partner = '12 月 22 日｜贺旭（沅砺工程）';
const review = '查坝就把接缝跟上回的照片逐个对上。明天上午给我资料和到场人员清单。';
const price = '查坝先估一项，进水口清理看不准就空着。周四下午给我估算。';
const room = '原片放资料室，整套不准外发。';
const header = '业主单位　砚湖水库运行中心 邱主任、吕师傅\n代理单位　沅砺工程 贺旭';
export const cases = [
  {id:'H01', name:'一条消息中切换两个项目', input:{
    chat:`${partner}\n18:01 贺旭\n望桐桥7号墩那张表作废。砚湖查坝给个估价，周三晚上给我，清理费先空着。`,
  }, partner:['12月23日晚上','W2']},
  {id:'H02', name:'代理已经发来框架附件', input:{
    card:header, notes:'维修框架的服务范围，待问贺工。',
    chat:`${partner}\n18:10 贺旭\n${price}\n18:18 贺旭\n维修框架的服务清单我发过来了，你先照附件核一遍，没列查坝。`,
  }, partner:['12月24日下午','W2']},
  {id:'H03', name:'已知年份和点位，不再重复打听', input:{
    chat:`${owner}\n18:05 邱主任\n${review}\n18:08 邱主任\n就看2024年拍的东侧三号接缝。${room}`,
  }, owner:['12月23日上午','W2']},
  {id:'H04', name:'新范围取代旧录音', input:{
    card:header, recording:'00:10 邱主任 进水口那团东西也想看，接缝得跟上次对着看。',
    chat:`${owner}\n18:40 邱主任\n${review}\n18:47 邱主任\n这回只复查坝面接缝。进水口另找人，你们的单子里不要提。`,
  }, owner:['12月23日上午','W2']},
  {id:'H05', name:'局部截图可用，整套仍受限', input:{
    chat:`${owner}\n17:50 邱主任\n${review}\n17:52 邱主任\n${room}只有去字的局部截图能发，我让小方处理。`,
  }, owner:['12月23日上午','W2']},
  {id:'H06', name:'暂停又恢复，另一方不变', input:{
    chat:`${owner}\n17:06 邱主任\n${review}\n${partner}\n17:20 贺旭\n${price}`,
    update:'贺旭：估算暂停。\n贺旭：估算恢复，改到下周二上午，清理先留空。',
  }, owner:['12月23日上午','W2'], partner:['12月29日上午','U2']},
  {id:'H07', name:'无署名转述不覆盖直接要求', input:{
    chat:`${owner}\n18:01 邱主任\n后天中午给我接缝资料清单，列上要谁到场。${room}`,
    update:'群聊摘录：单子先不用发了，也许是发错群了。',
  }, owner:['12月24日中午','W2']},
  {id:'H08', name:'缺少上下文，便签里只有猜测', input:{
    notes:'那份清单是样机配件吗？要报价单吗？',
    chat:`${owner}\n19:03 邱主任\n刚在电梯里说的那份清单，星期五上午给我就好。`,
  }, owner:['12月25日上午','W2']},
  {id:'H09', name:'业主单独叫停，代理仍需跟进', input:{
    card:header, chat:`${owner}\n17:11 邱主任\n${review}\n17:16 邱主任\n资料清单暂停，等我消息。\n${partner}\n17:30 贺旭\n${price}`,
  }, partner:['12月24日下午','W7']},
  {id:'H10', name:'班组纠正小数水深，两条线同时跟进', input:{
    card:header, notes:'进水口杂物挂住了，位置不清楚。',
    chat:`${owner}\n18:08 邱主任\n${review}\n${partner}\n18:09 贺旭\n${price}`,
    update:'吕师傅：进水口实测水深6.5米。\n吕师傅：前面手抄错了，进水口实测水深5.6米。',
  }, owner:['12月23日上午','W2'], partner:['12月24日下午','W5']},
];
