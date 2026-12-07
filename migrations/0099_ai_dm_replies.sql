-- Copyright 2026 ItsWempo
-- SPDX-License-Identifier: AGPL-3.0-or-later
-- SPDX-FileCopyrightText: 2026 ItsWempo

-- AI replies to explicitly-mentioned assistants in Chatroom and private conversations.
-- Keep this separate from wemposclaude_replies: that legacy table only
-- accepts post/chat source kinds and is intentionally left unchanged.
CREATE TABLE IF NOT EXISTS ai_dm_replies (
  source_kind TEXT NOT NULL CHECK (source_kind IN ('chat', 'dm', 'group_dm')),
  source_id INTEGER NOT NULL,
  agent_key TEXT NOT NULL CHECK (agent_key IN ('wempogpt', 'wemposclaude')),
  requester_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day INTEGER NOT NULL,
  PRIMARY KEY (source_kind, source_id, agent_key)
);

CREATE INDEX IF NOT EXISTS idx_ai_dm_replies_day_agent
  ON ai_dm_replies (day, agent_key);

CREATE INDEX IF NOT EXISTS idx_ai_dm_replies_day_requester_agent
  ON ai_dm_replies (day, requester_id, agent_key);
