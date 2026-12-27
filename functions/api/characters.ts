// GET /api/characters —— 角色列表（从 characters/*.json 派生，与 Python 版同源）
const json = (d: any, s = 200) =>
  new Response(JSON.stringify(d), { status: s, headers: { 'Content-Type': 'application/json; charset=utf-8' } })

import { V1, REFINED, ROUTING } from '../lib/data'
import { CHARACTER_META, CHARACTER_IDS, CANON, IDENTITY_FALLBACK } from '../lib/characters'

export const onRequestGet: PagesFunction = async () => {
  const chars: any[] = []
  for (const id of CHARACTER_IDS) {
    try {
      const v1 = V1[id]
      const rf = REFINED[id]
      const meta: any = CHARACTER_META[id] || {}
      chars.push({
        id,
        name: v1?.name || id,
        game: meta.game || '',
        color: meta.color || '#a98be0',
        glyph: meta.glyph || (v1?.name || '?').slice(-1),
        identity: v1?.meta?.surface_job || IDENTITY_FALLBACK[id] || '',
        tagline: meta.tagline || '',
        quotes: (v1?.canon_quotes || []).length,
        level: ROUTING?.confidence?.characters?.[id]?.level || 'medium',
        register: rf?.speech_params?.register || '',
        canon: CANON[id] || null,
      })
    } catch { /* 单个角色文件缺失不阻断整站 */ }
  }
  return json({ characters: chars })
}
