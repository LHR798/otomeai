// prompt 组装：对应 Python runtime/assemble.py 的 build()/_system()/_few_shot()
// 方案 A 保留：分层 system + 动态 few-shot + 用户侧变量 + 防复读/漂移动态约束
// 方案 A 不含：六维生成后拦截、跨轮归属度校准、滚动摘要压缩（需 JS 重写或 Python Worker）

import { ROUTING } from './data'
import { matchIntent, resolveStage, Refined } from './router'
import { SessionRow, ticBlocked, addressBlocked, driftConstraint, loadDriftWindow } from './sessionStore'

export interface CharacterV1 {
  system_prompt: string
  few_shot: { user: string; assistant: string }[]
  canon_quotes: string[]
  speech: { verbal_tics: string[]; address_user: string[] }
}

export interface AssembleCtx {
  messages: { role: string; content: string }[]
  stage: string
  intent: string | null
  systemLen: number
  flags: string[]
}

export function runtimeDefaults(): any {
  return ROUTING.runtime_defaults || {}
}

function short(s: string): string {
  return (s || '').replace(/每轮/g, '').replace(/，/g, ' ').trim()
}

/** 置信度策略：与 Python 同源，取自 characters/_routing.json */
function policyOf(refined: any, cid: string) {
  const r = ROUTING?.confidence
  const conf = r?.characters?.[cid]
  const level: string = conf?.level || 'medium'
  const base = r?.levels?.[level] || {}
  const ov = r?.policy_override?.[cid]
  return { level, ...base, ...(ov || {}) }
}

export function buildSystem(
  cid: string, v1: CharacterV1, refined: Refined,
  session: SessionRow, intent: string | null, driftScores: number[]
): { system: string; flags: string[] } {
  const L = refined.prompt_layers
  const policy = policyOf(refined, cid)
  const flags: string[] = []
  const stage = session.stage || resolveStage(refined, session.turns,
    session.advance_signals, !!session.rollback_signal,
    session.profile?.stage_override)

  const parts: string[] = [L.base, L.stage?.[stage] || '', L.guard || '']

  const scene = intent ? L.scene?.[intent] : null
  if (scene) {
    let s = scene
    if (policy.scene_strength === 'reinforced') {
      const p = refined.speech_params || {}
      const sl = p.sentence_len_chars || [0, 0]
      const ts = p.turn_sentences || [0, 0]
      const q = p.punctuation?.question
      const e = p.punctuation?.exclamation
      s += `\n（语域提醒：单句 ${sl[0]}–${sl[1]} 字，每轮 ${ts[0]}–${ts[1]} 句；` +
        `问号${short(q || '')}，叹号${short(e || '')}。只用本角色意象池与比喻域。）`
    }
    parts.splice(2, 0, s)
    flags.push(`scene:${intent}`)
  }

  if (policy.extra_guard) parts[parts.length - 1] = parts[parts.length - 1] + ' ' + policy.extra_guard

  // 语气锚点：仅高置信度角色注入，弱证据角色不注入（防止背诵拼接）
  if (policy.inject_quote_hint && v1.canon_quotes?.length) {
    const anchors = v1.canon_quotes.slice(0, 3).map(q => `「${q}」`)
    if (anchors.length) {
      parts.splice(1, 0, '【语气校准】以下仅用于校准节奏与意象，不得整句照搬：\n' + anchors.join('\n'))
      flags.push('quote_hint')
    }
  }

  if (session.summary) parts.push('【此前发生的事（摘要）】' + session.summary)

  const pf = session.profile || {}
  const bits: string[] = []
  if (pf.nickname) bits.push(`她的名字是「${pf.nickname}」，称呼她时优先用这个名字`)
  if (pf.address_pref) bits.push(`称呼偏好：${pf.address_pref}（与角色习惯不冲突时才使用）`)
  if (pf.forbidden_topics?.length) bits.push('不要主动提起：' + pf.forbidden_topics.join('、'))
  if (pf.stage_override) bits.push(`关系阶段按用户设定为「${pf.stage_override}」`)
  if (bits.length) parts.push('【关于她】' + bits.join('；') + '。')

  const dyn: string[] = []
  if (ticBlocked(session.recent_tics)) { dyn.push('本轮不要再用上一轮那句口癖。'); flags.push('tic_block') }
  const maxAddr = refined?.speech_params?.max_address_per_turn ?? 2
  if (addressBlocked(session.address_window, Number(maxAddr))) {
    dyn.push('本轮不要以专属称呼开头，换一种起句方式。'); flags.push('address_block')
  }
  const dg = driftConstraint(driftScores)
  if (dg) { dyn.push(dg); flags.push('drift_guard') }
  if (dyn.length) parts.push('【本轮动态约束】' + dyn.join(' '))

  return { system: parts.filter(p => p && p.trim()).join('\n\n'), flags }
}

function fewShot(v1: CharacterV1, refined: any, cid: string, intent: string | null) {
  const policy = policyOf(refined, cid)
  const n: number = Number(policy.few_shot_count ?? 2)
  const mapping = ROUTING?.dynamic_few_shot?.mapping?.[cid] || {}
  const idxs: number[] = intent && mapping[intent] ? [...mapping[intent]] : []
  for (let i = 0; i < (v1.few_shot || []).length; i++) {
    if (idxs.length >= n) break
    if (!idxs.includes(i)) idxs.push(i)
  }
  const max = Number(ROUTING?.dynamic_few_shot?.max_pairs ?? 6)
  const out: { role: string; content: string }[] = []
  for (const i of idxs.slice(0, max)) {
    const p = v1.few_shot?.[i]
    if (p) out.push({ role: 'user', content: p.user }, { role: 'assistant', content: p.assistant })
  }
  return out
}

