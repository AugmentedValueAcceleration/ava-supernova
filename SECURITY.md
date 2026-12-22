# Security Policy

## Reporting a Vulnerability

If you discover a security vulnerability in Ava Supernova, please report it responsibly.

**Do NOT open a public issue for security vulnerabilities.**

Instead, email **[support@avasupernova.com](mailto:support@avasupernova.com)** or use [GitHub's private vulnerability reporting](https://github.com/AugmentedValueAcceleration/ava-supernova/security/advisories/new).

### What to Include

- Description of the vulnerability
- Steps to reproduce
- Potential impact
- Affected component (CLI, extension, IDE, website, core)
- Suggested fix (if you have one)

### Response Timeline

- **Acknowledgment**: Within 48 hours
- **Assessment**: Within 1 week
- **Fix (Critical/High)**: Within 72 hours of assessment
- **Fix (Medium/Low)**: Within 2 weeks of assessment
- **Disclosure**: Coordinated with reporter — minimum 90 days before public disclosure

## Supported Versions

Security fixes go into the latest release of the extension and the IDE. Please update before reporting, in case it's already fixed.

## Security Model

### Scope & Boundaries

Ava is a **coding agent that executes tools on your local machine**. The security model is built around three principles:

1. **User approval gates dangerous operations** — the permission system controls what runs without confirmation
2. **Path boundaries prevent escape** — file and search tools are restricted to the workspace and home directory
3. **Your keys go only to your provider** — API keys are kept in your operating system's keychain, never logged, and sent only to the provider they belong to

### Permission System

Ava executes tools (file read/write, shell commands, git operations) on behalf of the AI model. The **permission system** controls this:

| Mode | Reading and searching | Editing files | Shell commands | Git |
|------|-----------------|-----------------|----------------|----------------|
| **Strict** (default) | Doesn't ask | Asks | Asks | Asks |
| **Balanced** | Doesn't ask | Doesn't ask | Asks | Asks the first time |
| **Autonomous** | Doesn't ask | Doesn't ask | Doesn't ask | Doesn't ask |

- Each of the 12 categories (files, shell, git, web, Blender and more) can be set on its own
- Plans and questions always need your answer
- Shell commands can run any code: read them before you approve
- Tools from MCP servers you connect ask the first time each is used, until you choose Always

### Path Traversal Prevention

All file and search tools (`file_read`, `file_write`, `file_edit`, `glob`, `grep`, `list_directory`) use a shared security module (`tools/security.ts`) that:

- Resolves paths to absolute form before any operation
- Validates the resolved path is within the current working directory **or** the user's home directory
- Rejects any path that escapes these boundaries (e.g., `../../etc/passwd`)
- Handles symlink resolution to prevent link-based escapes

### Credential Detection

A shared credential detection system scans for secrets before they can be leaked through outbound tools:

- **Patterns detected**: Stripe keys, GitHub/GitLab/Slack tokens, JWTs, AWS access keys, Google API keys, PEM private keys
- **Applied to**: `memory_save` (blocks saving secrets to memory), `support_request` (blocks sending secrets in support tickets)
- **Centralised**: All patterns defined once in `tools/security.ts` — no duplication across tools

### ReDoS Protection

The `grep` tool limits regex pattern length to 500 characters to prevent Regular Expression Denial of Service attacks that could freeze the agent.

### API Keys

- Kept in your operating system's keychain, shared by the extension, the IDE and the CLI
- If the CLI finds no keychain, it falls back to `~/.ava/config.json`, readable only by you
- Never logged, and sent only to the provider they belong to, over HTTPS

### Web Requests

The `http_request` and `browser` tools refuse private and internal network addresses.

### What Ava Sends, and Where

- Your messages and the code she needs go straight from your computer to the AI provider you chose
- There are no accounts and there is no cloud sync
- No telemetry or analytics
- A few features do contact our website: library content, news and release notes, a rating you choose to give, a support ticket you choose to send, and a health plan you ask Ava to fill in. [PRIVACY.md](packages/extension/PRIVACY.md) and the [privacy policy](https://avasupernova.com/privacy) have the detail

## Security Audits

### March 2026 — Tool Security Hardening

Hardened every agent tool Ava had at the time:

- Centralised path traversal prevention across all file/search tools
- Shared credential detection module blocking secrets in outbound tools
- ReDoS guard on regex-based tools
- Full audit of tool confirmation/approval gates

### February 2026 — Initial Comprehensive Audit

23 vulnerabilities identified and fixed across critical, high, medium, and low severity levels. All were fixed.

## Incident Response

If a security vulnerability is confirmed:

1. **Triage** — Assess severity, affected versions, and attack surface
2. **Patch** — Develop fix on a private branch, no public commits until ready
3. **Release** — Ship a patched version to the VS Code Marketplace and GitHub
4. **Notify** — Email reporter, post GitHub Security Advisory, update this document
5. **Post-mortem** — Document root cause and prevention measures

For critical vulnerabilities affecting the website, the fix will be deployed to production immediately. For CLI/extension vulnerabilities, a patch release will be published within 72 hours.
