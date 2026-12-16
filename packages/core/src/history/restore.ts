/**
 * A saved chat back into a live Conversation — one way, for every app
 * (1 Dec 2026, plan 2026-12-01-compression, step 6).
 *
 * The extension restored a chat with its tool results, times and compaction
 * boundary. The IDE never loaded it into its sidecar at all: on the next
 * message it rebuilt the chat from the words on screen, so every tool result
 * and the compression point were gone, and the chat was summarised again from
 * the top. Both now call this.
 */
import type { Message } from '../core/types.js';
import { Conversation } from '../agent/conversation.js';
import { recordMessageTimes, type ConversationRecord } from './storage.js';

/**
 * Primers the host adds for the MODEL each turn — never the person's words.
 * Older transcripts saved them as role:'user', so the content marker is what
 * is matched, not the role.
 */
const INTERNAL_PRIMER_RE = /^\s*\[(Memory Brief|Platform Docs|Memory pointer|Project Brain)\]/;

function contentToText(content: Message['content']): string {
  if (typeof content === 'string') return content;
  if (!content) return '';
  return content
    .filter((p): p is { type: 'text'; text: string } => p.type === 'text')
    .map((p) => p.text)
    .join('');
}

/** True when a message is a host-injected primer rather than real conversation. */
export function isInternalPrimer(m: Message): boolean {
  return INTERNAL_PRIMER_RE.test(contentToText(m.content));
}

/**
 * The live conversation for a saved record: stale primers dropped (a fresh one
 * is made next turn), the system prompt replaced when one is given, each
 * message's saved time kept, and the compaction boundary moved by the primers
 * removed before it — without that, the reopened chat is summarised again from
 * the top on its first turn back.
 */
export function conversationFromRecord(record: ConversationRecord, systemPrompt?: string): Conversation {
  const conversation = new Conversation(record.id);
  const messages = record.messages.filter((m) => !isInternalPrimer(m));
  const savedTimes = recordMessageTimes(record);
  if (systemPrompt !== undefined && messages.length > 0 && messages[0].role === 'system') {
    messages[0] = { role: 'system', content: systemPrompt };
  }
  conversation.setMessages(messages);
  for (const m of messages) conversation.setMessageTime(m, savedTimes.get(m));
  if (record.compaction) {
    const removedBefore = record.messages.slice(0, record.compaction.keptFrom).filter((m) => isInternalPrimer(m)).length;
    conversation.setCompaction({ ...record.compaction, keptFrom: record.compaction.keptFrom - removedBefore });
  }
  return conversation;
}
