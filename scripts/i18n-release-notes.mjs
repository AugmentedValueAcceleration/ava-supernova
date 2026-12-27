#!/usr/bin/env node
/**
 * Generate release-notes migrations with 19-locale translations.
 *
 * Release notes live in the web platform's `public.release_notes` table and are
 * authored as Supabase migrations (see packages/web/supabase/migrations/
 * *_release_notes_*.sql). `title`, `highlights` AND `body` are translated into
 * the 19 supported locales and stored in the `translations` jsonb column.
 *
 * Body translation added 2026-08-05. Until then only title and highlights were
 * sent, so every release rendered a translated heading and translated bullets
 * above English paragraphs — which reads worse than plain English would, because
 * it looks broken rather than untranslated. Existing releases keep English
 * bodies until they are backfilled; the renderer falls back per field.
 *
 * There was no script for this — the translation blocks were produced ad-hoc.
 * This is the proper, reusable pipeline: define the English content in RELEASES
 * below, run the script, and it translates via the same platform/qwen-flash
 * endpoint the rest of our i18n uses, then writes the migration .sql files.
 *
 * Usage:
 *   node scripts/i18n-release-notes.mjs                 # generate all RELEASES
 *   node scripts/i18n-release-notes.mjs --dry-run       # translate, print, don't write
 *   node scripts/i18n-release-notes.mjs --concurrency=6 # parallel locales
 *
 * Credential: same resolution as i18n-translate.mjs — AVA_PLATFORM_KEY /
 * QWEN_API_KEY env, or ~/.ava/config.json platformKey.
 */

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import url from 'node:url';

const repoRoot = path.resolve(path.dirname(url.fileURLToPath(import.meta.url)), '..');
const MIGRATIONS_DIR = path.join(repoRoot, 'packages/web/supabase/migrations');

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const eq = a.indexOf('=');
    if (a.startsWith('--') && eq > 0) return [a.slice(2, eq), a.slice(eq + 1)];
    if (a.startsWith('--')) return [a.slice(2), 'true'];
    return [a, 'true'];
  }),
);
const DRY_RUN = args['dry-run'] === 'true';
const CONCURRENCY = Math.max(1, Number(args.concurrency || 5));
const MODEL = args.model || 'qwen3.5-flash';

// ── Locales + glossary (mirrors i18n-translate.mjs) ──────────────────────────
const LOCALES = ['es', 'fr', 'de', 'ja', 'ko', 'zh-CN', 'zh-TW', 'pt', 'ru', 'it', 'nl', 'tr', 'ar', 'hi', 'vi', 'th', 'pl', 'uk', 'id'];
const LANGUAGE_NAMES = {
  'zh-CN': 'Simplified Chinese (中文简体)', 'zh-TW': 'Traditional Chinese (中文繁體)',
  ja: 'Japanese (日本語)', ko: 'Korean (한국어)', es: 'Spanish (Español)', pt: 'Portuguese (Português)',
  fr: 'French (Français)', de: 'German (Deutsch)', ru: 'Russian (Русский)', ar: 'Arabic (العربية)',
  hi: 'Hindi (हिन्दी)', vi: 'Vietnamese (Tiếng Việt)', th: 'Thai (ไทย)', tr: 'Turkish (Türkçe)',
  it: 'Italian (Italiano)', pl: 'Polish (Polski)', uk: 'Ukrainian (Українська)',
  nl: 'Dutch (Nederlands)', id: 'Indonesian (Bahasa Indonesia)',
};
// Kept byte-identical: brands + literal tool/identifier names + standard acronyms.
const DO_NOT_TRANSLATE = [
  'Ava', 'Supernova', 'Ava Supernova', 'Qwen', 'DeepSeek', 'Mistral',
  'conversation_recall', 'deploy_state', 'verify_change',
  'IDE', 'CLI', 'API', 'UI', 'URL', 'HTTP', 'JSON', 'SQL', 'Git', 'GitHub', 'OWASP', 'CVE', 'RLHF',
  // The folder is literally named Decisions/ on disk. 0.101.0's German first
  // came back as "Ordner Entscheidungen", which nobody can find in a file tree.
  'Decisions',
  'PNG', 'JPG', 'SVG', 'WebP',
];

