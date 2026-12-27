// Canonical tool fact table — single source of truth for the user-facing
// built-in tools documented here. (The full registry also includes IDE-only
// desktop-automation, browser-automation, and internal infrastructure tools
// that aren't part of this user-facing catalogue.)
// Rendered by the website, extension DocsPanel, and IDE DocumentationPage.
// Update here when tools are added/renamed/recategorised, not in any surface renderer.

export type ToolCategory =
  | 'file_ops' | 'shell' | 'git' | 'web'
  | 'media' | 'blender' | 'design'
  | 'database' | 'system' | 'documents' | 'memory' | 'learning';

export type ToolRisk = 'safe' | 'write' | 'dangerous';

export interface ToolFact {
  name: string;
  category: ToolCategory;
  description: string;
  risk: ToolRisk;
}

export const TOOLS: ToolFact[] = [
  { name: 'analyze_architecture', category: 'file_ops', description: 'Analyse project architecture — dependency graph, circular imports, coupling hotspots, file metrics.', risk: 'safe' },
  { name: 'apply_plan', category: 'documents', description: 'Apply a batch of file edits atomically with a git checkpoint for safe rollback.', risk: 'write' },
  { name: 'ask_user', category: 'system', description: 'Ask the user a question and wait for their response.', risk: 'safe' },
  { name: 'audit_dependencies', category: 'system', description: 'Run a security audit on project dependencies and report vulnerabilities.', risk: 'safe' },
  { name: 'bash', category: 'shell', description: 'Execute shell commands with output capture, error handling, and safety sandboxing.', risk: 'dangerous' },
  { name: 'benchmark', category: 'shell', description: 'Run a command and measure execution time, optionally comparing against a stored baseline.', risk: 'dangerous' },
  { name: 'browse_library', category: 'file_ops', description: 'Find what you have already made — in your Library (images, logos, icons, video, audio, 3D models, GIMP designs) and in the open project — by name, folder and real file path.', risk: 'safe' },
  { name: 'library_rename', category: 'file_ops', description: 'Rename a piece in your Library. Only its name changes; its files keep theirs.', risk: 'safe' },
  { name: 'browser', category: 'web', description: 'Automate browser interactions — navigate, click, fill, screenshot, extract text, run JS.', risk: 'dangerous' },
  { name: 'conversation_recall', category: 'memory', description: 'Search earlier in the current conversation, including turns compressed out of working context, to recall what was said or decided.', risk: 'safe' },
  { name: 'curator', category: 'system', description: 'Consult the Curator specialist for a design or taste decision.', risk: 'safe' },
  { name: 'database_query', category: 'database', description: 'Execute read-only database queries and visualise results in tables.', risk: 'dangerous' },
  { name: 'debug_logs', category: 'shell', description: 'Read and filter log files or command output for debugging.', risk: 'dangerous' },
  { name: 'design_brand_kit', category: 'design', description: 'Read or update your brand kits (colours, style, logo and voice) so what Ava makes stays on-brand.', risk: 'write' },
  { name: 'design_generate_image', category: 'media', description: 'Generate a free-form full-frame image on the Creative Studio canvas from a prompt.', risk: 'write' },
  { name: 'design_generate_video', category: 'media', description: 'Generate a short video on the Creative Studio canvas from a prompt, with Qwen (up to 30 seconds) or MiniMax (up to 15).', risk: 'write' },
  { name: 'design_generate_voice', category: 'media', description: 'Generate a spoken voiceover on the Creative Studio canvas with Qwen or MiniMax, from a script and a chosen voice.', risk: 'write' },
  { name: 'design_propose_model_brief', category: 'blender', description: 'Propose the brief for a 3D model — a prop or a character — built around what the person wants to see, in their own words, with researched style, dimensions, references, target and budget, to agree before anything is built.', risk: 'safe' },
  { name: 'design_build_model', category: 'blender', description: 'Build or change a 3D model in Blender on your own computer — no window, free — and see a preview of the result.', risk: 'write' },
  { name: 'design_duplicate_model', category: 'blender', description: 'Copy a 3D model to a new name to try an idea without touching the original.', risk: 'write' },
  { name: 'design_model_options', category: 'blender', description: 'Build two to four versions of a 3D model side by side, for you to turn around and choose between.', risk: 'write' },
  { name: 'design_open_in_blender', category: 'blender', description: 'Open a model Ava made in your own Blender, in its window, to look at it or change it by hand.', risk: 'write' },
  { name: 'design_get_skeleton', category: 'blender', description: 'Bring a game skeleton for characters from your own Unreal (its mannequin, exported once and kept) or a file from your own game.', risk: 'write' },
  { name: 'design_propose_clip_brief', category: 'blender', description: 'Propose the brief for one animation of a character — built around what you want to see in the move — to agree on its own, without re-agreeing the character.', risk: 'safe' },
  { name: 'design_stand_in', category: 'blender', description: 'Put Unreal\'s Quinn or Manny in as a stand-in for a character whose body is not built yet, so its animations can be made now and brought across later.', risk: 'write' },
  { name: 'design_find_references', category: 'design', description: 'Find real reference pictures for a 3D model or a GIMP image — free, with each picture\'s source, author and licence — shown on the card as Pictures Ava found.', risk: 'safe' },
  { name: 'design_look_at_art', category: 'design', description: 'Look at the pictures and models you added to a 3D model with Add your art.', risk: 'safe' },
  { name: 'design_propose_image_brief', category: 'design', description: 'Propose the brief for an image or set — built around what you want to see, in your own words, with researched style, exact sizes, palette and references — to agree before anything is made.', risk: 'safe' },
  { name: 'design_build_image', category: 'design', description: 'Make or change an image, a set of buttons and panels, or a whole screen in GIMP on your own computer — no window, free — keeping layered files you can open yourself.', risk: 'write' },
  { name: 'design_duplicate_image', category: 'design', description: 'Copy a piece of GIMP work to a new name to try an idea without touching the original.', risk: 'write' },
  { name: 'design_show_options', category: 'design', description: 'Put two to four versions on the stage for you to choose between by eye.', risk: 'write' },
  { name: 'design_make_icon_art', category: 'media', description: 'Paint the art for an icon, or a matching set, with Qwen or MiniMax on your own key, cut out and ready to finish in GIMP. Needs an agreed brief.', risk: 'write' },
  { name: 'design_mark_final', category: 'design', description: 'Mark which files in a piece of work are finished, after asking you.', risk: 'write' },
  { name: 'design_propose_kit', category: 'design', description: 'Propose a brand kit for you to question, edit and agree.', risk: 'write' },
  { name: 'design_save_to_kit', category: 'design', description: 'Save a finished file, or a whole logo set or set of buttons and controls, into a brand kit, after asking you.', risk: 'write' },
  { name: 'design_restore_image', category: 'design', description: 'Put a piece of GIMP work back as it was at an earlier step.', risk: 'write' },
  { name: 'design_restore_model', category: 'blender', description: 'Put a 3D model back as it was at an earlier step, textures and all.', risk: 'write' },
  { name: 'design_folder', category: 'design', description: 'See a Library folder and its finished pieces, file work into it when asked, and keep its style note once they agree it.', risk: 'write' },
  { name: 'design_fonts', category: 'design', description: 'Check which fonts can be used: the 20 that come with Ava, and the ones installed on your computer.', risk: 'safe' },
  { name: 'design_install_font', category: 'design', description: 'Install an openly licensed Google Font for your user, after you approve it.', risk: 'write' },
  { name: 'design_api_lookup', category: 'design', description: 'Ask the installed Blender or GIMP exactly how a call, node or filter works.', risk: 'safe' },
  { name: 'design_read_docs', category: 'design', description: 'Read a page of the official Blender, GIMP or GEGL documentation.', risk: 'safe' },
  { name: 'design_search_manual', category: 'blender', description: "Search Blender's own manual, which ships with Ava: offline, for the Blender version her tools are tested on.", risk: 'safe' },
  { name: 'design_blender_knowledge', category: 'blender', description: 'Read a Blender knowledge pack: how rigs, animation, modelling, materials, UVs, Geometry Nodes, shape keys and physics really work, their traps, and how to check the work.', risk: 'safe' },
  { name: 'detect_language', category: 'system', description: 'Detect the human language of a text snippet from 20+ supported languages.', risk: 'safe' },
  { name: 'doc_generate', category: 'documents', description: 'Generate project documentation (README, API docs, architecture overview) from source code.', risk: 'write' },
  { name: 'docs_lookup', category: 'file_ops', description: 'Search Ava documentation to help users with features, setup, and troubleshooting.', risk: 'safe' },
  { name: 'document_author', category: 'documents', description: 'Write and edit documents: Markdown source built as branded Word, PDF or OpenDocument, edited section by section, from templates and your house style. PDFs in all twenty languages.', risk: 'write' },
  { name: 'document_manage', category: 'documents', description: 'Spreadsheets (.xlsx and .ods) and CSV: real numbers, formulas, totals, formats and charts; add rows, change cells, convert between formats. Also reads any document.', risk: 'write' },
  { name: 'email_draft', category: 'documents', description: 'Draft an email with tone control, and save it as a Word, PDF, OpenDocument or Markdown file when you want one.', risk: 'safe' },
  { name: 'env_write', category: 'file_ops', description: 'Write a granted secret to the project env file. Hard-fails if the env file is not in .gitignore.', risk: 'write' },
  { name: 'file_edit', category: 'file_ops', description: 'Replace an exact string in a file with new content.', risk: 'write' },
  { name: 'file_read', category: 'file_ops', description: 'Read the contents of a file with line numbers.', risk: 'safe' },
  { name: 'file_write', category: 'file_ops', description: 'Create or overwrite a file with the given content.', risk: 'write' },
  { name: 'find_symbol', category: 'file_ops', description: 'Find where functions, classes, types, and other symbols are defined or referenced.', risk: 'safe' },
  { name: 'get_datetime', category: 'system', description: 'Get the current date, time, and timezone from the host system.', risk: 'safe' },
  { name: 'git_commit', category: 'git', description: 'Stage and commit changes with an auto-generated or custom commit message.', risk: 'write' },
  { name: 'git_create_pr', category: 'git', description: 'Create a GitHub pull request from the current branch with an auto-generated title and description.', risk: 'write' },
  { name: 'git_diff', category: 'git', description: 'Show formatted git diffs with structured modes (staged, unstaged, all, branch).', risk: 'safe' },
  { name: 'git_status', category: 'git', description: 'Run read-only git commands (status, diff, log, branch, show).', risk: 'safe' },
  { name: 'glob', category: 'file_ops', description: 'Find files matching a glob pattern.', risk: 'safe' },
  { name: 'grep', category: 'file_ops', description: 'Search file contents using regex patterns.', risk: 'safe' },
  { name: 'health_catalogue_search', category: 'documents', description: 'Search the exercise and recipe catalogue for the slugs used to build health plan days.', risk: 'safe' },
  { name: 'health_plan_create', category: 'documents', description: 'Create a health plan — meal, fitness, or combined — of 1, 3 or 7 days, saved to the local plan library.', risk: 'write' },
  { name: 'health_plan_delete', category: 'documents', description: 'Permanently delete a health plan the user has asked to be rid of. Refuses once any meal or session has been logged against it — those are archived, never destroyed.', risk: 'dangerous' },
  { name: 'health_plan_list', category: 'documents', description: 'List existing health plans with their dates, so a new plan never displaces one already running without saying so.', risk: 'safe' },
  { name: 'health_plan_update', category: 'documents', description: 'Change an existing plan\'s title, goal, status or start date — including activating or archiving it.', risk: 'write' },
  { name: 'health_plan_update_day', category: 'documents', description: 'Change a single day of an existing health plan.', risk: 'write' },
  { name: 'health_profile_ask', category: 'documents', description: 'Ask the user to fill one health-profile field via a structured control (goal cards, equipment chips, a number box) and save it.', risk: 'safe' },
  { name: 'http_request', category: 'web', description: 'Make HTTP requests (GET, POST, etc.) with automatic retries and response parsing.', risk: 'dangerous' },
  { name: 'journal_write', category: 'documents', description: 'Write to the dual journal — Ava session observations and the user reflection log.', risk: 'safe' },
  { name: 'learning_create', category: 'learning', description: 'Create a structured learning curriculum with modules and lessons for the user.', risk: 'write' },
  { name: 'learning_progress', category: 'learning', description: 'View learning progress, list curriculums, find next lesson, check review schedule, or search learning content.', risk: 'safe' },
  { name: 'learning_teach', category: 'learning', description: 'Deliver a lesson, write teaching content, give feedback, run a quiz, or trigger a review.', risk: 'write' },
  { name: 'list_directory', category: 'file_ops', description: 'List the contents of a directory with file types and sizes.', risk: 'safe' },
  { name: 'memory_delete', category: 'memory', description: 'Forget a memory for good when they ask her to.', risk: 'safe' },
  { name: 'memory_recall', category: 'memory', description: 'Search her memory of you and your projects: facts, preferences, decisions, and what happened on a given day.', risk: 'safe' },
  { name: 'memory_save', category: 'memory', description: 'Remember something about you or your project, or note something still to come back to. What she only noticed waits for your yes.', risk: 'safe' },
  { name: 'memory_update', category: 'memory', description: 'Change a memory when it stops being true (the old one moves to history) or correct one that was wrong.', risk: 'safe' },
  { name: 'news', category: 'web', description: 'Read the latest news by category or keyword, including what is new in Ava Supernova.', risk: 'safe' },
  { name: 'open_design_studio', category: 'design', description: 'Open the Creative Studio in the right room (GIMP, Blender, image, video or voice) with the request ready, from the main chat or a lesson — shows a one-tap button rather than generating in chat.', risk: 'safe' },
  { name: 'open_health_room', category: 'documents', description: 'Open the focused Health room for the user to build a fitness, meal, or combined plan — shows a button rather than building in chat.', risk: 'safe' },
  { name: 'open_learning_room', category: 'learning', description: 'Open the focused Learning room for the user to build a study plan and start a guided course — shows a button rather than teaching in chat.', risk: 'safe' },
  { name: 'paper_fetch_full_text', category: 'web', description: 'Fetch a scientific paper (title, authors, abstract, and section-extracted body when available) from arXiv, OpenAlex, or Crossref. Powers the Library.', risk: 'safe' },
  { name: 'present_plan', category: 'documents', description: 'Present a structured plan for the user to review and approve before execution.', risk: 'write' },
  { name: 'profile_lookup', category: 'memory', description: 'Look at what you are learning, how you train and eat, or what you are building, when the conversation makes it relevant. Your files only, read-only.', risk: 'safe' },
  { name: 'project_index', category: 'file_ops', description: 'Scan, refresh, or display the project structure index.', risk: 'safe' },
  { name: 'propose_tool', category: 'system', description: 'Propose a new tool to the development team when a capability gap is hit.', risk: 'write' },
  { name: 'release_notes', category: 'web', description: 'Fetch published release notes for Ava Supernova.', risk: 'safe' },
  { name: 'remove_background', category: 'media', description: 'Remove the background from an image, making it transparent.', risk: 'write' },
  { name: 'report_generate', category: 'documents', description: 'A structured report from your tasks, journal, memory and project, as Word, PDF, OpenDocument or Markdown.', risk: 'write' },
  { name: 'rollback', category: 'git', description: 'Restore, discard, or check the status of a git checkpoint.', risk: 'dangerous' },
  { name: 'secret_request', category: 'system', description: 'Request access to a secret from the user vault. Returns an opaque handle the host substitutes at execution time.', risk: 'safe' },
  { name: 'self_inspect', category: 'file_ops', description: 'Read Ava own source code when the actual implementation needs to be quoted or examined.', risk: 'safe' },
  { name: 'support_request', category: 'system', description: 'Point you to the Discord for public questions, or draft a private email to support@avasupernova.com for you to send.', risk: 'safe' },
  { name: 'switch_mode', category: 'documents', description: 'Offer to transition to a different mode when the current mode work is complete.', risk: 'safe' },
  { name: 'task_manage', category: 'documents', description: 'Manage your task lists — list, create, update, delete, and mark a task or one of its steps complete. Marking anything complete always asks you first.', risk: 'safe' },
  { name: 'task_suggest', category: 'documents', description: 'Offer a task as a card you can add, edit, or dismiss — a dated thing you mentioned, or an approved plan as a task tree for the project. Never writes to your lists without a tap.', risk: 'safe' },
  { name: 'test_generate', category: 'shell', description: 'Generate test scaffolding for a source file using the detected test framework.', risk: 'write' },
  { name: 'test_run', category: 'shell', description: 'Detect the project test framework and run tests (full suite or specific file).', risk: 'dangerous' },
  { name: 'todo_write', category: 'documents', description: 'Create or update a visual task list for tracking progress in the current session.', risk: 'safe' },
  { name: 'weather', category: 'web', description: 'Get current weather and 3-day forecast. Auto-detects location if none specified.', risk: 'safe' },
  { name: 'web_search', category: 'web', description: 'Search the web for current information.', risk: 'safe' },
];

export const CATEGORY_LABELS: Record<ToolCategory, string> = {
  file_ops: 'File operations',
  shell: 'Shell',
  git: 'Git',
  web: 'Web',
  media: 'Media',
  blender: 'Blender',
  design: 'Design',
  database: 'Database',
  system: 'System',
  documents: 'Documents',
  memory: 'Memory',
  learning: 'Learning',
};

export const TOTAL_TOOL_COUNT = TOOLS.length;
