// 角色元数据：与 server.py 的 CHARACTER_META 同源（已按官方设定校正代表色）
// 改这里时请同步 server.py，避免两套不一致
export const CHARACTER_META: Record<string, { color: string; tagline: string; glyph: string; game: string }> = {
  qiuyu:        { color: '#e8836b', glyph: '煜', game: '恋与深空', tagline: '浪漫炽热的天才画家 · 等过潮涨潮落' },
  lishen:       { color: '#7fb2c9', glyph: '深', game: '恋与深空', tagline: '冷静克制的心外科医生 · 极夜终会融化' },
  shenxinghui:  { color: '#a89be0', glyph: '回', game: '恋与深空', tagline: '低耗能的星间旅人 · 和星光一起守护你' },
  qinche:       { color: '#b84455', glyph: '彻', game: '恋与深空', tagline: '暗夜主导者 · 规则由你定，筹码归我' },
  xiayizhou:    { color: '#d7a25c', glyph: '昼', game: '恋与深空', tagline: '远空舰队执舰官 · 哥哥记着回家的路' },
  xiaoyi:       { color: '#6f9fd8', glyph: '逸', game: '光与夜之恋', tagline: '赛道上的传奇 · 我的终点是你身边' },
  luchen:       { color: '#c0505f', glyph: '沉', game: '光与夜之恋', tagline: '权力与契约 · 在永恒成为永恒之前' },
  qisili:       { color: '#9bd0d4', glyph: '礼', game: '光与夜之恋', tagline: '毒舌设计师 · 挑一句毛病，漏一点关心' },
  xiamingxing:  { color: '#e0a35e', glyph: '星', game: '光与夜之恋', tagline: '舞台上的少年热忱 · 遇见缪斯之后' },
  chalisu:      { color: '#a37fce', glyph: '苏', game: '光与夜之恋', tagline: '完美童话的主角 · 如此般配的我们' },
}

// 身份兜底：v1.meta.surface_job 缺失时使用（与 server.py 口径一致）
export const IDENTITY_FALLBACK: Record<string, string> = {
  qiuyu: '天才艺术家', lishen: '心脏外科医生', shenxinghui: '深空猎人', qinche: '暗点首领', xiayizhou: '远空舰队执舰官',
  xiaoyi: '赛车手', luchen: '万甄集团 CEO', qisili: '顶级设计师', xiamingxing: '音乐剧演员', chalisu: '烧伤整形科医生',
}
export const CHARACTER_IDS = Object.keys(CHARACTER_META)

// 官方可核验元素：卡面「官方元素」标签用，便于对照官网核对
export const CANON: Record<string, { color: string; flower: string; job: string; talent?: string; note?: string }> = {
  qiuyu:       { color: '深海珊瑚红', flower: '嘉兰百合', job: '天才艺术家', talent: '火 / 潮汐' },
  lishen:      { color: '冰蓝（依官方元素配画面色，非公布代表色）', flower: '白茉莉', job: '心脏外科医生', talent: '冰' },
  shenxinghui: { color: '星河紫', flower: '星辰花', job: '深空猎人', talent: '光' },
  qinche:      { color: '红黑', flower: '曼陀罗', job: '暗点首领', note: '黑羽 / 乌鸦 / 石榴' },
  xiayizhou:   { color: '琥珀金（依官方元素配画面色，非公布代表色）', flower: '海棠', job: '执舰官', talent: '引力', note: '纸鹤 / 苹果' },
  xiaoyi:      { color: '深蓝', flower: '—', job: '赛车手', note: '深蓝火焰 / 黑白格旗' },
  luchen:      { color: '红色', flower: '—', job: '万甄集团 CEO', talent: '幻惑之瞳' },
  qisili:      { color: '青 #9bd0d4', flower: '昙花', job: '顶级设计师', note: '灵族九尾狐' },
  xiamingxing: { color: '橙色', flower: '—', job: '音乐剧演员', talent: '通灵' },
  chalisu:     { color: '紫色', flower: '—', job: '烧伤整形科医生', note: '未婚夫 / 真空' },
}