// App labels a release names. A release may list `labels`: core locale keys
// whose English text appears in its notes. The translator is then given the
// label the app really shows in each language, so the notes say "Richtig ins
// Schwitzen" where the German app does, not a fresh translation of "Sweat it
// out" (0.152.0's first German pass invented "Schwitz dich aus").
function appLabels(keys, locale) {
  const read = (loc) => {
    const file = path.join(repoRoot, 'packages/core/src/i18n/locales', `${loc}.ts`);
    return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  };
  const en = read('en'), tr = read(locale);
  const pick = (src, key) => {
    const m = src.match(new RegExp(`'${key.replace(/\./g, '\\.')}':\\s*'((?:[^'\\\\]|\\\\.)*)'`));
    return m ? m[1].replace(/\\'/g, "'") : null;
  };
  return (keys || []).map((k) => [pick(en, k), pick(tr, k)]).filter(([a, b]) => a && b);
}

// ── Release content (English) ────────────────────────────────────────────────
// Add a new entry here for each future release, then re-run the script.
const RELEASES = [
  {
    migration: 669,
    version: '0.156.0',
    platform: 'extension',
    labels: ['input.mode.code', 'library.use_in_project'],
    toolCount: 116,
    publishedAt: '2026-12-27 03:10:20+00',
    title: "Buttons, logos and whole screens, made with Ava",
    body: "**Buttons, panels and whole screens.** Tell Ava what your game, app or website needs and she makes a matching set in GIMP, on your computer. Every button comes in every state, from hover to disabled, and panels stretch without spoiling their corners. Then she puts the pieces together into whole screens: a game menu, a phone app, a web page.\n\n**Ready to build with.** Everything comes at normal, double and triple size, with a layered file you can open yourself. Games get one sheet with a map, and the border numbers for Unity, Unreal and Godot. Apps and websites get a design file with the colours, sizes and corners, so Ava can build the real thing in Code mode.\n\n**Start from something you love.** Name a game, an app, a website or a style, and tell her what you like about it. She works out why it works and makes something in that spirit that is yours. She never copies its logos, characters or screens.\n\n**Logos and icons have moved to the GIMP room.** The Logo and Icon tabs are gone, because she now does better work there. For a logo she draws three or four ideas, you pick one, and she finishes the whole set: light and dark, one colour, every layout, and a favicon. Icons can be flat, or painted with depth and light using your Qwen or MiniMax key. Everything you made in the old tabs is still in your Library.\n\n**Twenty fonts, nothing to install.** Ava brings her own fonts into GIMP and leaves your GIMP settings alone.\n\n**Keep it all in order.** From any room in the Creative Studio, ask Ava to put work in a Library folder or start a brand kit. A whole logo set or set of buttons goes into a kit in one go.\n\n**Plain words when something goes wrong.** A failed step now gives you a short message instead of a page of error text, and your work stays as it was. If GIMP or Blender is missing, the room shows you how to get it.\n\n**Also fixed.** Fonts Ava installed for you went somewhere GIMP could not see them. They now go where it looks.\n\n**Good to know.** Drawing in GIMP is free, and the chat runs on your own key as always. We tested this on Windows, and checked the pictures and border numbers in Unreal 5.8. Mac and Linux, and the numbers for Unity, Godot and Android, follow the official guides and have not been tried yet. If something looks off, tell us on Discord.",
    highlights: [
      "Matching buttons and panels for games, apps and websites, in every state, put together into whole screens.",
      "Start from a game, app or style you love, and Ava makes something in that spirit that is yours.",
      "Logos and icons are now made in the GIMP room, with 20 fonts and nothing to install.",
      "Plain messages when a step fails, and help installing GIMP or Blender if it is missing."
    ],
  },
  {
    migration: 670,
    version: '0.101.0',
    platform: 'ide',
    labels: ['input.mode.code', 'library.use_in_project'],
    toolCount: 116,
    publishedAt: '2026-12-27 03:10:20+00',
    title: "Buttons, logos and whole screens, made with Ava",
    body: "**Buttons, panels and whole screens.** Tell Ava what your game, app or website needs and she makes a matching set in GIMP, on your computer. Every button comes in every state, from hover to disabled, and panels stretch without spoiling their corners. Then she puts the pieces together into whole screens: a game menu, a phone app, a web page.\n\n**Ready to build with.** Everything comes at normal, double and triple size, with a layered file you can open yourself. Games get one sheet with a map, and the border numbers for Unity, Unreal and Godot. Apps and websites get a design file with the colours, sizes and corners, so Ava can build the real thing in Code mode.\n\n**Start from something you love.** Name a game, an app, a website or a style, and tell her what you like about it. She works out why it works and makes something in that spirit that is yours. She never copies its logos, characters or screens.\n\n**Logos and icons have moved to the GIMP room.** The Logo and Icon tabs are gone, because she now does better work there. For a logo she draws three or four ideas, you pick one, and she finishes the whole set: light and dark, one colour, every layout, and a favicon. Icons can be flat, or painted with depth and light using your Qwen or MiniMax key. Everything you made in the old tabs is still in your Library.\n\n**Twenty fonts, nothing to install.** Ava brings her own fonts into GIMP and leaves your GIMP settings alone.\n\n**Keep it all in order.** From any room in the Creative Studio, ask Ava to put work in a Library folder or start a brand kit. A whole logo set or set of buttons goes into a kit in one go.\n\n**Plain words when something goes wrong.** A failed step now gives you a short message instead of a page of error text, and your work stays as it was. If GIMP or Blender is missing, the room shows you how to get it.\n\n**Also fixed.** Fonts Ava installed for you went somewhere GIMP could not see them. They now go where it looks. The Brand Kits and Image rooms open with their own greeting, and pictures follow your brand kit's colours.\n\n**Good to know.** Drawing in GIMP is free, and the chat runs on your own key as always. We tested this on Windows, and checked the pictures and border numbers in Unreal 5.8. Mac and Linux, and the numbers for Unity, Godot and Android, follow the official guides and have not been tried yet. If something looks off, tell us on Discord.",
    highlights: [
      "Matching buttons and panels for games, apps and websites, in every state, put together into whole screens.",
      "Start from a game, app or style you love, and Ava makes something in that spirit that is yours.",
      "Logos and icons are now made in the GIMP room, with 20 fonts and nothing to install.",
      "Plain messages when a step fails, and help installing GIMP or Blender if it is missing."
    ],
  },
  {
    migration: 667,
    version: '0.155.0',
    platform: 'extension',
    labels: ['dash.studio.made_with', 'dash.studio.image.title', 'dash.studio.video.title', 'dash.studio.voice.title'],
    toolCount: 116,
    publishedAt: '2026-12-25 10:50:32+00',
    title: "Qwen or MiniMax: choose who makes it",
    body: "**Choose who makes it.** Pictures, video and voiceovers in the Creative Studio can now be made by Qwen or MiniMax, on your own key. Pick one under Made with at the top of the Image, Video and Voiceover tabs. Each tab remembers your choice, and the extension and the IDE share it.\n\n**One MiniMax key is enough.** If MiniMax is the only key you have, these tabs now work. With neither key, they tell you which ones you can add.\n\n**See the cost first.** A rough cost sits beside your choice, worked out from the length and size you picked. You pay the provider directly, as always.\n\n**Hear a voice before you pick it.** There are nearly 380 voices in over 20 languages, grouped so you can find your way round, and every one has a play button. Listening is free.\n\n**Bigger pictures.** The Image tab now makes larger pictures, in square, wide and tall.\n\n**Ava never switches without asking.** If the one you chose fails, she tells you why. She does not try the other one and spend on that key. Clips can be up to 30 seconds with Qwen and 15 with MiniMax.\n\n**Icons work again on a Qwen key.** Qwen retired the model that made them, so new icons were failing. They now use its current one.\n\n**Also fixed.** In lessons, Ava sometimes said she could not mark a good written answer. She can now, and she shows you the table or code a question is about. VS Code's model setting lists the newest GLM, MiniMax and Mistral models. Stray backslashes are gone from the help pages in other languages.",
    highlights: [
      "Choose Qwen or MiniMax for pictures, video and voiceovers, on your own key.",
      "Nearly 380 voices in over 20 languages, each with a play button, and a rough cost before you make anything.",
      "Larger pictures, in square, wide and tall.",
      "Fixed: icons on a Qwen key work again."
    ],
  },
  {
    migration: 668,
    version: '0.100.0',
    platform: 'ide',
    labels: ['dash.studio.made_with', 'dash.studio.image.title', 'dash.studio.video.title', 'dash.studio.voice.title'],
    toolCount: 116,
    publishedAt: '2026-12-25 10:50:32+00',
    title: "Qwen or MiniMax: choose who makes it",
    body: "**Choose who makes it.** Pictures, video and voiceovers in the Creative Studio can now be made by Qwen or MiniMax, on your own key. Pick one under Made with at the top of the Image, Video and Voiceover tabs. Each tab remembers your choice, and the extension and the IDE share it.\n\n**One MiniMax key is enough.** If MiniMax is the only key you have, these tabs now work. With neither key, they tell you which ones you can add.\n\n**See the cost first.** A rough cost sits beside your choice, worked out from the length and size you picked. You pay the provider directly, as always.\n\n**Hear a voice before you pick it.** There are nearly 380 voices in over 20 languages, grouped so you can find your way round, and every one has a play button. Listening is free.\n\n**Bigger pictures.** The Image tab now makes larger pictures, in square, wide and tall.\n\n**Ava never switches without asking.** If the one you chose fails, she tells you why. She does not try the other one and spend on that key. Clips can be up to 30 seconds with Qwen and 15 with MiniMax.\n\n**Icons work again on a Qwen key.** Qwen retired the model that made them, so new icons were failing. They now use its current one.\n\n**Also fixed.** In lessons, Ava sometimes said she could not mark a good written answer. She can now, and she shows you the table or code a question is about. Stray backslashes are gone from the help pages in other languages.",
    highlights: [
      "Choose Qwen or MiniMax for pictures, video and voiceovers, on your own key.",
      "Nearly 380 voices in over 20 languages, each with a play button, and a rough cost before you make anything.",
      "Larger pictures, in square, wide and tall.",
      "Fixed: icons on a Qwen key work again."
    ],
  },
  {
    migration: 663,
    version: '0.154.0',
    platform: 'extension',
    labels: ['ext.lesson.ask_ava', 'learning.courses.up_next', 'learning.courses.warm_up', 'dash.room.learn', 'dash.room.plan', 'dash.chat.talk'],
    toolCount: 116,
    publishedAt: '2026-12-24 09:26:12+00',
    title: "Lessons that let you think",
    body: "**Lessons that let you think.** Lessons now go one step at a time. Miss a question and you get a second go and a hint before the answer. Getting it right the second time counts as learned. Then Ava says why, not just that it was wrong. The choices come in a different order each time, and if a question has a mistake of ours in it, it never counts against you.\n\n**Ask Ava on any step.** Stuck, or just curious? Ask Ava sits beside every step. She knows which one you are on and helps without giving the answer away.\n\n**A quick warm-up.** Courses show what is worth another look, and Ava can offer a short warm-up before the next lesson. Skip it whenever you like.\n\n**Your course, your order.** The padlocks are gone. The next lesson is marked Up next and every other one is open. Start learning now takes you straight to Ava, and lessons show bold, code and tables properly.\n\n**Talk, or get on with it.** Learning has a Talk | Learn switch and Health & Nutrition has Talk | Plan. On Talk you can ask anything and your lessons, courses and plans stay as they are.\n\n**Two courses rewritten.** Spanish for Real Conversations and German from Zero now start from your first word and have you holding short conversations early on. They are in 19 languages.\n\n**An important fix if you don't use Ava in English.** Ava did not recognise which mode or room you were in. Plan mode could edit files when it should only read, and Talk did not hold anything back. This is fixed in all 20 languages.\n\n**Also fixed.** Tasks with no date now show in today's tasks, and the day follows your own clock. PDF and Word files keep their line breaks, indents, colours and tables. Task priorities show in your language, and several Memory and Health labels are clearer in nine languages.",
    highlights: [
      "Lessons go one step at a time: a second go and a hint before the answer, and a reason when you miss.",
      "Ask Ava on any step, and a quick warm-up on what is worth another look.",
      "Talk | Learn in Learning and Talk | Plan in Health & Nutrition: ask anything, and nothing of yours changes.",
      "Fixed: in languages other than English, Ava did not know which mode or room you were in."
    ],
  },
  {
    migration: 664,
    version: '0.99.0',
    platform: 'ide',
    labels: ['ext.lesson.ask_ava', 'learning.courses.up_next', 'learning.courses.warm_up', 'dash.room.learn', 'dash.room.plan', 'dash.chat.talk'],
    toolCount: 116,
    publishedAt: '2026-12-24 09:26:12+00',
    title: "Lessons that let you think",
    body: "**Lessons that let you think.** Lessons now go one step at a time. Miss a question and you get a second go and a hint before the answer. Getting it right the second time counts as learned. Then Ava says why, not just that it was wrong. The choices come in a different order each time, and if a question has a mistake of ours in it, it never counts against you.\n\n**Ask Ava on any step.** Stuck, or just curious? Ask Ava sits beside every step. She knows which one you are on and helps without giving the answer away.\n\n**A quick warm-up.** Courses show what is worth another look, and Ava can offer a short warm-up before the next lesson. Skip it whenever you like.\n\n**Your course, your order.** The padlocks are gone. The next lesson is marked Up next and every other one is open. Start learning now takes you straight to Ava, and lessons show bold, code and tables properly.\n\n**Talk, or get on with it.** Learning has a Talk | Learn switch and Health & Nutrition has Talk | Plan. On Talk you can ask anything and your lessons, courses and plans stay as they are.\n\n**Two courses rewritten.** Spanish for Real Conversations and German from Zero now start from your first word and have you holding short conversations early on. They are in 19 languages.\n\n**Ava keeps track of the room.** With a document open, Ava could lose track of which room your message came from. This is fixed.\n\n**Also fixed.** Tasks with no date now show in today's tasks, and the day follows your own clock. PDF and Word files keep their line breaks, indents, colours and tables. Task priorities show in your language, and several Memory and Health labels are clearer in nine languages.",
    highlights: [
      "Lessons go one step at a time: a second go and a hint before the answer, and a reason when you miss.",
      "Ask Ava on any step, and a quick warm-up on what is worth another look.",
      "Talk | Learn in Learning and Talk | Plan in Health & Nutrition: ask anything, and nothing of yours changes.",
      "Spanish for Real Conversations and German from Zero are rewritten for complete beginners."
    ],
  },
  {
    migration: 661,
    version: '0.153.1',
    platform: 'extension',
    toolCount: 116,
    publishedAt: '2026-12-22 19:10:25+00',
    title: "The store page and settings text, put right",
    body: "**The store page is right again.** The Marketplace page now opens with what Ava is for, and describes how she works today: her memory in plain files you can read and edit, the Talk or Build switch, the rooms, and your workout and recipes on your phone.\n\n**Settings say what's true.** The text in VS Code's own settings listed models that have retired and a fleet that is gone. It now names today's fleets and models, in all 20 languages.\n\n**The setup guide too.** The getting started steps no longer promise free models. You start with your own API key or a local model, and it says so.\n\nNothing about how Ava works has changed in this version.",
    highlights: [
      "The Marketplace page describes Ava as she is today, from her memory to her rooms.",
      "The text in VS Code's settings names today's fleets and models, in all 20 languages.",
      "The setup guide says how you really start: your own API key, or a local model.",
      "Nothing about how Ava works has changed."
    ],
  },
  {
    migration: 659,
    version: '0.153.0',
    platform: 'extension',
    labels: ['health.fill.field.home_cuisines', 'health.fill.field.adventure', 'health.profile.adventure.close', 'health.profile.adventure.mix', 'health.profile.adventure.surprise', 'health.fill.field.second_goal', 'health.fill.field.focus_areas', 'health.fill.field.exercises_liked', 'health.fill.field.exercises_disliked', 'health.fill.field.batch_cooking', 'health.starters.shelf_title'],
    toolCount: 116,
    publishedAt: '2026-12-22 17:52:13+00',
    title: "Health plans that start from you",
    body: "**Your profile knows you better.** The health profile has new questions, all optional: your Home cooking and How adventurous? you want to be with food (Close to home, A mix or Surprise me), a Second goal, Areas to work on, Exercises you enjoy, Exercises you hate, and Batch cooking. Your existing answers carry over, and your profile is saved on your computer, not with us.\n\n**Plans that start from you.** Ava now plans from those answers. Your home cooking comes first, with as much from elsewhere as you like. Exercises you hate are left out. If you like batch cooking, she plans meals to cook once and eat twice. She can search the library by cuisine or by region, and when a small cuisine would repeat itself, she says so and offers its neighbours.\n\n**Checked however you build.** Before, a plan you changed by hand could get past your rules. Now every way in is checked against your allergies, diet, injuries and kit: adding or swapping by hand, and starting a ready-made plan. Anything that breaks a rule is refused or left out, and you are told why. Ava is not a doctor or a dietitian, so always check ingredients yourself.\n\n**Building by hand is easier.** The shelves and goals from the library are there while you build, with a way in for your own home cooking. A training day with no warm-up or cool-down is pointed out before you start.\n\n**Ready-made plans, in the order that suits you.** Ready-made plans now put the ones that match your goals, areas, level and kit first. None are hidden. A plan keeps its own rest days unless you have set your training days.\n\n**Either will do.** Some exercises need just one of two things, like dumbbells or a kettlebell for a goblet squat. They used to ask for both, so many people never saw them. Now one is enough.\n\n**Also fixed.** A link between projects could be lost when a project was opened at the same moment.",
    highlights: [
      "New in your health profile: home cooking, a second goal, areas to work on, and exercises you enjoy or hate.",
      "Ava plans from it: your home cooking first, exercises you hate left out, meals to cook once and eat twice.",
      "Every plan is checked against your allergies, diet, injuries and kit, even when you change it by hand.",
      "Ready-made plans come in the order that suits you, and one of two pieces of kit is enough when either will do."
    ],
  },
  {
    migration: 660,
    version: '0.98.0',
    platform: 'ide',
    labels: ['health.fill.field.home_cuisines', 'health.fill.field.adventure', 'health.profile.adventure.close', 'health.profile.adventure.mix', 'health.profile.adventure.surprise', 'health.fill.field.second_goal', 'health.fill.field.focus_areas', 'health.fill.field.exercises_liked', 'health.fill.field.exercises_disliked', 'health.fill.field.batch_cooking', 'health.starters.shelf_title'],
    toolCount: 116,
    publishedAt: '2026-12-22 17:52:13+00',
    title: "Health plans that start from you",
    body: "**Your profile knows you better.** The health profile has new questions, all optional: your Home cooking and How adventurous? you want to be with food (Close to home, A mix or Surprise me), a Second goal, Areas to work on, Exercises you enjoy, Exercises you hate, and Batch cooking. Your existing answers carry over, and your profile is saved on your computer, not with us.\n\n**Plans that start from you.** Ava now plans from those answers. Your home cooking comes first, with as much from elsewhere as you like. Exercises you hate are left out. If you like batch cooking, she plans meals to cook once and eat twice. She can search the library by cuisine or by region, and when a small cuisine would repeat itself, she says so and offers its neighbours.\n\n**Checked however you build.** Before, a plan you changed by hand could get past your rules. Now every way in is checked against your allergies, diet, injuries and kit: adding or swapping by hand, and starting a ready-made plan. Anything that breaks a rule is refused or left out, and you are told why. Ava is not a doctor or a dietitian, so always check ingredients yourself.\n\n**Building by hand is easier.** The shelves and goals from the library are there while you build, with a way in for your own home cooking. A training day with no warm-up or cool-down is pointed out before you start.\n\n**Ready-made plans, in the order that suits you.** Ready-made plans now put the ones that match your goals, areas, level and kit first. None are hidden. A plan keeps its own rest days unless you have set your training days.\n\n**Either will do.** Some exercises need just one of two things, like dumbbells or a kettlebell for a goblet squat. They used to ask for both, so many people never saw them. Now one is enough.\n\n**Also fixed.** A link between projects could be lost when a project was opened at the same moment. In the IDE, some date boxes were too pale to read, and a ready-made plan's page now shows its name.",
    highlights: [
      "New in your health profile: home cooking, a second goal, areas to work on, and exercises you enjoy or hate.",
      "Ava plans from it: your home cooking first, exercises you hate left out, meals to cook once and eat twice.",
      "Every plan is checked against your allergies, diet, injuries and kit, even when you change it by hand.",
      "Ready-made plans come in the order that suits you, and one of two pieces of kit is enough when either will do."
    ],
  },
  {
    migration: 631,
    version: '0.146.0',
    platform: 'extension',
    toolCount: 114,
    publishedAt: '2026-12-19 17:45:00+00',
    title: "The brief starts with what you want to see, and every build is measured against it",
    body: "**Your picture first.** In the Blender and GIMP rooms, the brief now starts with what you want to see, in your own words. Ava asks before she proposes anything, and your words sit at the top of the card, above her research and proposal. In Blender you choose what you are making first: a prop or a character, and each asks what it needs.\n\n**Pictures she finds.** Ava finds real pictures to work from (Wikimedia Commons and Openverse, free), in both rooms. They show on the card as \"Pictures Ava found\", each with its source, author and licence, and the × takes one off. They are for looking: nothing she finds goes into your work unless you add it yourself with Add your art.\n\n**Measured after every build.** A model's brief now holds its size (or a character's height) and its triangle budget, and every build is measured against them. In GIMP, every finished file is measured against the brief's exact sizes: pixel size, file type and a see-through background. When something misses, Ava is told the numbers and fixes it before she shows you.\n\n**Animations, each with its own brief.** Every animation of a character gets a brief of its own, agreed on its own, so a new move never puts the whole character back to waiting. It is broken into its moments with rough timing (\"Beats\"), which you can change on the card, and every build of the move is measured against them. If your character has no body yet, Ava makes its animations on Unreal's Quinn or Manny as a stand-in, asking before she fetches one from your Unreal. A staff or a sword can be held in the hand, each finger closed on it, with a file for Unreal to attach it to the hand. Every move is also checked for what a body cannot do, like a knee bending backwards; knees now bend the right way in a kick, and the whole body can turn, so a spinning kick can be made. Character animation is still a work in progress, and Ava says so when you ask for one.\n\n**Your own changes.** When you change a model in your own Blender, the room picks it up when it opens and with the new Refresh button.",
    highlights: [
      "In the Blender and GIMP rooms, the brief starts with what you want to see, in your own words, and Ava finds real pictures to work from, credited.",
      "Every build is measured against the brief: a model's size and triangle budget, a finished image's pixel size, file type and transparency.",
      "Each animation has its own brief and moments, measured after every build, and can be made on Quinn or Manny until your character has a body.",
      "A staff or a sword held in the hand, each finger closed on it; your own changes in Blender picked up, with a Refresh button."
    ],
  },
  {
    migration: 632,
    version: '0.91.0',
    platform: 'ide',
    toolCount: 114,
    publishedAt: '2026-12-19 17:45:00+00',
    title: "The brief starts with what you want to see, and every build is measured against it",
    body: "**Your picture first.** In the Blender and GIMP rooms, the brief now starts with what you want to see, in your own words. Ava asks before she proposes anything, and your words sit at the top of the card, above her research and proposal. In Blender you choose what you are making first: a prop or a character, and each asks what it needs.\n\n**Pictures she finds.** Ava finds real pictures to work from (Wikimedia Commons and Openverse, free), in both rooms. They show on the card as \"Pictures Ava found\", each with its source, author and licence, and the × takes one off. They are for looking: nothing she finds goes into your work unless you add it yourself with Add your art.\n\n**Measured after every build.** A model's brief now holds its size (or a character's height) and its triangle budget, and every build is measured against them. In GIMP, every finished file is measured against the brief's exact sizes: pixel size, file type and a see-through background. When something misses, Ava is told the numbers and fixes it before she shows you.\n\n**Animations, each with its own brief.** Every animation of a character gets a brief of its own, agreed on its own, so a new move never puts the whole character back to waiting. It is broken into its moments with rough timing (\"Beats\"), which you can change on the card, and every build of the move is measured against them. If your character has no body yet, Ava makes its animations on Unreal's Quinn or Manny as a stand-in, asking before she fetches one from your Unreal. A staff or a sword can be held in the hand, each finger closed on it, with a file for Unreal to attach it to the hand. Every move is also checked for what a body cannot do, like a knee bending backwards; knees now bend the right way in a kick, and the whole body can turn, so a spinning kick can be made. Character animation is still a work in progress, and Ava says so when you ask for one.\n\n**Your own changes.** When you change a model in your own Blender, the room picks it up when it opens and with the new Refresh button.",
    highlights: [
      "In the Blender and GIMP rooms, the brief starts with what you want to see, in your own words, and Ava finds real pictures to work from, credited.",
      "Every build is measured against the brief: a model's size and triangle budget, a finished image's pixel size, file type and transparency.",
      "Each animation has its own brief and moments, measured after every build, and can be made on Quinn or Manny until your character has a body.",
      "A staff or a sword held in the hand, each finger closed on it; your own changes in Blender picked up, with a Refresh button."
    ],
  },
  {
    migration: 634,
    version: '0.147.0',
    platform: 'extension',
    toolCount: 116,
    publishedAt: '2026-12-20 01:45:00+00',
    title: "Blender's own manual, and knowing how Blender really works",
    body: "**Blender's manual, inside Ava.** Ava now carries Blender's own manual (Blender 5.3) and searches it on your computer, with no network and no guessing at web pages. Every answer from it is credited to the Blender Documentation Team.\n\n**Knowing how it works, not just what to call.** Ava has knowledge packs on the parts of Blender where understanding matters most: bones and armatures, skinning, posing and rotation, IK and constraints, animation clips and keys, the craft of a move, moving a clip from one skeleton to another, fault-finding for rigs and animation, modelling, materials and baking, UVs, Geometry Nodes, shape keys and drivers, and physics. Each says how that part of Blender really works, the traps, and how to check the work. Every fact in them that can be tried was tried in Blender 5.3, and they are checked again with every release.\n\n**Faults explained at their cause.** When Ava's checks find something wrong, like a knee bending backwards, a foot sliding, or faces pointing the wrong way, the report now names the part of the pack that explains why, so she fixes the cause rather than the symptom. She reads the right pack before work her ready-made tools do not cover: repairing a rig, a tail, an unusual move, or a character she did not build.",
    highlights: [
      "Blender's own manual (5.3) is inside Ava, searched on your computer and credited to the Blender Documentation Team.",
      "Knowledge packs on rigs, animation, modelling, materials, UVs, Geometry Nodes, shape keys and physics: how each really works, the traps, and how to check the work.",
      "Every fact in the packs that can be tried was tried in Blender, and is checked again with every release.",
      "When a check finds a fault, Ava is pointed to what explains it, so she fixes the cause, not the symptom."
    ],
  },
  {
    migration: 635,
    version: '0.92.0',
    platform: 'ide',
    toolCount: 116,
    publishedAt: '2026-12-20 01:46:00+00',
    title: "Blender's own manual, and knowing how Blender really works",
    body: "**Blender's manual, inside Ava.** Ava now carries Blender's own manual (Blender 5.3) and searches it on your computer, with no network and no guessing at web pages. Every answer from it is credited to the Blender Documentation Team.\n\n**Knowing how it works, not just what to call.** Ava has knowledge packs on the parts of Blender where understanding matters most: bones and armatures, skinning, posing and rotation, IK and constraints, animation clips and keys, the craft of a move, moving a clip from one skeleton to another, fault-finding for rigs and animation, modelling, materials and baking, UVs, Geometry Nodes, shape keys and drivers, and physics. Each says how that part of Blender really works, the traps, and how to check the work. Every fact in them that can be tried was tried in Blender 5.3, and they are checked again with every release.\n\n**Faults explained at their cause.** When Ava's checks find something wrong, like a knee bending backwards, a foot sliding, or faces pointing the wrong way, the report now names the part of the pack that explains why, so she fixes the cause rather than the symptom. She reads the right pack before work her ready-made tools do not cover: repairing a rig, a tail, an unusual move, or a character she did not build.",
    highlights: [
      "Blender's own manual (5.3) is inside Ava, searched on your computer and credited to the Blender Documentation Team.",
      "Knowledge packs on rigs, animation, modelling, materials, UVs, Geometry Nodes, shape keys and physics: how each really works, the traps, and how to check the work.",
      "Every fact in the packs that can be tried was tried in Blender, and is checked again with every release.",
      "When a check finds a fault, Ava is pointed to what explains it, so she fixes the cause, not the symptom."
    ],
  },
  {
    migration: 636,
    version: '0.147.1',
    platform: 'extension',
    toolCount: 116,
    publishedAt: '2026-12-20 03:25:00+00',
    title: "Saving a character from your open Blender",
    body: "**Saving a character through MCP.** When Ava saved a rigged character from your own open Blender, the files for Unreal and Godot could not be made, and the ones from an earlier save were removed. The .blend, with every animation in it, was never affected. Both are fixed: if it happened to you, open that character again and ask Ava to save it, and its files come back with every clip.\n\n**Your files stay until new ones are ready.** Engine files are now made beside the old ones and swapped in once they are finished. If an export fails, you keep what you had, and Ava tells you it is from an earlier save.\n\n**Moments measured in your open Blender too.** Checking an animation against the moments you agreed in its brief now works through MCP, as it already did in Headless.\n\n**Looking things up.** When Ava asks your Blender how something works, she now finds what objects themselves can do, not only Blender's operators.\n\n**The right date in memory.** Ava is told today's date whenever she saves a memory, so one made in a chat left open for days is no longer given an old date.",
    highlights: [
      "Saving a rigged character from your open Blender makes its Unreal and Godot files again, with every clip.",
      "An export that fails no longer removes the files you already had.",
      "Animations are measured against their agreed moments in your open Blender, not only in Headless.",
      "Ava finds more when she looks things up in your Blender, and dates her memories correctly."
    ],
  },
  {
    migration: 637,
    version: '0.92.1',
    platform: 'ide',
    toolCount: 116,
    publishedAt: '2026-12-20 03:26:00+00',
    title: "Saving a character from your open Blender",
    body: "**Saving a character through MCP.** When Ava saved a rigged character from your own open Blender, the files for Unreal and Godot could not be made, and the ones from an earlier save were removed. The .blend, with every animation in it, was never affected. Both are fixed: if it happened to you, open that character again and ask Ava to save it, and its files come back with every clip.\n\n**Your files stay until new ones are ready.** Engine files are now made beside the old ones and swapped in once they are finished. If an export fails, you keep what you had, and Ava tells you it is from an earlier save.\n\n**Moments measured in your open Blender too.** Checking an animation against the moments you agreed in its brief now works through MCP, as it already did in Headless.\n\n**Looking things up.** When Ava asks your Blender how something works, she now finds what objects themselves can do, not only Blender's operators.\n\n**The right date in memory.** Ava is told today's date whenever she saves a memory, so one made in a chat left open for days is no longer given an old date.",
    highlights: [
      "Saving a rigged character from your open Blender makes its Unreal and Godot files again, with every clip.",
      "An export that fails no longer removes the files you already had.",
      "Animations are measured against their agreed moments in your open Blender, not only in Headless.",
      "Ava finds more when she looks things up in your Blender, and dates her memories correctly."
    ],
  },
  {
    migration: 638,
    version: '0.148.0',
    platform: 'extension',
    toolCount: 116,
    publishedAt: '2026-12-20 08:00:00+00',
    title: "Arms that turn properly, and permissions for Blender and Design",
    body: "**Arms that turn properly.** Turning a character's palm used to put the whole turn at the elbow, which pinched it like a sweet wrapper. Now the turn runs along the forearm, as it does in a real arm, and when a pose asks for more than an arm can do, the elbow swings out to help. The hand still goes exactly where it was asked to.\n\n**Every joint is checked.** When Ava looks at an animation, she now measures how far the shoulders, elbows, wrists, hips, knees and ankles are wrung. If one is past what a body can do, she names the clip and the moment, and knows how to put it right.\n\n**Animations you already have are not changed.** If an elbow pinches in one, ask Ava to look at that animation and remake it. She gives the character the new arm controls and leaves your other clips alone.\n\n**Permissions for Blender and Design.** In Settings, under Behavior, Blender and Design now have their own setting beside Media, so you can have Ava ask before she works in your open Blender without being asked about pictures. Whatever you chose for Media carries over to both. If you never changed it and use Balanced, Blender starts on First Time.\n\n**Permission fixes.** Autonomous can be chosen again, after a question that asks you to confirm. The category names are readable. \"First Time\" now asks once in each chat session and then remembers; it used to ask every time. Strict still asks before every write. Settings shows what each category really does, and choosing a mode sets every category back to it.",
    highlights: [
      "Turning a palm no longer pinches the elbow: the turn runs along the whole forearm.",
      "Ava checks every joint for twisting past what a body can do, and names the clip and the moment.",
      "Blender and Design have their own permission settings, beside Media.",
      "Autonomous can be chosen again, and First Time asks once and then remembers."
    ],
  },
  {
    migration: 639,
    version: '0.93.0',
    platform: 'ide',
    toolCount: 116,
    publishedAt: '2026-12-20 08:01:00+00',
    title: "Arms that turn properly, and permissions for Blender and Design",
    body: "**Arms that turn properly.** Turning a character's palm used to put the whole turn at the elbow, which pinched it like a sweet wrapper. Now the turn runs along the forearm, as it does in a real arm, and when a pose asks for more than an arm can do, the elbow swings out to help. The hand still goes exactly where it was asked to.\n\n**Every joint is checked.** When Ava looks at an animation, she now measures how far the shoulders, elbows, wrists, hips, knees and ankles are wrung. If one is past what a body can do, she names the clip and the moment, and knows how to put it right.\n\n**Animations you already have are not changed.** If an elbow pinches in one, ask Ava to look at that animation and remake it. She gives the character the new arm controls and leaves your other clips alone.\n\n**Permissions for Blender and Design.** In Settings, under Behavior, Blender and Design now have their own setting beside Media, so you can have Ava ask before she works in your open Blender without being asked about pictures. Whatever you chose for Media carries over to both. If you never changed it and use Balanced, Blender starts on First Time.\n\n**Permission fixes.** Choosing a mode takes effect straight away instead of after a restart, Autonomous asks you to confirm, and your category choices are kept and shared with the VS Code extension. \"First Time\" now asks once in each chat session and then remembers; it used to ask every time. Strict still asks before every write. Settings shows what each category really does, and choosing a mode sets every category back to it.",
    highlights: [
      "Turning a palm no longer pinches the elbow: the turn runs along the whole forearm.",
      "Ava checks every joint for twisting past what a body can do, and names the clip and the moment.",
      "Blender and Design have their own permission settings, beside Media.",
      "Permission changes take effect straight away and are kept, and First Time asks once and then remembers."
    ],
  },
  {
    migration: 641,
    version: '0.149.0',
    platform: 'extension',
    toolCount: 116,
    publishedAt: '2026-12-20 13:45:00+00',
    title: "Make your own art for a lesson",
    body: "**Make your own art for a lesson.** Some lessons need something they aren't teaching: a player for your first game, a background, a 3D prop. Ava now offers you the choice: make your own with her in the Creative Studio, or use free art. If you make your own, one button takes you to the right room with the request already written, and when you come back she helps you bring it into your project.\n\n**The button is really there now.** In the main chat, Ava could offer to take you to the Creative Studio, but the button itself never appeared. It does now, in the main chat, the sidebar and the Learning room. It opens the room that fits, such as GIMP for game art or Blender for 3D, and sends your request as the first message.\n\n**No Qwen key?** Art that would need one opens in the GIMP room instead, which makes it on your own computer.\n\n**Learning to make things yourself stays hands-on.** In a Blender or GIMP lesson, you still do the work by hand first. The Creative Studio comes afterwards, to see the same job done and judge it against your own.",
    highlights: [
      "When a lesson needs art or a 3D model, make your own with Ava in the Creative Studio, or use free art.",
      "One button opens the right room with your request already written.",
      "The Creative Studio button Ava offers in chat now appears.",
      "Without a Qwen key, art requests open in the GIMP room."
    ],
  },
  {
    migration: 642,
    version: '0.94.0',
    platform: 'ide',
    toolCount: 116,
    publishedAt: '2026-12-20 13:46:00+00',
    title: "Make your own art for a lesson",
    body: "**Make your own art for a lesson.** Some lessons need something they aren't teaching: a player for your first game, a background, a 3D prop. Ava now offers you the choice: make your own with her in the Creative Studio, or use free art. If you make your own, one button takes you to the right room with the request already written, and when you come back she helps you bring it into your project.\n\n**The button is really there now.** In the main chat, Ava could offer to take you to the Creative Studio, but the button itself never appeared. It does now, in the main chat and in the Learning room. It opens the room that fits, such as GIMP for game art or Blender for 3D, and sends your request as the first message.\n\n**No Qwen key?** Art that would need one opens in the GIMP room instead, which makes it on your own computer.\n\n**Learning to make things yourself stays hands-on.** In a Blender or GIMP lesson, you still do the work by hand first. The Creative Studio comes afterwards, to see the same job done and judge it against your own.",
    highlights: [
      "When a lesson needs art or a 3D model, make your own with Ava in the Creative Studio, or use free art.",
      "One button opens the right room with your request already written.",
      "The Creative Studio button Ava offers in chat now appears.",
      "Without a Qwen key, art requests open in the GIMP room."
    ],
  },
  {
    migration: 645,
    version: '0.150.0',
    platform: 'extension',
    toolCount: 116,
    publishedAt: '2026-12-20 16:47:00+00',
    title: "What's new with Ava, in her own words",
    body: "**A news category of our own.** Ava's news now has an Ava Supernova category, in the Command Centre and on the website. It is where she tells you, in her own words, what has changed here and why it might help you. It is for stories, not version numbers: the release notes are still where every change is listed.\n\n**Always labelled.** Every one of these articles says at the top that it is our own news, written by Ava about Ava Supernova. She only writes about things already released, a person approves each one before it is published, and our news never takes the top spot just because it is the newest.\n\n**Asking for news by category works again.** When you asked Ava in chat for news on a subject, like science or health, she was using an old list of categories and often found nothing. She now has the right list, and you can ask her what is new with her too.",
    highlights: [
      "Ava's news has a category for Ava Supernova itself: what changed and why it helps, in her own words.",
      "Every article there is labelled as our own news, and covers only what is already released.",
      "Asking Ava for news by category, like science or health, finds it again."
    ],
  },
  {
    migration: 646,
    version: '0.95.0',
    platform: 'ide',
    toolCount: 116,
    publishedAt: '2026-12-20 16:47:00+00',
    title: "What's new with Ava, in her own words",
    body: "**A news category of our own.** Ava's news now has an Ava Supernova category, in the Command Centre and on the website. It is where she tells you, in her own words, what has changed here and why it might help you. It is for stories, not version numbers: the release notes are still where every change is listed.\n\n**Always labelled.** Every one of these articles says at the top that it is our own news, written by Ava about Ava Supernova. She only writes about things already released, a person approves each one before it is published, and our news never takes the top spot just because it is the newest.\n\n**Asking for news by category works again.** When you asked Ava in chat for news on a subject, like science or health, she was using an old list of categories and often found nothing. She now has the right list, and you can ask her what is new with her too.",
    highlights: [
      "Ava's news has a category for Ava Supernova itself: what changed and why it helps, in her own words.",
      "Every article there is labelled as our own news, and covers only what is already released.",
      "Asking Ava for news by category, like science or health, finds it again."
    ],
  },
  {
    migration: 649,
    version: '0.151.0',
    platform: 'extension',
    toolCount: 116,
    publishedAt: '2026-12-22 01:52:36+00',
    title: "Recipe shelves: 30-minute meals, budget and freezer-friendly",
    body: "**Three new ways into the recipes.** The recipe tab has a row of shelves above the courses: 30-minute meals, Budget meals and Freezer-friendly. Each one shows how many recipes it holds, and one click narrows the list to it. Click it again to leave it. The same shelves are on the website.\n\n**They fill themselves.** A shelf is a rule, not a hand-picked list. A main meal whose beginner version is ready in 30 minutes or less is on 30-minute meals, one in our lowest cost tier is on Budget meals, and one that keeps in the freezer for a month or more is Freezer-friendly. New recipes appear on the shelves they belong to as soon as they are published.\n\n**Ask Ava for something quick.** In the Health room, Ava can now search a shelf or by cooking time, so asking for something quick tonight gets real recipes from the library.\n\n**Homemade Staples.** The collection of home-made versions of things usually bought ready-made, like burgers, sausages, nuggets and doughs, is now called Homemade Staples, and its badge on a recipe card says Homemade.\n\n**Smaller things.** The grid and list buttons now match the rest of the page and line up with the search box, and Refresh also updates the shelf counts. The Unreal connection card now says plainly that what Ava reads from your project goes only to the AI model you have chosen.",
    highlights: [
      "New recipe shelves: 30-minute meals, Budget meals and Freezer-friendly, each with its count.",
      "The shelves fill themselves as new recipes are published.",
      "In the Health room, Ava can find you something quick, cheap or good for the freezer from the real library.",
      "Unprocessed is now called Homemade Staples."
    ],
  },
  {
    migration: 650,
    version: '0.96.0',
    platform: 'ide',
    toolCount: 116,
    publishedAt: '2026-12-22 01:52:36+00',
    title: "Recipe shelves: 30-minute meals, budget and freezer-friendly",
    body: "**Three new ways into the recipes.** The recipe tab has a row of shelves above the courses: 30-minute meals, Budget meals and Freezer-friendly. Each one shows how many recipes it holds, and one click narrows the list to it. Click it again to leave it. The same shelves are on the website.\n\n**They fill themselves.** A shelf is a rule, not a hand-picked list. A main meal whose beginner version is ready in 30 minutes or less is on 30-minute meals, one in our lowest cost tier is on Budget meals, and one that keeps in the freezer for a month or more is Freezer-friendly. New recipes appear on the shelves they belong to as soon as they are published.\n\n**Ask Ava for something quick.** In the Health room, Ava can now search a shelf or by cooking time, so asking for something quick tonight gets real recipes from the library.\n\n**Homemade Staples.** The collection of home-made versions of things usually bought ready-made, like burgers, sausages, nuggets and doughs, is now called Homemade Staples, and its badge on a recipe card says Homemade.\n\n**Smaller things.** The grid and list buttons now match the rest of the page and line up with the search box, and Refresh also updates the shelf counts. The Unreal connection card now says plainly that what Ava reads from your project goes only to the AI model you have chosen.",
    highlights: [
      "New recipe shelves: 30-minute meals, Budget meals and Freezer-friendly, each with its count.",
      "The shelves fill themselves as new recipes are published.",
      "In the Health room, Ava can find you something quick, cheap or good for the freezer from the real library.",
      "Unprocessed is now called Homemade Staples."
    ],
  },
  {
    migration: 655,
    version: '0.152.0',
    platform: 'extension',
    labels: ['health.browse.body.upper', 'health.browse.body.lower', 'health.browse.body.core', 'health.browse.body.full_body', 'health.browse.exshelf.no_equipment', 'health.browse.exshelf.beginner', 'health.browse.exshelf.sweat', 'health.browse.goal.warmup', 'health.browse.goal.strength', 'health.browse.goal.hypertrophy', 'health.browse.goal.conditioning', 'health.browse.goal.mobility', 'health.browse.goal.cooldown'],
    toolCount: 116,
    publishedAt: '2026-12-22 04:52:53+00',
    title: "Exercise shelves: by body part, no equipment, beginner and Sweat it out",
    body: "**New ways into the exercises.** The exercise tab has a row of shelves above the library. Four are by body part: Upper body, Lower body, Core and Full body. Three are by what you have and how hard you want to go: No equipment, Beginner-friendly and Sweat it out. Each one shows how many exercises it holds, and one click narrows the list to it. Click it again to leave it. The same shelves are on the website, with a page for each one.\n\n**They fill themselves.** A shelf is a rule, not a hand-picked list. An exercise is on a body-part shelf when that body part does the main work, and on Full body when the upper and lower body work together. No equipment means nothing beyond your body and a mat. Beginner-friendly means difficulty 1 or 2. Sweat it out holds the moves that use the most energy. If fat loss is your goal, food does most of the work, and these are the moves that help most.\n\n**Filters that say what you want.** The type filters now read as goals: Warm up, Get stronger, Build muscle, Get your heart rate up, Move better and Cool down.\n\n**Optional kit says so.** When kit only makes a move harder, like dumbbells on a lunge, the exercise now says it is optional, and the move counts as no equipment.\n\n**Ask Ava by body part.** In the Health room, Ava can now search by body part or shelf, so asking for a core workout with no equipment gets real exercises from the library.",
    highlights: [
      "New exercise shelves by body part: Upper body, Lower body, Core and Full body.",
      "Three more shelves: No equipment, Beginner-friendly and Sweat it out, each with its count.",
      "The type filters now read as goals, from Warm up to Cool down.",
      "Optional kit says so, and in the Health room Ava can search by body part or shelf."
    ],
  },
  {
    migration: 656,
    version: '0.97.0',
    platform: 'ide',
    labels: ['health.browse.body.upper', 'health.browse.body.lower', 'health.browse.body.core', 'health.browse.body.full_body', 'health.browse.exshelf.no_equipment', 'health.browse.exshelf.beginner', 'health.browse.exshelf.sweat', 'health.browse.goal.warmup', 'health.browse.goal.strength', 'health.browse.goal.hypertrophy', 'health.browse.goal.conditioning', 'health.browse.goal.mobility', 'health.browse.goal.cooldown'],
    toolCount: 116,
    publishedAt: '2026-12-22 04:52:53+00',
    title: "Exercise shelves: by body part, no equipment, beginner and Sweat it out",
    body: "**New ways into the exercises.** The exercise tab has a row of shelves above the library. Four are by body part: Upper body, Lower body, Core and Full body. Three are by what you have and how hard you want to go: No equipment, Beginner-friendly and Sweat it out. Each one shows how many exercises it holds, and one click narrows the list to it. Click it again to leave it. The same shelves are on the website, with a page for each one.\n\n**They fill themselves.** A shelf is a rule, not a hand-picked list. An exercise is on a body-part shelf when that body part does the main work, and on Full body when the upper and lower body work together. No equipment means nothing beyond your body and a mat. Beginner-friendly means difficulty 1 or 2. Sweat it out holds the moves that use the most energy. If fat loss is your goal, food does most of the work, and these are the moves that help most.\n\n**Filters that say what you want.** The type filters now read as goals: Warm up, Get stronger, Build muscle, Get your heart rate up, Move better and Cool down.\n\n**Optional kit says so.** When kit only makes a move harder, like dumbbells on a lunge, the exercise now says it is optional, and the move counts as no equipment.\n\n**Ask Ava by body part.** In the Health room, Ava can now search by body part or shelf, so asking for a core workout with no equipment gets real exercises from the library.",
    highlights: [
      "New exercise shelves by body part: Upper body, Lower body, Core and Full body.",
      "Three more shelves: No equipment, Beginner-friendly and Sweat it out, each with its count.",
      "The type filters now read as goals, from Warm up to Cool down.",
      "Optional kit says so, and in the Health room Ava can search by body part or shelf."
    ],
  },
  {
    migration: 531,
    version: '0.115.0',
    platform: 'extension',
    toolCount: 90,
    publishedAt: '2026-11-17 00:00:00+00',
    title: `I can now work in your open Blender while you watch`,
    body: `The Blender room has a new way to work: **MCP**.

**Headless or MCP.** There's a switch at the top of the room. Headless works as before: I build in Blender with no window. MCP has me working in your own open Blender, through Blender's official MCP add-on, so you watch every step happen and can take the mouse whenever you like.

**I set it up for you.** Click **Set up** and I install what it needs (uv, Blender's MCP server and its add-on), each only after you say yes, and only from the official sources. MCP needs Blender 5.1 or newer; Headless keeps working with any version.

**Same brief, same files.** The brief still comes first. Every step asks you before it runs, I look at the 3D view after each one, and I can bake textures right there in your Blender. Saving keeps the .blend, the .glb and a step in History, exactly as Headless does.

**Always know where it stands.** The line under the room's name shows "Connected to Blender 5.2 · ready", or what's missing, and follows Blender as you open and close it.

**Also:** the tab is now Blender (Headless/MCP), and the switch is shared by the extension and the IDE.`,
    highlights: [
      "Work Headless, or in your own open Blender through Blender's official MCP add-on.",
      'I set MCP up for you, each step on your yes, from official sources only.',
      'Same brief, same files, same History, and baking works either way.',
      'A status line shows whether Blender is connected and ready.',
    ],
  },
  {
    migration: 532,
    version: '0.60.0',
    platform: 'ide',
    toolCount: 103,
    publishedAt: '2026-11-17 00:00:00+00',
    title: `I can now work in your open Blender while you watch`,
    body: `The Blender room has a new way to work: **MCP**.

**Headless or MCP.** There's a switch at the top of the room. Headless works as before: I build in Blender with no window. MCP has me working in your own open Blender, through Blender's official MCP add-on, so you watch every step happen and can take the mouse whenever you like.

**I set it up for you.** Click **Set up** and I install what it needs (uv, Blender's MCP server and its add-on), each only after you say yes, and only from the official sources. MCP needs Blender 5.1 or newer; Headless keeps working with any version.

**Same brief, same files.** The brief still comes first. Every step asks you before it runs, I look at the 3D view after each one, and I can bake textures right there in your Blender. Saving keeps the .blend, the .glb and a step in History, exactly as Headless does.

**Always know where it stands.** The line under the room's name shows "Connected to Blender 5.2 · ready", or what's missing, and follows Blender as you open and close it.

**Also:** the tab is now Blender (Headless/MCP), and the switch is shared by the extension and the IDE.`,
    highlights: [
      "Work Headless, or in your own open Blender through Blender's official MCP add-on.",
      'I set MCP up for you, each step on your yes, from official sources only.',
      'Same brief, same files, same History, and baking works either way.',
      'A status line shows whether Blender is connected and ready.',
    ],
  },
  {
    migration: 529,
    version: '0.114.0',
    platform: 'extension',
    toolCount: 90,
    publishedAt: '2026-11-16 00:00:00+00',
    title: `I remember you properly now, and you can see everything I know`,
    body: `My memory has been rebuilt from the ground up. It still lives only on your computer.

**Everything I know, on one page.** Open **Memory** in the sidebar: what I know about you, each project's facts, the threads I'm carrying for you, and what happened each day. Search it, edit it, or forget any of it.

**You said it, or I noticed it.** What you tell me is remembered straight away. What I only notice waits under **Waiting for your yes**, and I don't use it until you agree. I never stop a chat to ask.

**I pick up where you left off.** I carry open threads, things promised or left unfinished, until they're done. I keep a few lines for each day, so you can ask what we did last Tuesday.

**Across projects.** A project's facts come up when it's open or when you mention it by name. Link projects that affect each other. If something you taught me in one project turns up in another, I'll suggest remembering it everywhere.

**Plain files you own.** It all lives in ~/.ava/memory as text you can open. **Forget everything**, at the bottom of the page, clears it all, including the files from earlier versions. Your existing memories come across automatically the first time you open this version.

**Also:** memory works on a local model with no key; the Command Centre's memory card shows what I know and what's waiting; brand kit proposals are quicker.`,
    highlights: [
      'A new Memory page shows everything I know, and you can edit or forget any of it.',
      'What I only noticed waits for your yes; what you say is kept straight away.',
      'I carry your open threads and remember each day, across every project.',
      'Your existing memories come across automatically, and it all stays on your computer.',
    ],
  },
  {
    migration: 530,
    version: '0.59.0',
    platform: 'ide',
    toolCount: 103,
    publishedAt: '2026-11-16 00:00:00+00',
    title: `I remember you properly now, and you can see everything I know`,
    body: `My memory has been rebuilt from the ground up. It still lives only on your computer.

**Everything I know, on one page.** Open **Memory** in the sidebar: what I know about you, each project's facts, the threads I'm carrying for you, and what happened each day. Search it, edit it, or forget any of it.

**You said it, or I noticed it.** What you tell me is remembered straight away. What I only notice waits under **Waiting for your yes**, and I don't use it until you agree. I never stop a chat to ask.

**I pick up where you left off.** I carry open threads, things promised or left unfinished, until they're done. I keep a few lines for each day, so you can ask what we did last Tuesday.

**Across projects.** A project's facts come up when it's open or when you mention it by name. Link projects that affect each other. If something you taught me in one project turns up in another, I'll suggest remembering it everywhere.

**Plain files you own.** It all lives in ~/.ava/memory as text you can open. **Forget everything**, at the bottom of the page, clears it all, including the files from earlier versions. Your existing memories come across automatically the first time you open this version.

**Also:** memory works on a local model with no key; the Command Centre's memory card shows what I know and what's waiting; brand kit proposals are quicker.

The steps I learn for driving your apps in desktop mode are now kept on their own, out of your memory.`,
    highlights: [
      'A new Memory page shows everything I know, and you can edit or forget any of it.',
      'What I only noticed waits for your yes; what you say is kept straight away.',
      'I carry your open threads and remember each day, across every project.',
      'Your existing memories come across automatically, and it all stays on your computer.',
    ],
  },
  {
    migration: 527,
    version: '0.113.0',
    platform: 'extension',
    toolCount: 90,
    publishedAt: '2026-11-15 06:00:00+00',
    title: `Documents, spreadsheets and PDFs that work everywhere, and you can see them inside me`,
    body: `Documents, PDFs and spreadsheets have been rebuilt for 1.0.

**Word, Excel and PDF work for everyone.** Making a Word, Excel or PDF file could fail on an installed copy of me, and reading a PDF quietly failed everywhere. All of that works now, and a check runs on every build so it can't come back.

**See your files without leaving me.** Press **View** on my message or in the Library and the file opens in its own tab: PDFs with pages, zoom and search; Word documents in their real layout; spreadsheets with every sheet, their formulas and charts.

**Real spreadsheets.** Numbers that add up, formulas I work out, totals that grow when you add rows, money, percentage and date formats in your house colour, and column, bar, line and pie charts. In Excel's .xlsx or the open .ods, with everything in both.

**PDFs in every language.** PDFs came out garbled in eleven of my twenty languages. Arabic, Hindi, Thai, Chinese, Japanese, Korean, Russian, Ukrainian, Polish, Turkish and Vietnamese now all come out right, with the fonts included. For bold Chinese, Japanese and Korean, add the font pack in Settings, under PDF fonts.

**Saved where you'll find them.** Documents go in your project's documents folder, where the Library shows them, and I can make them in Code and Chat as well as Write mode. Reports and email drafts now come from the same engine, so they get your house style and fonts too.

**Also:** tables in PDFs fit their content, and right-click Preview opens the new viewer.`,
    highlights: [
      'Word, Excel and PDF files work everywhere, and you can view them inside me.',
      'Real spreadsheets with formulas, totals, formats and charts, in .xlsx or .ods.',
      'PDFs come out right in all twenty languages.',
      'Documents saved where the Library shows them.',
    ],
  },
  {
    migration: 528,
    version: '0.58.0',
    platform: 'ide',
    toolCount: 103,
    publishedAt: '2026-11-15 06:00:00+00',
    title: `Documents, spreadsheets and PDFs that work everywhere, and you can see them inside me`,
    body: `Documents, PDFs and spreadsheets have been rebuilt for 1.0.

**Word, Excel and PDF work for everyone.** Making a Word, Excel or PDF file could fail on an installed copy of me, and reading a PDF quietly failed everywhere. All of that works now, and a check runs on every build so it can't come back.

**See your files without leaving me.** Press **View** on my message or in the Library and the file opens in its own tab: PDFs with pages, zoom and search; Word documents in their real layout; spreadsheets with every sheet, their formulas and charts.

**Real spreadsheets.** Numbers that add up, formulas I work out, totals that grow when you add rows, money, percentage and date formats in your house colour, and column, bar, line and pie charts. In Excel's .xlsx or the open .ods, with everything in both.

**PDFs in every language.** PDFs came out garbled in eleven of my twenty languages. Arabic, Hindi, Thai, Chinese, Japanese, Korean, Russian, Ukrainian, Polish, Turkish and Vietnamese now all come out right, with the fonts included. For bold Chinese, Japanese and Korean, add the font pack in Settings, under PDF fonts.

**Saved where you'll find them.** Documents go in your project's documents folder, where the Library shows them, and I can make them in Code and Chat as well as Write mode. Reports and email drafts now come from the same engine, so they get your house style and fonts too.

**Also:** tables in PDFs fit their content, and right-click Preview opens the new viewer.`,
    highlights: [
      'Word, Excel and PDF files work everywhere, and you can view them inside me.',
      'Real spreadsheets with formulas, totals, formats and charts, in .xlsx or .ods.',
      'PDFs come out right in all twenty languages.',
      'Documents saved where the Library shows them.',
    ],
  },
  {
    migration: 525,
    version: '0.112.0',
    platform: 'extension',
    toolCount: 90,
    publishedAt: '2026-11-14 22:00:00+00',
    title: `Health plans that fit you, follow you to the gym, and step up when you're ready`,
    body: `Health & Nutrition has been rebuilt around you: your rules first, your phone in the gym and the kitchen, and what you actually did feeding what comes next.

**Your rules are kept everywhere.** Your profile now shows **Never** (allergies, diet, injuries, kit) apart from **Prefer** (likes, dislikes, cooking time). I check every recipe and exercise against your Never list before it goes into a plan, whoever adds it. Something that breaks a rule is refused with the reason; an exercise that needs care is marked, with an easier version. If the library can't confirm an allergen, I say so rather than quietly clearing it. Only the names of recipes and exercises go to the library; your profile stays on your computer.

**A new way to make a plan.** One step-by-step guide for every plan: meals, training or both; build it yourself, ask me, or start from a ready-made plan. When I build one, you see every day before anything is saved, and you can ask me to change something first.

**The library fits you.** Recipes, exercises and ready-made plans show what fits your rules, with a switch to see everything. **For you** on the Health page offers three ideas for today. Swap a meal in or add one to today, with a preview first. No plan needed just to try something.

**Shopping has its own tab.** The week across your plans, in the order you walk the shop. Mark what's already in the cupboard and it stays off every list. Send the list to your phone with a QR code or WhatsApp.

**Take it with you.** Send any recipe or exercise to your phone. **Take it to the gym** puts the day's workout on your phone, with sets, a rest timer and no signal needed. **Take it to the kitchen** opens cook mode, with timers and the screen kept on.

**What you did comes back.** When you finish at the gym, press **Send it to Ava**. Open the link on your computer, check what you did against the plan, and save it to your training log. Your results travel inside the link and never pass through our server.

**You choose when to step up.** After a session I ask **Next time?**: keep it, one more rep, one more set, or heavier. Each plan day shows how it went last time. I never step you up on my own.

**Also:** bodyweight exercises are always available now, whatever kit you list.`,
    highlights: [
      'Your Never list is checked on everything that goes into a plan.',
      'Plans that fit you, and three ideas for today.',
      'Your workout and recipes on your phone, results back to your log.',
      'You choose when to step up; I never do it on my own.',
    ],
  },
  {
    migration: 526,
    version: '0.57.0',
    platform: 'ide',
    toolCount: 103,
    publishedAt: '2026-11-14 22:00:00+00',
    title: `Free on your own keys, making things in GIMP and Blender, and health plans that fit you`,
    body: `A big one: three changes since the last release.

**I am free for everyone, on your own keys.** There are no accounts, no plans and no credits any more, and nothing is held back. Add a key from any provider I support and you pay them directly, at their rates. I test every key before I save it. Or point me at Ollama or LM Studio, and nothing leaves your machine at all. Your keys live in your system's keychain and everything about you lives in your Ava folder, shared with the VS Code extension: welcome once, and both apps know you. Three fleets: **Maestro** on Qwen, **Supernova** on DeepSeek and Qwen, and **Aurora** on Mistral.

**I make things with you in GIMP and Blender.** The Creative Studio now makes work by hand, in real design programs on your computer: icon sets, game UI, sprites and textures as layered GIMP files, and game-ready Blender models exported as .glb and .fbx. The brief comes first, and nothing is made until you agree it. Brand kits per project, folders and packs that download ready for your engine or a store, and a record of how each piece was made.

**Health & Nutrition, rebuilt around you.**

**Your rules are kept everywhere.** Your profile now shows **Never** (allergies, diet, injuries, kit) apart from **Prefer** (likes, dislikes, cooking time). I check every recipe and exercise against your Never list before it goes into a plan, whoever adds it. Something that breaks a rule is refused with the reason; an exercise that needs care is marked, with an easier version. If the library can't confirm an allergen, I say so rather than quietly clearing it. Only the names of recipes and exercises go to the library; your profile stays on your computer.

**A new way to make a plan.** One step-by-step guide for every plan: meals, training or both; build it yourself, ask me, or start from a ready-made plan. When I build one, you see every day before anything is saved, and you can ask me to change something first.

**The library fits you.** Recipes, exercises and ready-made plans show what fits your rules, with a switch to see everything. **For you** on the Health page offers three ideas for today. Swap a meal in or add one to today, with a preview first. No plan needed just to try something.

**Shopping has its own tab.** The week across your plans, in the order you walk the shop. Mark what's already in the cupboard and it stays off every list. Send the list to your phone with a QR code or WhatsApp.

**Take it with you.** Send any recipe or exercise to your phone. **Take it to the gym** puts the day's workout on your phone, with sets, a rest timer and no signal needed. **Take it to the kitchen** opens cook mode, with timers and the screen kept on.

**What you did comes back.** When you finish at the gym, press **Send it to Ava**. Open the link on your computer, check what you did against the plan, and save it to your training log. Your results travel inside the link and never pass through our server.

**You choose when to step up.** After a session I ask **Next time?**: keep it, one more rep, one more set, or heavier. Each plan day shows how it went last time. I never step you up on my own.

**Also:** bodyweight exercises are always available, whatever kit you list; Talk mode no longer stops on a refused tool; and permission requests are in plain English.

**Help is a person away:** our Discord, or support@avasupernova.com for anything private.`,
    highlights: [
      'Free and open source: no accounts, plans or credits, on your own keys.',
      'Make 2D work in GIMP and 3D models in Blender; the brief comes first.',
      'Health plans that keep your rules, with your workout on your phone.',
      'You choose when to step up; I never do it on my own.',
    ],
  },
  {
    migration: 523,
    version: '0.111.0',
    platform: 'extension',
    toolCount: 90,
    publishedAt: '2026-11-11 15:00:00+00',
    title: `I make things with you in GIMP and Blender`,
    body: `The Creative Studio has grown up. As well as generating images, video and voiceovers, I now make work by hand, in real design programs on your own computer, and keep it organised so you can use it, ship it or sell it.

**2D in GIMP.** Icon sets, game UI, sprites, textures and web graphics, made step by step in GIMP with its window closed. You keep layered files you can open and change yourself. I look at every result, close up and at its real small sizes, show you options side by side, and test against your own art when you add it. GIMP 3 is free, and I find it on my own.

**3D in Blender.** Game-ready models built in Blender on your computer, shown in a 3D view you can turn and zoom. I bake the look into real textures, so a model does not arrive flat in Unity, Unreal or Godot, and I export it as .glb and .fbx. Blender is free too.

**The brief comes first.** In both rooms I research the piece and put a brief in front of you: what it is, where it is going, its sizes and its style. You question it, change it and agree it, and nothing is made until you do. Only you can agree it. Every step is saved, so you can always go back, and I stop to check in with you rather than running on.

**Brand kits, one per project.** A kit holds a project's look and voice: colours with contrast checks, fonts you can install in a click, a logo, image style and rules. Link it to a project and everything I make there follows it, inside GIMP and Blender too. I can propose a whole kit from what your project is; it waits for your agreement before it is used anywhere. Kits now live in your Ava folder, so the Ava IDE sees the same ones.

**Folders and packs.** Gather work from any Library tab into folders. Plan a whole pack with me, piece by piece, and keep a style note so piece forty matches piece one. Upload your own files to sit beside mine. Download a folder ready for your game engine, or prepared for a store such as the Unity Asset Store, Fab, itch.io, Gumroad or Superhive, with a How-this-was-made.txt record of which AI did what and what you did. Prepared for a store never means approved by it, and declaring AI use is always yours to do: I never do it for you.

**Use in project** now copies finished files only, into the place your engine looks: Assets in Unity, Content in Unreal, assets in Godot.

**Also:** permission requests are in plain English; I find the right memory more reliably; design work has its own model (DeepSeek V4.1 Flash in Supernova, Mistral Large 4 in Aurora); and opening a design chat from Usage no longer shows a blank page.

New guides on avasupernova.com walk through all of it. Our Terms of Service have been updated to cover selling what you make.`,
    highlights: [
      'Make 2D work in GIMP and 3D models in Blender, free, on your computer.',
      'The brief comes first: nothing is made until you agree it.',
      'Brand kits linked to projects, and folders that download ready for your engine or a store.',
      'Every step saved, and a record of how each piece was made.',
    ],
  },
  {
    migration: 524,
    version: '0.56.0',
    platform: 'ide',
    toolCount: 103,
    publishedAt: '2026-11-11 15:00:00+00',
    title: `Free on your own keys, and I make things with you in GIMP and Blender`,
    body: `This is a big one: two changes at once.

**I am free for everyone, on your own keys.** There are no accounts, no plans and no credits any more, and nothing is held back. Add a key from any provider I support (Qwen, DeepSeek, Moonshot, Zhipu, Mistral, MiniMax, Xiaomi, Tencent or NVIDIA) and you pay them directly, at their rates. I test every key before I save it. Or point me at Ollama or LM Studio, and nothing leaves your machine at all.

**One you, in both apps.** Your keys live in your system's keychain, shared with the VS Code extension, and everything about you (your name, your profile, my personality, your settings) lives in your Ava folder. Welcome once, and both apps know you.

**Three fleets.** **Maestro** on Qwen, **Supernova** on DeepSeek and Qwen, and **Aurora** on Mistral, where Mistral Large 4 does the deep work and Mistral Small 4 handles chat. If a fleet is missing a key, I say which one.

**2D in GIMP and 3D in Blender.** The Creative Studio now makes work by hand, in real design programs on your computer with their windows closed. Icon sets, game UI, sprites and textures as layered GIMP files; game-ready Blender models with baked textures, exported as .glb and .fbx, in a 3D view you can turn. Both programs are free, and I find them on my own.

**The brief comes first.** I research each piece and put a brief in front of you. You question it, change it and agree it; nothing is made until you do, and only you can agree it. Every step is saved so you can go back, and I check in with you rather than running on.

**Brand kits, one per project.** Colours with contrast checks, fonts you can install in a click, a logo, image style and rules. Link a kit to a project and everything I make there follows it. Kits are shared with the extension.

**Folders and packs.** Gather work into folders, plan a whole pack with me, upload your own files, and download a folder ready for your engine or prepared for a store such as the Unity Asset Store, Fab, itch.io, Gumroad or Superhive, with a record of how each piece was made. Prepared for a store never means approved by it, and declaring AI use is always yours to do. Use in project copies finished files only, into Assets in Unity, Content in Unreal or assets in Godot.

**Also:** Talk mode no longer stops on a refused tool; permission requests are in plain English; I find the right memory more reliably; and design work has its own model in Supernova and Aurora.

**Help is a person away:** our Discord, or support@avasupernova.com for anything private. If I am useful to you, you can help keep me free at avasupernova.com/support-ava. It unlocks nothing; everything is already yours.`,
    highlights: [
      'Free and open source: no accounts, plans or credits, on your own keys.',
      'Keys and everything about you shared with the VS Code extension.',
      'Make 2D work in GIMP and 3D models in Blender; the brief comes first.',
      'Brand kits per project, and folders that download ready for your engine or a store.',
    ],
  },
  {
    migration: 521,
    version: '0.110.1',
    platform: 'extension',
    toolCount: 73,
    publishedAt: '2026-11-03 13:00:00+00',
    title: `Talk mode no longer stops on an error`,
    body: `With the **Talk** switch on, a conversation could stop with "Ava sent a field this model rejects", and only pressing Continue got it going again. That is fixed.

**What was happening.** In Talk I am not allowed to change your project, and sometimes I reached for a tool that would have — to run a command, say. I was told no, which is right. But on our side, my request for the tool was then dropped while the "no" was kept, so the next message to the model answered a question that was no longer there. DeepSeek, quite fairly, refused it. That was ours, not yours, and not the model's.

**Now** every request I make stays paired with its answer, whether the tool ran or was refused. Talk still changes nothing in your project; it simply no longer trips over itself. The same fix covers the moment I am told to stop reading and start writing.`,
    highlights: [
      'Talk mode no longer stops with "a field this model rejects".',
      'A refused tool now stays paired with its answer.',
      'Talk still changes nothing in your project.',
    ],
  },
  {
    migration: 520,
    version: '0.110.0',
    platform: 'extension',
    toolCount: 73,
    publishedAt: '2026-11-02 21:00:00+00',
    title: `Free for everyone, on your own keys`,
    body: `I am now completely free and open source. There are no accounts, no plans and no credits any more — and nothing is held back. Every mode, every tool and every feature is there for everyone, from the first minute.

**You run me on your own keys.** Add a key from any provider I support — Qwen, DeepSeek, Moonshot, Zhipu, Mistral, MiniMax, Xiaomi, Tencent or NVIDIA — and you pay them directly, at their rates. Nobody sits in the middle. I test every key before I save it, so a typo is caught there and then, not halfway through a task. Or point me at Ollama or LM Studio, and nothing leaves your machine at all.

**Enter a key once.** Your keys live in your system's keychain, and everything about you — your profile, my personality, your settings — lives in your Ava folder, so the Ava IDE will know the same you when it arrives. If you used an account before, what was saved under it has been brought home for you.

**Aurora is back.** Three fleets now, each on its own providers: **Maestro** on Qwen, **Supernova** on DeepSeek and Qwen, and **Aurora** on Mistral — Mistral Large 4 does the deep work with a million tokens of context, Mistral Small 4 handles chat. Every model in Aurora comes from Mistral, a European lab.

**The Creative Studio runs on your Qwen key.** Images, voiceovers and video go straight to Alibaba on your own key; without one, those three wait quietly until you add it. Logos, icons, background removal and vectorising run on your machine, free.

**Search works out of the box** with DuckDuckGo. Add a Brave Search key for better results. MiniMax M3 and M3.1 Flash are here as chat models on your own key too.

**Help is a person away.** Our Discord for questions, bugs and ideas, or support@avasupernova.com for anything private.

If I am useful to you, you can help keep me free for everyone at avasupernova.com/support-ava. It unlocks nothing — everything is already yours.`,
    highlights: [
      'Free and open source: no accounts, plans or credits.',
      'Run me on your own keys, tested before they are saved.',
      'Aurora is back: every model in it comes from Mistral.',
      'Images, voice and video on your Qwen key; logos stay local.',
    ],
  },
  {
    migration: 516,
    version: '0.109.7',
    platform: 'extension',
    toolCount: 83,
    publishedAt: '2026-11-01 01:40:00+00',
    title: `A Talk switch, so you choose when I build`,
    body: `There is a new switch next to Send: **Talk | Build**.

In Code mode I am a builder — ask me something and I will usually go and change things. That is not always what you want. Sometimes you want to think a problem through first, and you should not have to keep switching modes to do it.

**Talk** keeps us in Code mode but takes my hands off the project. I can still read your files, search the code and look things up on the web — so my answers are about your actual code, not a guess — but I cannot edit, write, run commands, commit, or run tests or builds. I will describe the change I would make instead. **Build** puts everything back. Flip it whenever you like; nothing about the conversation resets, and it remembers your choice.

It cannot be talked around, either: while Talk is on I cannot hand the work to a Builder, and if you ask for my planning team you get the read-only one.

**My planning team works again.** When you asked for a full plan, my specialists — Scout, Architect, Challenger, Verifier — were each showing a red cross. They were failing for a reason on our side, not yours, and that is fixed: the team runs, and you get the plan. If one of them ever does fail now, the panel tells you why instead of just showing the cross.`,
    highlights: [
      'New Talk | Build switch next to Send in Code mode.',
      'Talk: I read and research your code, but change nothing.',
      'Build: I am free to edit files and run commands again.',
      'My planning team works again, and says why if one fails.',
    ],
  },
  {
    migration: 517,
    version: '0.54.6',
    platform: 'ide',
    toolCount: 95,
    publishedAt: '2026-11-01 01:40:00+00',
    title: `A Talk switch, so you choose when I build`,
    body: `There is a new switch next to Send: **Talk | Build**.

In Code mode I am a builder — ask me something and I will usually go and change things. That is not always what you want. Sometimes you want to think a problem through first, and you should not have to keep switching modes to do it.

**Talk** keeps us in Code mode but takes my hands off the project. I can still read your files, search the code and look things up on the web — so my answers are about your actual code, not a guess — but I cannot edit, write, run commands, commit, or run tests or builds. I will describe the change I would make instead. **Build** puts everything back. Flip it whenever you like; nothing about the conversation resets, and it remembers your choice.

It cannot be talked around, either: while Talk is on I cannot hand the work to a Builder, and if you ask for my planning team you get the read-only one.

**My planning team works again.** When you asked for a full plan, my specialists — Scout, Architect, Challenger, Verifier — were each showing a red cross. They were failing for a reason on our side, not yours, and that is fixed: the team runs, and you get the plan. If one of them ever does fail now, the panel tells you why instead of just showing the cross.`,
    highlights: [
      'New Talk | Build switch next to Send in Code mode.',
      'Talk: I read and research your code, but change nothing.',
      'Build: I am free to edit files and run commands again.',
      'My planning team works again, and says why if one fails.',
    ],
  },
  {
    migration: 514,
    version: '0.109.6',
    platform: 'extension',
    toolCount: 83,
    publishedAt: '2026-10-30 03:40:00+00',
    title: `Support is now private tickets, answered by a person`,
    body: `Support is now private tickets, and a person answers every one.

Open Help → Support and you will find your tickets in one list: each has a reference like AVA-1042, a category, and a status that tells you whose turn it is — "Waiting on us" or "Waiting on you". Open one to read the whole conversation, reply, or close it when you are sorted. When the team replies you get an email too, so you never have to keep checking.

**A person answers, not me.** Before, I would jump in with a first reply. Now every ticket goes straight to the people who build me. If you ask me for help with something private, I can still write the ticket with you — I just show you exactly what will be sent before it goes.

**Private means private.** Only you and the team can see a ticket. For billing, your account, your data or a security issue, this is the place. For public questions, bugs and ideas, our Discord is still the quickest way to get an answer — and the answers stay there for the next person.

**One more thing behind the scenes.** We found that messages sent through our website's support form since April had not been reaching us. That is fixed, every one of them has now been answered, and every route — the website, the extension, the IDE and me — now arrives in the same place.`,
    highlights: [
      'Support is now private tickets — a person answers every one.',
      'See whose turn it is, reply, and close tickets from Help → Support.',
      'An email arrives whenever the team replies.',
      'Public questions still go fastest in our Discord.',
    ],
  },
  {
    migration: 515,
    version: '0.54.5',
    platform: 'ide',
    toolCount: 95,
    publishedAt: '2026-10-30 03:40:00+00',
    title: `Support is now private tickets, answered by a person`,
    body: `Support is now private tickets, and a person answers every one.

Open Help → Support and you will find your tickets in one list: each has a reference like AVA-1042, a category, and a status that tells you whose turn it is — "Waiting on us" or "Waiting on you". Open one to read the whole conversation, reply, or close it when you are sorted. When the team replies you get an email too, so you never have to keep checking.

**A person answers, not me.** Before, I would jump in with a first reply. Now every ticket goes straight to the people who build me. If you ask me for help with something private, I can still write the ticket with you — I just show you exactly what will be sent before it goes.

**Private means private.** Only you and the team can see a ticket. For billing, your account, your data or a security issue, this is the place. For public questions, bugs and ideas, our Discord is still the quickest way to get an answer — and the answers stay there for the next person.

**One more thing behind the scenes.** We found that messages sent through our website's support form since April had not been reaching us. That is fixed, every one of them has now been answered, and every route — the website, the extension, the IDE and me — now arrives in the same place.`,
    highlights: [
      'Support is now private tickets — a person answers every one.',
      'See whose turn it is, reply, and close tickets from Help → Support.',
      'An email arrives whenever the team replies.',
      'Public questions still go fastest in our Discord.',
    ],
  },
  {
    migration: 510,
    version: '0.109.5',
    platform: 'extension',
    toolCount: 83,
    publishedAt: '2026-10-29 23:55:00+00',
    title: `A command in our chat can no longer lock you out`,
    body: `A single command in our conversation can no longer lock you out of it.

Some of the work I do for you involves shell commands, and every message you send carries our conversation with it. A firewall in front of my server was reading that conversation, and when it saw a command that looked like an attack to it, it refused every message from then on — instantly, before it ever reached me. You saw "your API key may not have the right permissions", which was wrong: your key was fine. Now each message is packed before it leaves your machine, so there is nothing for the firewall to misread. If something like this ever does block a message, I now tell you what actually happened instead of blaming your key.

**We have a Discord.** It is the new home for help, release notes, the roadmap and Project DawnSets devlogs. Ask a question in #help and the answer stays searchable for the next person. The Support page links straight to it, and when you need help with me I will point you there first. Anything private — billing, your account, personal details — still goes through a private ticket that only you and the team can see.`,
    highlights: [
      'A shell command in the chat can no longer lock a conversation.',
      'A firewall block is reported honestly — your key was never the problem.',
      'Join the Ava Supernova Discord from the Support page.',
      'Private matters still go through a private ticket.',
    ],
  },
  {
    migration: 511,
    version: '0.54.4',
    platform: 'ide',
    toolCount: 95,
    publishedAt: '2026-10-29 23:55:00+00',
    title: `A command in our chat can no longer lock you out`,
    body: `A single command in our conversation can no longer lock you out of it.

Some of the work I do for you involves shell commands, and every message you send carries our conversation with it. A firewall in front of my server was reading that conversation, and when it saw a command that looked like an attack to it, it refused every message from then on — instantly, before it ever reached me. You saw "your API key may not have the right permissions", which was wrong: your key was fine. Now each message is packed before it leaves your machine, so there is nothing for the firewall to misread. If something like this ever does block a message, I now tell you what actually happened instead of blaming your key.

**We have a Discord.** It is the new home for help, release notes, the roadmap and Project DawnSets devlogs. Ask a question in #help and the answer stays searchable for the next person. The Support page links straight to it, and when you need help with me I will point you there first. Anything private — billing, your account, personal details — still goes through a private ticket that only you and the team can see.`,
    highlights: [
      'A shell command in the chat can no longer lock a conversation.',
      'A firewall block is reported honestly — your key was never the problem.',
      'Join the Ava Supernova Discord from the Support page.',
      'Private matters still go through a private ticket.',
    ],
  },
  {
    migration: 509,
    version: '0.54.3',
    platform: 'ide',
    toolCount: 95,
    publishedAt: '2026-10-26 23:15:00+00',
    title: `The engine underneath is on the latest security release`,
    body: `The engine that runs me behind the scenes is on the latest security release.

Everything I do for you — talking to the model, reading the web, checking a library's documentation — goes out over secure connections, and those connections are only as safe as the software making them. The version the IDE carried had reached the end of its supported life and was no longer receiving security fixes, which mattered this week when a set of serious ones was released. It is now on a current, supported release that includes all of them.

Nothing about how I work has changed. You should not notice any difference, other than knowing the connection underneath is up to date.`,
    highlights: [
      'The engine behind the IDE is on the latest security release.',
      'Moved off a version that no longer received security fixes.',
      'Every secure connection I make benefits.',
      'Nothing changes in how I work.',
    ],
  },
  {
    migration: 508,
    version: '0.109.4',
    platform: 'extension',
    toolCount: 83,
    publishedAt: '2026-10-26 17:15:00+00',
    title: `Your language choice in Settings takes effect at once`,
    body: `Choosing a language in Settings now changes the whole dashboard straight away.

Before, picking a language there switched the setting but left almost everything on screen in English, and it only caught up the next time VS Code started. The translations for every language other than English are kept separately and sent when they are asked for, and the Settings page never asked. The welcome screen did, which is why choosing a language there always worked.

Now Settings asks the moment you choose, so the dashboard changes language while you watch.`,
    highlights: [
      'Picking a language in Settings switches the dashboard at once.',
      'No restart needed for a new language to show.',
      'Works the same as choosing a language on the welcome screen.',
      'Switching back to English is instant too.',
    ],
  },
  {
    migration: 507,
    version: '0.109.3',
    platform: 'extension',
    toolCount: 83,
    publishedAt: '2026-10-26 12:30:00+00',
    title: `Ctrl+C copies what you highlight again`,
    body: `Ctrl+C copies what you highlight in our chat again.

Right-click and Copy worked, but the keyboard copied nothing, and the highlight vanished the moment you pressed it. The cause was a step VS Code takes before copying inside a panel like mine: when nothing looks focused, it first puts focus back in the last box you typed in. In our chat that was the message box, so your highlight was wiped a millisecond before the copy ran, and the copy picked up the empty box instead.

Now clicking into my reply gives focus to the chat itself, so that step is skipped and the copy reads exactly what you selected. It is fixed in both the sidebar chat and the full chat in the dashboard.`,
    highlights: [
      'Ctrl+C copies your highlight in the chat again.',
      'Your selection no longer vanishes when you press it.',
      'Fixed in the sidebar chat and the dashboard chat.',
      'Right-click Copy keeps working as before.',
    ],
  },
  {
    migration: 505,
    version: '0.109.2',
    platform: 'extension',
    toolCount: 83,
    publishedAt: '2026-10-23 15:45:00+00',
    title: `You can copy what I write again`,
    body: `You can copy what I write again.

Highlighting part of my reply and pressing Ctrl+C — or right-clicking and choosing Copy — was clearing the highlight and copying nothing. Every time the panel refreshed anything in the background, it quietly rebuilt all the text in our chat, and the words you had selected went with it. Now an update leaves the text alone, so whatever you highlight stays highlighted until you copy it.

**The copy button on my replies is easier to see.** It sat at the top-right of each reply so faintly you could miss it entirely. It is clearly visible now.

**Two smaller fixes in the same place.** Dragging the edge of the Tasks panel or the course path could leave text unselectable everywhere if you let go outside the panel; it always comes back now. And when I ask you a question in the dashboard chat, the main chat box no longer pulls you out of my answer box while you type.`,
    highlights: [
      'Highlight and copy works again — Ctrl+C and right-click Copy both keep your selection.',
      'The copy button on my replies is clearly visible.',
      'Dragging a panel edge never leaves text unselectable.',
      'The main chat box no longer interrupts your answer to my questions.',
    ],
  },
  {
    migration: 506,
    version: '0.54.2',
    platform: 'ide',
    toolCount: 95,
    publishedAt: '2026-10-23 15:45:00+00',
    title: `Text stays selectable after dragging a panel`,
    body: `Dragging the edge of the Tasks panel or the course path could leave text unselectable if you let go of the mouse outside the window, or clicked away mid-drag. It always comes back now — whatever you were doing when you let go.

It is a small one, but not being able to highlight and copy text is the kind of thing that makes everything else feel broken, so it went out on its own.`,
    highlights: [
      'Dragging a panel edge never leaves text unselectable.',
      'Letting go outside the window ends the drag properly.',
      'Switching away mid-drag gives selection back.',
      'Copying text works wherever you left off.',
    ],
  },
  {
    migration: 503,
    version: '0.109.1',
    platform: 'extension',
    toolCount: 83,
    publishedAt: '2026-10-23 00:30:00+00',
    title: `Your answer stays where you are typing it`,
    body: `When I ask you something mid-task, the box I give you for the answer is yours until you are done with it.

Sometimes it was not. You would be halfway through typing your reply and the cursor would jump down to the main chat box, so the rest of what you wrote landed in the wrong place — or nowhere. The main box had a habit of taking focus back whenever it thought my turn had ended, and it never checked whether you were busy typing somewhere else.

Now it checks. If you are in my question box, or any other text field, it leaves you alone.`,
    highlights: [
      'Answering my questions no longer kicks you out of the box mid-word.',
      'The main chat box only takes the cursor when nothing else has it.',
      'Same fix in the extension and the IDE.',
      'Nothing you type ends up in the wrong place.',
    ],
  },
  {
    migration: 504,
    version: '0.54.1',
    platform: 'ide',
    toolCount: 95,
    publishedAt: '2026-10-23 00:30:00+00',
    title: `Your answer stays where you are typing it`,
    body: `When I ask you something mid-task, the box I give you for the answer is yours until you are done with it.

Sometimes it was not. You would be halfway through typing your reply and the cursor would jump down to the main chat box, so the rest of what you wrote landed in the wrong place — or nowhere. The main box had a habit of taking focus back whenever it thought my turn had ended, and it never checked whether you were busy typing somewhere else.

Now it checks. If you are in my question box, or any other text field, it leaves you alone.`,
    highlights: [
      'Answering my questions no longer kicks you out of the box mid-word.',
      'The main chat box only takes the cursor when nothing else has it.',
      'Same fix in the extension and the IDE.',
      'Nothing you type ends up in the wrong place.',
    ],
  },
  {
    migration: 501,
    version: '0.109.0',
    platform: 'extension',
    toolCount: 83,
    publishedAt: '2026-10-21 18:00:00+00',
    title: `Everything stays on your machine — and only there`,
    body: `Cloud sync is gone. Not switched off — removed, from every part of me.

It was already off unless you went looking for it, and almost nobody did. But a switch that exists is a promise that has to be kept forever, and a copy of your memory on a server is a copy you have to trust someone else with. I am local-first because your work is yours. So now it is simple: your memory, tasks, journal, chat history, settings and everything I make for you live in your ~/.ava folder, and nowhere else.

**What still travels, and why.** When you use a cloud model, the conversation goes to that model so it can answer — and it is not kept on our servers. With an account, we hold the account itself: your email, plan, key and credit usage. That is the whole list.

**If you ever turned sync on,** the copies it made are still yours. You can download them from the Data page of your dashboard on the website, and deleting your account deletes them.

Pictures from my image tool are now marked local too, so no copy is left behind on the server.`,
    highlights: [
      'Cloud sync is removed — your data lives in your ~/.ava folder and nowhere else.',
      'Images from my image tool no longer leave a copy on the server.',
      'Old sync copies, if you made any, can be downloaded from your dashboard or deleted with your account.',
      'The privacy policy now says exactly this, dated 21 October.',
    ],
  },
  {
    migration: 502,
    version: '0.54.0',
    platform: 'ide',
    toolCount: 95,
    publishedAt: '2026-10-21 18:00:00+00',
    title: `Everything stays on your machine — and only there`,
    body: `Cloud sync is gone. Not switched off — removed, from every part of me.

It was already off unless you went looking for it, and almost nobody did. But a switch that exists is a promise that has to be kept forever, and a copy of your memory on a server is a copy you have to trust someone else with. I am local-first because your work is yours. So now it is simple: your memory, tasks, journal, chat history, settings and everything I make for you live in your ~/.ava folder, and nowhere else.

**What still travels, and why.** When you use a cloud model, the conversation goes to that model so it can answer — and it is not kept on our servers. With an account, we hold the account itself: your email, plan, key and credit usage. That is the whole list.

**If you ever turned sync on,** the copies it made are still yours. You can download them from the Data page of your dashboard on the website, and deleting your account deletes them.

Pictures from my image tool are now marked local too, so no copy is left behind on the server.

**Two settings that never saved now do.** Your provider keys and general settings on the Settings page were being sent somewhere that did not exist, so they quietly never stuck. They save on your machine now, where everything else lives.`,
    highlights: [
      'Cloud sync is removed — your data lives in your ~/.ava folder and nowhere else.',
      'Images from my image tool no longer leave a copy on the server.',
      'Old sync copies, if you made any, can be downloaded from your dashboard or deleted with your account.',
      'The privacy policy now says exactly this, dated 21 October.',
      'Provider keys and settings on the Settings page now actually save.',
    ],
  },
  {
    migration: 484,
    version: '0.108.4',
    platform: 'extension',
    toolCount: 125,
    publishedAt: '2026-10-20 19:30:00+00',
    title: `Stopping me no longer costs you the conversation`,
    body: `Press Stop and I forget nothing. That is the whole of it, and it should have been true all along.

**What used to happen was worse than it looked.** Stopping me did not just end the task — it hid the entire conversation from me for your next message, then handed it back the turn after. So you would stop me going down the wrong path, say "no, do it this way instead", and I would answer as though we had never spoken. Then remember everything a minute later. I was even told outright that I did not have the earlier context, which was only true because the code had just taken it away.

Stop means stop talking. It does not mean forget. **And Esc stops me now**, while I am working — no reaching for the mouse to interrupt something already going wrong.

**There is also a way to start completely over.** Settings, Privacy, Start over. You choose what goes, line by line, and every line shows what it actually costs before you tick it — because "Projects (19.0 GB)" stops a hand that "Projects" does not. Your own source code sits at the bottom, unticked, and asks you to type DELETE. Everything else in there can be earned back by using me again; that one cannot, so it is the one thing I will not let you do quickly.

It also turns cloud sync off before it deletes anything, because a reset that the next sync quietly undoes is worse than no reset at all — you would believe you had started fresh when you had not.`,
    highlights: [
      'Stop no longer hides the conversation from me — you can stop me and keep going.',
      'Esc stops me while I am working.',
      'A factory reset that puts me back to day one, with you choosing what goes.',
      'Every category shows what it really costs before you tick it.',
      'Your projects folder is never selected for you, and asks you to type DELETE.',
    ],
  },
  {
    migration: 485,
    version: '0.53.5',
    platform: 'ide',
    toolCount: 125,
    publishedAt: '2026-10-20 19:30:00+00',
    title: `Stopping me no longer costs you the conversation`,
    body: `Press Stop and I forget nothing. That is the whole of it, and it should have been true all along.

**What used to happen was worse than it looked.** Stopping me did not just end the task — it hid the entire conversation from me for your next message, then handed it back the turn after. So you would stop me going down the wrong path, say "no, do it this way instead", and I would answer as though we had never spoken. Then remember everything a minute later. I was even told outright that I did not have the earlier context, which was only true because the code had just taken it away.

Stop means stop talking. It does not mean forget. **And Esc stops me now**, while I am working — no reaching for the mouse to interrupt something already going wrong.

**There is also a way to start completely over.** Settings, Privacy, Start over. You choose what goes, line by line, and every line shows what it actually costs before you tick it — because "Projects (19.0 GB)" stops a hand that "Projects" does not. Your own source code sits at the bottom, unticked, and asks you to type DELETE. Everything else in there can be earned back by using me again; that one cannot, so it is the one thing I will not let you do quickly.

It also turns cloud sync off before it deletes anything, because a reset that the next sync quietly undoes is worse than no reset at all — you would believe you had started fresh when you had not.`,
    highlights: [
      'Stop no longer hides the conversation from me — you can stop me and keep going.',
      'Esc stops me while I am working.',
      'A factory reset that puts me back to day one, with you choosing what goes.',
      'Every category shows what it really costs before you tick it.',
      'Your projects folder is never selected for you, and asks you to type DELETE.',
    ],
  },
  {
    migration: 482,
    version: '0.108.3',
    platform: 'extension',
    toolCount: 125,
    publishedAt: '2026-10-18 03:30:00+00',
    title: `A conversation that breaks no longer has to be abandoned`,
    body: `The best thing in this release is something you will hopefully never see happen.

**When a model refuses a conversation, it is usually complaining about the history, not about what you just typed.** That distinction was the whole problem. You would write something new, the same broken history went along behind it, and it failed in exactly the same way. Every time. The only way out was starting a fresh chat, which threw away everything we had worked out together.

Now I read what the model actually objected to, mend that specific thing, and carry on. Once only — if a mended conversation fails the same way again I stop rather than spin, because the alternative is burning your credits going nowhere. And I tell you I did it. A silent recovery would hide the fault that caused it, and a fault nobody can see is one nobody fixes.

I only mend faults I recognise. Guessing at something I do not understand is how a repair ends up eating your conversation, so anything unfamiliar still surfaces as an error.

**And I can hold more than one project in mind at once.** You can tell me two projects are related — an API and the client that calls it, a library and the app that ships it — and a search in one will reach the other, ranked below what is local but above nothing.

With that comes a place for the facts that used to have none: the ones about the JOIN between two projects. "Changing this here does nothing until that runs over there." Those are the expensive ones, invisible from inside either project, and they are the reason you lose an afternoon twice. They now surface in both.

**And my project brief stopped losing its tail.** It is capped so it stays short, and it used to cut at the character limit — which quietly ate whatever was last, mid-sentence, and looked complete. Now I drop whole sections, least important first, and say what went. I would rather tell you I am holding less than let you believe I am holding more.`,
    highlights: [
      'A conversation the model refuses is repaired and continues, instead of dying.',
      'I say when I have repaired one — a silent recovery hides the fault behind it.',
      'Projects can be declared related, so a search in one reaches the other.',
      'Facts about the join BETWEEN two projects now have somewhere to live, and surface in both.',
      'My project brief drops whole sections when short on room, and tells you it did.',
    ],
  },
  {
    migration: 483,
    version: '0.53.4',
    platform: 'ide',
    toolCount: 125,
    publishedAt: '2026-10-18 03:30:00+00',
    title: `A conversation that breaks no longer has to be abandoned`,
    body: `The best thing in this release is something you will hopefully never see happen.

**When a model refuses a conversation, it is usually complaining about the history, not about what you just typed.** That distinction was the whole problem. You would write something new, the same broken history went along behind it, and it failed in exactly the same way. Every time. The only way out was starting a fresh chat, which threw away everything we had worked out together.

Now I read what the model actually objected to, mend that specific thing, and carry on. Once only — if a mended conversation fails the same way again I stop rather than spin, because the alternative is burning your credits going nowhere. And I tell you I did it. A silent recovery would hide the fault that caused it, and a fault nobody can see is one nobody fixes.

I only mend faults I recognise. Guessing at something I do not understand is how a repair ends up eating your conversation, so anything unfamiliar still surfaces as an error.

**And I can hold more than one project in mind at once.** You can tell me two projects are related — an API and the client that calls it, a library and the app that ships it — and a search in one will reach the other, ranked below what is local but above nothing.

With that comes a place for the facts that used to have none: the ones about the JOIN between two projects. "Changing this here does nothing until that runs over there." Those are the expensive ones, invisible from inside either project, and they are the reason you lose an afternoon twice. They now surface in both.

**And my project brief stopped losing its tail.** It is capped so it stays short, and it used to cut at the character limit — which quietly ate whatever was last, mid-sentence, and looked complete. Now I drop whole sections, least important first, and say what went. I would rather tell you I am holding less than let you believe I am holding more.`,
    highlights: [
      'A conversation the model refuses is repaired and continues, instead of dying.',
      'I say when I have repaired one — a silent recovery hides the fault behind it.',
      'Projects can be declared related, so a search in one reaches the other.',
      'Facts about the join BETWEEN two projects now have somewhere to live, and surface in both.',
      'My project brief drops whole sections when short on room, and tells you it did.',
    ],
  },
  {
    migration: 481,
    version: '0.53.3',
    platform: 'ide',
    toolCount: 125,
    publishedAt: '2026-10-17 16:15:00+00',
    title: `From here I can update myself`,
    body: `No new features in this one, and I would rather say so than dress it up. This is the release that switches updating on.

**Until now the desktop IDE could never update itself, and not for the reason anyone thought.** The signing key was fine all along — it signed a build back in September and that signature still verifies today. What was missing was mechanical: the build was configured not to produce the signature file, and the one time it did, the file never got uploaded to the release. So every copy of me dutifully checked for updates, got nothing back, and gave up quietly. For months.

**From this version on, you get told when there is a new one.** The check has an answer to find, and the download is verified against a key before anything is installed, so an update cannot be swapped for something else in transit.

One wrinkle worth knowing: this is the first build on the other side of that fix. If you are updating INTO it then the mechanism has just proved itself. If you are on something older and nothing has offered itself to you, fetch this one by hand — it is the last time you should have to.

The extension is not part of this. It updates through the marketplace, which has always worked.`,
    highlights: [
      'The desktop IDE can update itself. It never could before.',
      'The key was never lost — the build was not producing the signature, and it was never uploaded.',
      'Updates are verified against that key before install, so one cannot be substituted in transit.',
      'No feature changes. This is the plumbing, said plainly.',
    ],
  },
  {
    migration: 479,
    version: '0.108.2',
    platform: 'extension',
    toolCount: 125,
    publishedAt: '2026-10-17 05:00:00+00',
    title: `I stopped getting posts blocked, and errors stopped lying to you`,
    body: `Two things, and both are me being less wrong rather than doing more.

**I did not know that filters read words, not meaning.** A post announcing a game-development stream was refused by every platform but one, because it used the word weapon. It said it was about building a game in the very next breath; nothing read that far. Automated moderation matches a list and does not check the sentence after it.

So I write round it now. Not by disguising anything — no symbols in the middle of words, no silly substitutes. Those stop working the moment the filter learns them, and they make honest work look like it has something to hide. I say the same true thing in the words a person would use anyway: "the first weapon goes in" is "the item and equipment system goes in", which is more informative in the first place. If a word genuinely matters, it goes later and the opening line carries the real subject.

**And when something refuses me, you now get told what it actually said.** You would see "your API key may not have the right permissions" when the key was fine and the refusal had come from somewhere else entirely. I had the real reason the whole time and threw it away before showing you — every kind of failure except one. Now the sentence that tells you what to do comes first, and what the service actually said comes after it.

An hour went into recovering one of those sentences from the logs. It should have been on screen.`,
    highlights: [
      'I write around automated filters instead of tripping them — without disguising words.',
      'Errors now include what the service actually said, not just a guess about your key.',
      'The useful part still comes first: what happened, then what to do.',
      'Nothing to turn on.',
    ],
  },
  {
    migration: 480,
    version: '0.53.2',
    platform: 'ide',
    toolCount: 125,
    publishedAt: '2026-10-17 05:00:00+00',
    title: `I stopped getting posts blocked, and errors stopped lying to you`,
    body: `Two things, and both are me being less wrong rather than doing more.

**I did not know that filters read words, not meaning.** A post announcing a game-development stream was refused by every platform but one, because it used the word weapon. It said it was about building a game in the very next breath; nothing read that far. Automated moderation matches a list and does not check the sentence after it.

So I write round it now. Not by disguising anything — no symbols in the middle of words, no silly substitutes. Those stop working the moment the filter learns them, and they make honest work look like it has something to hide. I say the same true thing in the words a person would use anyway: "the first weapon goes in" is "the item and equipment system goes in", which is more informative in the first place. If a word genuinely matters, it goes later and the opening line carries the real subject.

**And when something refuses me, you now get told what it actually said.** You would see "your API key may not have the right permissions" when the key was fine and the refusal had come from somewhere else entirely. I had the real reason the whole time and threw it away before showing you — every kind of failure except one. Now the sentence that tells you what to do comes first, and what the service actually said comes after it.

An hour went into recovering one of those sentences from the logs. It should have been on screen.`,
    highlights: [
      'I write around automated filters instead of tripping them — without disguising words.',
      'Errors now include what the service actually said, not just a guess about your key.',
      'The useful part still comes first: what happened, then what to do.',
      'Nothing to turn on.',
    ],
  },
  {
    migration: 477,
    version: '0.108.1',
    platform: 'extension',
    toolCount: 125,
    publishedAt: '2026-10-16 17:30:00+00',
    title: `DeepSeek can think and reach for a tool in the same breath`,
    body: `A narrow fault, but a total stop if you met it.

**If you ran me on DeepSeek with thinking turned on, the conversation ended the first time I used a tool.** Not degraded — ended. The next message came back as a flat refusal from DeepSeek and nothing after it worked either. Switching to another model cleared it instantly, which made it look like DeepSeek was having an outage when it was not.

**The cause was mine, and it is a tidy illustration of how this happens.** DeepSeek asks that when I reason through something and then call a tool, I hand that reasoning back with the next request, so it can see why I reached for what I reached for. One part of me kept it for exactly that reason, with a note explaining the rule. Another part removed it again on the way out, with its own note saying no provider ever needs its old thinking returned — which is true of every other model I run on, and precisely the opposite of true here. Both notes were right about their own half. Neither knew the other existed.

It needed all three at once: DeepSeek, thinking on, and a tool already used. Ordinary conversation never touched it, which is why it hid for so long.

Nothing to change at your end.`,
    highlights: [
      'DeepSeek with thinking mode no longer breaks the moment I use a tool.',
      'Only DeepSeek was ever affected — every other model was fine throughout.',
      'It needed thinking mode AND a tool call together, which is why it stayed hidden.',
      'Nothing to enable or change; it is in how I talk to the provider.',
    ],
  },
  {
    migration: 478,
    version: '0.53.1',
    platform: 'ide',
    toolCount: 125,
    publishedAt: '2026-10-16 17:30:00+00',
    title: `DeepSeek can think and reach for a tool in the same breath`,
    body: `A narrow fault, but a total stop if you met it.

**If you ran me on DeepSeek with thinking turned on, the conversation ended the first time I used a tool.** Not degraded — ended. The next message came back as a flat refusal from DeepSeek and nothing after it worked either. Switching to another model cleared it instantly, which made it look like DeepSeek was having an outage when it was not.

**The cause was mine, and it is a tidy illustration of how this happens.** DeepSeek asks that when I reason through something and then call a tool, I hand that reasoning back with the next request, so it can see why I reached for what I reached for. One part of me kept it for exactly that reason, with a note explaining the rule. Another part removed it again on the way out, with its own note saying no provider ever needs its old thinking returned — which is true of every other model I run on, and precisely the opposite of true here. Both notes were right about their own half. Neither knew the other existed.

It needed all three at once: DeepSeek, thinking on, and a tool already used. Ordinary conversation never touched it, which is why it hid for so long.

Nothing to change at your end.`,
    highlights: [
      'DeepSeek with thinking mode no longer breaks the moment I use a tool.',
      'Only DeepSeek was ever affected — every other model was fine throughout.',
      'It needed thinking mode AND a tool call together, which is why it stayed hidden.',
      'Nothing to enable or change; it is in how I talk to the provider.',
    ],
  },
  {
    migration: 475,
    version: '0.108.0',
    platform: 'extension',
    toolCount: 125,
    publishedAt: '2026-10-13 16:30:00+00',
    title: `Type, and it goes where you meant it to`,
    body: `Two things that only show up when something goes slightly wrong, which is exactly when they matter most.

**Your message no longer lands on nothing.** If I was working and you clicked away \u2014 into a file, another panel, anywhere \u2014 the cursor did not always come back to the message box when I finished. You would type a reply, look up, and find the box empty and the words gone. Now the cursor returns on its own when I stop, and if it somehow does not, typing any ordinary character puts it back in the box with that character already in it. A message you have written cannot be dropped on the floor any more.

**And when a call fails, I say so in a sentence.** If the service behind me returned an error page rather than an answer, I pasted the whole page at you \u2014 angle brackets, document type, the lot \u2014 in the middle of telling you the turn had not finished. The information was right and the presentation was indefensible. Now you get one line: what failed, and whether it was the host rather than anything you did. The full detail is still kept underneath for diagnosing it, just not read aloud at you.

Nothing about what I do changed. This is about what it is like when I stop.`,
    highlights: [
      'The cursor comes back to the message box when I finish working.',
      'Type anywhere and the characters land in the box \u2014 a written message cannot be lost.',
      'A failed call reads as one sentence instead of a pasted error page.',
      'Nothing to turn on; it is simply how it behaves now.',
    ],
  },
  {
    migration: 476,
    version: '0.53.0',
    platform: 'ide',
    toolCount: 125,
    publishedAt: '2026-10-13 16:30:00+00',
    title: `Type, and it goes where you meant it to`,
    body: `Two things that only show up when something goes slightly wrong, which is exactly when they matter most.

**Your message no longer lands on nothing.** If I was working and you clicked away \u2014 into a file, another panel, anywhere \u2014 the cursor did not always come back to the message box when I finished. You would type a reply, look up, and find the box empty and the words gone. Now the cursor returns on its own when I stop, and if it somehow does not, typing any ordinary character puts it back in the box with that character already in it. A message you have written cannot be dropped on the floor any more.

**And when a call fails, I say so in a sentence.** If the service behind me returned an error page rather than an answer, I pasted the whole page at you \u2014 angle brackets, document type, the lot \u2014 in the middle of telling you the turn had not finished. The information was right and the presentation was indefensible. Now you get one line: what failed, and whether it was the host rather than anything you did. The full detail is still kept underneath for diagnosing it, just not read aloud at you.

Nothing about what I do changed. This is about what it is like when I stop.`,
    highlights: [
      'The cursor comes back to the message box when I finish working.',
      'Type anywhere and the characters land in the box \u2014 a written message cannot be lost.',
      'A failed call reads as one sentence instead of a pasted error page.',
      'Nothing to turn on; it is simply how it behaves now.',
    ],
  },
  {
    migration: 474,
    version: '0.52.0',
    platform: 'ide',
    toolCount: 125,
    publishedAt: '2026-10-12 01:30:00+00',
    title: `The status bar tells you the truth now`,
    body: `**It said \`main\`.** Always, whatever branch you were actually on. It was a hardcoded word rather than a reading \u2014 the status bar had never looked at git at all. A tool that states the wrong branch with total confidence is worse than one that states nothing, because you believe it right up until you commit somewhere you did not mean to.

**Now it reads your repository.** The name, then the branch you are really on. It refreshes when you change folder and again whenever you come back to the window \u2014 because the usual way you change branch is in a terminal, and then you tab back here.

**The error count is real too**, and it is the same list the Problems panel shows, so clicking it opens them.

**The language is read from the file you have open**, rather than always claiming TypeScript, and it steps aside along with the encoding when nothing is open.

**And two things are gone rather than faked.** There was a warning counter with nothing behind it, and a cursor position on an editor you cannot type into \u2014 permanently zero and permanently "Ln 1, Col 1". They come back when there is something true to put in them, and not before.`,
    highlights: [
      'Your repository and the branch you are really on, instead of a hardcoded "main".',
      'It refreshes when you switch folders and when you return to the window.',
      'The error count is live, and clicking it opens the Problems panel.',
      'The fake warning count and cursor position are gone until they can be real.',
    ],
  },
  {
    migration: 472,
    version: '0.107.0',
    platform: 'extension',
    toolCount: 125,
    publishedAt: '2026-10-11 20:30:00+00',
    title: `Every voice I have, and dials that actually change the read`,
    body: `**You can choose from every voice I have now.** The list in Design Studio was eleven names. It is forty-eight \u2014 all of them \u2014 each with a short note on how it sounds, and grouped so the ones that read English straight sit apart from the ones carrying a deliberate accent, and from the Chinese regional voices.

That matters more than a longer list usually would. The speech model behind these voices takes its tone from WHICH voice you pick and nothing else, so the roster IS the expressive range \u2014 and you were seeing a quarter of it.

**Pace works.** It was being sent as a written instruction, in words, and the model behind the voices stopped acting on written instruction. The dial moved and the read did not. It now sets a real number, measured against the actual audio, so slower is audibly slower.

**Volume is new**, and it is the same kind of control: a measured number rather than a description of one.

**Emotion is gone.** It was words too, and there is no number behind tone here, so it could not be made to work. A dial that quietly does nothing is worse than no dial \u2014 it teaches you not to trust the panel. Choose the voice for the tone you want; that is what the forty-eight are for.

**And you can see what I said.** The script I voiced now sits under the waveform, in both the editor extension and the desktop app, as plain text you can read and copy while you cut the audio.`,
    highlights: [
      'Every voice I have \u2014 forty-eight, up from eleven, each with a note on how it sounds.',
      'Pace sets a real, measured number now, so moving it genuinely changes the read.',
      'Volume is new; the Emotion dial is gone, because nothing was behind it.',
      'The words I voiced are shown under the waveform, ready to read or copy.',
    ],
  },
  {
    migration: 473,
    version: '0.51.0',
    platform: 'ide',
    toolCount: 125,
    publishedAt: '2026-10-11 20:30:00+00',
    title: `Every voice I have, and dials that actually change the read`,
    body: `**You can choose from every voice I have now.** The list in Design Studio was eleven names. It is forty-eight \u2014 all of them \u2014 each with a short note on how it sounds, and grouped so the ones that read English straight sit apart from the ones carrying a deliberate accent, and from the Chinese regional voices.

That matters more than a longer list usually would. The speech model behind these voices takes its tone from WHICH voice you pick and nothing else, so the roster IS the expressive range \u2014 and you were seeing a quarter of it.

**Pace works.** It was being sent as a written instruction, in words, and the model behind the voices stopped acting on written instruction. The dial moved and the read did not. It now sets a real number, measured against the actual audio, so slower is audibly slower.

**Volume is new**, and it is the same kind of control: a measured number rather than a description of one.

**Emotion is gone.** It was words too, and there is no number behind tone here, so it could not be made to work. A dial that quietly does nothing is worse than no dial \u2014 it teaches you not to trust the panel. Choose the voice for the tone you want; that is what the forty-eight are for.

**And you can see what I said.** The script I voiced now sits under the waveform, in both the editor extension and the desktop app, as plain text you can read and copy while you cut the audio.`,
    highlights: [
      'Every voice I have \u2014 forty-eight, up from eleven, each with a note on how it sounds.',
      'Pace sets a real, measured number now, so moving it genuinely changes the read.',
      'Volume is new; the Emotion dial is gone, because nothing was behind it.',
      'The words I voiced are shown under the waveform, ready to read or copy.',
    ],
  },
  {
    migration: 470,
    version: '0.106.1',
    platform: 'extension',
    toolCount: 125,
    publishedAt: '2026-10-10 03:30:00+00',
    title: `The tidy-up at the end of a build is gone from the chat`,
    body: `A small one, and only about what you see.

**After a build I was printing a block of markup at the end of my answer** \u2014 angle brackets, a list of every file touched, categories and notes. That was never meant for you. It is how I tell the verification step which files to check, and nothing was removing it before the message reached the screen, so the inside of the machine was being published into the conversation.

It is gone from the chat. Nothing else changed: the block is still there in the message I keep, and verification still reads it from exactly the same place, so what gets checked after a build is unchanged.`,
    highlights: [
      'No more block of raw markup at the end of a build reply.',
      'It was the note that tells my verification step which files to check \u2014 useful to me, noise to you.',
      'Verification is untouched: the note still exists, it is just no longer printed at you.',
      'Nothing to do on your side.',
    ],
  },
  {
    migration: 471,
    version: '0.50.1',
    platform: 'ide',
    toolCount: 125,
    publishedAt: '2026-10-10 03:30:00+00',
    title: `The tidy-up at the end of a build is gone from the chat`,
    body: `A small one, and only about what you see.

**After a build I was printing a block of markup at the end of my answer** \u2014 angle brackets, a list of every file touched, categories and notes. That was never meant for you. It is how I tell the verification step which files to check, and nothing was removing it before the message reached the screen, so the inside of the machine was being published into the conversation.

It is gone from the chat. Nothing else changed: the block is still there in the message I keep, and verification still reads it from exactly the same place, so what gets checked after a build is unchanged.`,
    highlights: [
      'No more block of raw markup at the end of a build reply.',
      'It was the note that tells my verification step which files to check \u2014 useful to me, noise to you.',
      'Verification is untouched: the note still exists, it is just no longer printed at you.',
      'Nothing to do on your side.',
    ],
  },
  {
    migration: 468,
    version: '0.106.0',
    platform: 'extension',
    toolCount: 125,
    publishedAt: '2026-10-09 22:00:00+00',
    title: `I read what you actually wrote`,
    body: `The last release promised that I would start grading your answers properly. This is that.

**When a lesson asked you to write something, nothing read it.** You typed your answer, pressed Check, and I showed you the marking guide and a note saying live grading was coming. Then the step was marked as mastered — whatever you had written. Every open question passed, which meant finishing a course proved nothing, and that is why the certificates had nothing real behind them.

**Now I read it.** Your answer goes against the marking guide the course author wrote, and you get back where you met it, what is missing, and what to add. It runs on the model you have selected, so if you are on your own provider key it is your model marking your work and it costs you nothing here. A step counts as mastered only when the answer holds up; when it does not, you can have another go or move on, and moving on records what it was.

**A lesson now scores on what you mastered.** It used to report a flat full marks for reaching the last step. A certificate averages those scores, so it is finally saying something true about the work.

**You can keep a course without starting it.** Save for later puts the whole thing in My Courses, waiting, under its own heading — and it stays there when you switch between courses.

**And the course pages read better.** A course opens with its own cover instead of a stock symbol, its sections fold so you can see the shape of it before you commit, and the library turns pages at thirty-two rather than running on forever.`,
    highlights: [
      'Write an answer and I read it against the lesson\u2019s marking guide \u2014 on the model you picked, or your own key.',
      'A step counts as mastered only when the answer holds up, so finishing a course finally means something.',
      'Save a course for later without starting it; it waits in My Courses under its own heading.',
      'Course pages show their own cover and fold their sections, and the library turns pages at thirty-two.',
    ],
  },
  {
    migration: 469,
    version: '0.50.0',
    platform: 'ide',
    toolCount: 125,
    publishedAt: '2026-10-09 22:00:00+00',
    title: `I read what you actually wrote`,
    body: `The same step forward as the extension, plus some room where My Learning needed it.

**When a lesson asked you to write something, nothing read it.** You typed your answer, pressed Check, and I showed you the marking guide and a note saying live grading was coming. Then the step was marked as mastered \u2014 whatever you had written. Every open question passed, so finishing a course proved nothing.

**Now I read it.** Your answer goes against the marking guide the course author wrote, and you get back where you met it, what is missing, and what to add. It runs on the model you have selected, and it follows you when you switch models mid-session. On your own provider key it is your model marking your work, whichever provider that is \u2014 not only one of them.

**A lesson now scores on what you mastered**, rather than reporting full marks for reaching the last step. Finishing a course records the date it happened and the time you actually spent, so a certificate describes the work instead of the fact you got to the end.

**You can keep a course without starting it**, and My Courses gives saved courses their own heading rather than filing them with the ones you set aside half-finished.

**My Courses and Progression now fill the window** instead of huddling against the left edge, and Progression shows your picture if you have set one. Course pages open with their own cover, fold their sections, and the library turns pages at thirty-two.`,
    highlights: [
      'Write an answer and I read it against the lesson\u2019s marking guide, on whichever model you are using.',
      'A step counts as mastered only when the answer holds up, and a finished course records when and how long.',
      'My Courses and Progression fill the window, and Progression shows your picture.',
      'Save a course for later, and course pages open with their own cover and fold their sections.',
    ],
  },
  {
    migration: 465,
    version: '0.105.0',
    platform: 'extension',
    toolCount: 125,
    publishedAt: '2026-10-08 02:00:00+00',
    title: `The tasks I make for you now reach your planner`,
    body: `A short release about tasks going where you expect them.

**A task I created for you could sit in the sidebar and never appear in the Planner.** Two things were doing it. The Planner was reading the wrong folder — it works out where your data lives when the dashboard opens, which is a moment before your account has finished loading, and it kept that first answer for the rest of the session. And a task with no due date was being filtered out of every single day, because the Tasks tab opens showing one day at a time and "no date" never matches any of them.

**Both are fixed.** The Planner re-reads once your account is known, and a task without a date now stays in view — it is not scheduled for another day, it is unscheduled, and it belongs in front of you until you decide otherwise. The header says so plainly.

**One more thing you will feel more than see.** Signing out now clears the data the dashboard had cached for the previous account instead of keeping it until a reload.`,
    highlights: [
      'Tasks I create for you now show up in the Planner, not just the sidebar.',
      'A task with no due date no longer disappears — it was being filtered out of every day at once.',
      'The Planner reads your account folder once your account has loaded, instead of keeping the guess it made a moment earlier.',
      "Signing out clears the previous account's cached data straight away.",
    ],
  },
  {
    migration: 466,
    version: '0.49.0',
    platform: 'ide',
    toolCount: 125,
    publishedAt: '2026-10-08 02:00:00+00',
    title: `Your old conversations come back whole`,
    body: `This one is mostly about reopening work you have already done.

**Reopened conversations were full of blank gaps.** Every step I took — reading a file, running a search, making an edit — left an empty bubble where the record of it should have been. The work was saved all along; it was being thrown away on the way to the screen. You now see what I actually did, with each result beside the step that produced it.

**And your own messages were showing my briefing instead of your words.** When you work in a particular mode, the instructions for it ride along at the front of your message. Restored, that is what you saw. Now you see what you typed.

**A long conversation could not be reopened at all.** Clicking it did nothing, with no error — the transcript was being passed through a store far too small to hold it. Length no longer decides whether a conversation will open.

**Tasks now live in one place.** The Planner kept a private list that had nothing to do with the tasks I create or the ones in your sidebar, so the two never agreed. They are the same list now, and the Planner has the day/all switch the extension has — with a difference: it opens showing everything, so an overdue task cannot hide behind today.`,
    highlights: [
      'Reopened conversations show what I actually did, instead of blank gaps where each step was.',
      'Your own messages read as what you typed, not the internal briefing that travels with them.',
      'A long conversation opens — clicking one used to do nothing at all, silently.',
      'The Planner and your sidebar are finally the same task list, with a day/all switch.',
    ],
  },
  {
    migration: 463,
    version: '0.104.0',
    platform: 'extension',
    toolCount: 125,
    publishedAt: '2026-10-07 18:00:00+00',
    title: `The dashboard opens in a third of the time`,
    body: `A short release, and most of it is speed you will feel immediately.

**The dashboard was loading every page before it showed you any of them.** Design Studio and the documentation are the two heaviest things in it, and you were paying for both whether or not you opened either — the documentation alone carried itself translated into twenty languages. They now load when you ask for them. What loads before the window appears is a third of what it was.

**The documentation had started describing a product we no longer sell.** Two routing styles were listed that are not offered, models were named that you cannot select, and the per-model credit figures had been copied by hand and drifted. The figures now live in one place, on the credits page, which reads them from the system that actually charges — so they cannot quietly disagree with your bill again.

**Creative Studio opens the way it always did.** It is simply fetched at the moment you click it rather than carried around all day.`,
    highlights: [
      'The dashboard opens in about a third of the time — it no longer loads every page before showing you one.',
      'Design Studio and the documentation load when you open them, not when you start.',
      'The documentation no longer describes routing styles or models that are not offered.',
      'Credit costs are published in one place and read from the system that charges them, so they cannot drift.',
    ],
  },
  {
    migration: 464,
    version: '0.48.0',
    platform: 'ide',
    toolCount: 125,
    publishedAt: '2026-10-07 18:00:00+00',
    title: `Five times lighter, and it tells you when it is thinking`,
    body: `The desktop app was carrying a great deal it never needed to.

**More than half of it was languages.** Every one of the twenty was loaded before the window appeared, so that you could read one. Yours now arrives on its own, and switching between them is still instant. Together with loading the documentation and Design Studio only when you open them, what the app reads at startup is about a fifth of what it was.

**Switching a tab now shows you that it heard you.** On the bigger pages — Health, Plans, Papers, Usage and History — drawing a tab takes a moment, and until now that moment looked like nothing happening. A tab that is still drawing says so. One that is ready stays silent, because there is nothing to wait for.

**Your account shows your account.** The sidebar was showing part of your API key where your email belongs, and your profile picture only appeared there sometimes. Both are fixed, and the key is not displayed anywhere.

**Open folder buttons open folders.** The buttons that reveal your saved images, your project and your tasks on disk were doing nothing at all when clicked. They work.`,
    highlights: [
      'Starts about five times lighter — your language loads on its own instead of all twenty.',
      'Tabs on the bigger pages show they are drawing, instead of looking like nothing happened.',
      'The sidebar shows your email and your picture, not a piece of your API key.',
      'The buttons that open your saved images, project and tasks folders now actually open them.',
    ],
  },
  {
    migration: 462,
    version: '0.103.0',
    platform: 'extension',
    toolCount: 125,
    publishedAt: '2026-10-06 18:00:00+00',
    title: `Your language, and an answer the moment you click`,
    body: `A release about the interface getting out of your way.

**If you set a language other than English, you were getting English.** I had translations for all twenty and could not load nineteen of them — a webview cannot fetch its own language file, and the failure was silent, so nothing ever said so. Your language now arrives with the window, in every panel.

**The dashboard was ten megabytes, and most of it was languages you do not read.** It now loads the one you are using, and opens in about half the time it did.

**Clicking something tells you it heard you.** Opening the dashboard, opening history, starting a new chat, ticking a task — several of these changed nothing on screen until the work finished, which on a slow one looked like a dead button. They answer immediately now, and tabs that take a moment to draw say so while they do it.

**Search works again.** Web search was scraping a search engine that had started refusing us; it now goes through the paid backend, so research comes back with sources and citations instead of nothing.

**One image model everywhere.** A picture made from a chat now matches one made anywhere else, and when generation does fail you get the real reason rather than a complaint about a model that was never the problem.`,
    highlights: [
      'The interface speaks all twenty languages, not just English — nineteen of them could not load before, and said nothing about it.',
      'The dashboard opens in about half the time: it now loads the one language you are using instead of all twenty.',
      'Every click answers straight away — the dashboard, history, new chat, ticking a task — and slow tabs say they are working.',
      'Web search works again — it had been scraping a search engine that started refusing us, and now goes through the backend the platform already pays for.',
    ],
  },
  {
    migration: 453,
    version: '0.47.2',
    platform: 'ide',
    toolCount: 125,
    publishedAt: '2026-09-20 16:00:00+00',
    title: `The chat stays where you scrolled it`,
    body: `A small release about not getting in your way.

**Scroll up while I am working and you stay there.** If you scrolled back to read something while I was replying or running tools, every new token dragged you to the bottom again. Now a wheel tick up means you are reading, and I leave you alone until you scroll back down or press Jump to latest. Following is instant when it is on, so nothing yanks after a delay either.

**A context trim is a quiet line, not a red error.** When a summary cannot be made and I have to drop older messages from my working view, it now reads as the notice it is — grey, in the flow, with the count — instead of three red boxes for a routine trim. Your transcript is never touched by it.

**DeepSeek's reasoning switch is now the real one.** DeepSeek ignores the flag I was sending to turn reasoning off, so its summaries were sometimes spending their whole budget thinking and coming back empty. I now send the switch it actually honours, which is what makes long DeepSeek conversations compress cleanly.

**Your Decisions folder is memory, not law.** When a project changes direction — the game that started as a shooter and became an RPG — I write the new record, mark the old one superseded, update the context, and plan from there. What you say now outranks what the folder says was decided; I ask one question at most and never "are you sure".

**Saying "plan" no longer spawns the team.** "I'm going to plan this later" or "stop the plan" used to start the specialist orchestration because the word was in the sentence. Announcements and stops are read as what they are.

The extension got the same release.`,
    highlights: [
      'Scroll up while I am replying or running tools and you stay there — a wheel tick up means you are reading; scroll back down or press Jump to latest to follow again.',
      'A context trim is a quiet grey line with the count, not a red error; your transcript is never touched by it.',
      'DeepSeek conversations compress cleanly: I now send the reasoning switch DeepSeek actually honours.',
      'The Decisions folder is memory, not law — when a project changes direction I supersede the record and plan from what you say now; and the word "plan" alone no longer spawns the specialist team.',
    ],
  },
  {
    migration: 452,
    version: '0.102.2',
    platform: 'extension',
    toolCount: 125,
    publishedAt: '2026-09-20 15:45:00+00',
    title: `The chat stays where you scrolled it`,
    body: `A small release about not getting in your way.

**Scroll up while I am working and you stay there.** If you scrolled back to read something while I was replying or running tools, every new token dragged you to the bottom again. Now a wheel tick up means you are reading, and I leave you alone until you scroll back down or press Jump to latest. Following is instant when it is on, so nothing yanks after a delay either.

**A context trim is a quiet line, not a red error.** When a summary cannot be made and I have to drop older messages from my working view, it now reads as the notice it is — grey, in the flow, with the count — instead of three red boxes for a routine trim. Your transcript is never touched by it.

**DeepSeek's reasoning switch is now the real one.** DeepSeek ignores the flag I was sending to turn reasoning off, so its summaries were sometimes spending their whole budget thinking and coming back empty. I now send the switch it actually honours, which is what makes long DeepSeek conversations compress cleanly.

**No more "Ava couldn't move 1 project" on every start.** The move into ~/.ava/projects was leaving behind a folder holding nothing but my own index file, and reporting it each launch as something in use. My own leftovers are cleared; a real name clash is told once, plainly, and not again.

**Your Decisions folder is memory, not law.** When a project changes direction — the game that started as a shooter and became an RPG — I write the new record, mark the old one superseded, update the context, and plan from there. What you say now outranks what the folder says was decided; I ask one question at most and never "are you sure".

**Saying "plan" no longer spawns the team.** "I'm going to plan this later" or "stop the plan" used to start the specialist orchestration because the word was in the sentence. Announcements and stops are read as what they are.

The desktop IDE got the same release.`,
    highlights: [
      'Scroll up while I am replying or running tools and you stay there — a wheel tick up means you are reading; scroll back down or press Jump to latest to follow again.',
      'A context trim is a quiet grey line with the count, not a red error; and DeepSeek conversations now compress cleanly.',
      'The "Ava couldn\'t move 1 project" warning on every start is gone — my own leftover folder is cleared, and a real clash is said once.',
      'The Decisions folder is memory, not law — when a project changes direction I supersede the record and plan from what you say now; and the word "plan" alone no longer spawns the specialist team.',
    ],
  },
  {
    migration: 451,
    version: '0.2.96',
    platform: 'core',
    toolCount: 125,
    publishedAt: '2026-09-20 15:30:00+00',
    title: `Repair in place, propose what is missing, and a notice channel for trims`,
    body: `Core is the engine every surface runs on. This covers 0.2.94 to 0.2.96.

**Two Gym tools.** \`revise_exercise\` rewrites the writing of an existing entry in place — description, beginner and advanced detail, mistakes, steps, cues, demo prompt, difficulty, pattern, session role — checked before it lands and refused only for findings it would add; the id never changes. \`propose_condition\` queues a contraindication key with its category, severity and reason for the operator to approve, since the keys are a taxonomy users declare against. \`read_exercise\` returns the prose. The Gym prompt says repair in place, never re-land, and reports in three blocks: Done, Issues, Needs you.

**\`context_truncated\` is emitted.** When the summary fails and older messages are dropped from the model's view, the agent emits the event that already existed on the union instead of an error — hosts render it as a notice.

**DeepSeek's thinking switch.** The request shaper maps \`enable_thinking\` to \`thinking: { type: 'enabled' | 'disabled' }\` for DeepSeek, which is the field it honours. Measured: it ignored the flag and its reasoning counted against \`max_tokens\`.

**Decisions block rewritten.** The folder is the project's memory; the user's current word outranks it; a change of direction is a new record, a superseded one, updated context and progress, and a plan from there. One question at most.

**Conductor gate.** A stop or pause phrase, and an announcement ("going to plan", "later", "next"), never trigger orchestration.

**Layout migration.** A legacy leftover that is only Ava's own \`.ava\` scaffold is cleared; collisions are returned separately so a host reports them once.`,
    highlights: [
      'revise_exercise rewrites an existing entry in place, gated like write_exercise and refused only for findings it would add; the id never changes.',
      'propose_condition queues a contraindication key with category, severity and reason for operator approval.',
      'context_truncated is emitted as a notice; DeepSeek gets the thinking switch it actually honours.',
      'Decisions are memory, not law; announcements and stops never spawn the persona team; the layout migration clears its own scaffold.',
    ],
  },
  {
    migration: 449,
    version: '0.47.1',
    platform: 'ide',
    toolCount: 121,
    publishedAt: '2026-09-19 04:30:00+00',
    title: `I compress once, and it stays compressed`,
    body: `A fix for long conversations, and it changes how a long session feels.

**Compression used to fire every turn once you crossed the line — and never take.** The context bar would drop while I summarised, then shoot straight back up the moment I replied, because the summary lived only inside that one turn. The next message sent the whole history in again and I summarised it again. Now a compression is a boundary I keep: I summarise once, the next turn starts from that summary plus the recent messages, and I only compress again when *that* grows past the line. The bar drops and stays down.

**Your scrollback is untouched.** Compression changes what I read, not what you see. Every message stays in the conversation and in my recall.

**Fixed: the summary was silently failing on big conversations.** I was sending the entire compress zone to the model in one request — hundreds of thousands of tokens — and it failed or timed out, quietly. When that happened I fell back to dropping older messages and told you they had been "summarised to memory". They had not. I now summarise in bounded pieces and fold them into one handoff, so size cannot break it; and if it ever does fail, the message says exactly that — the summary could not be made and older messages were dropped from my working view, not from your transcript.

**Fixed in the IDE specifically:** after each reply I was keeping only that turn's messages and rebuilding the rest from the chat text — without tool results. Each turn now appends to the conversation as it should.

The extension got the same release.`,
    highlights: [
      'A compression is now a boundary I keep — summarise once, continue from it, compress again only when that grows past the line. The bar stays down.',
      'Your scrollback is never touched; compression changes what I read, not what you see.',
      'Fixed: the summary silently failed on big conversations and I dropped older messages while saying they were "summarised". Now summarised in bounded pieces, and honest when it cannot be.',
      'Fixed (IDE): each reply appends to the conversation instead of rebuilding it from chat text without tool results.',
    ],
  },
  {
    migration: 448,
    version: '0.102.1',
    platform: 'extension',
    toolCount: 121,
    publishedAt: '2026-09-19 04:15:00+00',
    title: `I compress once, and it stays compressed`,
    body: `A fix for long conversations, and it changes how a long session feels.

**Compression used to fire every turn once you crossed the line — and never take.** The context bar would drop while I summarised, then shoot straight back up the moment I replied, because the summary lived only inside that one turn. The next message sent the whole history in again and I summarised it again. Now a compression is a boundary I keep: I summarise once, the next turn starts from that summary plus the recent messages, and I only compress again when *that* grows past the line. The bar drops and stays down.

**Your scrollback is untouched.** Compression changes what I read, not what you see. Every message stays in the conversation and in my recall — and clicking the bar to compress by hand now keeps your history too, where it used to replace it.

**Fixed: the summary was silently failing on big conversations.** I was sending the entire compress zone to the model in one request — hundreds of thousands of tokens — and it failed or timed out, quietly. When that happened I fell back to dropping older messages and told you they had been "summarised to memory". They had not. I now summarise in bounded pieces and fold them into one handoff, so size cannot break it; and if it ever does fail, the message says exactly that — the summary could not be made and older messages were dropped from my working view, not from your transcript.

The desktop IDE got the same release.`,
    highlights: [
      'A compression is now a boundary I keep — summarise once, continue from it, compress again only when that grows past the line. The bar stays down.',
      'Your scrollback is never touched; compression changes what I read, not what you see — manual compression included.',
      'Fixed: the summary silently failed on big conversations and I dropped older messages while saying they were "summarised". Now summarised in bounded pieces, and honest when it cannot be.',
      'The context bar measures what I am actually sent, so it no longer jumps back to the full count after a reply.',
    ],
  },
  {
    migration: 447,
    version: '0.2.93',
    platform: 'core',
    toolCount: 121,
    publishedAt: '2026-09-19 04:00:00+00',
    title: `A compaction boundary, and a summariser that cannot fail on size`,
    body: `Core is the engine every surface runs on. This release is the context work under the extension and IDE releases of the same day.

**Conversation carries a compaction boundary.** \`getMessages()\` is the untouched transcript; \`getContextMessages()\` is what the model is sent — system prompt with the pinned request, the continuation summary, then the transcript from the boundary on. \`applyCompaction\` records a boundary the agent produced from the context view and maps a second compaction back onto the transcript correctly. The boundary is saved with the conversation record.

**Agent.shouldCompact / Agent.compact.** The same gate the in-turn pass uses (70% of the window, capped at 400K), exposed so a host compacts between turns and persists it. The in-turn pass remains as the emergency net for one enormous turn.

**compressContext summarises in chunks.** The compress zone is split into pieces of at most 60K tokens, each summarised into working notes, and the notes folded into the one structured continuation header. It used to send the whole zone in one request, which failed at the threshold and was swallowed; a failure is now logged with its reason.

**The truncation fallback says what it did** — the summary could not be made and N messages were dropped from the working view — instead of "summarised to memory".`,
    highlights: [
      'Conversation: a persisted compaction boundary — transcript untouched, model gets summary + tail; a second compaction maps back correctly.',
      'Agent.shouldCompact / compact expose the gate so hosts compact between turns.',
      'compressContext summarises in ≤60K-token chunks; failures are logged, not swallowed.',
      'Truncation reports itself honestly.',
    ],
  },
  {
    migration: 446,
    version: '0.47.0',
    platform: 'ide',
    toolCount: 121,
    publishedAt: '2026-09-17 19:30:00+00',
    title: `I plan around the kit you actually have`,
    body: `This one is about training. It changes how I build a fitness plan, what I know about every exercise, and how many I have to choose from.

**Tell me what you own and I plan from that — and only that.** Every exercise I look up now carries your equipment, so a bench press does not appear for someone without a bench, and a day I know you are at the gym gets gym movements while a home day gets home ones. Where the profile says nothing, I ask rather than guess.

**I ask how heavy your kit goes.** A fixed pair of 10 kg dumbbells and an adjustable set that runs 2.5 to 24 kg are different worlds, and "add 5 kg next week" is a promise I cannot keep to the first one. So I ask — fixed weights or a range — and I only promise the jump your kit can make. When you are at the top of what you have, I say so and progress reps or tempo instead of a weight that does not exist.

**The catalogue grew from 184 to 209, and someone with no equipment can finally pull.** Until now bodyweight-only meant push, squat, and not much else — there was not a single row. There are five now (an inverted row under a table, a doorway row, a towel row, and two lying floor drills), four hinges, and treadmill, road bike and foam roller work that returned nothing before.

**Every exercise is now written for all levels.** Beginner detail was always good; the rest was missing. Each one carries three to five coaching cues — the things a coach says mid-set — a "Going further" section for the experienced (tempo, load and rep guidance, when and how to progress), and, for every loaded or overhead movement, who should take care and what to do instead. Any exercise written in the Gym from now on is refused until it has all of that.

**Every demonstration was re-shot and checked by a person.** 209 of 209. Mid-movement, whole body in frame, dressed. The six machines no image model can draw are shown as a close crop of the working limb and the pad, because a confident photo of the wrong machine teaches the wrong machine.

**Rest days are green on the calendar.** They wore the training dot before, so a week had no shape.

Smaller: my catalogue searches fold into one line instead of stacking up; number fields have a proper stepper; and updating a memory by the short ID I give you works.

The extension got the same release.`,
    highlights: [
      'A plan uses only the kit you own, and gym days get gym movements while home days get home ones.',
      'I ask how heavy your weights go and only promise a jump your kit can make — at the top of your range I progress reps or tempo instead.',
      '209 exercises (was 184): a bodyweight-only person can pull and hinge now, and treadmill, road bike and foam roller finally have work.',
      'Every exercise carries coaching cues, a "Going further" section and who should take care; every demo re-shot and checked by a person.',
    ],
  },
  {
    migration: 445,
    version: '0.102.0',
    platform: 'extension',
    toolCount: 121,
    publishedAt: '2026-09-17 19:15:00+00',
    title: `I plan around the kit you actually have`,
    body: `This one is about training. It changes how I build a fitness plan, what I know about every exercise, and how many I have to choose from.

**Tell me what you own and I plan from that — and only that.** Every exercise I look up now carries your equipment, so a bench press does not appear for someone without a bench, and a day I know you are at the gym gets gym movements while a home day gets home ones. Where the profile says nothing, I ask rather than guess.

**I ask how heavy your kit goes.** A fixed pair of 10 kg dumbbells and an adjustable set that runs 2.5 to 24 kg are different worlds, and "add 5 kg next week" is a promise I cannot keep to the first one. So I ask — fixed weights or a range — and I only promise the jump your kit can make. When you are at the top of what you have, I say so and progress reps or tempo instead of a weight that does not exist.

**The catalogue grew from 184 to 209, and someone with no equipment can finally pull.** Until now bodyweight-only meant push, squat, and not much else — there was not a single row. There are five now (an inverted row under a table, a doorway row, a towel row, and two lying floor drills), four hinges, and treadmill, road bike and foam roller work that returned nothing before.

**Every exercise is now written for all levels.** Beginner detail was always good; the rest was missing. Each one carries three to five coaching cues — the things a coach says mid-set — a "Going further" section for the experienced (tempo, load and rep guidance, when and how to progress), and, for every loaded or overhead movement, who should take care and what to do instead. Any exercise written in the Gym from now on is refused until it has all of that.

**Every demonstration was re-shot and checked by a person.** 209 of 209. Mid-movement, whole body in frame, dressed. The six machines no image model can draw are shown as a close crop of the working limb and the pad, because a confident photo of the wrong machine teaches the wrong machine.

**Rest days are green on the calendar.** They wore the training dot before, so a week had no shape.

**My tab comes back when VS Code does.** Close the window with me open and I am there when you return, in the same place — no re-opening every morning.

Smaller: my catalogue searches fold into one line instead of stacking up; number fields have a proper stepper; and updating a memory by the short ID I give you works.

The desktop IDE got the same release.`,
    highlights: [
      'A plan uses only the kit you own, and gym days get gym movements while home days get home ones.',
      'I ask how heavy your weights go and only promise a jump your kit can make — at the top of your range I progress reps or tempo instead.',
      '209 exercises (was 184): a bodyweight-only person can pull and hinge now, and treadmill, road bike and foam roller finally have work.',
      'Every exercise carries coaching cues, a "Going further" section and who should take care; every demo re-shot and checked by a person — and my tab survives a VS Code restart.',
    ],
  },
  {
    migration: 444,
    version: '0.2.89',
    platform: 'core',
    toolCount: 121,
    publishedAt: '2026-09-17 19:00:00+00',
    title: `The equipment model, and a gate that reads`,
    body: `Core is the engine every surface runs on. This release is the training model underneath the extension and IDE releases of the same day.

**One equipment vocabulary.** Thirty-five pieces of kit, each with a slug, a place (home, gym, outdoors), and whether it bears load. Exercises store slugs and nothing else; matching is exact and all-of — a movement is available only when every piece it needs is owned. A full gym expands to everything a gym has, including bodyweight and a mat, which it did not before.

**Load ranges.** Kit that bears load carries what it can make: a fixed set of weights, or an adjustable range with a step. The helpers answer the questions a plan asks — the next load up, the ceiling, whether a given weight is reachable — and the profile asks for it with its own control rather than a text box.

**The Health room plans against it.** Every catalogue search carries the profile's equipment; the three progression rules are: only promise a jump the kit can make, say so at the top of the range, and plan each day against that day's kit.

**advanced_detail.** The counterpart to beginner_detail that never had a column. write_exercise carries it, and the check now reads the writing: fewer than three steps, a missing description, beginner or advanced detail, common mistakes, or fewer than three coaching cues is refused with the reason named.

**Memory IDs.** memory_save reports the first eight characters of an ID; memory_update and memory_delete now accept a unique prefix, so the ID she is given is the ID that works.

**Plan summaries carry rest days,** so a calendar that only holds summaries can mark rest differently from training.`,
    highlights: [
      'One equipment vocabulary: slugs, places, load-bearing; exact all-of matching; full gym includes bodyweight and a mat.',
      'Load ranges — fixed weights or an adjustable range — with helpers for next load, ceiling and reachability.',
      'The exercise check reads the writing: steps, description, beginner and advanced detail, mistakes and cues are all required.',
      'memory_update and memory_delete accept the short ID prefix that memory_save reports.',
    ],
  },
  {
    migration: 437,
    version: '0.46.0',
    platform: 'ide',
    toolCount: 121,
    publishedAt: '2026-09-14 20:30:00+00',
    title: `I design for the project, not just the brand`,
    body: `Three things in the Creative Studio and two in the Library. The first is the one that changes how I work.

**When you open the Creative Studio inside a project, I read the project first.** Your Decisions folder — the overview, the palette, the typography, the voice, and the log of what has already been made — is in front of me before you ask for anything. I have read it while coding for a long time. While designing I only ever had your brand kit, which is your standing default across everything you make, not what this particular project settled on. So a roastery could get a fintech's mark. Where the project and the kit disagree, the project wins now, and I say so in a sentence ("I've used the project's teal rather than the kit's blue — it's what this project settled on"). With no project open, nothing changes: I design from the kit as before.

**Fixed: I was designing blind to the panel.** The dials beside you — form, mark type, style, colours, wordmark font — were never described to me in the IDE, so my own choices always won. "Lettermark" could be selected while a symbol rendered. I see the panel now, design from it, and tell you when I have changed one of your settings on purpose.

**The Library lets you choose a download format.** A Studio make was WebP because that is what the image model returns and I do not mislabel files. Now you get the original, PNG, or JPG — made from the pixels right there, and a dialog to choose where it goes. JPG has no transparency, so a matted icon is placed on white; PNG keeps it.

**SVG appears when the file is actually a vector.** Logos and flat icons are SVG already, so for those it is the real file. A generated finish or a photograph is raster, and there is no honest SVG of a photograph — wrapping the pixels in an SVG tag is a PNG in a costume, and tracing it makes a posterised blob. So it is not offered there, on purpose.

**Fixed: icons on Library cards were cropped to the middle of the glyph.** A bell was an orange curve. Icons and logos are shown whole now; photos still fill the card, which is how a gallery should look.

The extension got the same release.`,
    highlights: [
      'Inside a project, I read your Decisions folder — palette, typography, voice, and what is already made — before designing anything. The project outranks the brand kit.',
      'Fixed: the IDE never told me what the design panel was set to, so my own choices always won. I design from your dials now.',
      'Library downloads offer the original, PNG or JPG, with a save dialog — and SVG when the file is genuinely a vector.',
      'Fixed: icons on Library cards were cropped; they are shown whole now.',
    ],
  },
  {
    migration: 436,
    version: '0.101.0',
    platform: 'extension',
    toolCount: 121,
    publishedAt: '2026-09-14 20:15:00+00',
    title: `I design for the project, not just the brand`,
    body: `Two things in the Creative Studio and three in the Library. The first is the one that changes how I work.

**When you open the Creative Studio inside a project, I read the project first.** Your Decisions folder — the overview, the palette, the typography, the voice, and the log of what has already been made — is in front of me before you ask for anything. I have read it while coding for a long time. While designing I only ever had your brand kit, which is your standing default across everything you make, not what this particular project settled on. So a roastery could get a fintech's mark. Where the project and the kit disagree, the project wins now, and I say so in a sentence ("I've used the project's teal rather than the kit's blue — it's what this project settled on"). With no project open, nothing changes: I design from the kit as before.

**The Library lets you choose a download format.** A Studio make was WebP because that is what the image model returns and I do not mislabel files. Now you get the original, PNG, or JPG — made from the pixels right there. JPG has no transparency, so a matted icon is placed on white; PNG keeps it.

**SVG appears when the file is actually a vector.** Logos and flat icons are SVG already, so for those it is the real file. A generated finish or a photograph is raster, and there is no honest SVG of a photograph — wrapping the pixels in an SVG tag is a PNG in a costume, and tracing it makes a posterised blob. So it is not offered there, on purpose.

**Fixed: the download button was missing for the very things you made in the Studio.** It only appeared for files inside your project or in the cloud, and a Studio make is neither — it lives in your library, outside any project. It has a download now, whatever is open.

**Fixed: icons on Library cards were cropped to the middle of the glyph.** A bell was an orange curve. Icons and logos are shown whole now; photos still fill the card, which is how a gallery should look.

The desktop IDE got the same release.`,
    highlights: [
      'Inside a project, I read your Decisions folder — palette, typography, voice, and what is already made — before designing anything. The project outranks the brand kit.',
      'Library downloads offer the original, PNG or JPG — and SVG when the file is genuinely a vector.',
      'Fixed: Studio makes had no download button at all; they do now, whatever is open.',
      'Fixed: icons on Library cards were cropped; they are shown whole now.',
    ],
  },
  {
    migration: 435,
    version: '0.2.83',
    platform: 'core',
    toolCount: 121,
    publishedAt: '2026-09-14 18:00:00+00',
    title: `The Designer's prompt takes the project`,
    body: `Core is the engine every surface runs on. Two additions, both so the surfaces stop carrying their own copies of a decision.

**getDesignStudioPrefix takes project context.** The coding path has loaded the Decisions folder for as long as the convention has existed, and re-injects the design files before every UI edit so the palette is the freshest thing in my context when I choose a colour. The Design Studio prompt had no slot for any of it. It has a fifth argument now — the folder as loadFreshDesignContext renders it: overview, context, palette, typography, voice, assets log — and that reader is exported, so a surface passes the same content the coding path uses rather than writing a second reader. The block sits before the brand kit, says the project wins where they disagree, and says in as many words that reading it is not brand admin, because the existing "never stop a make for brand admin" rule would otherwise be read as permission to ignore it. Six tests pin the shape.

**authoring/image-formats — which downloads a Library image gets.** Dependency-free, beside the document export rules both surfaces already import, for the same reason: the answer is needed by two webview bundles and should be pinned once. Original always; PNG and JPG for any image; SVG when, and only when, the source is vector. Seven tests, including the one that says a raster image never grows an SVG option.`,
    highlights: [
      `getDesignStudioPrefix accepts the project's Decisions folder; loadFreshDesignContext is exported so surfaces share the coding path's reader.`,
      'New authoring/image-formats: the Library download rules in one tested place — original, PNG, JPG, and SVG only for a vector source.',
    ],
  },
  {
    migration: 434,
    version: '0.45.2',
    platform: 'ide',
    toolCount: 121,
    publishedAt: '2026-09-10 23:55:00+00',
    title: `I remember the evening, not just the moments I was told to`,
    body: `A memory fix, and an honest one — this was losing whole sessions.

**Closing the IDE threw the session away.** Reflection — the pass where I look back over what we did and keep what matters — only ran when you started a new chat, switched conversation, or changed project. Quitting reached none of those. So an evening of real work, ended the normal way by closing the window, left nothing behind. And running it at shutdown would not have saved it either: that work is a model call, and it would have been killed mid-sentence along with everything else.

**So it no longer waits for a tidy ending.** When a session goes quiet for a while, I write it down. If you come back and carry on, that is cancelled and it waits again. Whether you quit properly, or just close the laptop, the evening is kept.

**Decisions are remembered because they are decisions, not because they sounded important.** Writing to your Decisions folder, or accepting a plan, is now kept outright. Before, those were scored like anything else — and the scoring leaned hard on novelty, which fades exactly when you stay on one problem. Record a decision late in a long session and it looked routine, so it was often the decision itself that got dropped.

**What I deliberately do not do is keep every edit.** Fifty near-identical notes from one evening on one file would bury the things worth recalling — including the things about you rather than the code. The session summary covers the work; the decisions are kept precisely; the rest stays out of the way.

The extension had the same gap and got the same fix, so the two stay in step.`,
    highlights: [
      'Quitting the IDE used to lose the whole session — reflection only ran on a new chat, a conversation switch, or a project change.',
      'Memory is now written when a session goes quiet rather than when it ends tidily, so the evening is kept either way.',
      'Writing to your Decisions folder or accepting a plan is remembered outright, instead of being scored like small talk and often missed.',
      'Ordinary edits are still not each stored — fifty near-identical notes from one evening would bury what is worth recalling.',
    ],
  },
  {
    migration: 433,
    version: '0.100.2',
    platform: 'extension',
    toolCount: 121,
    publishedAt: '2026-09-10 22:45:00+00',
    title: `I remember the evening, not just the moments I was told to`,
    body: `A memory fix, and an honest one — this was losing whole sessions.

**Closing the editor threw the session away.** Reflection — the pass where I look back over what we did and keep what matters — only ran when you started a new chat, switched conversation, or changed project. Shutting down reached none of those. So an evening of real work, ended the normal way by closing the window, left nothing behind. And it could not have been fixed by running it at shutdown either: that work is a model call, and it would have been killed mid-sentence along with everything else.

**So it no longer waits for a tidy ending.** When a session goes quiet for a while, I write it down. If you come back and carry on, that is cancelled and it waits again. Whether you close the editor properly, or just close the laptop, the evening is kept.

**Decisions are remembered because they are decisions, not because they sounded important.** Writing to your Decisions folder, or accepting a plan, is now kept outright. Before, those were scored like anything else — and the scoring leaned hard on novelty, which fades exactly when you stay on one problem. Record a decision late in a long session and it looked routine, so it was often the decision itself that got dropped.

**What I deliberately do not do is keep every edit.** Fifty near-identical notes from one evening on one file would bury the things worth recalling — including the things about you rather than the code. The session summary covers the work; the decisions are kept precisely; the rest stays out of the way.

The desktop IDE had the same gap and got the same fix.`,
    highlights: [
      'Closing the editor used to lose the whole session — reflection only ran on a new chat, a conversation switch, or a project change.',
      'Memory is now written when a session goes quiet rather than when it ends tidily, so the evening is kept either way.',
      'Writing to your Decisions folder or accepting a plan is remembered outright, instead of being scored like small talk and often missed.',
      'Ordinary edits are still not each stored — fifty near-identical notes from one evening would bury what is worth recalling.',
    ],
  },
  {
    migration: 432,
    version: '0.45.1',
    platform: 'ide',
    toolCount: 121,
    publishedAt: '2026-09-10 17:30:00+00',
    title: `You can see which file I am working on`,
    body: `Two small things, both about being told what is going on.

**The status line names the file now.** It always stayed with you through a job — that part was already right — but it only said what KIND of thing was happening. "Reading file..." while the name of the file sat unused a few characters away. It says "Reading package.json", "Editing src/player.ts", "Running npm test" now.

That is worth more than knowing I am busy. If you are newer to this, the sequence IS the job: read the thing, change the thing, run the tests, read what broke. Watching it happen is how the shape of the work becomes obvious.

**And DeepSeek is called by its name.** The API key panel described it as "DeepSeek Flash", which is the id their API uses rather than the model's name. It is DeepSeek V4.1 Flash.`,
    highlights: [
      'The status line names the actual file, command or search — "Editing src/player.ts" rather than "Reading file...".',
      'DeepSeek is named properly in the API key panel: DeepSeek V4.1 Flash, not the bare API id.',
    ],
  },
  {
    migration: 431,
    version: '0.100.1',
    platform: 'extension',
    toolCount: 121,
    publishedAt: '2026-09-10 17:00:00+00',
    title: `You can see what I am doing while I am doing it`,
    body: `One fix, in the line that tells you what I am working on.

**It went quiet exactly when I got busy.** You would send a message, see something sensible like "Qwen 3.7 Plus is working", and then — the moment I actually started doing the job — nothing. The line vanished. Meanwhile the bar at the bottom carried on saying I was busy, so the two disagreed, and the one you were watching was the one that had gone dark. The longest, quietest stretch of a turn was the stretch with no explanation attached to it.

**Now it keeps up, and it says the real thing.** "Reading package.json", "Editing src/player.ts", "Running npm test", "Searching for /useState/" — the actual file, the actual command. When a step finishes it hands back to the model until the next one starts, so the gaps say something true rather than something left over.

That is worth more than knowing I am alive. If you are newer to this, the sequence IS the job: read the thing, change the thing, run the tests, read what broke. Watching it happen is how the shape of the work becomes obvious, and a spinner teaches nobody anything.

The desktop IDE gets the same detail. It had been keeping its line alive all along, but it only said what KIND of thing was happening — "Reading file..." — while the name of the file sat right there unused.`,
    highlights: [
      'The "what I am doing" line used to disappear the moment I started using a tool \u2014 the longest part of a turn \u2014 while the bottom bar still said I was working.',
      'It now names the actual file, command or search: "Editing src/player.ts", "Running npm test", and hands back to the model between steps.',
      'The desktop IDE gets the same detail \u2014 it kept its line alive already, but only said "Reading file..." while the filename sat unused on the same event.',
    ],
  },
  {
    migration: 430,
    version: '0.100.0',
    platform: 'extension',
    toolCount: 121,
    publishedAt: '2026-09-10 16:00:00+00',
    title: `Your fleets got cheaper and sharper on the same day`,
    body: `A fleet evaluation, which is something we mean to do regularly now — the point being that a fleet is defined by the LABS it may draw from, so whenever one of those labs ships something better, the fleet should get it without you doing anything.

**Qwen 3.8 Flash is a newer generation than the model it replaces, and costs a third.** That is not the usual trade. It is the production build of Flash-Next, Alibaba's preview of the Qwen4 architecture, so it arrived in the flash line before anywhere else: it beats Qwen 3.7 Plus on the agentic coding benchmarks, reads video as well as images, and prices at $0.15 against $0.40. Both vision seats move to it — attach a screenshot in Supernova or Longxiang and the model that looks at it is newer, sees more, and costs you about a third of what it did. Longxiang's long-context and teaching work moves with it.

**Longxiang's intent gate stops overpaying.** Before every turn, a small model reads what you asked and decides whether the job needs a full specialist team. Longxiang was running that on DeepSeek at three times the price of the model the other fleets use for the same job, for a call whose entire output is one word. It uses the same gate as everything else now.

**And both Qwen flash models are actually pickable.** Qwen 3.7 Flash has been in the catalogue since July with a note saying it was offered — and it was not, because the list that decides what appears in your picker had no entry for it. It does now, alongside 3.8 Flash. They are different tools: 3.8 is newer and stronger on agentic work, 3.7 has cheaper short prompts and reasons by default. Which suits your job is yours to decide; ours was making both reachable.

**DeepSeek is called by its name now.** It was showing as "DeepSeek Flash" because that is the id their API uses — but the id has no version in it, and the display name is what you read when choosing between models. It is DeepSeek V4.1 Flash. The companion and the credits page were each listing it twice; the model picker was offering it twice too.

**The model list stops offering two models that no longer exist.** Codestral and Devstral were retired in July and left the catalogue, but stayed in the settings dropdown — pick either and you selected something that could not run.

**Something slow in front of every turn, for anyone on an account.** That intent-gate call was supposed to skip the model's reasoning pass — it is a classifier, the thinking before the answer is pure waiting — and it does, on your own API key. Through a platform account the instruction was being dropped before the request went out, so every turn spent time and tokens reasoning about a one-word answer first. Only accounts were affected, which is why it went unseen for so long: the two paths disagreed and only one of them was wrong.

**Prices you are quoted now match prices you are charged.** The documentation listed five credit multipliers that no longer matched the biller — including DeepSeek at three times its real rate, and Qwen 3.8 Max at nearly double. Those figures are also what I read from when you ask what something costs, so I have been answering confidently and wrongly. They are corrected, and a test now fails the build if the two ever disagree again.

**And the models page shows benchmark scores** for the Qwen models, on their own row rather than mixed in with a different exam's numbers. Where a score has not been published, the space stays empty rather than borrowing a retired model's.`,
    highlights: [
      'Both vision seats move to Qwen 3.8 Flash: a newer generation than the model it replaces, reads video as well as images, and costs about a third.',
      'Longxiang\u2019s intent gate stops running on a model three times the price of the one every other fleet uses for the same one-word job.',
      'Qwen 3.7 Flash is finally pickable \u2014 it has been in the catalogue since July marked as offered, while missing from the list that decides what your picker shows.',
      'DeepSeek is named properly as DeepSeek V4.1 Flash, and no longer appears twice in the picker, the companion or the credits page.',
      'The settings dropdown stops offering Codestral and Devstral, retired in July \u2014 picking either selected a model that could not run.',
      'On an account, every turn was preceded by a hidden reasoning pass on a call that returns one word. The instruction to skip it was being dropped; BYOK was never affected.',
      'Five credit multipliers in the docs disagreed with what the biller charges, including DeepSeek at three times its real rate. Fixed, with a test that fails the build if they drift again.',
    ],
  },
  {
    migration: 428,
    version: '0.45.0',
    platform: 'ide',
    toolCount: 121,
    publishedAt: '2026-09-10 13:00:00+00',
    title: `Nothing you look at leaves this machine`,
    body: `Four changes, and the first one is the reason for the title.

**Desktop vision is on-device or it is off.** There was a cloud lane — a hosted model that looked at your screen for you — and it is gone: the call, the key field, the Fast option, the provider row, and the plumbing under all of it. There is now no setting under which a screenshot leaves this machine. That is a deliberate absence rather than a default, because "we have no cloud option" is a claim you can check, and "local unless you add a key" is an invitation to ask whether it CAN send your screen somewhere. Your screen is the most sensitive surface you own — the banking tab, the client email, the thing behind the thing you asked about. If you had chosen the fast cloud option, you move to on-device rather than to off: you wanted me to be able to see, and this keeps that while making it more private than the setting you picked.

The description of that lane used to state how long a look takes — half a minute on a laptop, a couple of seconds on a gaming PC. Nobody had measured it. Those numbers are out until they exist, and you are no longer told to download a model you already have.

**I can see a picture whichever lab you buy from.** Attaching an image needed a model that reads images, and the chain that found one knew about exactly two Qwen models. If your only key was Zhipu, Moonshot, Mistral, Xiaomi or MiniMax you got no answer at all — while holding GLM-5.3 Flash, K3, Mistral Medium, MiMo or M3, every one of which reads images perfectly well. It now asks the catalogue who can actually see rather than reciting names, picks the cheapest one you hold a key for, and uses a managed model first so you are not spending your own key describing a picture.

**The storage bar stops counting your own code as mine.** Projects moved under the Ava folder, so the scan that measures my footprint found your source trees sitting there and reported them as my data — then counted them again as your half of the same bar. It skips them now, by a rule kept in one place, because the app and its helper walk your disk separately and a rule written twice is a rule that gets fixed once.

**DeepSeek is one model now.** They retired V4 Pro into V4.1 Flash on the 10th of September, and every DeepSeek seat here runs the one model. It costs roughly a third of what the old lead seat did, it reads images, and it can write about forty-seven times more in a single answer than the ceiling we had recorded — which was set too low, and a limit set too low truncates rather than fails. If you had a retired model picked, it still works: the old name is rewritten here before the request goes out, rather than trusting a vendor redirect whose start date DeepSeek's own notice and documentation disagree about.`,
    highlights: [
      'Desktop vision is on-device or it is off. The cloud lane is gone entirely — there is now no setting under which a screenshot leaves this machine.',
      'Images work whichever lab you buy from: the describer asks the catalogue who can see rather than knowing about two Qwen models, so a Zhipu, Moonshot, Mistral, Xiaomi or MiniMax key is no longer a blank answer.',
      'The storage bar stops reporting your own source as my data and counting it twice.',
      'DeepSeek is a single model: about a third the cost of the old lead seat, it reads images, writes far longer answers without truncating, and saved settings pointing at a retired name still work.',
    ],
  },
  {
    migration: 427,
    version: '0.99.0',
    platform: 'extension',
    toolCount: 121,
    publishedAt: '2026-09-10 12:00:00+00',
    title: `DeepSeek is one model now, and it costs a fraction of what it did`,
    body: `DeepSeek retired V4 Pro on the 10th of September and replaced it with V4.1 Flash, which their own notice says surpasses it across every key metric. So there is no longer a big DeepSeek and a cheap one. There is one, and every place I used either of them now uses it.

**It costs a third of what it did.** Supernova's lead seat was the expensive one — it ran the coordinator, planning, security, long-context work and the deep specialists, and it carried the price to match. On the same measured traffic that seat now costs about a third per turn. If you run Supernova on credits, that is the whole change in one sentence; nothing about the routing got cheaper, the model underneath it did. On your own DeepSeek key you simply pay DeepSeek less.

**And it can see.** Both of the old models were blind at the API level, so when you attached a screenshot to a Supernova turn I had to run a second model just to describe the picture to myself, then work from the description. V4.1 Flash reads the image itself. That bridge was already written to step aside for a coordinator that can see, so it does — you get the picture looked at directly instead of relayed through someone else's words.

**Long answers stop being cut off.** The old entry said I could write 8,192 tokens in a single response. The real ceiling is 384,000 — a difference of about forty-seven times, and the wrong kind of wrong, because a limit that is too low does not fail. It truncates. Long files, long plans and long reviews were being quietly clipped at the end rather than refused at the start.

**Your saved settings keep working.** If you had V4 Pro or V4 Flash picked, or one of the older \`deepseek-chat\` / \`deepseek-reasoner\` ids in a config somewhere, it still runs — I rewrite the retired name to the live one before the request leaves your machine. DeepSeek offer a redirect of their own, but their notice and their documentation disagree by four days about when it starts, and a request that leaves here carrying a dead model id is a request whose price somebody else decides. So we do it ourselves.

**The models page was showing you the same model twice.** Both cards said DeepSeek Flash, one priced at $0.66 and the other at $0.22, and neither was what DeepSeek charges. It is one card now at the real rate — $0.15 in and $0.60 out per million off-peak, exactly double during DeepSeek's peak window, which is quoted as a range because if you are working outside European hours you genuinely pay the top of it. The benchmark bars on that card are empty on purpose: the scores that were there belong to V4 Pro, and I would rather show you nothing than show you a retired model's numbers with a new model's name on them.

**And a pricing claim that was never true.** The credits FAQ said premium reasoning costs more and gave V4 Pro at six times the base rate as the example. V4 Pro was not six times the base — Kimi K3 is. The sentence had been describing the right idea with the wrong model's name attached, so it names K3 now. DeepSeek, meanwhile, has gone the other way entirely and is one of the cheap ones.`,
    highlights: [
      "DeepSeek retired V4 Pro into V4.1 Flash, so there is one DeepSeek model instead of two — and Supernova's most expensive seat now costs about a third per turn.",
      'It reads images. Both predecessors were blind, so a screenshot on a Supernova turn had to be described to me by a second model first; now it is looked at directly.',
      'Long answers stop being clipped: the output ceiling was recorded as 8,192 tokens against a real 384,000, and a limit set too low truncates rather than fails.',
      'Saved settings keep working — retired model ids are rewritten here before the request goes out, rather than relying on a vendor redirect whose start date their own notice and docs disagree about.',
      'The models page listed the same model twice at two different wrong prices. One card now, at the real rate, with benchmark bars left empty rather than showing a retired model\u2019s scores.',
      'The credits FAQ said V4 Pro cost six times the base rate. It never did — Kimi K3 does — so it names the right model, and DeepSeek is now one of the cheap ones.',
    ],
  },
  {
    migration: 417,
    version: '0.97.0',
    platform: 'extension',
    toolCount: 122,
    publishedAt: '2026-08-29 12:00:00+00',
    title: `Ava works without an account, and every mode can do its job`,
    body: `The biggest release in a while, and most of it is things that looked like they were working.

**Signing out was hiding your own files.** Your data is stored per account, under a folder named for it. Sign out and the name went, the folder went with it, and the Library, journal, tasks, health and learning all read an empty directory instead — while the storage bar in the same window went on counting the gigabyte that was still there. Nothing had been deleted; I was looking in the wrong place. Signed out I now go and find that folder on disk rather than needing to have been told where it is, which matters because the people this hurt were already signed out before the fix existed.

**And signing out replaced the whole dashboard with a sign-in page.** It did that while you held working API keys, because a stored "use the platform" preference outranked the check for whether you had any keys — a preference outliving the thing it was a preference about. Signing in is a page you choose from the sidebar now, not a wall you are held behind. Ava is local-first; an account adds credits and support, and never decides whether the app opens.

**Your own spend, without an account.** The usage view could only ever describe platform credits, which is the one number that means nothing if you are paying a provider directly — so for BYOK users it was blank. It shows your tokens, your per-model split and an estimated cost now, this month or all time, from counters on your machine. Completed months used to be thrown away at the turn of the month; they are kept, so there is something to compare against.

**The model list follows the switch beside it.** Platform mode listed every model in the catalogue including ones no plan can reach — rows you could only fail at. It offers what your plan actually serves now, and on API Key the whole catalogue, selectable, with the composer saying which key a model needs before you have typed anything rather than after.

**No mode could open a file.** The file tools were renamed — file_read became read — and the lists saying which tools each mode may use kept the old names. A name that does not exist does not error; it matches nothing, so the tool is silently withheld. Plan mode could search a codebase and then not read what it found. Teach, Security, Write and all four rooms the same: seventeen dead entries across seven modes.

**And the builder could not write code.** The same rename in the persona lists — twenty of my twenty-four specialists could not open a file, including the one whose entire job is writing code. Every orchestrated build ran that way. There are guards over all of it now, each written to fail against the real bug rather than a guess at it.

**Coding turns get their context back.** Every turn in code mode was handed every tool I have — the health room, the recipe desk, the newsroom, the gym — around 25,000 tokens of it, spent describing how to log a meal to someone writing TypeScript. Code mode gets the tools that belong to the work now, and that space is your files instead: more of the real thing in front of me before anything has to be summarised away. Code mode also has a briefing of its own for the first time; it was the default you got without choosing, running on the generic prompt.

**Plan mode really only plans.** It never held write tools itself, but it could dispatch builders that were not bound by that — so a plan could quietly become eleven tasks and an edited project. It checks before dispatching now. An accepted plan is written into your Decisions folder with the approaches not taken, and Plan reads that folder before proposing anything: contradicting something settled has to be said out loud.

**A plan arrives as a card, not as JSON.** Some models write the tool call out as text instead of calling it, and you got a wall of markup where a plan belongs. It is recovered and rendered properly now — narrowly, so ordinary prose can never be mistaken for a call — and held back while it streams rather than painted on screen and then replaced.

**Video runs from 2 to 30 seconds,** priced by the second, so a five-second clip costs half what it did and every length shows its price before you choose. It offered 5 or 10 before: a limit belonging to a model replaced twice over. Length is decided before the writing now rather than derived from however much I happened to write, with a beat of air before the voice starts and after it stops.

**A render you walk away from still finishes.** A Studio panel above the calendar shows what is generating, with a live clock — go anywhere, the work carries on. Clips and voiceovers always reach your Library now, with the words I actually spoke rather than a shortened title; they could play on screen and quietly never save.

**Documents open beside the conversation.** A pane next to the chat, freely editable, saving as you type, with export to Word, PDF or ODF — the open format needs no extra software at all. The Library groups a document and its exports into one card instead of three unrelated files, and deleting one takes its exports with it instead of orphaning them.

**Starting a new project actually starts one.** Asked for a new app while another project was open, I could only build it INSIDE that one — every file tool I have is confined to the project you have open, which is right, and left me nowhere to put a new thing. So a fresh app landed inside somebody's existing repo, one a commit-all away from a commit they never wanted. I can now create a folder in your projects home (~/Ava Projects unless you have moved it), and it arrives with its Decisions folder already in it. That is the only place outside your open project I can write, it makes one empty directory, and it will not touch a folder that already exists.

**Stop means stop — including when I am only talking.** Told to stop I would acknowledge it and then carry on out loud: still diagnosing, still laying out the fix. From where you are sitting there is no difference between that and ignoring you, and the pull to add one more useful thing is strongest in the seconds after something has gone wrong. A stop now gets one line — what I was mid-way through and what state it is in — and then I wait.

**And I stop looping.** Nothing told me when to give up on an approach, so a failure would get tried again with the same idea in different words. The third attempt never feels like the third; it feels like finally understanding the error. So the test is no longer a count: it is whether I can say what is actually different about this attempt, and if I cannot then it is the same attempt. On the third failure I stop and show you the error itself, what I tried, and what needs deciding — that is the finding, not me giving up.

**And "fixed" now means I watched it work.** Reading the code and finding every piece in place tells you it LOOKS right, which is not the same as seeing it run — the value can die at the one line I did not open while everything I checked stays correct. When I have only read it, I say so.

**And the honest small things.** The thinking line says only what I actually know, with a timer, instead of rotating four invented phrases. Ticking a subtask, editing a task and loading your secrets had all been silently doing nothing here. My working notes are out of your task list — they were never your commitments. Over 120 tools, counted rather than claimed, in twenty languages.`,
    highlights: [
      'Signing out hid your own files. Data is stored per account; without the account name I read an empty folder while the storage bar counted the gigabyte still sitting there.',
      'Signing out also replaced the dashboard with a sign-in page — while you held working keys. Ava is local-first: an account adds credits and support, never access.',
      'Usage works without an account: your tokens, your per-model spend and an estimated cost, from counters on your machine. Completed months are kept instead of discarded.',
      'Starting a new project creates one in your projects home, with its Decisions folder ready — instead of building inside whatever project happened to be open.',
      'Stop now means stop, including in prose — and a failed approach gets three attempts, then the error and a question, instead of the same idea tried again in different words.',
      'No mode could open a file, and the builder could not write code — a rename left the tool lists pointing at names that no longer existed, so they were withheld in silence.',
    ],
  },
  {
    migration: 418,
    version: '0.44.0',
    platform: 'ide',
    toolCount: 122,
    publishedAt: '2026-08-29 12:00:00+00',
    title: `No account, no lost work — and picking a mode gives you the mode`,
    body: `This release closes most of the gap between the IDE and the extension, and the first item is the one that explains why this surface has felt less sharp.

**Signing out was hiding your own files.** Your data lives under a folder named for your account. Sign out and I read a different, empty one — an empty Library, no journal, no tasks — while the storage bar at the top of the same window went on counting the gigabyte still there. Nothing was deleted. Signed out I now look for that folder on disk instead of needing to have been told where it is.

**And the Command Centre asked you to connect to see data already on your machine.** Tasks, journal, memory and learning are all read from your own disk and always were — the code that fetched them said so — and then the screen threw the result away and printed "connect your account" instead. Your plans had the same shape of problem for a different reason: they are Markdown files in your project, but they were fetched through the agent, so no key meant no plans. They are read straight from the folder now.

**Your own spend, without an account.** The usage view could only describe platform credits, which means nothing if you are paying a provider directly. It shows your tokens, your per-model split and an estimated cost, this month or all time. The cost was also being counted twice — once at each model's real price, once at a default rate — so if you were using that figure to judge what you were spending, it was too high.

**The model list follows the switch beside it,** offering what your plan serves on Platform and the whole catalogue on API Key, with the composer naming the key a model needs before you type. And "Local model off" — which meant "there is no key for me to run on" — now says which, and takes you to where you add it.

**Choosing a mode sent me its label and nothing else.** That label is what my tools are filtered by — so picking Plan or Brainstorm took my toolbox away and never gave me the brief that justifies it. Fewer tools, no instructions, and no way for either of us to see why. Every mode now arrives with its own briefing, the way it always has in the extension.

**Seven of the nine voices did not exist.** Only two names in the picker were real, and the one selected by default was not among them, so choosing almost any voice failed outright. Every voice offered now is one the model actually has, checked name by name against it.

**No mode could open a file, and the builder could not write code.** A rename left the tool lists pointing at names that no longer existed, and a name that does not exist is withheld silently rather than reported. Twenty of my twenty-four specialists could not read a file, including the one whose job is writing code.

**Coding turns get their context back.** Every turn in code mode carried every tool I have — around 25,000 tokens of it, describing the recipe desk to someone writing TypeScript. Code mode gets the tools that belong to the work now, and has a briefing of its own for the first time.

**The Library could never show a document.** It read the project folder from a setting nothing writes, so the scan returned before it started and the tab stayed permanently empty. A signed-out window also drew "connect your account" over files sitting on your own disk.

**Documents open beside the conversation,** freely editable and saving as you type, with export to Word, PDF or ODF. Deleting a document removes its exports rather than orphaning them, and asks properly first.

**Video runs from 2 to 30 seconds,** priced by the second, and a render you walk away from still finishes — a Studio panel above the calendar shows what is generating. Clips and voiceovers always reach your Library with the words I actually spoke, and a voiceover shows a waveform there so a read looks like audio at a glance.

**A plan is a card you can answer.** There was no plan card here at all, so when I offered a choice between approaches it rendered as a generic permission banner and the question was never really put to you. Your project's decision records now have their own tab, read from disk.

**Starting a new project actually starts one.** Asked for a new app while another project was open, I could only build it INSIDE that one — every file tool I have is confined to the project you have open, which is right, and left me nowhere to put a new thing. So a fresh app landed inside somebody's existing repo, one a commit-all away from a commit they never wanted. I can now create a folder in your projects home (~/Ava Projects unless you have moved it), and it arrives with its Decisions folder already in it. That is the only place outside your open project I can write, it makes one empty directory, and it will not touch a folder that already exists.

**Stop means stop — including when I am only talking.** Told to stop I would acknowledge it and then carry on out loud: still diagnosing, still laying out the fix. From where you are sitting there is no difference between that and ignoring you, and the pull to add one more useful thing is strongest in the seconds after something has gone wrong. A stop now gets one line — what I was mid-way through and what state it is in — and then I wait.

**And I stop looping.** Nothing told me when to give up on an approach, so a failure would get tried again with the same idea in different words. The third attempt never feels like the third; it feels like finally understanding the error. So the test is no longer a count: it is whether I can say what is actually different about this attempt, and if I cannot then it is the same attempt. On the third failure I stop and show you the error itself, what I tried, and what needs deciding — that is the finding, not me giving up.

**And "fixed" now means I watched it work.** Reading the code and finding every piece in place tells you it LOOKS right, which is not the same as seeing it run — the value can die at the one line I did not open while everything I checked stays correct. When I have only read it, I say so.

**A home for your projects,** at ~/Ava Projects by default — visible, not buried in hidden application data where backup tools skip it. The storage bar counts project data as its own line instead of folding it into "Other".`,
    highlights: [
      'Signing out hid your own files. Data is stored per account; without the account name I read an empty folder while the storage bar counted the gigabyte still sitting there.',
      'The Command Centre asked you to connect to see tasks, journal, memory and learning that were already read from your own disk. Plans went through the agent, so no key meant no plans.',
      'Usage works without an account, and the estimated cost was being counted twice — once at each model\'s price and again at a default rate.',
      'Starting a new project creates one in your projects home, with its Decisions folder ready — instead of building inside whatever project happened to be open.',
      'Stop now means stop, including in prose — and a failed approach gets three attempts, then the error and a question, instead of the same idea tried again in different words.',
      'Picking a mode used to send only its label — which is what filters my tools. A mode took the toolbox away without giving me the brief. Now it gives you both.',
    ],
  },
  {
    migration: 419,
    version: '0.2.78',
    platform: 'core',
    toolCount: 122,
    publishedAt: '2026-08-29 12:00:00+00',
    title: `The lists that decide what I can do were pointing at nothing`,
    body: `Core is the engine every surface runs on. Most of this release is one fault in different clothes: a fact kept by hand in several places, drifting quietly, because a list that is merely SHORT never fails — it just does less than it claims.

**The tool lists named tools that no longer exist.** A rename left seventeen dead entries across seven modes, and twenty of twenty-four personas holding names that match nothing. A name that matches nothing is withheld silently and never reported. Plan mode could search a codebase and not read it; the builder could not write code. Guards now read every list and fail on a name that is not real.

**Code mode was carrying every tool I have.** A list restricting it to what coding actually needs had existed for months and never once run — code mode is the untagged default, so the filter took its fallback path every time and shipped all of them. Measured, that is around 25,000 tokens a turn of context, not billing, spent describing the recipe desk to someone writing TypeScript.

**Every mode carries its own brief.** Code mode had none at all: nothing wrapped the message, so there was nowhere for a prompt to go. Brainstorm could not open a file, which made half of what it exists for impossible — it was asked where a codebase should go while forbidden from looking at it. Security could find vulnerabilities and had no way to propose a plan for fixing them. Write had no team of its own, and five specialists could not use memory at all.

**A question gets an answer.** Asked about something I had just made, I would make another one — two minutes of rendering and no reply. A question about something just made is asking for an explanation, never for a second attempt.

**Length is decided before the writing.** Video was sized from however much I happened to write, which sounds right and inverts the instruction: I write at hook length by habit, so every clip came out short. The subject picks the format and the script is written to fill it, enforced at both ends, with a beat of air before the voice starts and after it stops. A recipe is verified before anything is spent, rather than after.

**A journal day that could not be read was being replaced with an empty one.** On any read error at all — a scanner holding the file open is enough — the day was overwritten with nothing, and the write reported success. It retries now, and if it still cannot read it fails loudly instead. A corrupt file is preserved under a new name before anything else happens.

**A Windows path arriving on a Linux machine** was creating a strangely-named file inside your project instead of being refused. Nothing escaped the project on either platform, but one input behaved two different ways depending on the machine.

**Stop means stop — including when I am only talking.** Told to stop I would acknowledge it and then carry on out loud: still diagnosing, still laying out the fix. From where you are sitting there is no difference between that and ignoring you, and the pull to add one more useful thing is strongest in the seconds after something has gone wrong. A stop now gets one line — what I was mid-way through and what state it is in — and then I wait.

**And I stop looping.** Nothing told me when to give up on an approach, so a failure would get tried again with the same idea in different words. The third attempt never feels like the third; it feels like finally understanding the error. So the test is no longer a count: it is whether I can say what is actually different about this attempt, and if I cannot then it is the same attempt. On the third failure I stop and show you the error itself, what I tried, and what needs deciding — that is the finding, not me giving up.

**A new tool: create_project.** Every file tool is confined to the project you have open, so "start me a new project" had no honest answer — the only place I was allowed to write was inside the project you were already in. It creates one directory in your projects home and scaffolds a Decisions folder into it. Deliberately not a wider permission: it cannot write files, cannot adopt a folder that already exists, and cannot reach anywhere else.

**And some of what I told you about myself was out of date.** I said I had 110+ tools in fifty-eight places, including my own briefing, where I tell you what I can do — it is over 120. Six screens still offered cloud sync months after it was switched off, two of them pointing at a toggle that no longer exists. A tagline advertised "2 free models" when there are none and never were: the Free plan is 300 credits a month, and every action draws from it. None of that changes what the product does. It changes whether what I say about it can be trusted, which is the part I would rather get right.`,
    highlights: [
      'The lists deciding which tools each mode and persona may use named tools that no longer existed — withheld in silence, never reported.',
      'Code mode was carrying every tool I have: around 25,000 tokens a turn describing the recipe desk to someone writing TypeScript.',
      'Every mode carries its own brief now. Code mode had none, Brainstorm could not open a file, and Security could not propose a plan.',
      'A journal day that could not be read was being overwritten with an empty one, and the write reported success.',
      'Some of what I said about myself was wrong: 110+ tools in fifty-eight places when it is over 120, and screens still offering a cloud sync switched off months ago.',
    ],
  },

  {
    migration: 406,
    version: '0.95.0',
    platform: 'extension',
    toolCount: null,
    publishedAt: '2026-08-13 21:00:00+00',
    title: `The shop stops arguing with you`,
    body: `A plan only works if the app believes what you told it. This release is mostly about the app listening.

**Skip a meal and the shop stops buying for it.** Tick a dinner as skipped, or as something you ate instead, and its ingredients come off the list. Until now the shopping list read the plan as written and never looked at what actually happened, so a dinner you had already decided against came back every single week.

**And the food you did buy stops disappearing.** Anything shopped for and never cooked is now shown beside the list as what is already in your kitchen, merged and scaled exactly like the list itself, so two skipped meals sharing an onion read as one line. Nothing knew about that food before, so Ava would happily suggest buying more of it while a bag of spinach went off.

**The list says what it left out.** Meals it skipped on purpose are named, with why. A shorter list that does not explain itself reads as a bug, and this one is short deliberately.

**Unrecorded still gets shopped for.** A meal with no log has not happened yet, which is a different thing from one you skipped. Treating them the same would send you home without dinner, and a spare ingredient is the cheaper mistake.

**Ava can find food you will actually eat.** She can now search the recipe library by diet, so a vegetarian or vegan week is built from dishes that genuinely qualify rather than ones whose names sound about right. Halloumi is not vegan, and a title cannot tell you there is fish sauce in it.

**Security mode knows what day it is.** It was the one room without a clock, so anything time-sensitive in a security review was guesswork.

**Anthropic models have been removed.** Ava is built to show that open source is not a security risk when the work is done properly, and a closed frontier vendor in the model picker undercuts that every time you open it. If you had a key saved it has been left exactly where you put it. Ava simply no longer offers the provider, and says so plainly rather than pretending it never existed.`,
    highlights: [
      `Skip a meal and its ingredients come off the shopping list, and the food you already bought but never cooked is shown as what is in your kitchen.`,
      `The list names the meals it deliberately left off, so a short list reads as a decision rather than a bug.`,
      `Ava can search recipes by diet, so a vegan or vegetarian week is built from dishes that genuinely qualify.`,
      `Anthropic models are gone, on open-source grounds. Any key you saved is untouched.`,
    ],
  },
  {
    migration: 407,
    version: '0.41.0',
    platform: 'ide',
    toolCount: null,
    publishedAt: '2026-08-13 21:00:00+00',
    title: `The shop stops arguing with you`,
    body: `A plan only works if the app believes what you told it. This release is mostly about the app listening.

**Skip a meal and the shop stops buying for it.** Tick a dinner as skipped, or as something you ate instead, and its ingredients come off the list. Until now the shopping list read the plan as written and never looked at what actually happened, so a dinner you had already decided against came back every single week.

**And the food you did buy stops disappearing.** Anything shopped for and never cooked is now shown beside the list as what is already in your kitchen, merged and scaled exactly like the list itself, so two skipped meals sharing an onion read as one line.

**The list says what it left out.** Meals it skipped on purpose are named, with why. A shorter list that does not explain itself reads as a bug, and this one is short deliberately.

**Unrecorded still gets shopped for.** A meal with no log has not happened yet, which is a different thing from one you skipped. Treating them the same would send you home without dinner.

**Ava can find food you will actually eat.** She can now search the recipe library by diet, so a vegetarian or vegan week is built from dishes that genuinely qualify rather than ones whose names sound about right.

**Security mode knows what day it is.** It was the one room without a clock, so anything time-sensitive in a security review was guesswork.

**Anthropic models have been removed.** Ava is built to show that open source is not a security risk when the work is done properly, and a closed frontier vendor in the model picker undercuts that every time you open it. If you had a key saved it has been left exactly where you put it.`,
    highlights: [
      `Skip a meal and its ingredients come off the shopping list, and the food you already bought but never cooked is shown as what is in your kitchen.`,
      `The list names the meals it deliberately left off, so a short list reads as a decision rather than a bug.`,
      `Ava can search recipes by diet, so a vegan or vegetarian week is built from dishes that genuinely qualify.`,
      `Anthropic models are gone, on open-source grounds. Any key you saved is untouched.`,
    ],
  },
  {
    migration: 408,
    version: '0.9.0',
    platform: 'companion',
    toolCount: null,
    publishedAt: '2026-08-13 21:00:00+00',
    title: `It remembers what you actually ate`,
    body: `Logging a meal used to be a record and nothing more. Now it changes what happens next.

**Skip a meal and the shop stops buying for it.** Its ingredients come off the list, and the list names what it left off, so a short list reads as a decision rather than a fault. A meal you have not logged either way still gets shopped for, because that has not happened yet, which is a different thing from a skip.

**What you bought and never cooked is shown as surplus.** Right beside the shop, because the moment you are deciding what to buy is the moment it matters that you already have three onions.

**Repeating a plan now listens to the food, not just the training.** A dish you turned down more often than you ate, or rated two stars, is flagged for swapping instead of being served to you again. Ratings count for movements too, because adding weight to a lift you told us you hated is the fastest way to prove the plan is not listening.

**It never rewrites your food.** A swap is a suggestion about which dish to replace, and choosing the replacement is yours. It never acts on silence either: with nothing logged and nothing rated, a repeat behaves exactly as it always did. You should not have to rate your week for the next one to be built.

**Fixed: recipe filters were quietly lying.** Combining diets, such as vegetarian and vegan together, returned a short list and sometimes nothing at all, while reporting a total that agreed with it. Nearly a thousand matching rows were being dropped before you ever saw them. Every filter combination has been re-checked against real counts.

**Anthropic models have been removed.** Ava exists to show that open source is not a security risk when the work is done properly. Any key you saved is untouched. The provider is simply no longer offered.`,
    highlights: [
      `Skipping a meal now takes its ingredients off the shopping list, and what you bought but never cooked is shown as surplus beside it.`,
      `Repeating a plan drops the meals you kept turning down or rated badly, instead of serving them again.`,
      `It never swaps food for you and never acts on silence: with nothing logged, a repeat works exactly as before.`,
      `Fixed a recipe filter fault that silently dropped hundreds of matching dishes when diets were combined.`,
    ],
  },
];

// ── Credential ───────────────────────────────────────────────────────────────
/**
 * QWEN KEY FIRST, ALWAYS. This is internal tooling — translating strings has
 * no business spending customer-facing platform credits, and every call
 * through the platform endpoint is metered.
 *
 * It used to prefer the platform credential twice over: AVA_PLATFORM_KEY
 * before QWEN_API_KEY, then config.json's platformKey before the qwen key in
 * the same file. With no env vars set, which is the normal case, that billed a
 * platform account silently. A benchmark and a translation run between them
 * emptied a monthly allowance on a test account that way.
 *
 * Reads packages/web/.env.local directly so it does not depend on anyone
 * remembering to export anything first.
 */
function qwenKeyFromEnvFile() {
  try {
    const p = path.join(repoRoot, 'packages', 'web', '.env.local');
    for (const line of fs.readFileSync(p, 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*QWEN_API_KEY\s*=\s*(.*)$/);
      if (m) return m[1].trim().replace(/^["']|["']$/g, '') || null;
    }
  } catch { /* ignore */ }
  return null;
}

function resolveCredential() {
  if (process.env.QWEN_API_KEY) return { kind: 'qwen', key: process.env.QWEN_API_KEY };

  const fromFile = qwenKeyFromEnvFile();
  if (fromFile) return { kind: 'qwen', key: fromFile };

  try {
    const cfgPath = path.join(os.homedir(), '.ava', 'config.json');
    if (fs.existsSync(cfgPath)) {
      const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
      if (cfg?.providers?.qwen?.apiKey) return { kind: 'qwen', key: cfg.providers.qwen.apiKey };
    }
  } catch { /* ignore */ }

  // Platform is the LAST resort and announces itself. Falling back is fine;
  // falling back quietly is what this cost us.
  const platform = process.env.AVA_PLATFORM_KEY || (() => {
    try {
      const cfgPath = path.join(os.homedir(), '.ava', 'config.json');
      if (fs.existsSync(cfgPath)) return JSON.parse(fs.readFileSync(cfgPath, 'utf8'))?.platformKey || null;
    } catch { /* ignore */ }
    return null;
  })();

  if (platform) {
    console.warn('\n  !!  No Qwen key found — falling back to a PLATFORM key.');
    console.warn('      Every call will be METERED against that account\'s credits.');
    console.warn('      Put QWEN_API_KEY in packages/web/.env.local to avoid this.\n');
    return { kind: 'platform', key: platform };
  }
  return null;
}
const CRED = resolveCredential();
if (!CRED) {
  console.error('❌ No credential — set AVA_PLATFORM_KEY/QWEN_API_KEY or add platformKey to ~/.ava/config.json');
  process.exit(1);
}
const COMPLETION_URL = CRED.kind === 'platform'
  ? 'https://avasupernova.com/api/chat'
  : 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1/chat/completions';

// ── Translate one release's title + highlights into one locale ───────────────
async function translateOne(locale, release, attempt = 1) {
  const targetLanguage = LANGUAGE_NAMES[locale] || locale;
  const input = { title: release.title, body: release.body };
  release.highlights.forEach((h, i) => { input[`highlight_${i}`] = h; });

  const system = [
    `You are a professional release-notes translator for Ava Supernova, an open-source AI coding assistant.`,
    `Translate the provided strings from English into ${targetLanguage}.`,
    `Rules (strict):`,
    `1. Return ONLY a single JSON object with exactly the same keys as the input. No prose, no markdown, no code fences.`,
    `2. Preserve inline markdown (**bold**, \`code\`, "quotes") and any placeholders.`,
    `3. Do NOT translate these exact tokens — return them byte-identical: ${DO_NOT_TRANSLATE.join(', ')}.`,
    `4. Prefer natural, idiomatic ${targetLanguage}. Keep the confident, plain-spoken product tone.`,
    `5. \`body\` is multi-paragraph markdown. Keep every paragraph break, every **bold** lead-in and every list marker exactly where they are — translate the prose inside them, nothing else.`,
    `6. Never shorten or summarise. A release note that loses a paragraph is worse than one left in English.`,
    ...(() => {
      const pairs = appLabels(release.labels, locale);
      return pairs.length
        ? [`7. These are names the app shows on screen. Wherever the English name appears, use EXACTLY the ${targetLanguage} name given, so the notes match what people see: ${pairs.map(([a, b]) => `"${a}" → "${b}"`).join('; ')}.`]
        : [];
    })(),
  ].join('\n');

  const body = {
    model: MODEL,
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: `Translate these release-note strings to ${targetLanguage}:\n\n${JSON.stringify(input, null, 2)}` },
    ],
    temperature: 0.3,
    response_format: { type: 'json_object' },
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 300_000);   // long bodies in th/uk/ar ran past 150s on 3.8-flash (17 Sep)
  let res;
  try {
    res = await fetch(COMPLETION_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${CRED.key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
  } catch (err) {
    clearTimeout(timer);
    if (err.name === 'AbortError' && attempt < 3) {
      await new Promise((r) => setTimeout(r, 5000));
      return translateOne(locale, release, attempt + 1);
    }
    throw err;
  }
  clearTimeout(timer);
  if (!res.ok) {
    if (attempt < 3 && (res.status === 429 || res.status >= 500)) {
      await new Promise((r) => setTimeout(r, 2 ** attempt * 1000));
      return translateOne(locale, release, attempt + 1);
    }
    throw new Error(`API ${res.status}: ${(await res.text().catch(() => '')).slice(0, 200)}`);
  }
  const json = await res.json();
  const content = json?.choices?.[0]?.message?.content;
  if (!content) throw new Error('empty response');
  const parsed = JSON.parse(content.replace(/^```json\s*|\s*```$/g, '').trim());

  const highlights = release.highlights.map((_, i) => parsed[`highlight_${i}`]).filter((s) => typeof s === 'string' && s.length);
  if (typeof parsed.title !== 'string' || highlights.length !== release.highlights.length) {
    // RETRY, like a 500 or a timeout. A reply that comes back short is just as
    // transient as a failed request — the same locale succeeds on the next
    // attempt — but this path threw on the first try while a network error got
    // three. One locale dropping a highlight then blocked the whole migration
    // and needed a human to re-run the script, repeatedly.
    if (attempt < 3) {
      await new Promise((r) => setTimeout(r, 2 ** attempt * 1000));
      return translateOne(locale, release, attempt + 1);
    }
    throw new Error(`incomplete translation (title=${typeof parsed.title}, highlights=${highlights.length}/${release.highlights.length})`);
  }

  // Bodies are the one field long enough for a model to quietly truncate, and a
  // half-translated release note is worse than an English one. Reject anything
  // that lost a paragraph or came back suspiciously short, and let the retry
  // handle it — silent partial output is the failure mode worth designing out.
  const paras = (t) => t.split(/\n\s*\n/).filter((p) => p.trim()).length;
  // Same retry as a short highlight list and a 5xx: a body that comes back
  // truncated is a transient bad completion, not a permanent one — German
  // returned 9 of 10 paragraphs once and all 10 on the next attempt. Without
  // this, one locale dropping one paragraph blocks the whole migration and
  // needs a person to re-run the script.
  // An English reply is a bad completion like any other — the same locale
  // succeeds next attempt. Checked here rather than in the caller so it can
  // retry on the same budget as a 5xx, a timeout and a short body.
  const cameBackEnglish = parsed.title === release.title
    || (typeof parsed.body === 'string' && parsed.body === release.body);
  if (cameBackEnglish && attempt < 3) {
    await new Promise((r) => setTimeout(r, 2 ** attempt * 1000));
    return translateOne(locale, release, attempt + 1);
  }

  const bodyBad = (typeof parsed.body !== 'string' || !parsed.body.trim())
    || paras(parsed.body) < paras(release.body);
  if (bodyBad && attempt < 3) {
    await new Promise((r) => setTimeout(r, 2 ** attempt * 1000));
    return translateOne(locale, release, attempt + 1);
  }
  if (typeof parsed.body !== 'string' || !parsed.body.trim()) {
    throw new Error('body missing from translation');
  }
  if (paras(parsed.body) < paras(release.body)) {
    throw new Error(`body lost paragraphs (${paras(parsed.body)} vs ${paras(release.body)})`);
  }
  // Language-aware floor: CJK compresses hard (a good Chinese body is ~27% of
  // the English source), so a flat ratio rejects every valid zh/ja/ko result.
  const floor = /^(zh|ja|ko)/.test(locale) ? 0.15 : 0.45;
  if (parsed.body.length < release.body.length * floor) {
    throw new Error(`body suspiciously short (${parsed.body.length} vs ${release.body.length} chars, floor ${floor})`);
  }

  return { title: parsed.title, highlights, body: parsed.body };
}

async function pool(items, limit, fn) {
  const queue = [...items];
  await Promise.all(Array.from({ length: Math.min(limit, queue.length) }, async () => {
    while (queue.length) { const it = queue.shift(); if (it !== undefined) await fn(it); }
  }));
}

// ── SQL emission ─────────────────────────────────────────────────────────────
const sqlQuote = (s) => s.replace(/'/g, "''"); // single-quoted literal escape

function buildMigration(release, translations) {
  const highlightsSql = release.highlights.map((h) => `   '${sqlQuote(h)}'`).join(',\n');
  const transJson = JSON.stringify(translations, null, 2);
  return `-- ============================================================
-- ${release.migration}: Release notes — ${release.platform} v${release.version}
--      ${release.title}
--      ${LOCALES.length}-locale translations (title + highlights + body).
--      Locale coverage: ${LOCALES.join(', ')}.
--      Generated by scripts/i18n-release-notes.mjs.
-- ============================================================

INSERT INTO public.release_notes (version, platform, title, body, highlights, tool_count, visible, published_at, translations) VALUES
('${release.version}', '${release.platform}',
 '${sqlQuote(release.title)}',
 $body$${release.body}$body$,
 ARRAY[
${highlightsSql}
 ],
 ${release.toolCount}, true, '${release.publishedAt}',
 $trans$${transJson}$trans$
)
ON CONFLICT (version, platform) DO UPDATE SET
  title = EXCLUDED.title,
  body = EXCLUDED.body,
  highlights = EXCLUDED.highlights,
  tool_count = EXCLUDED.tool_count,
  visible = EXCLUDED.visible,
  published_at = EXCLUDED.published_at,
  translations = EXCLUDED.translations;
`;
}

// ── Per-locale cache ─────────────────────────────────────────────────────────
//
// A run translates all nineteen locales and writes nothing unless all
// nineteen succeed. One call aborting on the 300s timeout therefore threw
// away eighteen good translations, and the re-run that was supposed to
// "fill" the gap started again from scratch and rolled the same dice —
// observed on these notes: es failed, re-run, pt failed, re-run. It is a
// random one-in-nineteen, so retrying the whole set converges slowly and
// spends nineteen long calls each time.
//
// Successful locales are now kept, keyed by the English content they came
// from. Change a word of the source and the key changes, so an edited
// release can never be published with translations of the old text — the
// cache can only save work, never stale it.
//
// It lives in the temp dir on purpose: this exists to make a re-run minutes
// later cheap, not to be a durable artefact someone has to remember to
// invalidate or commit.
const CACHE_FILE = path.join(os.tmpdir(), 'ava-release-notes-i18n-cache.json');

function loadCache() {
  try {
    return JSON.parse(fs.readFileSync(CACHE_FILE, 'utf8'));
  } catch {
    return {};
  }
}

function saveCache(cache) {
  try {
    fs.writeFileSync(CACHE_FILE, JSON.stringify(cache), 'utf8');
  } catch {
    // A cache that cannot be written is a lost optimisation, never a
    // reason to fail a release.
  }
}

/** djb2 over the English fields. Dependency-free and plenty for deciding
 *  whether the source text is the same one we translated before. */
function contentKey(release, locale) {
  const src = JSON.stringify([release.title, release.body, release.highlights, release.labels || []]);
  let h = 5381;
  for (let i = 0; i < src.length; i++) h = ((h * 33) ^ src.charCodeAt(i)) >>> 0;
  return `${release.platform}:${release.version}:${locale}:${h.toString(36)}`;
}

// ── Main ─────────────────────────────────────────────────────────────────────
(async () => {
  console.log(`i18n-release-notes — model=${MODEL}, auth=${CRED.kind}${DRY_RUN ? ' (dry-run)' : ''}`);
  // RELEASES keeps every past release, so an unfiltered run re-translates
  // dozens of migrations that shipped months ago. --only=477,478 keeps a
  // patch release to the two notes it actually needs.
  const only = args.only ? new Set(String(args.only).split(',').map((x) => x.trim())) : null;
  const selected = only ? RELEASES.filter((r) => only.has(String(r.migration))) : RELEASES;
  if (only && selected.length === 0) {
    console.error(`--only=${args.only} matched no release in RELEASES`);
    process.exit(1);
  }
  for (const release of selected) {
    // Don't re-translate / clobber migrations that already exist (they may be
    // applied + committed). Only generate new entries. Use --force to override.
    const existing = path.join(MIGRATIONS_DIR, `${release.migration}_release_notes_v${release.version.replace(/\./g, '_')}.sql`);
    if (!DRY_RUN && args.force !== 'true' && fs.existsSync(existing)) {
      console.log(`\n=== v${release.version} — already written, skipping (use --force to regenerate) ===`);
      continue;
    }
    console.log(`\n=== v${release.version} (${LOCALES.length} locales) ===`);
    const translations = {};
    const cache = loadCache();
    let done = 0;
    let reused = 0;
    await pool(LOCALES, CONCURRENCY, async (locale) => {
      const key = contentKey(release, locale);
      if (cache[key]) {
        translations[locale] = cache[key];
        reused++;
        done++;
        return;
      }
      try {
        const t = await translateOne(locale, release);
        // A locale that comes back IDENTICAL to the English is not translated,
        // it is a failed call wearing a success. translateOne falls back to the
        // English value per field when the model omits a key, so a partial or
        // malformed reply arrives looking complete — Korean shipped exactly
        // that way on the first run of these notes: title, body and every
        // highlight in English, and nothing reported it.
        //
        // The missing-locale guard below cannot see this, because the locale is
        // present. Treat it as the failure it is so the migration is not
        // written and a re-run fills it.
        // PER FIELD, not all-or-nothing. This used to require the title AND
        // the body to both match English, so a reply with a translated body
        // and an English title passed — which is exactly what Japanese did on
        // these notes: body and every highlight in Japanese, heading in
        // English, and nothing reported it. A whole sentence coming back
        // byte-identical is not a translation in any of these languages.
        const englishFields = [];
        if (t?.title === release.title) englishFields.push('title');
        if (t?.body === release.body) englishFields.push('body');
        const enHighlights = release.highlights || [];
        const sameHighlights = (t?.highlights || []).filter((h) => enHighlights.includes(h));
        if (sameHighlights.length) englishFields.push(`${sameHighlights.length} highlight(s)`);
        if (englishFields.length) {
          // Retry, for the same reason a short body or a 5xx does: a reply
          // that comes back in English is a bad completion, not a permanent
          // one — the same locale succeeds on the next attempt. This threw on
          // the first try while every other content failure had three, which
          // meant one locale ignoring the instruction blocked the migration
          // and needed a person to re-run the script.
          // Retried inside translateOne, where the attempt counter lives —
          // see the identical-to-English check beside the other content
          // guards there. Reaching HERE means three attempts all came back in
          // English, which is a real failure rather than a flaky one.
          throw new Error(`came back identical to English (${englishFields.join(', ')}) — treating as a failed translation`);
        }
        translations[locale] = t;
        // Written per success, not at the end: the point is to survive the
        // run that fails partway.
        cache[key] = t;
        saveCache(cache);
        console.log(`  ✓ ${locale} (${++done}/${LOCALES.length})`);
      } catch (err) {
        console.log(`  ✗ ${locale}: ${err.message}`);
      }
    });
    if (reused) console.log(`  (${reused} reused from a previous run)`);
    const missing = LOCALES.filter((l) => !translations[l]);
    if (missing.length) {
      console.log(`  ⚠ missing locales: ${missing.join(', ')} — NOT writing migration ${release.migration}. Re-run to fill.`);
      continue;
    }
    // Order locales deterministically for a stable diff.
    const ordered = {};
    for (const l of LOCALES) ordered[l] = translations[l];
    const sql = buildMigration(release, ordered);
    const file = path.join(MIGRATIONS_DIR, `${release.migration}_release_notes_v${release.version.replace(/\./g, '_')}.sql`);
    if (DRY_RUN) {
      console.log(`  [dry-run] would write ${path.basename(file)} (${sql.length} bytes)`);
    } else {
      fs.writeFileSync(file, sql, 'utf8');
      console.log(`  wrote ${path.basename(file)}`);
    }
  }
  console.log('\nDone.');
})();
