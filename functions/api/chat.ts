// POST /api/chat  —— 方案 A 主链路
// 自带 API > 站点环境变量 > 演示模式；Key 只在服务端，前端永远拿不到
// 注意：方案 A 不做生成后六维拦截（需 JS 重写），verdict 由上游可用性推导，
//       前端诊断面板会照常显示，但 score 不代表六维实测分。

import { loadSession, saveSession, appendMessage, loadHistory, pushDrift } from '../lib/sessionStore'
import { assemble, callUpstream, resolveUpstream } from '../lib/assemble'
import { resolveStage } from '../lib/router'
import { V1, REFINED, ROUTING } from '../lib/data'

interface Env {
  DB: D1Database
  PROVIDER?: string
  API_KEY?: string
  API_BASE?: string
  MODEL?: string
  SESSION_TTL?: string
}

const json = (d: any, status = 200) =>
  new Response(JSON.stringify(d), { status, headers: { 'Content-Type': 'application/json; charset=utf-8' } })

async function readJson<T>(req: Request): Promise<T | null> {
  try { return (await req.json()) as T } catch { return null }
}

/** 演示回复：本地模板，不调上游。对应 Python 的演示模式。 */
function demoReply(cid: string, refined: any, session: any): string {
  const acts: Record<string, string[]> = {
    qiuyu: ['把画笔搁下，看向窗外那片海。', '指尖还沾着一点钴蓝。', '把调色盘推到一边，抬头看你。'],
    lishen: ['摘下手套，指尖在纸面停了一瞬。', '把听诊器绕回颈后。', '抬眼，语速放慢了半拍。'],
    shenxinghui: ['把星图册合上，光落了满桌。', '指尖点过纸上的星轨。', '侧头，像在听很远的声音。'],
    qinche: ['把杯子转了半圈。', '指尖敲了一下桌面。', '停下动作，视线压过来。'],
    xiayizhou: ['把飞行日志扣上。', '抬手理了理袖口。', '目光落在远处那条跑道上。'],
    xiaoyi: ['把格纹旗折好放在膝上。', '指尖蹭过方向盘的皮纹。', '偏头看了你一眼。'],
    luchen: ['把茶盏推到桌沿。', '指节在桌面轻叩一下。', '抬眼，笑意很浅。'],
    qisili: ['把皮尺绕回腕上。', '眼皮都没抬，笔尖顿了一下。', '把布料样卡翻过一页。'],
    xiamingxing: ['把吉他弦按住，声音停了。', '转身，聚光灯跟着偏过来。', '笑出声，手还悬在半空。'],
    chalisu: ['把香槟杯举到光里。', '指尖理了下领结。', '微微欠身，笑得张扬。'],
  }
  const pool = acts[cid] || ['停下手边的事，看向你。']
  return pool[session.turns % pool.length]
}

