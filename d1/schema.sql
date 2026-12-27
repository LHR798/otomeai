-- OtomeAI 会话持久化（D1 / SQLite）
-- 方案 A：Functions 只做 Key 中转 + prompt 组装，会话状态落 D1
-- 注意：D1 单表行数无硬上限，免费版受 5GB 总存储约束（单库 500MB）

-- 会话主表
CREATE TABLE IF NOT EXISTS sessions (
  id            TEXT PRIMARY KEY,          -- 会话 id（前端传入或服务端生成）
  cid           TEXT NOT NULL,             -- 角色 id，如 qiuyu / luchen
  turns         INTEGER NOT NULL DEFAULT 0,
  stage         TEXT,                      -- 当前关系阶段；NULL 由 stage_machine 推
  advance_signals INTEGER NOT NULL DEFAULT 0,
  rollback_signal INTEGER NOT NULL DEFAULT 0,
  summary       TEXT NOT NULL DEFAULT '',  -- 滚动摘要
  profile       TEXT NOT NULL DEFAULT '{}',-- 用户侧变量 JSON：昵称/称呼偏好/禁用话题/阶段覆盖
  recent_tics   TEXT NOT NULL DEFAULT '[]',-- 口癖窗口 JSON 数组
  address_window TEXT NOT NULL DEFAULT '[]',-- 专属称呼窗口 JSON 数组
  last_replies  TEXT NOT NULL DEFAULT '[]',-- 最近若干条助手回复（防复读/漂移）
  created_at    INTEGER NOT NULL,
  updated_at    INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_updated ON sessions (updated_at);

-- 消息表（history 落库，避免边缘实例内存丢失）
CREATE TABLE IF NOT EXISTS messages (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  sid        TEXT NOT NULL,
  role       TEXT NOT NULL,                 -- user / assistant
  content    TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_messages_sid ON messages (sid, id);

-- 漂移监控窗口（每轮归属度 z 值趋势）
CREATE TABLE IF NOT EXISTS drift_samples (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  sid        TEXT NOT NULL,
  score      REAL NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_drift_sid ON drift_samples (sid, id);

-- 清理：超过 TTL 的会话及其消息（由 Cron 或按需调用）
-- DELETE FROM sessions WHERE updated_at < :cutoff;
-- DELETE FROM messages WHERE sid IN (SELECT id FROM sessions WHERE updated_at < :cutoff);
