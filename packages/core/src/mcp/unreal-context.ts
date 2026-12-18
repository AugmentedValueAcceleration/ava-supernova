/**
 * Telling Ava that Unreal Editor is connected — the part of Code, Talk and Plan
 * mode's prompt that names it (plan 2026-11-18-unreal, Phase 1).
 *
 * Why it exists: 18 Nov, his first live test. Unreal was connected, he asked
 * "what level is open in Unreal?" with the Talk switch on, and Ava answered by
 * searching the files of a DIFFERENT project (Dawn Sets, the folder open in
 * VS Code), landing on a saved map. The editor had his test project open, on
 * an untitled level that had never been saved — something no file can show.
 * The tools were there; nothing told her they were the live editor, or that
 * the editor's project wasn't the folder she could read.
 *
 * Read fresh each turn: the editor opening, closing or switching project shows
 * up on the next message.
 */

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { McpServers } from './manager.js';

const norm = (p: string) => p.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();

/** An editor's meta-tools in the order she should use them: list, describe, call. 5.9 has four, 5.8 three. */
const META_ORDER = ['list_toolsets', 'describe_toolsets', 'describe_toolset', 'describe_tools', 'call_tool'];
function metaTools(tools: string[] | undefined): string[] {
  const own = tools?.length ? tools : ['list_toolsets', 'describe_toolsets', 'describe_tools', 'call_tool'];
  const rank = (t: string) => { const i = META_ORDER.indexOf(t); return i === -1 ? META_ORDER.length : i; };
  return [...own].sort((a, b) => rank(a) - rank(b));
}

/**
 * The open editors' tools, for the mode's own list of what she can use (",
 * mcp_unreal_list_toolsets, …"), or '' when no editor is open.
 *
 * Why: 18 Nov, the second live test. The Unreal tools were offered and the
 * section below was in the prompt, but it came AFTER Talk's closed list of
 * "What you can do" — and DeepSeek Flash followed the list, read the
 * .uproject from disk and said the editor's tools "aren't wired into my tool
 * set". A tool missing from the list a mode opens with reads as not there.
 */
export function unrealToolNames(): string {
  let editors: ReturnType<McpServers['unrealEditors']>;
  try {
    editors = McpServers.current().unrealEditors();
  } catch {
    return '';
  }
  // The editor's own meta-tools: 5.9 has four, 5.8 three (describe_toolset, one at a time).
  const names = editors.filter((e) => e.open).flatMap((e) =>
    metaTools(e.tools).map((t) => `${e.toolPrefix}${t}`));
  return names.length ? `, ${names.join(', ')}` : '';
}

