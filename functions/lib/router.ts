// 意图匹配 + 阶段状态机（对应 Python runtime/router.py 的轻量实现）
// 说明：这是 bigram + 关键词加权版，长句/强隐喻可能漏命中。
// scene 层是可选增益，漏命中就不发，不硬塞整张路由表。

export interface Refined {
  prompt_layers: {
    base: string
    stage: Record<string, string>
    scene: Record<string, string>
    guard: string
  }
  speech_params: any
  intent_routes: { routes: any[] }
  stage_machine: any
}

export interface RouteHit { intent: string; score: number; route: any }

function bigrams(s: string): string[] {
  const t = (s || '').toLowerCase().replace(/\s+/g, '')
  const out: string[] = []
  for (let i = 0; i < t.length - 1; i++) out.push(t.slice(i, i + 2))
  return out
}

/** 对应 match_intent：关键词命中权重大，bigram 重合做补充 */
export function matchIntent(
  text: string, routes: any[], threshold: number
): RouteHit | null {
  const qs = new Set(bigrams(text))
  let best: RouteHit | null = null
  for (const r of routes || []) {
    const kws: string[] = r.keywords || r.triggers || []
    let score = 0
    for (const k of kws) {
      if (!k) continue
      if (text.includes(k)) score += 2
      else {
        const bk = bigrams(k)
        if (bk.length) {
          const hit = bk.filter(b => qs.has(b)).length
          score += hit / bk.length
        }
      }
    }
    if (kws.length) score = score / (kws.length * 2)
    if (r.examples?.length) {
      let exBest = 0
      for (const ex of r.examples) {
        const b = bigrams(ex)
        if (!b.length) continue
        const hit = b.filter(x => qs.has(x)).length / b.length
        exBest = Math.max(exBest, hit)
      }
      score = Math.max(score, exBest * 0.8)
    }
    if (!best || score > best.score) best = { intent: r.intent || r.id, score, route: r }
  }
  return best && best.score >= threshold ? best : null
}

/**
 * 阶段推进由用户行为累计判定，不交给模型。
 * 返回应处于的阶段；阶段只改称呼与话题权限。
 */
export function resolveStage(
  refined: Refined, turns: number, advanceSignals: number, rollback: boolean,
  override?: string | null
): string {
  if (override) return override
  const sm = refined.stage_machine || {}
  const order: string[] = sm.order || ['初识', '熟悉', '心动', '深绊']
  const need: number[] = sm.advance_threshold || [0, 3, 8, 15]
  if (rollback) return order[0] || '初识'
  let idx = 0
  for (let i = 0; i < order.length; i++) {
    if (turns >= (need[i] ?? 0) && advanceSignals >= (sm.min_signals?.[i] ?? 0)) idx = i
  }
  return order[idx] || '初识'
}
