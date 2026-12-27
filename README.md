<p align="center">
  <h1 align="center">Ava Supernova</h1>
  <p align="center">
    <strong>Good AI coding help usually means another subscription, and a tool that forgets you between sessions.</strong><br/>
    Ava is free, works with your own key, and remembers you and your projects.
  </p>
  <p align="center">
    <a href="#what-ava-is">What Ava Is</a> &middot;
    <a href="#where-ava-runs">Where Ava Runs</a> &middot;
    <a href="#models--fleets">Models</a> &middot;
    <a href="#getting-started">Getting Started</a> &middot;
    <a href="#tools">Tools</a> &middot;
    <a href="#privacy">Privacy</a> &middot;
    <a href="#support-ava">Support Ava</a> &middot;
    <a href="#contributing">Contributing</a>
  </p>
  <p align="center">
    <a href="LICENSE"><img src="https://img.shields.io/badge/License-Apache%202.0-blue.svg" alt="License"></a>
    <img src="https://img.shields.io/badge/Node-%3E%3D20.0.0-brightgreen.svg" alt="Node">
    <img src="https://img.shields.io/badge/TypeScript-5.9-blue.svg" alt="TypeScript">
    <a href="https://marketplace.visualstudio.com/items?itemName=augmentedvalueacceleration.ava-supernova"><img src="https://img.shields.io/badge/VS%20Code-Marketplace-007ACC.svg" alt="VS Code Marketplace"></a>
  </p>
</p>

- **Plans, builds and checks.** She reads your code, agrees a plan with you, and builds it task by task. A built-in check flags any "done" she can't back with evidence.
- **Remembers you.** Your decisions, your style and your loose ends, in plain files on your computer that you can read and edit.
- **Your key or your own models.** Nine providers, or Ollama, LM Studio and other local servers. No account, no subscription.
- **More than code.** Logos, buttons and screens, game art in GIMP and Blender, courses, health plans, and real Word, Excel and PDF files.
- **Private.** Everything she knows about you is saved on your computer. No telemetry.

---

## What Ava Is

Agentic coding shouldn't be a luxury. Ava Supernova is a full AI coding agent — she reads your codebase, plans the work, executes it task by task, and remembers what she learns so the next time gets easier. She runs on the frontier of **open-weight** models, which now match or beat closed frontier models on agentic coding at a fraction of the cost.

She's free, open source and **local-first**:

- **No account, no sign-in, no subscription.** Install, add an API key from any supported provider (or point her at a local model), and go. You pay your provider directly, at their rates — Ava never sits in the middle.
- **Your data stays on your machine.** Memory, history, usage, journal, tasks — all stored locally. There is no cloud sync.
- **No gatekeeping.** Every capability — including the security toolkit and the teaching engine — is there for everyone. Nothing is held back for a paid tier, because there isn't one.

> Ask Ava `what can you do?` and she'll read her own source code and tell you herself.

## Where Ava Runs

The same agent engine (`@ava/core`) powers every surface — same tools, same personas, same memory:

| Surface | What it is | Best for |
|---|---|---|
| **VS Code Extension** | Ava inside the editor you already use — chat, agent, command-centre dashboard. | Adding Ava to your existing VS Code workflow. |
| **IDE** — *available Q1 2027* | A standalone desktop app (Tauri + Rust) with Ava native and a local engine. Brings **desktop automation**. | A dedicated AI-native workspace; controlling the whole machine. |
| **CLI** | A terminal REPL with the full agent loop, run from this repository. Always in Code mode. | Living in the terminal, scripting, servers, SSH. |

Your keys and everything Ava knows about you — profile, personality, settings, model profiles — are shared between the extension and the IDE. Enter a key once and both have it.

## What Makes Ava Different

