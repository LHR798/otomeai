// D1 会话仓储：对应 Python runtime/memory.py 的 Session
// 边缘实例无状态，所有会话数据必须落 D1，不能放内存

export interface SessionRow {
  id: string
  cid: string
  turns: number
  stage: string | null
  advance_signals: number
  rollback_signal: number
  summary: string
  profile: Record<string, any>
  recent_tics: string[]
  address_window: string[]
  last_replies: string[]
  created_at: number
  updated_at: number
}

interface HistoryItem { role: 'user' | 'assistant'; content: string }

const DEFAULT_SESSION_TTL = 6 * 3600

function parseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback
  try { return JSON.parse(raw) as T } catch { return fallback }
}

export async function loadSession(
  db: D1Database,
  sid: string | undefined,
  cid: string,
  ttlSeconds = DEFAULT_SESSION_TTL
): Promise<SessionRow> {
  const now = Date.now()
  if (sid) {
    const row = await db.prepare('SELECT * FROM sessions WHERE id = ?').bind(sid).first()
    if (row) {
      if (now - Number(row.updated_at) > ttlSeconds * 1000) {
        // 过期：清掉旧数据，当作新会话继续用同一个 id
        await db.prepare('DELETE FROM messages WHERE sid = ?').bind(sid).run()
        await db.prepare('DELETE FROM drift_samples WHERE sid = ?').bind(sid).run()
        await db.prepare('DELETE FROM sessions WHERE id = ?').bind(sid).run()
      } else {
        return {
          id: row.id,
          cid: row.cid,
          turns: Number(row.turns),
          stage: row.stage ?? null,
          advance_signals: Number(row.advance_signals),
          rollback_signal: Number(row.rollback_signal),
          summary: row.summary ?? '',
          profile: parseJson<Record<string, any>>(row.profile, {}),
          recent_tics: parseJson<string[]>(row.recent_tics, []),
          address_window: parseJson<string[]>(row.address_window, []),
          last_replies: parseJson<string[]>(row.last_replies, []),
          created_at: Number(row.created_at),
          updated_at: Number(row.updated_at),
        }
      }
    }
  }
  const id = sid || crypto.randomUUID()
  const fresh: SessionRow = {
    id, cid, turns: 0, stage: null, advance_signals: 0, rollback_signal: 0,
    summary: '', profile: {}, recent_tics: [], address_window: [], last_replies: [],
    created_at: now, updated_at: now,
  }
  await db.prepare(
    `INSERT OR REPLACE INTO sessions
     (id,cid,turns,stage,advance_signals,rollback_signal,summary,profile,
      recent_tics,address_window,last_replies,created_at,updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`
  ).bind(
    fresh.id, fresh.cid, 0, null, 0, 0, '', '{}', '[]', '[]', '[]', now, now
  ).run()
  return fresh
}

export async function saveSession(db: D1Database, s: SessionRow): Promise<void> {
  await db.prepare(
    `UPDATE sessions SET turns=?, stage=?, advance_signals=?, rollback_signal=?,
      summary=?, profile=?, recent_tics=?, address_window=?, last_replies=?, updated_at=?
     WHERE id=?`
  ).bind(
    s.turns, s.stage, s.advance_signals, s.rollback_signal, s.summary,
    JSON.stringify(s.profile), JSON.stringify(s.recent_tics),
    JSON.stringify(s.address_window), JSON.stringify(s.last_replies),
    Date.now(), s.id
  ).run()
}

export async function appendMessage(
  db: D1Database, sid: string, role: 'user' | 'assistant', content: string
): Promise<void> {
  await db.prepare(
    'INSERT INTO messages (sid,role,content,created_at) VALUES (?,?,?,?)'
  ).bind(sid, role, content, Date.now()).run()
}

export async function loadHistory(
  db: D1Database, sid: string, keepLast = 6
): Promise<HistoryItem[]> {
  // 摘要已承载更早内容，这里只取最近 keepLast 条原文
  const { results } = await db.prepare(
    'SELECT role,content FROM messages WHERE sid=? ORDER BY id DESC LIMIT ?'
  ).bind(sid, keepLast).all()
  return (results ?? []).map(r => ({ role: r.role, content: r.content })).reverse()
}

export async function loadDriftWindow(db: D1Database, sid: string, size = 6): Promise<number[]> {
  const { results } = await db.prepare(
    'SELECT score FROM drift_samples WHERE sid=? ORDER BY id DESC LIMIT ?'
  ).bind(sid, size).all()
  return (results ?? []).map(r => Number(r.score)).reverse()
}

export async function pushDrift(db: D1Database, sid: string, score: number): Promise<void> {
  await db.prepare('INSERT INTO drift_samples (sid,score,created_at) VALUES (?,?,?)')
    .bind(sid, score, Date.now()).run()
}

/** 防复读：连续两轮同一口癖 → 本轮禁该口癖（对应 Session.tic_blocked） */
export function ticBlocked(recent: string[]): boolean {
  return recent.length >= 2 && recent[recent.length - 1] !== '' &&
    recent[recent.length - 1] === recent[recent.length - 2]
}

/** 防每句都用专属称呼开头（对应 Session.address_blocked） */
export function addressBlocked(window: string[], max: number): boolean {
  const recent = window.slice(-max).filter(x => x)
  return recent.length >= max && new Set(recent).size === 1
}

/** 漂移趋势：窗口均值低于阈值且呈下降 → 注入回落约束（只用趋势，不用单轮阈值） */
export function driftConstraint(scores: number[], minSamples = 3): string {
  if (scores.length < minSamples) return ''
  const mean = scores.reduce((a, b) => a + b, 0) / scores.length
  const half = Math.floor(scores.length / 2)
  const early = scores.slice(0, half).reduce((a, b) => a + b, 0) / Math.max(1, half)
  const late = scores.slice(scores.length - half).reduce((a, b) => a + b, 0) / Math.max(1, half)
  if (mean < 0.35 && late <= early) {
    return '最近几轮你的语域在变平，落回一个具体的小动作或物件上，别继续泛泛抒情。'
  }
  return ''
}