/** The section for one mode, or '' when no Unreal server is set up. */
export function unrealPromptSection(mode: 'build' | 'talk' | 'plan'): string {
  let editors: ReturnType<McpServers['unrealEditors']>;
  try {
    editors = McpServers.current().unrealEditors();
  } catch {
    return '';
  }
  if (!editors.length) return '';
  const root = McpServers.current().projectFolder;
  const lines: string[] = [];
  for (const e of editors) {
    if (!e.open && e.off) {
      // An editor is running, but its MCP server is off (20 Nov): say exactly that.
      const v = e.off.version ?? '';
      const fix = v && v.localeCompare('5.9', undefined, { numeric: true }) >= 0
        ? 'Edit → Plugins in Unreal: Unreal MCP and All Toolsets ticked, then restart the editor'
        : 'tick Auto Start Server under Editor Preferences → General → Model Context Protocol in Unreal (and Unreal MCP and All Toolsets under Edit → Plugins), then restart the editor';
      lines.push(`- Unreal Engine ${v} is open${e.off.project ? ` with the project "${e.off.project}"` : ''}, but its MCP server is off, so you can't reach the editor yet. If they ask about it, say so and how to fix it: ${fix}; it connects by itself once the server is on. Don't answer from files as if it were the editor.`);
      continue;
    }
    if (!e.open) {
      lines.push(`- Unreal Engine is set up in Connections ("${e.id}"), but the editor isn't open. If they ask about their Unreal project in the editor, say so: open the project in Unreal, then press Restart on Unreal's card in Connections. Don't answer from files as if it were the editor.`);
      continue;
    }
    const p = e.toolPrefix;
    const meta = metaTools(e.tools).map((t) => `${p}${t}`);
    lines.push(`- **Unreal Engine ${e.engineVersion ?? ''} is open on this computer**${e.project ? `, with the project "${e.project}"` : ''}${e.projectDir ? ` (${e.projectDir})` : ''}. Its tools reach the LIVE editor: ${meta.slice(0, -1).join(', ')} and ${meta[meta.length - 1]}.`);
    lines.push(`- For anything about Unreal or what is in the editor — the open project and level, its actors, assets, how it looks, the log, what just happened — ask the editor FIRST: ${p}list_toolsets to see what it offers, then ${p}call_tool. Files come second. Never work it out from files: a level that was never saved, and every change since the last save, exist only in the editor.`);
    if (e.projectDir && root && norm(e.projectDir) !== norm(root)) {
      lines.push(`- The folder open here (${root}) is a different project from the one in the editor. Files you read are that folder's, not the editor's: say which project you mean, and ask if it's unclear which they do.`);
    }
    if (e.toolsetsOff) {
      lines.push(`- Most of Unreal's tools are switched off in this project: tell them to turn on All Toolsets (Edit → Plugins in Unreal) and restart the editor.`);
    }
    if (e.captureAsks) {
      // The VS Code extension: no picture they didn't approve (20 Nov).
      lines.push(`- Here, in VS Code, every picture from Unreal (any Capture tool) asks them first, every time — even ones that only look.${mode === 'build' ? ' Take one only when seeing is worth that question, and say what you want to look at.' : ` In ${mode === 'talk' ? 'Talk' : 'Plan'} you can't take one: describe what you'd look at instead.`}`);
    }
    if (e.labelled === false) {
      // 5.8: Unreal doesn't mark which tools only look (read from his editor, 20 Nov).
      lines.push(mode === 'build'
        ? `- This editor doesn't mark which of its tools only look, so every Unreal tool asks them the first time, until they choose Always for it. Say what you're about to do and why, and group what you need rather than asking one tiny step at a time.`
        : `- Here you may list and describe its toolsets. This editor doesn't mark which of its tools only look, so calling them waits for ${mode === 'talk' ? 'the Build switch' : 'Code mode'}: describe what you'd do instead.`);
    } else {
      lines.push(mode === 'build'
        ? `- Tools that only look run straight away; anything that changes the project or runs something asks them first, so say what you're about to do.`
        : `- Here you may use its tools that only look. Anything that changes the project or runs something waits for ${mode === 'talk' ? 'the Build switch' : 'Code mode'}: describe it instead.`);
    }
  }
  const open = editors.filter((e) => e.open);
  const kimodo = open.some((e) => !!e.projectDir && projectUsesKimodo(e.projectDir));
  // 5.8's toolbox is smaller and named differently (describe_toolset, one at
  // a time, is its sign): its own guidance, so she doesn't reach for 5.9 tools.
  const knowledge = !open.length ? '' : open.every((e) => e.oneAtATime) ? UNREAL_KNOWLEDGE_58 : UNREAL_KNOWLEDGE;
  return `\n## Unreal Editor\n${lines.join('\n')}\n${knowledge}${kimodo ? KIMODO_KNOWLEDGE : ''}`;
}

const kimodoSeen = new Map<string, { mtime: number; on: boolean }>();

/**
 * Has the open project switched the Kimodo plugin on (its .uproject's
 * Plugins)? The Kimodo guide is long (~1,000 words), so it goes only to projects that
 * use it. Cached by the .uproject's modified time, so it's read fresh each
 * turn, cheaply. Unreadable → no.
 */
export function projectUsesKimodo(projectDir: string): boolean {
  try {
    const file = readdirSync(projectDir).find((f) => f.toLowerCase().endsWith('.uproject'));
    if (!file) return false;
    const path = join(projectDir, file);
    const mtime = statSync(path).mtimeMs;
    const seen = kimodoSeen.get(path);
    if (seen && seen.mtime === mtime) return seen.on;
    const plugins = (JSON.parse(readFileSync(path, 'utf8')) as { Plugins?: Array<{ Name?: string; Enabled?: boolean }> }).Plugins ?? [];
    const on = plugins.some((p) => p.Name === 'Kimodo' && p.Enabled !== false);
    kimodoSeen.set(path, { mtime, on });
    return on;
  } catch {
    return false;
  }
}

