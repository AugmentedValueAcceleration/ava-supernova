/**
 * A Blender knowledge pack (plan 2026-12-20-blender-knowledge).
 *
 * `text` is what Ava reads: markdown, `## ` sections, plain words, how it works,
 * the traps, how to check it, and the manual pages for more.
 *
 * `checks` is Blender Python that TRIES the pack's claims in Blender 5.3. It
 * runs in a fresh, empty Blender (tests/blender-knowledge.test.ts) with these
 * in scope: bpy, math, Vector, Matrix, Euler, Quaternion; `fresh()` empties the
 * scene; `check(name, ok, detail)` records one claim. Every check must pass.
 * A claim that cannot be tried in a script is written as the manual's word or
 * as craft, never dressed up as a measured fact.
 */
export interface KnowledgePack {
  /** Short id she asks for it by: "bones", "skinning". */
  id: string;
  title: string;
  /** One line: what it is for, for the list in her prompt. */
  about: string;
  text: string;
  checks: string;
}