export async function assemble(
  env: any, cid: string, v1: CharacterV1, refined: Refined,
  session: SessionRow, userText: string, history: { role: string; content: string }[]
): Promise<AssembleCtx> {
  const defaults = runtimeDefaults()
  const hit = matchIntent(userText, refined.intent_routes?.routes || [],
    Number(defaults.intent_match_threshold ?? 0.35))
  const intent = hit?.intent ?? null
  const driftScores = await loadDriftWindow(env.DB, session.id)
  const { system, flags } = buildSystem(cid, v1, refined, session, intent, driftScores)

  const messages: { role: string; content: string }[] = [{ role: 'system', content: system }]
  messages.push(...fewShot(v1, refined, cid, intent))
  messages.push(...history)
  messages.push({ role: 'user', content: userText })

  return {
    messages,
    stage: session.stage || resolveStage(refined, session.turns,
      session.advance_signals, !!session.rollback_signal, session.profile?.stage_override),
    intent,
    systemLen: system.length,
    flags,
  }
}

/** 自带 API > 站点环境变量 > 演示模式。Key 只在服务端使用，绝不下发前端。 */
export function resolveUpstream(env: any, userApi?: any) {
  const presets: Record<string, { endpoint: string; model: string }> = {
    doubao: { endpoint: 'https://ark.cn-beijing.volces.com/api/v3/chat/completions', model: 'doubao-seed-character-260628' },
    kimi: { endpoint: 'https://api.moonshot.cn/v1/chat/completions', model: 'moonshot-v1-8k' },
    deepseek: { endpoint: 'https://api.deepseek.com/chat/completions', model: 'deepseek-chat' },
    zhipu: { endpoint: 'https://open.bigmodel.cn/api/paas/v4/chat/completions', model: 'charglm-4' },
    'zhipu-glm': { endpoint: 'https://open.bigmodel.cn/api/paas/v4/chat/completions', model: 'glm-4.7-flash' },
    'zhipu-flash': { endpoint: 'https://open.bigmodel.cn/api/paas/v4/chat/completions', model: 'glm-4-flash' },
  }
  const siteProvider = env.PROVIDER || ''
  const siteKey = env.API_KEY || ''
  const siteBase = presets[siteProvider]

  // 前端 localStorage 存的是 api_key；同时兼容 key / apiKey 两种写法
  const userKey = userApi?.api_key || userApi?.key || userApi?.apiKey || ''
  // 只要前端传了 api 对象（说明用户启用了自带 API），就必须严格按它走，
  // 不能因为字段名差异或缺字段就静默回落到站点额度/演示模式
  if (userApi && typeof userApi === 'object') {
    if (!userKey) return { error: '自带 API 配置缺少 API Key（请重新在 API 窗口保存一次）', source: 'user' as const }
    const ep = userApi.endpoint || presets[userApi.provider]?.endpoint || ''
    const model = userApi.model || presets[userApi.provider]?.model || ''
    if (!/^https:\/\//.test(ep) && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(ep)) {
      return { error: '自带 API 的 Endpoint 不合法（需 https:// 或本机 http://localhost / 127.0.0.1）', source: 'user' as const }
    }
    if (!model) return { error: '自带 API 缺少 Model', source: 'user' as const }
    return { endpoint: ep, model, key: userKey, provider: userApi.provider || 'custom',
      source: 'user' as const }
  }
  if (siteKey && siteBase) {
    return { endpoint: env.API_BASE || siteBase.endpoint, model: env.MODEL || siteBase.model,
      key: siteKey, source: 'site' as const }
  }
  return { source: 'demo' as const }
}

export async function callUpstream(
  up: any, messages: any[], maxTokens = 600
): Promise<{ ok: boolean; text?: string; status?: number; error?: string }> {
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), 30000)
  try {
    const r = await fetch(up.endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${up.key}` },
      // GLM 系列默认 max_tokens 可达 65536，不显式限制会写出长篇并抬高成本
      body: JSON.stringify({ model: up.model, messages, temperature: 0.8,
        max_tokens: maxTokens, stream: false }),
      signal: ctrl.signal,
    })
    const raw = await r.text()
    if (!r.ok) return { ok: false, status: r.status, error: `上游 ${r.status}: ${raw.slice(0, 300)}` }
    try {
      const j = JSON.parse(raw)
      const m = j?.choices?.[0]?.message || {}
      const t = m.content ?? j?.choices?.[0]?.text ?? ''
      if (t) return { ok: true, text: String(t).trim() }
      // thinking 模型可能只给 reasoning_content 而 content 为空
      if (m.reasoning_content) return { ok: false,
        error: '模型只返回了思考过程（reasoning_content）。角色对话请改用 charglm-4 / glm-4.7-flash 等非思考模型' }
      return { ok: false, error: '上游返回体无内容' }
    } catch {
      return { ok: false, error: '上游返回非 JSON' }
    }
  } catch (e: any) {
    return { ok: false, error: e?.name === 'AbortError' ? '上游超时（30s）' : String(e?.message || e) }
  } finally {
    clearTimeout(timer)
  }
}