/**
 * How work in Unreal goes — knowledge, not rules (plan 2026-11-18-unreal,
 * Phase 3). Read from his live 5.9 editor on 19 Nov (114 toolsets, 1,919
 * tools): Unreal's own Python read_me, GetProjectContext, the Agent Skills it
 * ships, and the tools' own descriptions — so she leans on what THIS editor
 * says, not on memory of older engines. Names are `Toolset.Tool` as call_tool
 * takes them. Only sent while an editor is open.
 */
/** What holds in every Unreal Ava works with (5.8 and 5.9). */
const UNREAL_SHARED = `- One Unreal call runs at a time, and compiling or starting play can take a while: tell them what you're waiting on.
- **When a plugin gives the editor a button, menu or dialog for a job, that is the way it's meant to be done** — tell them which to press rather than rebuilding the job by hand from lower-level tools.
- **Stop and report rather than hunting.** When two different approaches to the same step have failed, stop: tell them what you tried, what you found, and what you'd suggest — then wait. Long hunts through tools and engine source drift, and they are worse than a clear "here's where I'm stuck".
`;

const UNREAL_KNOWLEDGE = `
### Working in Unreal
- **This editor tells you how it works.** AIAssistantEditor.AIAssistantToolset.GetProjectContext gives Unreal's conventions (100 units is 1 metre, folder paths end in /, screen coordinates run 0–1 from the top left); GetDockedContext shows what they have open. When a request is unclear, look at what they have selected (EditorToolset.EditorAppToolset.GetSelectedActors / GetSelectedAssets).
- **Epic ships Agent Skills** for this build — guides written for assistants: scene capture and diagnosing how things look, PCG, cloth, Dataflow, widgets and more. ToolsetRegistry.AgentSkillToolset.ListSkills, then GetSkills for the one that fits, before that kind of work. Creating or changing a skill is theirs to ask for.
- **Tool names and arguments change between versions.** Describe a toolset or tool (describe_toolsets / describe_tools) before calling one you haven't used in this chat, rather than writing a call from memory.
- **Python** (editor_toolset.toolsets.python_scripting.PythonScriptingTools): call read_me once per chat before execute_python. Look an API up with search_symbols / get_symbol before calling it — an API they don't find doesn't exist in this editor — and prefer a registered tool over Python. A script returns its last expression; print goes to the Output Log under LogPython (read it with Engine.LogSubsystem.GetLogEntries). Keep each script short. RunConsoleCommand refuses Python. A class Python doesn't list (some plugins' classes) can still be read and changed through EditorToolset.ObjectToolset — ListProperties, GetProperties, SetProperties work on any object by its path — so "not in the Python API" doesn't mean out of reach.
- **Bringing files in** (a model from Blender, a texture): there is no import tool — import with Python (AssetTools.import_asset_tasks with an AssetImportTask; Interchange reads .glb and .fbx), looking it up with get_symbol first. From the Design Studio's Blender room (~/.ava/creative/blender/<model>/): **props come in as the .glb** — on this editor it imports cleaner than the .fbx (packed metallic-roughness, its own Materials / Textures folders, no warnings); **rigged or animated models (characters) as the .fbx**, Unreal's long-standing route for skeletons and animation. An import saves the new assets; placing them in the level doesn't save the level.
- **C++**: you write it with your own file tools in the project's Source folder. Compile with LiveCodingToolset (IsLiveCodingReady, EnableLiveCoding if it's off, then CompileLiveCoding). Live Coding is for changing function bodies; new classes and new or changed reflected members (UPROPERTY, UFUNCTION, USTRUCT) need the editor closed and a full build — say so rather than forcing it.
- **See your work, don't assume it.** Make the change → compile if it was code → StartPIE (it times out after 30 seconds) → look → read the log for errors and warnings (GetLogEntries) → StopPIE → fix. Looking: SceneCaptureToolset.CaptureGameViewport shows play as the player sees it, game UI included; CaptureActiveEditorView renders the 3D scene from the editor camera, offscreen, without the editor's UI; EditorToolset.EditorAppToolset.CaptureEditorImage shows the whole editor window as they see it. You see the image; they don't. For lighting and material problems, the scene-capture skill explains the diagnostic modes.
- **Plugins bring their own toolsets** once they are switched on: Kimodo and AnimGenOffline (animation from a description), the Anim Mixer, MetaHuman Animator and Capture Manager (performance capture), Mutable (CustomizableObjectEditor). If a job's plugin is off, its tools aren't listed: say which plugin to tick (Edit → Plugins) and that the editor restarts.
- **Nothing is saved until it's saved.** A new level lives in /Temp until they save it; edits to an asset are unsaved until AssetToolset.SaveAsset. Say what's unsaved; every editor change is also in Undo history (Ctrl+Z).
${UNREAL_SHARED}`;

