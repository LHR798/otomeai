// POST /api/profile —— 更新用户侧变量（含阶段覆盖）
// POST /api/reset  —— 重置会话（清消息与漂移样本，保留会话行）
import { loadSession, saveSession } from '../lib/sessionStore'

const json = (d: any, s = 200) =>
  new Response(JSON.stringify(d), { status: s, headers: { 'Content-Type': 'application/json; charset=utf-8' } })

function sanitize(p: any) {
  if (!p || typeof p !== 'object') return {}
  return {
    nickname: typeof p.nickname === 'string' ? p.nickname.slice(0, 40) : '',
    address_pref: typeof p.address_pref === 'string' ? p.address_pref.slice(0, 40) : '',
    forbidden_topics: Array.isArray(p.forbidden_topics)
      ? p.forbidden_topics.filter((x: any) => typeof x === 'string').slice(0, 20) : [],
    stage_override: typeof p.stage_override === 'string' ? p.stage_override.slice(0, 20) : '',
  }
}

export const onRequestPost: PagesFunction<{ DB: D1Database }> = async ({ env, request }) => {
  let body: any = null
  try { body = await request.json() } catch { return json({ error: '请求体不是合法 JSON' }, 400) }
  const sid = String(body?.sid || '').trim()
  if (!sid) return json({ error: 'sid 不能为空' }, 400)

  const row = await env.DB.prepare('SELECT cid FROM sessions WHERE id=?').bind(sid).first()
  if (!row) return json({ error: '会话不存在或已过期' }, 404)

  const s = await loadSession(env.DB, sid, String(row.cid))
  // 只接受白名单字段，拒绝任何非预期类型（上轮 bug：脏值让后续每轮聊天崩）
  s.profile = sanitize(body)
  if (s.profile.stage_override) s.stage = s.profile.stage_override
  await saveSession(env.DB, s)
  return json({ ok: true, stage: s.stage, profile: s.profile })
}
