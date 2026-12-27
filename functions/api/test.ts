// POST /api/test —— 测试自带 API 连通性（Key 只在服务端使用，不透传前端）
import { callUpstream, resolveUpstream } from '../lib/assemble'

const json = (d: any, s = 200) =>
  new Response(JSON.stringify(d), { status: s, headers: { 'Content-Type': 'application/json; charset=utf-8' } })

export const onRequestPost: PagesFunction = async ({ env, request }) => {
  let body: any = null
  try { body = await request.json() } catch { /* 忽略 */ }
  const up: any = resolveUpstream(env, body?.api)
  if (up.source === 'demo') return json({ ok: false, error: '未配置 API' }, 400)
  if (up.error) return json({ ok: false, error: up.error }, 400)

  const t0 = Date.now()
  const r = await callUpstream(up, [
    { role: 'system', content: '你是连通性探针，只回复两个字符：OK' },
    { role: 'user', content: 'ping' },
  ])
  const ms = Date.now() - t0
  if (!r.ok) return json({ ok: false, error: r.error, status: r.status, ms }, 502)
  return json({ ok: true, ms, model: up.model, source: up.source, echo: (r.text || '').slice(0, 40) })
}
