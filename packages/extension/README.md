<p align="center">
  <img src="https://raw.githubusercontent.com/AugmentedValueAcceleration/ava-supernova/d607425f697ffb06293054bf14293e8a9db7c0ae/packages/extension/media/AvaSupernovaIcon.png" width="120" alt="Ava Supernova" />
</p>

<h1 align="center">Ava Supernova</h1>

<p align="center"><strong>One AI partner. Every part of building.</strong></p>

<p align="center">
  <a href="https://avasupernova.com">Website</a> &nbsp;&middot;&nbsp;
  <a href="https://avasupernova.com/en/documentation">Docs</a> &nbsp;&middot;&nbsp;
  <a href="https://github.com/AugmentedValueAcceleration/ava-supernova">Source</a> &nbsp;&middot;&nbsp;
  <a href="https://avasupernova.com/support-ava">Support Ava</a>
</p>

<p align="center">
  <img src="https://img.shields.io/visual-studio-marketplace/v/augmentedvalueacceleration.ava-supernova?style=flat-square&label=version&color=7c3aed" alt="Version" />
  <img src="https://img.shields.io/visual-studio-marketplace/i/augmentedvalueacceleration.ava-supernova?style=flat-square&label=installs&color=7c3aed" alt="Installs" />
  <img src="https://img.shields.io/badge/licence-Apache--2.0-7c3aed?style=flat-square" alt="Licence" />
  <img src="https://img.shields.io/badge/local--first-yes-7c3aed?style=flat-square" alt="Local first" />
</p>

---

**Good AI coding help usually means another subscription, and a tool that forgets you between sessions.** Ava is free, works with your own key, and remembers you and your projects.

- **Plans, builds and checks.** She reads your code, agrees a plan with you, and builds it task by task. A built-in check flags any "done" she can't back with evidence.
- **Remembers you.** Your decisions, your style and your loose ends, in plain files on your computer that you can read and edit.
- **Your key or your own models.** Nine providers, or Ollama, LM Studio and other local servers.
- **More than code.** Logos, buttons and screens, game art in GIMP and Blender, courses, health plans, and real Word, Excel and PDF files.
- **Private.** Everything she knows about you is saved on your computer. No telemetry.

> **Install, open, go.** Free and open source. Your keys. Your machine. Your work. No account, no sign-in, no subscription.

<p align="center">
  <img src="https://raw.githubusercontent.com/AugmentedValueAcceleration/ava-supernova/d607425f697ffb06293054bf14293e8a9db7c0ae/packages/extension/media/screenshots/chat-building.png" width="900" alt="Ava planning an item system against a real codebase" />
</p>

<p align="center"><em>Ava reading a real project before she answers — not guessing at it.</em></p>

---

## Two ways to run it

**1 — Your own key.**
Install, paste a provider key, start working. There is nothing to sign up for and nothing for us to meter — you pay your provider directly, at their price. Start with **Qwen** or **MiniMax**: one key from either covers chat, images, voice and video. DeepSeek, Moonshot, Zhipu, Mistral, Xiaomi, Tencent and NVIDIA are all supported too. Ava tests every key before she saves it, and keeps it in your operating system's keychain — shared with the Ava IDE, so a key entered once works in both.

**2 — Your own machine. No key, no bill.**
Point Ava at **Ollama**, **LM Studio**, **vLLM** or any standard API endpoint and she runs entirely on your hardware. No network, nothing leaving the machine, no spend.

- **Found for you.** Settings → Custom Model looks for model servers running on your computer (Ollama, LM Studio and six others) and adds one in a click. Keep several at once; changes apply as soon as you save.
- **Know each model.** Every model shows its context window and whether it uses tools, reads pictures and thinks. A Test button sends a real message and shows how fast it answers.
- **First in the list.** Your local models sit at the top of the model list, and a model you download later shows up by itself.
- **Sized to fit.** Ava loads each model with room for the whole conversation, and a model with a window under 64K gets a lighter toolset, so small models can still read, edit and run commands.
- **Pictures stay home.** A local model's pictures are described by a vision model on the same server, never by a cloud model.
- **One list everywhere.** The extension, the Ava IDE and the command-line app share your local servers.

And they mix: your own key for most work, a local model for anything that must never leave your machine.

