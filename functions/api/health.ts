// GET /api/health —— 运行环境与验收基准
// 注意：只返回端点与模型名，绝不下发任何 Key
const json = (d: any, s = 200) =>
  new Response(JSON.stringify(d), { status: s, headers: { 'Content-Type': 'application/json; charset=utf-8' } })

const PRESETS: Record<string, any> = {
  doubao: { label: '豆包 · 火山引擎', endpoint: 'https://ark.cn-beijing.volces.com/api/v3/chat/completions', model: 'doubao-seed-character-260628' },
  kimi: { label: 'Kimi · 月之暗面', endpoint: 'https://api.moonshot.cn/v1/chat/completions', model: 'moonshot-v1-8k' },
  deepseek: { label: 'DeepSeek', endpoint: 'https://api.deepseek.com/chat/completions', model: 'deepseek-chat' },
  zhipu: { label: '智谱 · CharGLM-4（角色扮演专用）', endpoint: 'https://open.bigmodel.cn/api/paas/v4/chat/completions', model: 'charglm-4' },
  'zhipu-glm': { label: '智谱 · GLM-4.7-Flash（免费）', endpoint: 'https://open.bigmodel.cn/api/paas/v4/chat/completions', model: 'glm-4.7-flash' },
  'zhipu-flash': { label: '智谱 · GLM-4-Flash（免费·稳）', endpoint: 'https://open.bigmodel.cn/api/paas/v4/chat/completions', model: 'glm-4-flash' },
}

export const onRequestGet: PagesFunction<{
  DB?: D1Database; PROVIDER?: string; API_KEY?: string; MODEL?: string
}> = ({ env }) => {
  const hasSiteKey = !!(env.API_KEY && env.PROVIDER)
  return json({
    demo: !hasSiteKey,
    characters: 10,
    provider: hasSiteKey ? env.PROVIDER : 'demo',
    model: hasSiteKey ? (env.MODEL || '') : '',
    presets: PRESETS,
    runtime: 'cloudflare-pages-functions',
    plan: 'A',
    // 前端 showInsight 读取的验收基准（与 tools 产出一致）
    insight: {
      characters: 10,
      quotes_total: 205,
      evaluation: { cases: 108, pass_rate: 1.0 },
      blind_test: { quotes: 25, top1_rate: 0.6, top3_rate: 0.76, baseline: 0.1 },
      ab: { avg_coverage_v2: 2.99, avg_v2_chars: 1015 },
      fingerprints: { pairs: 45, unique_total: 168 },
      corpus_tickets: { P0: 3, P1: 5, P2: 2 },
      note: '数据来自本地评测报告；部署版不含六维生成后拦截',
    },
  })
}
