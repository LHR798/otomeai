// POST /api/session —— 进入角色，建/取会话
import { loadSession, saveSession, loadHistory } from '../lib/sessionStore'
import { resolveStage } from '../lib/router'
import { REFINED } from '../lib/data'

const json = (d: any, s = 200) =>
  new Response(JSON.stringify(d), { status: s, headers: { 'Content-Type': 'application/json; charset=utf-8' } })

export const onRequestPost: PagesFunction<{ DB: D1Database }> = async ({ env, request }) => {
  let body: any = null
  try { body = await request.json() } catch { /* 忽略 */ }
  const cid = String(body?.cid || '').trim()
  if (!cid) return json({ error: 'cid 不能为空' }, 400)

  const refined = REFINED[cid]
  if (!refined) return json({ error: `角色 ${cid} 不存在` }, 404)

  const profile = body?.profile && typeof body.profile === 'object' ? body.profile : {}
  // 校验 profile 字段类型：上轮 bug —— 脏 profile 会让每轮聊天崩在 join
  const safeProfile = {
    nickname: typeof profile.nickname === 'string' ? profile.nickname.slice(0, 40) : '',
    address_pref: typeof profile.address_pref === 'string' ? profile.address_pref.slice(0, 40) : '',
    forbidden_topics: Array.isArray(profile.forbidden_topics)
      ? profile.forbidden_topics.filter((x: any) => typeof x === 'string').slice(0, 20) : [],
    stage_override: typeof profile.stage_override === 'string' ? profile.stage_override.slice(0, 20) : '',
  }

  const ttl = Number(env.SESSION_TTL || 21600)
  const s = await loadSession(env.DB, body?.sid, cid, ttl)
  s.profile = safeProfile
  s.stage = resolveStage(refined, s.turns, s.advance_signals,
    !!s.rollback_signal, safeProfile.stage_override || null)
  await saveSession(env.DB, s)

  const history = await loadHistory(env.DB, s.id, 20)
  return json({ sid: s.id, cid, turns: s.turns, stage: s.stage, history })
}
