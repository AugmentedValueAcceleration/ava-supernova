// The library desks' Talk switch (19 Dec 2026).
//
// The operator asked for the Posts switch in the Classroom, Gym, Pantry and
// Newsroom: with it on Talk, she answers what he asked and nothing is
// written, revised, re-shot, published or proposed. Reading, checking, the
// web and memory stay, so she can still look before she answers.

import { describe, it, expect } from 'vitest';
import {
  STUDIO_MAKING_TOOLS,
  PRODUCING_TOOLS,
  modeAllowedTools,
  talkingToolsFor,
  toolPassesModeGate,
} from '../src/agent/agent.js';

const ROOMS = {
  classroom: {
    withheld: ['write_course', 'revise_course', 'review_course', 'sharpen_seed', 'regenerate_cover', 'propose_category', 'propose_courses'],
    kept: ['find_course', 'read_course', 'check_course', 'web_search', 'memory_recall', 'ask_user'],
  },
  gym: {
    withheld: ['write_exercise', 'revise_exercise', 'add_equipment', 'add_contraindication', 'propose_condition', 'set_muscles', 'regenerate_demo', 'propose_exercises'],
    kept: ['find_exercise', 'read_exercise', 'check_exercise', 'web_search', 'memory_recall', 'ask_user'],
  },
  pantry: {
    withheld: ['write_recipe', 'add_ingredient', 'set_nutrition', 'regenerate_hero', 'revise_section', 'publish_recipe', 'clear_false_alarm', 'propose_seeds'],
    kept: ['find_recipe', 'read_recipe', 'check_recipe', 'web_search', 'memory_recall', 'ask_user'],
  },
  news: {
    withheld: ['write_article'],
    kept: ['discover_news', 'suggest_stories', 'research_story', 'fact_check', 'memory_recall', 'ask_user'],
  },
} as const;

describe('the library desks in Talk', () => {
  for (const [room, { withheld, kept }] of Object.entries(ROOMS)) {
    const base = modeAllowedTools(room);
    const talking = talkingToolsFor(new Set(base ?? []));

    it(`${room}: the room really has these tools`, () => {
      expect(base).not.toBeNull();
      for (const t of [...withheld, ...kept]) expect(base!.has(t), `${room} lists ${t}`).toBe(true);
    });

    it(`${room}: making and changing are withheld, and the gate refuses them`, () => {
      for (const t of withheld) {
        expect(talking.has(t), `${t} offered in Talk`).toBe(false);
        expect(toolPassesModeGate(t, talking, `${room}:talking`), `${t} passes the gate in Talk`).toBe(false);
      }
    });

    it(`${room}: looking, checking and memory stay`, () => {
      for (const t of kept) {
        expect(talking.has(t), `${t} lost in Talk`).toBe(true);
        expect(toolPassesModeGate(t, talking, `${room}:talking`)).toBe(true);
      }
    });
  }

  // Every tool a desk can use to change the library is either a producing
  // tool or a studio making tool, so nothing a desk adds later that writes
  // slips through unless it is named for what it does.
  it('every desk tool that writes is in one of the two sets', () => {
    for (const room of Object.keys(ROOMS)) {
      for (const t of modeAllowedTools(room)!) {
        if (/^(write|revise|add|set|regenerate|publish|propose|clear|sharpen|review)_/.test(t)) {
          expect(PRODUCING_TOOLS.has(t) || STUDIO_MAKING_TOOLS.has(t), `${room}: ${t} is unclassified`).toBe(true);
        }
      }
    }
  });
});