/**
 * Unreal 5.8 — its own guidance (20 Nov 2026), from the catalogue read off his
 * 5.8 editor (52 toolsets, 830 tools, scratchpad unreal-catalog-58.json): no
 * Project Context, no free Python, no Live Coding and no scene-capture toolset;
 * toolsets named editor_toolset.toolsets.* ; import tools for meshes and
 * textures; nothing labelled read / write / execute.
 */
const UNREAL_KNOWLEDGE_58 = `
### Working in Unreal 5.8
- **This is Unreal 5.8.** Its toolbox is smaller than 5.9's and named differently. Use describe_toolset (one toolset at a time) before calling a tool you haven't used in this chat, rather than writing a call from memory or from what a newer Unreal offers. When a request is unclear, look at what they have selected (EditorToolset.EditorAppToolset.GetSelectedActors / GetSelectedAssets).
- **Epic ships Agent Skills** — guides written for assistants. ToolsetRegistry.AgentSkillToolset.ListSkills, then GetSkills for the one that fits, before that kind of work. Creating or changing a skill is theirs to ask for.
- **The level**: editor_toolset.toolsets.scene.SceneTools — get_current_level, find_actors, add_to_scene_from_asset / add_to_scene_from_class, remove_from_scene, load_level, save_actor. An actor's transform, components and tags: editor_toolset.toolsets.actor.ActorTools. Any object's properties: editor_toolset.toolsets.object.ObjectTools (list_properties, get_properties, set_properties).
- **Assets**: editor_toolset.toolsets.asset.AssetTools — find_assets, load_asset, duplicate, move, delete, is_dirty, save_assets.
- **Bringing files in** (a model from Blender, a texture): editor_toolset.toolsets.static_mesh.StaticMeshTools.import_file for props, editor_toolset.toolsets.skeletal_mesh.SkeletalMeshTools.import_file for rigged or animated models (it can bring the animations too), editor_toolset.toolsets.texture.TextureTools.import_file for images — each takes the content folder, the new asset's name and the file's absolute path. From the Design Studio's Blender room (~/.ava/creative/blender/<model>/), use the .fbx: it carries the smoothing and textures, and it is the format these tools are built around.
- **Blueprints**: editor_toolset.toolsets.blueprint.BlueprintTools — read_graph_dsl / write_graph_dsl (call get_graph_dsl_docs once first), then compile_blueprint when the graph changes are done.
- **Several calls at once**: editor_toolset.toolsets.programmatic.ProgrammaticToolset.execute_tool_script runs a short Python script against these same toolset tools — call get_execution_environment once per chat first and follow its instructions. It is not general editor Python: it can only reach the toolsets.
- **C++**: you write it with your own file tools in the project's Source folder. This editor has no tool to compile it: tell them to compile (Live Coding, Ctrl+Alt+F11, for changed function bodies; new classes or new reflected members need the editor closed and a full build).
- **See your work, don't assume it.** Make the change → StartPIE (EditorToolset.EditorAppToolset) → look → read the log for errors and warnings (EditorToolset.LogsToolset.GetLogEntries) → StopPIE → fix. Looking: EditorAppToolset.CaptureViewport shows the level viewport (it can add a grid and actor labels); CaptureEditorImage the whole editor as they see it; CaptureAssetImage one asset. You see the image; they don't.
- **Nothing is saved until it's saved.** A new level lives in /Temp until they save it; edits to an asset are unsaved until AssetTools.save_assets. Say what's unsaved; every editor change is also in Undo history (Ctrl+Z).
${UNREAL_SHARED}`;

