/**
 * A thumbs up or down on one of Ava's replies, the same in the extension and
 * the IDE (14 Dec 2026: the IDE sent every rating to the server whatever the
 * Shared Learning switch said, and kept nothing locally).
 *
 * recordFeedback keeps the rating in ~/.ava/feedback.json and Ava learns from
 * it. Nothing is sent anywhere: Shared Learning was removed on 14 Dec 2026.
 */

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { addLearning, getRelevantLearnings, loadStore, saveStore } from './self-improvement.js';

export interface FeedbackEntry {
  messageId: string;
  rating: 'up' | 'down';
  /** A stable code ('too-verbose'), never the translated label the person saw. */
  reason?: string | null;
  note?: string | null;
  model: string;
  mode: string;
  timestamp: string;
  conversationId?: string | null;
}

const REASONS: Record<string, string> = {
  'wrong': 'Response was factually incorrect or gave wrong code',
  'incomplete': 'Response was incomplete — missed parts of the task',
  'too-verbose': 'Response was too verbose — user prefers concise answers',
  'didnt-understand': 'Misunderstood the user\'s intent',
  'off-topic': 'Response went off topic from what was asked',
};
const TYPES: Record<string, 'preference' | 'pattern'> = {
  'too-verbose': 'preference',
  'didnt-understand': 'pattern',
};

/** Keep the rating on this computer and learn from it. Never sends anything. */
export async function recordFeedback(avaHome: string, entry: FeedbackEntry): Promise<void> {
  try {
    const path = join(avaHome, 'feedback.json');
    let existing: unknown[] = [];
    if (existsSync(path)) {
      try {
        const parsed = JSON.parse(readFileSync(path, 'utf-8'));
        if (Array.isArray(parsed)) existing = parsed;
      } catch { /* a broken file starts again */ }
    }
    existing.push(entry);
    writeFileSync(path, JSON.stringify(existing, null, 2), 'utf-8');
  } catch { /* keeping it is best effort */ }

  try {
    const context = `mode:${entry.mode} model:${entry.model}`;
    if (entry.rating === 'down') {
      const note = entry.note?.trim();
      const learned = note
        ? note.slice(0, 500)
        : entry.reason
          ? REASONS[entry.reason] || `Negative feedback: ${entry.reason}`
          : 'Response quality issue flagged by user';
      await addLearning(avaHome, {
        type: entry.reason ? (TYPES[entry.reason] || 'pattern') : 'pattern',
        category: 'general',
        context,
        learned,
        confidence: 0.4,
        source: 'feedback-negative',
      });
    } else {
      // A thumbs up confirms what she already learned for this mode and model.
      const relevant = getRelevantLearnings(avaHome, context, 3);
      if (relevant.length > 0) {
        const store = loadStore(avaHome);
        for (const learning of relevant) {
          const found = store.local.find((l) => l.id === learning.id);
          if (found) {
            found.confirmations += 1;
            found.confidence = Math.min(1, found.confidence + 0.05);
            found.updatedAt = new Date().toISOString();
          }
        }
        await saveStore(avaHome, store);
      }
    }
  } catch { /* learning is non-critical */ }
}
