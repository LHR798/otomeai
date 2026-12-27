// POST /api/reset —— 重置会话（清消息与漂移样本，保留会话行）
const json = (d: any, s = 200) =>
  new Response(JSON.stringify(d), { status: s, headers: { 'Content-Type': 'application/json; charset=utf-8' } })

export const onRequestPost: PagesFunction<{ DB: D1Database }> = async ({ env, request }) => {
  let body: any = null
  try { body = await request.json() } catch { /* 忽略 */ }
  const sid = String(body?.sid || '').trim()
  if (!sid) return json({ error: 'sid 不能为空' }, 400)
  await env.DB.prepare('DELETE FROM messages WHERE sid=?').bind(sid).run()
  await env.DB.prepare('DELETE FROM drift_samples WHERE sid=?').bind(sid).run()
  await env.DB.prepare(
    `UPDATE sessions SET turns=0, stage=NULL, advance_signals=0, rollback_signal=0,
      summary='', recent_tics='[]', address_window='[]', last_replies='[]', updated_at=?
     WHERE id=?`
  ).bind(Date.now(), sid).run()
  return json({ ok: true, sid })
}