export const onRequestPost: PagesFunction<Env> = async ({ env, request }) => {
  const body = await readJson<{ sid?: string; text?: string; api?: any }>(request)
  const text = (body?.text || '').trim()
  if (!text) return json({ error: 'text 不能为空' }, 400)

  const sid = body?.sid
  if (!sid) return json({ error: 'sid 不能为空' }, 400)

  // 角色 id 从会话取；新会话须先 POST /api/session
  const existing = await env.DB.prepare('SELECT cid FROM sessions WHERE id=?').bind(sid).first()
  if (!existing) return json({ error: '会话不存在或已过期，请重新进入角色' }, 404)
  const cid = String(existing.cid)

  const v1 = V1[cid], refined = REFINED[cid]
  if (!v1 || !refined) return json({ error: `角色 ${cid} 人设文件缺失` }, 500)

  const ttl = Number(env.SESSION_TTL || 21600)
  const session = await loadSession(env.DB, sid, cid, ttl)

  // 用户侧信号累计（对应 Session.observe_user）
  const hot = ['喜欢', '答应', '想你', '在一起', '不走了', '约定', '抱', '亲']
  const cold = ['保持距离', '生疏', '别这样', '不熟', '别叫我']
  if (hot.some(k => text.includes(k))) session.advance_signals += 1
  if (cold.some(k => text.includes(k))) session.rollback_signal = 1
  session.turns += 1
  await appendMessage(env.DB, sid, 'user', text)

  const history = await loadHistory(env.DB, sid, 6)
  const ctx = await assemble(env, cid, v1, refined, session, text, history)

  const level = ROUTING?.confidence?.characters?.[cid]?.level || 'medium'
  const up: any = resolveUpstream(env, body?.api)
  let reply: string
  let verdict = 'pass'
  let score = 100
  let upstreamNote = ''

  if (up.source === 'demo') {
    reply = demoReply(cid, refined, session)
    verdict = 'demo'
    score = 0
    upstreamNote = '演示模式（本地模板）'
  } else if (up.error) {
    // 自带 Key 配置不全：明确报错，不静默降级到站点额度
    return json({ error: up.error, verdict: 'config_error' }, 400)
  } else {
    const r = await callUpstream(up, ctx.messages)
    if (!r.ok) {
      // 上游失败也不回落演示，避免用户以为自己的 Key 生效了
      return json({ error: r.error || '上游调用失败', verdict: 'upstream_error',
        source: up.source }, 502)
    }
    reply = r.text!
    upstreamNote = `${up.source} · ${up.model}`
    // 方案 A 的轻量判定：只检明显破绽，替代完整六维
    const bad = ['作为人工智能', '我是一个AI', '希望这些能帮到你', '有什么可以帮您']
    if (bad.some(b => reply.includes(b))) { verdict = 'reject'; score = 20 }
    else if (reply.length > 400) { verdict = 'rewrite'; score = 72 }
  }

  await appendMessage(env.DB, sid, 'assistant', reply)

  // 口癖 / 称呼窗口（对应 Session.observe_reply）
  const tics: string[] = v1.speech?.verbal_tics || []
  const hitTic = tics.find((t: string) => reply.includes(t)) || ''
  session.recent_tics = [...session.recent_tics, hitTic].slice(-4)
  const addr: string[] = v1.speech?.address_user || []
  const hitAddr = addr.find((a: string) => a.length > 1 && reply.includes(a)) || ''
  session.address_window = [...session.address_window, hitAddr].slice(-6)
  session.last_replies = [...session.last_replies, reply].slice(-4)

  // 漂移趋势：方案 A 用回复长度与意象命中做粗粒度归属度代理
  const pool: string[] = refined?.fingerprints?.unique_words || refined?.imagery_pool || []
  const hits = pool.filter(w => reply.includes(w)).length
  const proxy = pool.length ? Math.min(1, hits / 2) : 0.5
  await pushDrift(env.DB, sid, proxy)
  session.stage = ctx.stage
  await saveSession(env.DB, session)

  return json({
    reply,
    sid,
    state: { stage: ctx.stage, turns: session.turns },
    debug: {
      intent: ctx.intent,
      stage: ctx.stage,
      verdict,
      score,
      source: up.source,
      model: up.source === 'demo' ? '' : up.model,
      systemLen: ctx.systemLen,
      flags: ctx.flags,
      // 以下字段供前端诊断面板直接显示，避免 undefined
      stage_reason: up.source === 'demo' ? '演示模式' : '用户行为累计判定',
      confidence_level: level,
      few_shot_pairs: Math.max(0, (ctx.messages.length - 2 - history.length) / 2),
      intent_score: null,
      system_chars: ctx.systemLen,
      history_messages: history.length,
      attempts: [{ round: 1, verdict, total: score }],
      api_source: up.source,
      api_provider: up.source === 'user' ? (body?.api?.provider || 'custom') : (env.PROVIDER || ''),
      api_model: up.source === 'demo' ? null : up.model,
      demo: up.source === 'demo',
      summarized: false,
      fallback_used: false,
      note: upstreamNote,
      layer: '方案A · Pages Functions + D1（无生成后六维拦截）',
    },
    // 前端 renderDiag 可能读取的兼容字段
    meta: { intent: ctx.intent, stage: ctx.stage, verdict, score },
  })
}