- **She remembers you.** What you tell her is kept straight away; what she only noticed waits for your yes. She carries your open threads and remembers each day, across every project. The Memory page shows all of it, and you can edit or forget anything. It's plain files in `~/.ava/memory`, with recall by meaning if you switch it on.
- **She knows when your life is relevant.** A short index of what you're studying, how you train, how you eat and what you're building stays in view; she looks up the detail only when the conversation touches it. The Profile page shows exactly what she sees, with a switch to keep any area to its own room.
- **She keeps your work in order.** Approve a plan and she offers it as a task tree for the project, its steps in order. She asks before she adds a task or ticks a step, and your project's tasks and your own are separate lists. Chat times carry the date, and a reopened chat keeps them.
- **Long chats stay light.** A long chat is summarised once and stays that way, and a reopened chat keeps its summary. A tool result over 60,000 characters keeps its start and end in the chat, with the full output saved for her to read in parts, and pictures a tool sends as text (like Unreal's viewport captures) reach her as real pictures. The context bar shows the provider's real count after each reply.
- **She reuses what you've made.** In every mode she can look through your Library (images, logos, icons, video and voice, 3D models, GIMP designs) by name and folder, and bring a piece into your project instead of making a new one. Everything she makes in the Creative Studio gets a name she suggests, and she renames anything when you ask.
- **She thinks before she builds.** 24 specialist personas across her modes and rooms plan, verify, and challenge before executing. Simple questions skip orchestration entirely — zero overhead.
- **She won't fake a "done."** A built-in honesty gate checks every claim of completion or success — "it's fixed", "tests pass", "deployed" — against the tools she actually ran that turn, and flags any it can't back with evidence. A guess never stands as fact. Always on, no off-switch.
- **You choose when she builds.** A Talk | Build switch sits next to Send in Code mode and in the Creative Studio. On Talk she reads and researches but changes nothing; on Build she's free to make it. Learning has a Talk | Learn switch and Health & Nutrition a Talk | Plan one: on Talk you can ask anything, and your lessons, courses and plans stay as they are.
- **She picks the right fleet for the work.** You pick the job; the right multi-model fleet falls out of it (see [Models & Fleets](#models--fleets)).
- **She teaches.** Switch to Teach mode, say "teach me Rust," and she builds a personalised curriculum and teaches it lesson by lesson — fact-checked against the live web. Lessons go one step at a time: miss a question and you get a second go and a hint before the answer, then the reason why.
- **She explains herself.** Ask "how does your memory work?" and she reads her own implementation and walks you through it.
- **She's yours to design.** Name, pronouns, tone, energy, communication style — same brain, your personality. The whole UI translates into 20 languages and switches live the moment you change it — no restart. Courses, curated health plans, recipes, exercises and release notes come in your language too, and what she saves for you (tasks, plans, memories) is written in it.

## 6 Modes — States of Thought

Modes aren't tool restrictions — they're states of mind. The toolkit and the persona team change to match the work.

| Mode | Prefix | Mindset | Use it for |
|---|---|---|---|
| **Code** | `>>` | Builder | Writing, editing, shipping code with the full toolkit |
| **Plan** | `::` | Architect | Read-only analysis, feature design, strategic proposals |
| **Chat** | `..` | Friend | Personal conversation, journal, memory, news, weather |
| **Teach** | `??` | Tutor | Personalised learning paths and Socratic delivery |
| **Security** | `!!` | Auditor | OWASP-aligned scanning with verified findings |
| **Write** | `<<` | Author | Drafting real documents — reports, proposals, letters, articles — exported as branded Word & PDF |

Switch with the mode menu, or start a message with its prefix.

**She knows her own rooms.** Mention the Creative Studio or the Blender room in passing and Ava already has the right page of her own docs in front of her, so you never have to explain her to herself.

**Brainstorming has its own room.** Open Brainstorm in the sidebar and bring part of an idea: a project, a feature, how it should feel for the people using it, or where a project goes next. Every brainstorm keeps its ideas (including the ones you turn down, and why), a living plan and the experience beside the chat. Assign a plan to a project, and in Code and Plan mode Ava builds from it and keeps it up to date.

## Personas — Ava's Internal Specialist Team

When a task is complex, Ava's internal team activates. Each persona gets its own clean context and scoped tools (the Challenger reads but never writes). Simple tasks go direct.

- **Code:** Scout → Architect → Verifier → Sequencer → Challenger → Builder
- **Plan:** Researcher → Architect → Challenger
- **Teach:** Curriculum Architect → Content Writer → Fact Checker → Quiz Master → Tutor
- **Security:** Recon → Scanner → CVE Researcher → Verifier → Reporter
- **Brainstorm room:** Explorer → Ideator → Researcher → Challenger → Refiner

Chat and Write run without personas — just Ava.

## Rooms — Beyond the Code

- **Health & Nutrition.** Fitness and meal plans made from a real library of recipes and exercises, shaped by your goals, your home cooking, your kit and your time. However you build a plan, it's checked against your allergies, diet, injuries and kit. With a shopping list, a prep plan, a training log, and your workout and recipes on your phone. Ava is not a doctor or a dietitian, so always check ingredients yourself.
- **Learning.** Courses to follow, or one she builds for you, with Ask Ava on every step, a short warm-up on what is worth another look, progress, and art you can make yourself when a lesson needs it.
- **Creative Studio.** Logos, images, video and voice, 2D work in GIMP and 3D models in Blender (see [Creative Studio](#creative-studio)).
- **Brainstorm.** From part of an idea to a plan she builds from.
- **Documents.** Real Word, PDF and OpenDocument files, and spreadsheets with formulas and charts, that you can view inside Ava.
- **Usage.** A timeline of what you've spent, by model, room and mode, with a CSV export.

## Models & Fleets

You don't have to pick a model — pick the work, and a fleet routes each part of it to the right one. Three orchestrated fleets, each locked to its own providers:

| Fleet | Needs | Coordinator | How it splits the work |
|---|---|---|---|
| **Maestro** | A Qwen key | Qwen 3.8 Flash | Flash coordinates and handles chat, images and long context; Qwen 3.7 Plus does the deep work — coding and teaching; Qwen 4 Max, Alibaba's flagship, leads planning and security. |
| **Supernova** | DeepSeek + Qwen keys | DeepSeek V4.1 Flash | DeepSeek does nearly everything; Qwen 3.8 Flash reads and makes images. |
| **Aurora** | A Mistral key | Mistral Large 4 | Every model from Mistral, a European lab: Large 4 does the deep work with 1M context, Small 4 handles chat and brainstorming. |

**Or build your own fleet** (Settings → Models → Your fleets) from any models you have — your keys, your local models, or both. Four seats, each with its own job: the **Coordinator** runs the conversation, the **Builder** writes code, **Vision** reads pictures and **Quick** handles chat and quick replies; under Advanced, any one kind of task can go to a model of its own. Start empty, from Ava's suggestion for what you have, or from a copy of Maestro, Supernova or Aurora. Each fleet is checked as you build it, and a retired cloud model moves to its replacement by itself. Your fleets live in `~/.ava`, shared by the extension, the IDE, the terminal and Ava in Unreal. Share one with **Copy as text** — a few plain lines for Discord or anywhere, with no keys or anything personal — and add one someone shared with **Import a fleet**: before you add it, Ava shows the keys and local models it needs and what each seat costs, and matches local models by family and size, so an Ollama fleet works with LM Studio. Browse fleets other people have shared, or share your own, on the website's [Community Fleets](https://avasupernova.com/community-fleets) tab; each one is reviewed before it appears.

Or pick any single model your keys reach:

| Provider | Models |
|---|---|
| **Qwen (Alibaba)** | Qwen 4 Max, Qwen 3.8 Flash, Qwen 3.7 Plus, Qwen 3.7 Flash, Qwen3 Coder Flash — up to 1M context, vision, reasoning |
| **DeepSeek** | DeepSeek V4.1 Flash — MIT open-weight, 1M context |
| **Moonshot** | Kimi K3.1 Pro (1M context, native vision), K3.1 Pro Highspeed, K3 |
| **Zhipu** | GLM-5.4, GLM-5.3 Flash — 1M context, both read images |
| **Mistral** | Large 4 (1M context), Small 4, Mistral 5 Flash and Nano (preview, 1M context) |
| **MiniMax** | M4, M3.1 Flash — 1M context |
| **Xiaomi** | MiMo V2.6-Pro, V2.6-Flash, V2.6-Pro UltraSpeed — 1M context, native multimodal |
| **Tencent** | Hunyuan Hy4, Hy4 Flash — 1M context, vision |
| **NVIDIA** | Nemotron 3 Ultra, Nemotron 3.5 Super VL, Nemotron 3.5 Lightning — open-weight; Super VL reads images |
| **Local** | Ollama, LM Studio, vLLM, llama.cpp, Jan or any standard API-format endpoint — found on your computer automatically, several at once, no key, no cost |

**Images, voiceovers and video** in the Creative Studio run on your own **Qwen or MiniMax key**. With both, you choose who makes each kind, and you pay that provider at its own rates; with neither, those are switched off. Make Qwen keys in Alibaba Cloud Model Studio's **Singapore** region — keys are region-locked and Ava uses the international endpoint.

**Web search** uses DuckDuckGo out of the box; add a Brave Search key for better results.

## Connect your own tools — MCP

Give Ava more tools through **MCP servers**: GitHub, Notion, Linear, documentation and more. The **Connections** page in the sidebar shows your servers, whether each one is running, and its tools, and notices when a server stops answering instead of still showing it as connected. Your servers are shared by the extension and the IDE.

- **Suggested** — ten free servers from the companies themselves, each one checked. Context7, DeepWiki, Microsoft Learn, Cloudflare Docs and Hugging Face need no account; Notion, Linear and Atlassian need a free account and a sign-in; GitHub takes a free token.
- **Unreal Engine 5.8 and 5.9** — Epic's own server, inside the editor on your computer. Ava looks at your level, places and changes things, imports models from the Blender room, compiles Blueprints and test-plays, asking before anything changes (in VS Code, before every picture of the editor too). The card has a tab for each Unreal version on your computer, each with its own setup steps. In 5.9 you can also chat with Ava in Unreal's own Assistant panel (your chat comes back after a restart, a new chat picks up your latest chat here on the same project so she already knows the plan, and its model menu has the same sections as here: fleets, local models, then each provider), and with Epic's Kimodo plugin she makes character animation from a description, on your computer.
- **Ask Ava, or add your own** — tell her what you want to connect: she finds the official server, checks its publisher in the official MCP Registry, and gives you her honest view first. Or paste a command or address yourself, or bring in the servers you set up in Claude Desktop, Cursor or VS Code. **Remove** takes one off again.
- **Sign in safely** — you sign in on the company's own page, and Ava keeps only a pass for that one server, in your keychain. Keys are typed on the Connections page, never in the chat.
- **Nothing runs until you say yes** — you see the exact command or address first, and each tool asks the first time it's used until you choose **Always**.

## Getting Started

### VS Code Extension

Install from the [VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=augmentedvalueacceleration.ava-supernova) — or search "Ava Supernova" in the Extensions panel. Click the Ava icon in the activity bar (or press `Ctrl+Shift+A`), add a key from any supported provider in the sidebar, and start.

### IDE

The standalone desktop IDE is **available Q1 2027**, alongside desktop automation.

### CLI

Requires [Node.js](https://nodejs.org) 20 or later and [pnpm](https://pnpm.io).

```bash
git clone https://github.com/AugmentedValueAcceleration/ava-supernova.git
cd ava-supernova
pnpm install && pnpm build
node packages/cli/dist/index.js
```

On first launch, Ava runs a short setup: pick a provider and paste your key (or choose a local model), and you're ready.

## Tools

**80+ tools.** Ava decides which to use, runs them, reads the results, and keeps reasoning. Each mode carries the tools its work needs.

| Category | Tools |
|---|---|
| **Files & code** | `file_read`, `file_write`, `file_edit`, `glob`, `grep`, `list_directory`, `find_symbol`, `project_index`, `analyze_architecture`, `create_project`, `self_inspect`, `docs_lookup` |
| **Shell & testing** | `bash`, `test_run`, `test_generate`, `benchmark`, `debug_logs` |
| **Git** | `git_status`, `git_diff`, `git_commit`, `git_create_pr`, `rollback` |
| **Web & research** | `web_search`, `http_request`, `browser`, `news`, `weather`, `release_notes`, `paper_fetch_full_text` |
| **Creative Studio** | `design_generate_image`, `design_generate_video`, `design_generate_voice`, `design_brand_kit`, `remove_background`, `browse_library`, `library_rename`, `open_design_studio` |
| **2D & 3D rooms** *(GIMP, Blender)* | `design_propose_image_brief`, `design_build_image`, `design_make_icon_art`, `design_duplicate_image`, `design_restore_image`, `design_show_options`, `design_mark_final`, `design_propose_model_brief`, `design_build_model`, `design_duplicate_model`, `design_restore_model`, `design_model_options`, `design_look_at_art`, `design_find_references`, `design_propose_clip_brief`, `design_stand_in`, `design_live_setup`, `design_live_setup_check`, `design_api_lookup`, `design_read_docs`, `design_search_manual`, `design_blender_knowledge` |
| **Brand kits, fonts & folders** | `design_propose_kit`, `design_save_to_kit`, `design_fonts`, `design_install_font`, `design_folder` |
| **Documents & tasks** | `document_author`, `document_manage`, `email_draft`, `report_generate`, `doc_generate`, `todo_write`, `task_manage`, `task_suggest`, `present_plan`, `apply_plan`, `journal_write` |
| **Memory** | `memory_save`, `memory_recall`, `memory_update`, `memory_delete`, `conversation_recall`, `profile_lookup` |
| **Learning** | `learning_create`, `learning_teach`, `learning_progress`, `open_learning_room` |
| **Health** | `health_plan_create`, `health_plan_update`, `health_plan_update_day`, `health_plan_list`, `health_plan_delete`, `health_profile_ask`, `health_catalogue_search`, `open_health_room` |
| **Security & data** | `audit_dependencies`, `database_query`, `secret_request`, `env_write` |
| **Connections (MCP)** | `connection_search`, `connection_list`, `connection_add`, `connection_import` — plus the tools of every server you connect |
| **Brainstorm** | `brainstorm_session`, `brainstorm_plan`, `open_brainstorm_room` |
| **System** | `get_datetime`, `detect_language`, `switch_mode`, `support_request`, `propose_tool` |
| **Desktop & browser automation** *(IDE, Q1 2027)* | `desktop_launch_app`, `desktop_focus_window`, `desktop_list_elements`, `desktop_click_by_name`, `desktop_type`, `desktop_key_press`, `desktop_plan_approve`, `browser_navigate`, `browser_snapshot`, `browser_click`, `browser_type`, `browser_close` |

## Creative Studio

Ava designs whole brand identities and wires them straight into your project — a logo into `public/`, a hero clip into your landing page.

- **Logos and icons** are made in GIMP on your own computer. For a logo, Ava shows several different ideas, you pick one, and she finishes the whole set: every layout, versions for light and dark backgrounds and in one colour, sharp SVGs, and a favicon in every size. Flat icons are drawn as vector shapes, free; a rich icon with depth and light is painted with your Qwen or MiniMax key, then finished in GIMP at every size you need.
- **Buttons, panels and whole screens** for games, apps and websites, made in GIMP on your own computer, free: a matching set with every state (hover, pressed, disabled and more) at three sizes, and panels that stretch without spoiling their corners. A game gets a packed sheet and border numbers for Unity, Unreal, Godot and Android; an app or website gets a design file Ava can build from in code. Start from an app, a game or a style you love, and she makes something that is yours, never a copy. (Checked in Unreal 5.8; not yet tried in the other engines.)
- **2D work in GIMP and 3D models in Blender**, made by Ava on your own computer with the window closed — icon sets, pixel art, sprite sheets (with a frame map engines read) and textures as layered GIMP files whose shadows, glows, masks and colour changes stay editable, and logos and icons as sharp vector shapes; finished as PNG, JPEG, WebP, AVIF, GIF, multi-size ICO, layered PSD, SVG or PDF; game-ready models with baked textures, looked at from every side and checked for holes, flipped faces and overlapping textures, with pivots, collision shapes and LODs for games, two to four versions to choose from, built with your own art when you bring it, and saved as .glb, .fbx and the files Unreal, Unity, Godot or a 3D printer needs. Props can move: a lid that opens, a door, a drawer, a wheel, as named clips you play in the 3D view and tune by hand, with one Unreal file holding the model, its LODs and every clip. Characters move too: a game skeleton from your own Unreal fitted and skinned, or your own rigged character used as it is; walks, runs, jumps, swings, ready-made gestures and moves built pose by pose; animation from Kimodo or motion capture brought in and tuned, hands included; and files for Unreal, Unity and Godot. Character animation is a work in progress. **The brief comes first, and it starts with what you want to see, in your own words**: Ava finds real pictures to work from (credited, on the card), proposes the rest, you agree it, and nothing is made until you do. Every build is then measured against it: a model's size and triangle budget, an animation's agreed moments (each animation has its own brief, made on Unreal's Quinn or Manny until your character has a body), and a finished image's pixel size, file type and transparency. A staff or a sword can be held in the hand, each finger closed on it. Every step is saved, so you can always go back. Blender's own manual is inside Ava (searched on your computer, credited to the Blender Documentation Team), with knowledge packs on rigs, animation, modelling, materials, UVs, Geometry Nodes, shape keys and physics, every fact in them tried in Blender, so she understands what she builds and why a fault happens. GIMP 3 and Blender are free.
- **Brand kits** hold a project's look and voice — colours, fonts and pairings, logo, image style, rules. Link a kit to a project and everything Ava makes for it follows the kit, inside GIMP and Blender too.
- **Images, video and voiceovers** are made by **Qwen** or **MiniMax**, on your own key. If you have both, a “Made with” choice in each tab picks one, with a rough cost beside it; if it fails, Ava tells you why and never spends on the other key without asking. Hundreds of voices, each with a play button so you can hear it before you spend anything. Clips run up to 30 seconds with Qwen and 15 with MiniMax.
- **Background removal** runs on your machine, free.
- Every asset is tracked in the **Library** — grid or list view, filter by type, preview, reuse across projects. **Folders** gather a set together, Ava can plan a whole pack with you piece by piece, and a folder downloads ready for your game engine or prepared for a store (Unity Asset Store, Fab, itch.io, Gumroad, Superhive), with a `How-this-was-made.txt` record of which AI did what. Declaring AI use to a store stays yours to do.

## Privacy

Your data stays yours:

- **API keys** are kept in your operating system's keychain — shared by the extension and the IDE, never logged, never sent to us.
- **Conversations & memory** are stored locally (`~/.ava/`), and only there. There is no cloud sync.
- **Credential safety** — runtime detection blocks API keys, tokens, and private keys from being saved to memory; high-confidence key patterns are redacted from chat output before they hit the screen.
- **Capability-based secrets** — Ava receives opaque handles for vault secrets, not raw values, scoped to the current session.
- **Prompt-injection resistance** built in. **No telemetry** — we don't track your usage, code, or conversations.
- **We never train on your data.**

## Support Ava

Ava is free for everyone and kept that way by donations. If she saves you time, you can give once or monthly at [avasupernova.com/support-ava](https://avasupernova.com/support-ava). Companies can [sponsor](https://avasupernova.com/sponsors) — recognition only, never features or a say in the roadmap. Every six months we publish what came in and what it paid for at [avasupernova.com/transparency](https://avasupernova.com/transparency).

## Architecture

A pnpm monorepo with a shared core, plus submodules for the IDE and the website:

```
packages/
├── core/        # @ava/core — shared agent engine (agent loop, providers, tools, personas, memory)
├── cli/         # @ava/cli — terminal REPL
├── extension/   # VS Code extension host + React webview + dashboard
├── ide/         # Standalone IDE (Tauri v2 + Rust + Node.js engine) — submodule
└── web/         # The website — submodule
```

**Key design decisions:**

- **Shared core** — the CLI, extension and IDE all run the same `@ava/core` engine, tools, and providers.
- **Event-driven agent** — the agent emits typed events every host subscribes to.
- **Self-contained tools** — each tool carries its own schema and handler; adding one is a single file plus one registry line.
- **No provider SDKs** — all provider communication uses native `fetch`.
- **Permission matrix** — risk levels (`safe`, `write`, `dangerous`) combine with your permission mode to decide what needs approval, and each of the 12 categories (files, shell, git, web, media, Blender, design and more) can be set on its own. Plans and user questions always require approval.
- **Local-first** — everything works offline with a local model, and nothing is synced to the cloud.

## Contributing

Contributions are welcome — this is built for the community. See [CONTRIBUTING.md](CONTRIBUTING.md).

1. Fork the repository
2. Create a feature branch from `development`
3. Make your changes and run `pnpm build`
4. Open a pull request against `development`

## Links

- [Website](https://avasupernova.com)
- [VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=augmentedvalueacceleration.ava-supernova)
- [Release Notes](https://avasupernova.com/releases)
- [Discord](https://discord.gg/bbtnKMW4rf) — questions, bugs and ideas
- Email: [support@avasupernova.com](mailto:support@avasupernova.com)

## License

[Apache License 2.0](LICENSE) — Copyright 2026 Augmented Value Acceleration

---

<p align="center">
  Agentic coding for everyone.
</p>