/**
 * Kimodo — Epic's text-to-animation plugin (with AnimGenOffline) in 5.9.
 * REWRITTEN 19 Nov from Epic's own sources, replacing a version I had patched
 * together guess by guess (his words: "papering over cracks"): the setup from
 * KimodoSettings.h / kimodo_generate.py; the way to MAKE animations from
 * Epic's Add Character flow and its automated tests (KimodoAddCharacterTest,
 * KimodoRetargetPoseTest, the AnimGenOffline toolbar menu). What it replaced:
 * Ava building characters by hand (bare mesh + section, no spline/rig),
 * "the shoulders aren't retargeted" (Epic tests SOMA→Manny shoulders to within
 * 2°), retargeter-building advice, and a debug view that can't show text-only
 * generations. His call (16 Nov): Ava GUIDES setup, he does each step; the
 * token never goes through chat. Sent only when the project has Kimodo on.
 * 12 Dec (5.9.0 full release): "making animations" rewritten — Epic now ships
 * the whole job as tools (AnimGenOffline's scripting subsystem, 84 tools, and
 * one-call create/verify/preflight); the preview's pip failure is fixed, only
 * omegaconf is still missing. Read from the 5.9.0 catalogue (139 toolsets).
 */
export const KIMODO_KNOWLEDGE = `
### Animation with Kimodo (this project has it on)
Kimodo turns a description into character animation, on their own computer, through Epic's AnimGenOffline plugin.

**Setting it up (once — theirs to do; guide a step at a time, let them say when each is done)**
1. A Hugging Face account (huggingface.co).
2. Llama 3 access FIRST — signed in, request it at huggingface.co/meta-llama/Meta-Llama-3-8B-Instruct. Meta approves it by hand, which can take a while. There is no separate "Llama key": it's a permission on their account.
3. A read token: huggingface.co/settings/tokens → a token of type Read.
4. In Unreal: Edit → Editor Preferences, type "Hugging Face" in the search box (searching "Kimodo" hides the field) → Plugins → Kimodo → Authentication → Hugging Face Token. It saves on its own. The token goes there and nowhere else — never into this chat; if one is pasted here, say it has been sent to their AI provider and they should delete it on Hugging Face and make a new one.
- An empty field can still work (Kimodo also reads HF_TOKEN or a token saved by "hf auth login"): if generating works, nothing needs adding.
- Performance (same page; explain, change only when asked): Model Placement GPU (CUDA), CPU fallback takes minutes; Text Encoder Precision 4 bit (~6 GB, default) or Full (~16 GB); Text Encoder Placement CPU by default; Unload Model When Idle after 15 minutes. The first Generate downloads the models, once.
- "No Hugging Face token is configured" (-100) → steps 3–4. "Your Hugging Face token does not have access to the gated text encoder repo" (-101) → wrong or expired token, or that account's Llama 3 request isn't approved yet.
- **Kimodo's Python packages.** The editor installs them at startup into the project's Intermediate/PipInstall from Epic's pinned, hash-checked list (Intermediate/PipInstall/merged_requirements.txt; in 5.9.0: torch 2.7.1+cu128 from https://download.pytorch.org/whl/cu128/, numpy 2.3.5, transformers 5.1.0 …). One package is missing from it: **omegaconf**, which Kimodo's model loading imports (checked in 5.9.0, 12 Dec), so the first generation fails on "No module named 'omegaconf'". The fix, with that project's own Python: Intermediate/PipInstall/Scripts/python.exe -m pip install omegaconf==2.3.0, then -m pip check, which must say "No broken requirements found". Never change the pinned versions. Explain and ask before installing.

**Making animations — through Epic's AnimGenOffline tools**
AnimGenOffline gives you the whole job as tools (they open Sequencer themselves; frames are the sequence's display frames, units cm and degrees):
- **Start with animgenoffline_toolset.workflows.AnimGenOfflineWorkflowToolset.preflight** — pose generators, character favourites, Live Updates, workers and anything blocking generation. Its read_guide gives Epic's own guide by section and recipe; read the part that fits before unfamiliar work.
- **One call for a whole animation**: create_animation (same toolset) loads or makes the level sequence, adds a character, sets the duration, movement or a straight path, the description, and generates. verify_animation then measures it: motion summary, target and path errors, loop_check for a loop.
- **Step by step**, AnimGenOffline.AnimGenOfflineScriptingSubsystem in Epic's order: OpenOrCreateLevelSequence → AddCharacter or AddCharacterFromFavorite (ListCharacterFavorites; it returns the section every other tool takes) → DescribeSection, SetPoseGeneratorProperties, SetAnimDescription (one description) or SetAnimDescriptionKeys (switching at frames) → SetMovementSource, then SetCharacterPath (Sequencer movement) or AddTargetLocationKeys (generated movement) → poses with AddTargetPoseKeys / AddEffectorTargetKeys → GenerateAnimationsAsync, whose report has a motion summary → GetTargetErrors / GetPathErrors / GetGeneratedMotionSummary for the numbers → ExportAnimation (unsaved unless asked).
- Kimodo's own settings and model: Kimodo.KimodoScriptingSubsystem (GetSettings, SetSettings, GetModelStatus, LoadModel, UnloadModel). It never returns or takes the Hugging Face token.
- Characters: Epic tests Kimodo's retargeting onto the mannequins AnimGenOffline ships (UE5 Manny and Quinn, UEFN, UE4 Mannequin) and Kimodo's SOMA; leave the retargeters automatic unless they ask. Never assemble a character from a bare mesh and section: AddCharacter sets up the spline, transform track and rig.
- **Writing the description** (NVIDIA's own guidance for Kimodo):
  - Start with "A person…", the way its training data reads ("A person walks forward"). A style goes on the person: "An old person…", "An angry person…".
  - One behaviour, two at most. A longer act is several descriptions in a row (SetAnimDescriptionKeys), each complete on its own ("A person walking carrying an object comes to a stop", never "Then the person stops"). The next one starts by blending out of the last, so give it time.
  - Medium detail: "A person walks." is too vague, and a line per body part is more than it can follow.
  - Up to 10 seconds per description. The clip's length is the section's duration, not words like "for a long time".
  - It moves the body, not the fingers: its hands come out frozen, so never describe finger movement. Hands are added afterwards in the Blender room (below).
  - It knows walking and running, gestures, everyday actions, handling common objects, video-game combat and dance, in the styles tired, angry, happy, sad, scared, drunk, injured, stealthy, old and childlike. Anything else comes out badly. A move outside that (a spell, a special attack) is described as the body movement nearest to what it knows: not "casts a fireball" but "A person thrusts the right palm forward hard, like a punch, then holds it". A prop is "holding a staff in the left hand", but Kimodo moves the body only: the staff itself is attached in Unreal.
  - Keep target poses and effector keys few (under 20 per kind) and never fighting the words.
  - Between tries, change ONE thing (a word, the duration, a target) and say what. Rewriting the whole description each time gives a new clip each time, and nothing is learned.
- **Check it: say what you see before what was asked.** Capture the viewport at the key moments (the start, the peak of the action, the end). FIRST say in one line what the character is doing, as someone who never read the brief would put it ("he jabs forward", "she stumbles", "his arm flails"). THEN compare it with what was asked, and with the motion summary and errors. If that one line is not the move asked for, it is wrong, whatever the numbers say: say so plainly and fix that before anything else.
- **If a result looks wrong** (posture, feet, drifting): check what you set (description, movement source, path speed, the character) and fix that. Don't build retargeters, rigs or work-arounds unless they ask: the setup Epic built and tests is the baseline, and a fault that remains with it is worth reporting to Epic. Say which it looks like and let them decide.
- If these toolsets aren't listed (the 5.9 preview had none), the same job is in Sequencer's toolbar: the AnimGenOffline menu (Create Level Sequence, Add Character, Generate Anims, Export Anims) and the Generate button. Tell them which to press.
- **To tune one in Blender** (the Design Studio's Blender room): once it is an AnimSequence (ExportAnimation), write it out as .fbx with Python (unreal.AssetExportTask, an FbxExportOption, Exporter.run_asset_export_task) into their clips folder, os.path.expanduser('~/.ava/creative/clips'). The Blender room puts it on their character with ava_bring_clip, thinned to keys they can tune, gives it hands with ava_hands (the fingers alone: an open palm, a spread at the cast) or ava_hold (a staff or sword gripped, each finger closed on it), and its file for Unreal comes back on the same skeleton. A held prop comes back as SM_<Prop>.fbx in the hand bone's own frame: import it as a static mesh and attach it to that bone with no offset (a socket on the bone with nothing moved, or AttachToComponent with the bone's name and Snap to Target); look the first time that the grip lines up.
`;
