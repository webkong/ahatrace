# Security policy

## Reporting a vulnerability

Use the repository's **Security → Advisories → Report a vulnerability** form when private vulnerability reporting is enabled. If that option is unavailable, open an issue asking the maintainers for a private reporting channel, without exploit details, sensitive files, or credentials. Do not post an unpatched exploit or private source material in a public issue.

Include the affected version or commit, a minimal synthetic input, reproduction steps, expected impact, and your suggested fix if available. Only the current `main` branch is maintained at this stage; there is no separate long-term support branch or guaranteed response schedule.

## Data and execution boundaries

- The scanner reads local text and limited static syntax. It does not install dependencies, import target modules, or execute target code.
- The skill uses your current agent. Any material it reads enters that host's context and follows the host's model and data policies.
- Raw project JSON may contain source text. Guide packages, Markdown and HTML sharing exports omit source bodies by default, while summaries, paths, hashes, explanations, and questions remain visible. Review them before sharing.
- `explain --ai` explicitly sends selected context to your configured model service. Source excerpts are opt-in; metadata may still be sensitive. Keep API keys in local environment variables.
- Diagrams use validated geometry and escaped SVG text; input cannot supply scripts, foreign markup, fonts, or remote assets. Optional PNG capture runs offline with JavaScript disabled using an existing local Chromium.
- Imported data is validated and embedded JSON is escaped. Teaching experiments use built-in models and do not execute scripts from input material.
- The HTML reader has no telemetry or required backend. User-selected external source links may still open network resources.

AhaTrace is intended for project understanding and teaching. Static analysis and toy simulations do not establish production safety or correctness. See [architecture](docs/ARCHITECTURE.md) and [testing](docs/VERIFICATION.md) for the current limits.

## 中文说明

优先通过仓库启用的私密漏洞报告入口联系维护者；入口不可用时，只在 Issue 中请求私密联系方式，不附漏洞利用细节。不要上传真实密钥、私有代码或个人学习便签。扫描 JSON 含来源正文，导出时去正文也不等于所有文字与路径都已脱敏；Skill 所读材料进入当前 Agent 上下文。