**Everything is free, for everyone.** There are no accounts, no plans and no paywalls — every feature is there from the first minute. If Ava is useful to you, you can [support her with a donation](https://avasupernova.com/support-ava). It unlocks nothing; it keeps Ava free.

---

## The full picture

Ava isn't a single tool. She's a partner who plays multiple roles depending on what you need:

- **Engineer** — plans the work, executes task by task, ships code you can stand behind
- **Designer** — designs whole brand identities: real logo systems, icons, images, video and voiceovers, wired straight into your project
- **Tutor** — builds personalised learning paths from scratch and teaches them like a real teacher
- **Strategist** — plans features, audits architecture, researches your competitors
- **Security auditor** — full OWASP-aligned scan with verified findings, not noise
- **Writer** — authors real documents (reports, proposals, letters, articles) and exports branded Word & PDF — edit by talking, never lose your formatting
- **Assistant** — drafts emails, writes reports, builds spreadsheets, drives a browser
- **Coach** — builds fitness and meal plans from a real exercise and recipe library
- **Friend** — checks in, remembers your goals, journals with you

Switch roles in a click. Same brain. Same memory. Different mindset.

> Ask Ava `what can you do?` and she'll read her own source code and tell you herself.

---

## Honest by construction

Every claim of completion — "it's fixed", "tests pass", "deployed" — is checked against the tools Ava actually ran that turn. If a claim isn't backed by evidence, a built-in **honesty gate** flags it rather than letting it stand as fact. Same discipline a good engineer uses on a junior's PR — review, don't merge on trust — built into the agent itself. Always on; not a setting you can switch off.

**Long chats stay light.** A long chat is summarised once and stays that way, and a reopened chat keeps its summary. A tool result over 60,000 characters keeps its start and end in the chat, with the full output saved for Ava to read in parts, and pictures a tool sends as text (like Unreal's viewport captures) reach her as real pictures. The context bar shows the provider's real count after each reply.

---

## Three fleets — or any single model you like

**Fleets** are for when you would rather describe the work than choose the tool. You pick the work, and a fleet routes each part of it to the right model. Each is locked to its own providers.

| Fleet | Needs | Coordinator | How it splits the work |
|---|---|---|---|
| **Maestro** | A **Qwen** key | Qwen 3.8 Flash | Flash coordinates and handles chat, image reading, image generation and long context · Qwen 3.7 Plus does the deep work — coding and the Builder, teaching, brainstorming · Qwen 4 Max, Alibaba's flagship, leads planning and security |
| **Supernova** | **DeepSeek + Qwen** keys | DeepSeek V4.1 Flash | DeepSeek does nearly everything — coding and the Builder, planning, chat, long context, security, teaching, brainstorming · Qwen 3.8 Flash reads and generates images |
| **Aurora** | A **Mistral** key | Mistral Large 4 | Every model from Mistral, a European lab · Large 4 does the deep work — coding and the Builder, planning, security, teaching, image reading, 1M context · Small 4 handles chat, brainstorming and image requests |

**Or build your own fleet** in Settings → Models → Your fleets, from any models you have: your keys, your local models, or both. Four seats, each with its own job — the **Coordinator** runs the conversation, plans and checks security; the **Builder** writes code; **Vision** reads pictures; **Quick** handles chat and quick replies in the rooms — and under Advanced any one kind of task can go to a model of its own. Start empty, from Ava's suggestion for what you have, or from a copy of a built-in fleet. Each fleet is checked as you build it (a missing key, a model without tools, a small window), an all-cloud fleet sits with the built-in ones and a fleet with a local model sits in the Local section, and a retired cloud model moves to its replacement by itself. In a fleet that mixes local and cloud, attached pictures are read by the cloud Vision seat, and the chat says so. Your fleets live in `~/.ava`, shared by the extension, the IDE, the terminal and Ava in Unreal. Share one with **Copy as text** — a few plain lines for Discord or anywhere, with no keys or anything personal — and add one someone shared with **Import a fleet**: before you add it, Ava shows the keys and local models it needs and what each seat costs, and matches local models by family and size, so an Ollama fleet works with LM Studio. Browse fleets other people have shared, or share your own, on the website's [Community Fleets](https://avasupernova.com/community-fleets) tab; each one is reviewed before it appears.

**Or skip the orchestration entirely and pick one model.** Single models sit in the same picker as the fleets, and your own key reaches whatever that provider offers.

### Every model, and where it runs

| Source | Models |
|---|---|
| **BYOK — Qwen** | Qwen 4 Max, Qwen 3.8 Flash, Qwen 3.7 Plus, Qwen 3.7 Flash, Qwen3 Coder Flash |
| **BYOK — DeepSeek** | DeepSeek V4.1 Flash *(MIT-licensed open-weight, 1M context, multimodal)* |
| **BYOK — Moonshot** | Kimi K3.1 Pro *(1M context, native vision)*, K3.1 Pro Highspeed, K3 |
| **BYOK — Zhipu** | GLM-5.4, GLM-5.3 Flash *(1M context, both read images and video — GLM-5.3 Flash is MIT-licensed open-weight)* |
| **BYOK — Mistral** | Large 4 *(1M context, reads images)*, Small 4, Mistral 5 Flash and Nano *(preview, 1M context, read images)* |
| **BYOK — MiniMax** | M4 *(1M context, reads images)*, M3.1 Flash |
| **BYOK — Xiaomi** | MiMo V2.6-Pro, V2.6-Flash, V2.6-Pro UltraSpeed |
| **BYOK — Tencent** | Hunyuan Hy4 and Hy4 Flash *(1M context, vision)* |
| **BYOK — NVIDIA** | Nemotron 3 Ultra, Nemotron 3.5 Super VL, Nemotron 3.5 Lightning *(open-weight; Super VL reads images)* |
| **Local** | Ollama, LM Studio, vLLM, llama.cpp, Jan or any standard API endpoint |

**Model profiles** (Settings → Advanced): set the temperature and a maximum answer length for each model and each fleet (your own fleets included), under a name you choose, and switch profiles in one click. Blank means the model's own default; where a provider fixes the temperature itself, the row says why and nothing is sent. Profiles are shared by the extension and the IDE.

Make Qwen keys in Alibaba Cloud Model Studio's **Singapore** region — keys are region-locked and Ava uses the international endpoint. **Web search** works out of the box with DuckDuckGo; add a Brave Search key for better results.

---

## Connect your own tools — MCP

Give Ava more tools through **MCP servers**: GitHub, Notion, Linear, documentation and more. The **Connections** page in the sidebar shows your servers, whether each one is running, and its tools, and notices when a server stops answering instead of still showing it as connected. Your servers are shared by the extension and the IDE.

- **Suggested** — ten free servers from the companies themselves, each one checked. Context7, DeepWiki, Microsoft Learn, Cloudflare Docs and Hugging Face need no account; Notion, Linear and Atlassian need a free account and a sign-in; GitHub takes a free token.
- **Unreal Engine 5.8 and 5.9** — Epic's own server, inside the editor on your computer. Ava looks at your level, places and changes things, imports models from the Blender room, compiles Blueprints and test-plays, asking before anything changes (and before every picture of the editor). The card has a tab for each Unreal version on your computer, each with its own setup steps. In 5.9 you can also chat with Ava in Unreal's own Assistant panel (your chat comes back after a restart, a new chat picks up your latest chat here on the same project so she already knows the plan, and its model menu has the same sections as here: fleets, local models, then each provider), and with Epic's Kimodo plugin she makes character animation from a description, on your computer.
- **Ask Ava, or add your own** — tell her what you want to connect: she finds the official server, checks its publisher in the official MCP Registry, and gives you her honest view first. Or paste a command or address yourself, or bring in the servers you set up in Claude Desktop, Cursor or VS Code. **Remove** takes one off again.
- **Sign in safely** — you sign in on the company's own page, and Ava keeps only a pass for that one server, in your keychain. Keys are typed on the Connections page, never in the chat.
- **Nothing runs until you say yes** — you see the exact command or address first, and each tool asks the first time it's used until you choose **Always**.

---

## 6 Modes — One Ava, Six States of Thought

Modes aren't tool restrictions. They're states of mind. The toolkit and the persona team change to match the work.

| Mode | Prefix | Mindset | Use it for |
|---|---|---|---|
| **Code** | `>>` | Builder | Writing, editing, shipping code |
| **Plan** | `::` | Architect | Read-only analysis, feature design, strategic proposals |
| **Chat** | `..` | Friend | Personal conversation, journal, life check-ins |
| **Teach** | `??` | Tutor | Personalised learning paths and Socratic delivery |
| **Security** | `!!` | Auditor | OWASP-aligned vulnerability scanning |
| **Write** | `<<` | Author | Drafting real documents — reports, proposals, letters, articles — exported as branded Word & PDF |

Switch with the mode menu, or start a message with its prefix.

**She knows her own rooms.** Mention the Creative Studio or the Blender room in passing and Ava already has the right page of her own docs in front of her, so you never have to explain her to herself.

**Brainstorming has its own room.** Open Brainstorm in the sidebar and bring part of an idea: a project, a feature, how it should feel for the people using it, or where a project goes next. Every brainstorm keeps its ideas (including the ones you turn down, and why), a living plan and the experience beside the chat. Assign a plan to a project, and in Code and Plan mode Ava builds from it and keeps it up to date.

---

## What she actually does

Eight roles, one brain, one memory. Open whichever is relevant to you.

<details>
<summary><strong>As Your Engineer</strong></summary>

Ava approaches your features the way a real engineer would, not the way a fast autocomplete does.

**She plans first.** She reads your codebase, recalls past decisions from memory, designs an approach, and presents it for your approval. You see the steps, the files involved, the verification, and the alternatives — *before* anything changes.

**She executes task by task.** Once you approve, her Builder agents run each step in sequence. Each Builder gets its own clean context window with the right tools for the job. The work stays focused, the conversation stays cheap, and you see progress task by task.

**You choose when she builds.** A Talk | Build switch sits next to Send. On Talk she reads and researches your code but changes nothing; on Build she edits files and runs commands. Flip it while she's working and send a message, and she stops before her next step.

**You decide what needs asking.** Pick Strict, Balanced or Autonomous, then set any of 12 categories (files, shell, git, web, Blender and more) on its own.

**She pauses on real blockers.** If a step needs your input — a credential, an env var, a design decision — she stops and asks rather than guessing.

**She summarises when done.** Each Builder reports back. You get a clean recap of what got built, tested, and committed — not a wall of tool calls.

**Her internal team activates for complex work:** Scout → Architect → Verifier → Sequencer → Challenger → Builder. Simple questions skip orchestration entirely — zero overhead.

Pick the fleet that fits the job: **Maestro** (Qwen — Qwen 3.8 Flash coordinates, Qwen 3.7 Plus builds, Qwen 4 Max plans), **Supernova** (DeepSeek V4.1 Flash coordinates and builds, Qwen 3.8 Flash handles images) or **Aurora** (Mistral — Large 4 coordinates and builds, Small 4 handles chat).

</details>

<details>
<summary><strong>As Your Designer</strong></summary>

Ava ships with a **Creative Studio** that generates real assets and integrates them into your projects.

| Type | What |
|---|---|
| **Logo** | Several ideas to pick from, then the whole set, made in GIMP on your computer: every layout, versions for light and dark backgrounds and in one colour, sharp SVGs, and a favicon in every size |
| **Icon** | One icon or a matched set, made in GIMP: flat icons drawn as vector shapes, rich ones painted with your Qwen or MiniMax key and finished at every size |
| **Buttons and screens** | A matching set of buttons, panels and controls for a game, an app or a website, made in GIMP: every state (hover, pressed, disabled and more) at three sizes, and panels that stretch without spoiling their corners. A game gets a packed sheet and border numbers for Unity, Unreal, Godot and Android; an app or website gets a design file Ava can build from in code. Then whole screens laid out from the pieces. Checked in Unreal 5.8; not yet tried in the other engines |
| **Image** | Illustrations, banners, backgrounds, concept art, hero imagery |
| **Video** | Short clips with synchronised audio |
| **Voice** | Voiceovers and narration in over 20 languages, with hundreds of voices you can listen to before you pick |
| **Background removal** | Cut out subjects from existing images |
| **2D in GIMP** | Icon sets, pixel art, sprite sheets, textures and web graphics — made in GIMP on your computer, as layered files you can open yourself. Effects, groups and masks stay editable, logos and icons can be sharp vector shapes, sprite sheets come with a frame map engines read, and finals can be PNG, JPEG, WebP, AVIF, GIF, multi-size ICO, layered PSD, SVG or PDF |
| **3D in Blender** | Game-ready models built in Blender on your computer, with baked textures, looked at from every side and checked for holes, flipped faces and overlapping textures. Pivots, collision shapes and LODs for games; two to four versions to choose from; your own pictures, textures and models to build with. Props that move (lids, doors, drawers, wheels) as named clips you play in the 3D view and tune by hand, with one Unreal file holding the model, its LODs and every clip. Characters that move: a game skeleton from your own Unreal fitted and skinned, or your own rigged character as it is; walks, runs, jumps, swings, ready-made gestures and moves built pose by pose; animation from Kimodo or motion capture brought in and tuned, hands included; a staff or a sword held in the hand, each finger closed on it; each animation with its own brief and its moments measured after every build, made on Unreal's Quinn or Manny until your character has a body (a work in progress). Saved as .glb, .fbx (smoothing and textures carried inside) and the files Unreal, Unity, Godot or a 3D printer needs. Blender's own manual is inside Ava, searched on your computer, with knowledge packs on rigs, animation, modelling, materials, UVs, Geometry Nodes, shape keys and physics, every fact in them tried in Blender |

**Logos start with your idea.** Ava asks what you want to see, then draws **several really different directions and lets you pick** the one that fits, with real lettering from the 20 fonts that come with her. The finished set can go straight into your brand kit.

**Start from something you love.** Name an app, a game or a whole style, say what you like about it, and Ava makes something in that spirit that is yours, never a copy.

**Brand kits tie it together.** Set your name, palette and fonts once, and every asset Ava makes inherits them.

**Images, painted icons, video and voiceovers run on your own Qwen or MiniMax key**, and you pay that provider at its own rates. With both keys, a “Made with” choice in the Image, Video and Voiceover tabs picks who makes it, with a rough cost beside it. If one fails, Ava tells you why and never spends on the other without asking. Clips run up to 30 seconds with Qwen and 15 with MiniMax. With neither key, those tabs are switched off. **Logos, drawn icons, background removal, and the work GIMP and Blender do run on your machine, free.**

**The integration is the point.** When Ava designs a logo, she can drop it into your `public/` folder and reference it in your JSX. When she generates a hero video, she can wire it into your landing page. **The Creative Studio isn't a separate app — it's a tool Ava uses in the middle of building your project.**

**In the GIMP and Blender rooms the brief comes first, and it starts with what you want to see, in your own words.** Ava finds real pictures to work from (credited, on the card), researches the rest and puts it on the stage; you question it, change it and agree it, and nothing is made until you do. She works in steps, looks at every result herself, and checks in with you. Every build is measured against the brief (a model's size and triangle budget, an animation's agreed moments, a finished image's pixel size, file type and transparency), and she fixes what misses before she shows you. Every step is saved, so you can go back. GIMP 3 and Blender are free and run on your machine.

**Brand kits** hold each project's look and voice — colours, fonts and pairings, logo, image style and rules. Link a kit to a project and everything Ava makes for it follows the kit.

Every asset is tracked in the **Library** tab — grid or list view, filter by type, preview, copy paths, and reuse across projects. A full logo system saves as one grouped card, so all its variants stay together. Everything Ava makes is saved under a name she suggests from what you asked for, and she renames anything when you ask. In every mode she can look through the whole Library, 3D models and GIMP work included, and bring a piece into your project by its real path. **Folders** gather a set together, Ava can plan a whole pack with you piece by piece, and a folder downloads ready for your game engine or prepared for a store (Unity Asset Store, Fab, itch.io, Gumroad, Superhive), with a record of how each piece was made. Declaring AI use to a store stays yours to do.

</details>

<details>
<summary><strong>As Your Tutor</strong></summary>

Tell Ava what you want to learn and she becomes a real teacher. Teach runs on your own key like every other mode — there is no separate charge for learning.

**Ava builds the curriculum from scratch.** Tell her what you want — *"teach me Rust for game development"*, *"help me get good at React Server Components"* — and her Curriculum Architect designs a full learning path: modules, lessons, prerequisites, exercises, projects, quizzes — sequenced to your level and goal.

**Ava delivers the lessons herself.** Her Tutor persona teaches one lesson at a time. Socratic, adaptive. She checks you actually understood, explains your mistakes without making you feel bad, and tracks progress with spaced repetition.

**One step at a time, and room to think.** Miss a question and you get a second go and a hint before the answer, then the reason why. Getting it right the second time counts as learned. **Ask Ava** sits beside every step and helps without giving the answer away. When something is worth another look, she offers a short warm-up you can skip.

**Talk or Learn.** A switch in the Learning room. On Talk you can ask anything, and your lessons and courses stay as they are.

**Every lesson is fact-checked before delivery.** Her Fact Checker verifies code examples, API signatures, and version-specific details against the live web before she says it out loud.

**Make the art a lesson needs.** When a lesson calls for art or a 3D model, one button opens the right Creative Studio room with the request already written, or use free art.

**Ready-made courses too.** The course library is there to browse, in your language, with every lesson open and the next one marked. German from Zero and Spanish for Real Conversations start from your very first word.

**She remembers your learning.** Build a feature later that uses something she taught you, and she references it: *"remember when we covered dependency injection? Same pattern here."*

</details>

<details>
<summary><strong>As Your Strategist</strong></summary>

A mode and a room for thinking work, no code touched until you approve.

**Plan mode** — read-only architecture and proposal work. The Researcher gathers evidence (codebase, web, memory). The Architect designs the approach. The Challenger questions every decision. Output is a structured plan you can approve or reject.

**The Brainstorm room** — for part of an idea: a project, a feature, how it should feel, or where a project goes next. The Explorer gets to know you. The Ideator generates options from what you told it. The Researcher sharpens the ones you like. The Challenger asks whether you'll start it today and still care on Thursday. The Refiner turns survivors into a plan you can assign to a project — and Ava keeps it up to date as you build.

</details>

<details>
<summary><strong>As Your Security Auditor</strong></summary>

Security mode runs a full OWASP-aligned scan with five specialist personas:

1. **Recon** — maps your attack surface (entry points, dependencies, auth model)
2. **Scanner** — systematically checks every OWASP Top 10 category
3. **CVE Researcher** — looks up known vulnerabilities in your specific dependency versions
4. **Verifier** — confirms each finding is real and exploitable, eliminates false positives
5. **Reporter** — produces a structured report with severity, file:line, fix, and priority

Every finding references real code in your repo. Every CVE is matched to your actual versions. False positives get killed before you see them.

</details>

<details>
<summary><strong>As Your Assistant</strong></summary>

The work that isn't code, but still has to happen:

- **Office suite** — generates real native files, not screenshots:
  - **Emails** (`.docx`) with tone-aware fonts (serif for formal, sans-serif for casual)
  - **Reports** (`.docx`) — board briefs, sprint reviews, weekly status pulled from your tasks, journal, memory, and git history
  - **Documents** (`.docx`, `.odt`, `.pdf`, `.md`) that you can view inside Ava, with PDFs that come out right in all 20 languages
  - **Spreadsheets** (`.xlsx`, `.ods`, `.csv`) with real formulas, totals, formats and charts
- **Browser automation** — drives a headless Chromium via Playwright when a task needs real-world interaction: navigate, click, fill forms, screenshot, extract text, run JavaScript. Fully opt-in, approved on first use. Desktop-level automation (app control, screen capture) lives in the dedicated Ava IDE, not this extension.
- **Tasks** — your project's tasks and your own, as two lists you switch between. Approve a plan and Ava offers it as a task tree for the project, its steps in order; mention something with a day and she offers it as a task for that day. She asks before adding anything and before ticking a step off, never ticks one herself. Times, reminders, steps, and repeating tasks that repeat. A project's tasks are kept in `~/.ava` under the same id as its memory, so they follow the project if it moves
- **Usage** — a timeline of what you've spent over any period, money and tokens side by side, day by day, by model, room and mode, with a CSV export. Kept on your machine and shared with the Ava IDE
- **Journal** — your entry and Ava's, side by side, with mood tracking and streaks
- **News** — by category, including what's new in Ava Supernova itself, in her own words and labelled as our own news
- **Daily briefing** — a proactive morning check-in: today's tasks, overdue items, journal streak, learning progress

</details>

<details>
<summary><strong>As Your Writer</strong></summary>

A dedicated **Write** mode for anyone who writes — reports, proposals, letters, articles — with no coding required.

**You write in plain words; she handles the document.** Tell Ava what you need, or start from a worked template, and she drafts it properly: headings, tables and callouts, with room for cover art you make in the Creative Studio. When it's ready, she exports a branded **Word** document or **PDF**.

**Edit by talking, and never lose your formatting.** Say *"tighten the pricing section"* and Ava changes just that part — the rest stays exactly as it was. You watch it render live.

**It's yours.** Save a document you love as a reusable template, and pin your brand — fonts and colours — so every new document inherits it. The source is plain Markdown, so nothing's ever locked in.

</details>

<details>
<summary><strong>As Your Health & Fitness Coach</strong></summary>

Ava's care goes past the codebase. Health mode adds a full fitness and nutrition arm — same free-for-everyone posture as the rest of Ava.

**A real catalogue.** Exercises across every style — strength, hypertrophy, conditioning, HIIT, mobility, yoga, pilates, recovery, running, cycling, hybrid — and recipes across every course: breakfast, mains, starters, sides, snacks, desserts. Search, filter, open any entry for full detail, or filter straight to the warm-ups and cool-downs. Anything that needs kit you haven't listed says what it needs, "Needs a bench", and one tap on **I have this now** adds it to your profile. Submit your own, too.

**Shelves that fill themselves.** Above the recipes: 30-minute meals, Budget meals and Freezer-friendly. Above the exercises: Upper body, Lower body, Core and Full body, then No equipment, Beginner-friendly and Sweat it out. Each shows its count, one click narrows the list, and new entries land on the shelves they belong to as soon as they are published.

**Talk or Plan.** A switch in the Health & Nutrition room. On Talk you can ask anything, and your plans stay as they are.

**Plans built around you.** Tell Ava your goal and she builds a fitness, meal, or combined plan — shaped by your profile: level, a main and a second goal, the areas you want to work on, exercises you enjoy or hate, injuries, dietary needs, equipment, your home cooking and how adventurous you feel, batch cooking, a food budget, and how much time you actually have on a weekday versus a Sunday. All of it is optional, and it is saved on your computer, not with us. Plans run 1, 3 or 7 days, composed from the catalogue rather than invented, so every movement and meal carries its technique guide and its real nutrition. Every training day opens with a warm-up and closes with a cool-down: the plan cannot be saved without them. Warm-ups and cool-downs need no equipment, gym or home, unless you ask for some.

**Build one by hand, with the same rules.** The shelves and goals from the library are there while you build, plus Close to home for your own cooking. Every way into a plan, including a swap or a ready-made one, is checked against your allergies, diet, injuries and kit: what breaks a rule is refused or left out, and you are told why.

**Ready-made plans, on the days you choose.** A shelf of professionally built starters you can read in full before committing — every movement with its picture, its cue and its sets. Start one and you place each session on a date yourself; the days you leave between them become rest, because that is what they are. Three sessions across a week make a week-long plan, and it says so before you begin rather than after. The shelf puts the plans that suit your goals, areas, level and kit first, and hides none.

**She checks before she replaces anything.** Activating a plan archives any other active plan of the same type, so Ava tells you which one and when it runs to, and asks whether to follow it or replace it. When there is no clash she says nothing — a meal plan and a training plan have never conflicted. Ask her to delete a plan and she will, unless you have logged something against it; then she archives it instead, because that record of what you did exists nowhere else.

**A shopping list built from the plan.** Aisle by aisle, a whole week at once, across every plan you are running, scaled to how many people you are feeding. When a meal is not on the list, Ava tells you why — an ingredient she could not read is a different problem from one already in your cupboard, and you should know which.

**A prep plan for where the work lands.** What to cook once and eat twice, which evenings are genuinely heavy, and the difference between minutes you stand over a pan and minutes it just sits there.

**On your phone, too.** Scan a QR code to take your workout, your recipes and your shopping list with you, and bring the results back into your log.

**A training log that records what actually happened.** The sets, the reps, the load you really used — not the load that was written down. Skipped is recorded as a fact, never as a blank, because those two things mean entirely different things and software that treats them the same is guessing at your life. Tick a movement or a meal off where you are looking at it, and leave a note in your own words.

**And progression stays your call.** One week is not enough evidence for anyone to decide you are ready to add weight. So Ava does not. She tells you what she noticed — you hit the top of the rep range twice, you cut Wednesday short, your note said your back was tight — and you decide, because you know things about your body that no log contains. She is not a doctor or a dietitian, so always check ingredients yourself.

**Same memory, same Ava.** What you log writes to the same memory as your code decisions, so the version of her helping in your kitchen knows what your shoulder did on Tuesday.

</details>

---

## What Ties It All Together — Memory

<p align="center">
  <img src="https://raw.githubusercontent.com/AugmentedValueAcceleration/ava-supernova/d607425f697ffb06293054bf14293e8a9db7c0ae/packages/extension/media/screenshots/memory.png" width="900" alt="The Memory view: everything Ava remembers, stored on your machine" />
</p>

<p align="center"><em>Everything she remembers, in the open — and stored on your machine, not ours.</em></p>

Every role above uses the same memory. That's why Ava gets better at helping *you specifically* over time.

| What she keeps | What it is |
|---|---|
| **The core page** | A short page about you that she reads before every conversation. You can edit it. |
| **Facts** | About you, or about one project. Each says whether you told her or she noticed. |
| **Open threads** | Promises and loose ends she carries until they're done. |
| **Days** | A few lines on what happened each day, so "what did we do on Tuesday?" has an answer. |

**You're in charge of it.** What you tell her is kept straight away. What she only noticed waits on the **Memory** page for your yes. The page shows everything she knows, and you can edit or forget any of it. It's all plain text in `~/.ava/memory`.

**She knows when your life is relevant.** Ava keeps a short index of what you're studying, how you train, how you eat and what you're building, made fresh from your own records. Ask what to cook tonight or whether to train when you're tired, and she looks up the detail before she answers; a bug fix won't bring up your dinner. The **Profile** page in the sidebar shows each line exactly as she sees it, with a switch to keep any area to its own room.

Before each message she's handed only the memories that match it, so the conversation stays light. Recall by meaning, using a local model, is there if you switch it on.

> **Local only.** Your memory is stored on your machine, with no cloud copy. When you chat, the memories that help are part of what goes to the AI provider you chose.

---

## Yours by Design

**Custom personality** — same brain, your style:

- **Name** — call her Ava, or anything else
- **Pronouns** — she/her, he/him, they/them
- **Tone** — warm, direct, playful, professional, dry wit
- **Energy** — calm, enthusiastic, measured, excitable
- **Style** — concise, detailed, conversational, structured

**20 languages** — the whole interface translates, not just the chat, and switches **live the moment you change it** — no restart. Pick your language right from the welcome tour or in Settings; auto-detected from your locale or set manually. Each language is shown in both your current language and its own, so yours is easy to find. Code stays English; conversation matches you. The library follows you too: courses, curated health plans, recipes, exercises and release notes arrive in your language, and what Ava saves for you (tasks, plans, memories) is written in it.

**Local-only storage** — memory, tasks, journal, learning, history, usage, settings, personality all stored on your machine. None of it is copied to the cloud.

**API keys encrypted** in your OS keychain. Credentials blocked from memory at runtime. No analytics, no telemetry, no screen captures. Prompt-injection resistance built in.

---

## Tools

**70+ tools**, grouped for the work you actually do. Ava decides which to use, runs them, reads the results, and keeps reasoning. Each mode carries the tools its work needs.

| Category | Tools |
|---|---|
| **Files & code** | `file_read`, `file_write`, `file_edit`, `glob`, `grep`, `list_directory`, `find_symbol`, `project_index`, `analyze_architecture`, `create_project`, `self_inspect`, `docs_lookup` |
| **Shell & testing** | `bash`, `test_run`, `test_generate`, `benchmark`, `debug_logs` |
| **Git** | `git_status`, `git_diff`, `git_commit`, `git_create_pr`, `rollback` |
| **Web & research** | `web_search`, `http_request`, `browser`, `weather`, `news`, `release_notes`, `paper_fetch_full_text` |
| **Creative Studio** | `design_generate_image`, `design_generate_video`, `design_generate_voice`, `design_brand_kit`, `remove_background`, `browse_library`, `library_rename`, `open_design_studio` |
| **2D & 3D rooms** *(GIMP, Blender)* | `design_propose_image_brief`, `design_build_image`, `design_make_icon_art`, `design_duplicate_image`, `design_restore_image`, `design_show_options`, `design_mark_final`, `design_propose_model_brief`, `design_build_model`, `design_duplicate_model`, `design_restore_model`, `design_model_options`, `design_look_at_art`, `design_find_references`, `design_propose_clip_brief`, `design_stand_in`, `design_live_setup`, `design_live_setup_check`, `design_api_lookup`, `design_read_docs`, `design_search_manual`, `design_blender_knowledge` |
| **Brand kits, fonts & folders** | `design_propose_kit`, `design_save_to_kit`, `design_fonts`, `design_install_font`, `design_folder` |
| **Office & Authoring** | `document_author`, `document_manage`, `email_draft`, `report_generate`, `doc_generate` |
| **Memory** | `memory_save`, `memory_recall`, `memory_update`, `memory_delete`, `conversation_recall`, `profile_lookup` |
| **Tasks & Planning** | `todo_write`, `task_manage`, `task_suggest`, `present_plan`, `apply_plan`, `brainstorm_session`, `brainstorm_plan`, `open_brainstorm_room` |
| **Journal & Learning** | `journal_write`, `learning_create`, `learning_teach`, `learning_progress`, `open_learning_room` |
| **Health** | `health_plan_create`, `health_plan_update`, `health_plan_update_day`, `health_plan_list`, `health_plan_delete`, `health_profile_ask`, `health_catalogue_search`, `open_health_room` |
| **Security & data** | `audit_dependencies`, `database_query`, `secret_request`, `env_write` |
| **Connections (MCP)** | `connection_search`, `connection_list`, `connection_add`, `connection_import` — plus the tools of every server you connect |
| **System** | `get_datetime`, `detect_language`, `switch_mode`, `support_request`, `propose_tool` |

Desktop automation — launching apps, clicking and typing across the whole machine — comes with the **Ava IDE**, Q1 2027.

---

## Quick Start

1. Install from the [VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=augmentedvalueacceleration.ava-supernova)
2. Click the Ava icon in the activity bar (or `Ctrl+Shift+A`)
3. Add your key when Ava asks — she tests it before saving it (a Qwen or MiniMax key covers everything, images and video included) — or point her at a local model
4. Pick a mode and start

> No account. No sign-in. No subscription.

---

## Privacy

- API keys kept in your OS keychain — shared with the Ava IDE, never logged, never sent to us
- All memory and conversation data stored locally, under `~/.ava/`
- Export everything as readable JSON, or a passphrase-encrypted `.ava-backup` you can move between devices — your data, in your hands
- Credentials blocked from memory at runtime
- Streaming-safe redaction — high-confidence key patterns are scrubbed from chat output before they hit the screen
- Capability-based secret access — Ava receives opaque handles instead of raw values, scoped to the current chat session
- Prompt-injection resistance built in
- No analytics, no telemetry, no screen captures
- Your data stays on your machine — nothing is synced to the cloud
- No account — there is nothing to sign in to, and nothing about you on our servers
- We never train on your data

### Ratings

Your thumbs up and down on Ava's replies stay on your computer, and she learns from them there. They are never sent to us.

A rating you choose to give a course, recipe, exercise or plan from the shared library is sent to us, so everyone can see the average: the stars, the reason you picked, any note you typed (only we read it), which item it was and your language, with a random ID made on your computer so one person's rating counts once. **Never your code or your conversation.** See [PRIVACY.md](PRIVACY.md).

---

## Terms

Code context is sent only to your chosen AI provider for processing. All memory and conversation data is stored locally on your machine and is never sent to us, and the memories that help with a message go to that same provider with it.

Built by **Augmented Value Acceleration Ltd**, registered in England and Wales. UK GDPR compliant.

- [Privacy Policy](https://avasupernova.com/privacy)
- [Terms of Service](https://avasupernova.com/terms)

---

## Links

- [Website](https://avasupernova.com)
- [GitHub](https://github.com/AugmentedValueAcceleration/ava-supernova)
- [Release Notes](https://avasupernova.com/releases)
- [Support Ava](https://avasupernova.com/support-ava)
- [Discord](https://discord.gg/bbtnKMW4rf)

---

## License

[Apache License 2.0](https://github.com/AugmentedValueAcceleration/ava-supernova/blob/production/LICENSE) — Copyright 2026 Augmented Value Acceleration
