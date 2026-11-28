# AhaTrace · 知因

**Understand the code. Trace the why.**

[简体中文](README.zh-CN.md) · [Usage guide / 使用指南](docs/USAGE.md) · [Architecture](docs/ARCHITECTURE.md)

AhaTrace is an agent skill for understanding local projects and technical concepts. Ask your coding agent a question; it traces source-backed relationships, explains the mechanism, and runs repeatable experiments. A complete project analysis delivers an illustrated guide: architecture, core flow, and mechanism diagrams, with source-backed explanations and verification. Interactive HTML is available on demand.

![Rendered architecture from the illustrated guide](docs/screenshots/diagram-guide.png)

Source-backed semantic tours, mechanisms and practical tasks are also retained in optional HTML. Material-aware labels distinguish code, documents and knowledge topics. Use `review-template` and `review` to record an actual per-diagram review in a new fingerprint-bound bundle; Agent self-review stays distinct from human review. `doctor` reports core, HTML, browser and optional engine readiness separately. See [usage](docs/USAGE.md).

## Quick start

Requires **Node.js 22.12+** and npm. Download or clone this repository into a directory you will keep, then run there:

```bash
npm ci
npm run skill:install
```

For a prepared lightweight release archive, a source checkout is unnecessary. Place the archive and its `SHA256SUMS`, `release-manifest.json`, and `RELEASE_NOTES.md` in the current directory, then verify them on macOS or Linux:

```bash
shasum -a 256 -c SHA256SUMS
```

Continue only if every file reports `OK`:

```bash
npm install --prefix ~/.local/share/ahatrace --omit=optional --ignore-scripts --no-audit --no-fund "$PWD/ahatrace-1.0.0.tgz"
node ~/.local/share/ahatrace/node_modules/ahatrace/bin/ahatrace.mjs install-skill
node ~/.local/share/ahatrace/node_modules/ahatrace/bin/ahatrace.mjs doctor
```

The archive contains the compiled CLI, complete Skill and offline HTML template. Core commands need no source checkout or development dependencies. `@playwright/test` and Chromium are explicit optional add-ons for actual font inspection and PNG output. See the [cross-platform installation instructions](docs/RELEASING.md#install-a-prepared-archive) for Windows, a Linux checksum alternative and the browser add-on. Maintainers can prepare the assets with `npm run release:prepare`; this does not publish to npm or GitHub.

Open a new agent session in the project you want to understand:

```text
Use $ahatrace to find the request entry point and trace the core call chain.
Explain the relevant concepts with source references and test the mechanism
with a suitable experiment. Deliver an illustrated guide with rendered diagrams.
```

The default workflow uses your current agent. It needs no HTML build, web server, or separate model API key. Keep the checkout and its dependencies, or the archive installation directory: the installed skill links to that runtime.

The installer defaults to Codex and respects `CODEX_HOME`. Other destinations:

```bash
npm run skill:install -- --agent claude-code
npm run skill:install -- --agent agents
npm run skill:install -- --target /path/to/skills
npm run skill:install -- --uninstall
```

It preserves unrelated skills. For a custom installation, use the same destination options when uninstalling. Host discovery and model response quality depend on your agent; see the [installation guide](docs/USAGE.md).
For an archive installation, pass the same `--agent`, `--target`, or `--uninstall` options directly after the installed `ahatrace.mjs install-skill` command.

## What you can do

- Explore a local project or import Understand-Anything / Graphify JSON.
- Reuse versioned scan caches; opt into local Graphify AST analysis.
- Author source-backed structure/business/mechanism tours with different audience paths and examples.
- Assess understanding and transfer tasks with artifact fingerprints, paired outcomes and recorded time; human observations and tool fixtures stay separate.
- Follow directed relationships with evidence labels and source references.
- Create explanations, misconceptions, prerequisites, and transfer questions.
- Compare deterministic singleflight, retry/idempotency, and TTL jitter experiments.
- Deliver `guide.md`, rendered `diagrams/*.svg`, editable `project.json`, and `verification.json`; optionally add PNG previews.
- Compose diagrams around the main path, semantic types, boundaries, and readable relationship labels.
- Export a self-contained HTML reader on demand.

```text
Use $ahatrace to explain the login flow and cite the source files.

Compare 60 concurrent cache misses with and without singleflight.
Then ask me whether four independent processes share the same in-flight map.

Export this explanation as interactive HTML that works offline.
```

## Command line

From the AhaTrace checkout:

```bash
npm run cli -- scan /path/to/project/src -o .local/project.json
npm run cli -- context .local/project.json --query cache --include-source
npm run cli -- simulate singleflight --params '{"concurrency":60,"enabled":true}'
# After the agent authors explanations and diagrams:
npm run cli -- lesson .local/project.json --draft .local/lesson.json -o .local/learned.json
npm run cli -- diagram .local/learned.json --draft .local/diagrams.json -o .local/visual.json
npm run cli -- finalize .local/visual.json --repo-root /path/to/project/src -o .local/project-guide
npm run cli -- check .local/project-guide
```

From another project, use the absolute path to `skills/ahatrace/scripts/ahatrace.mjs`. Relative inputs and outputs belong to your current directory; `doctor` checks the runtime and `--help` lists commands.

The agent reads the relevant source before authoring diagram semantics and placement; scanning alone does not produce an architecture. See the [diagram contract](skills/ahatrace/references/visual-authoring.md). `finalize` verifies current sources, geometry, rendered text and image references, then publishes a new directory with `verification.json`. It uses an installed Playwright Chromium offline in the background; no HTML page needs to be opened. Source drift blocks publication; missing snapshot hashes are reported as unverified. It omits source bodies by default. For a focused topic, use `--mode focused`; `--png` adds previews using an already installed Playwright Chromium. `guide` remains a browser-free compatibility export and records skipped checks. Neither path needs a web server or HTML build. An explicit `--archify-root` enables four native Archify compilers; the optional HTML reader continues to use the built-in renderer. The legacy `markdown` command remains a text snapshot.

To publish part of an existing material, add `--concept <id>` or `--nodes <id,id>` to `guide` or `finalize`. This selects a focused package with whole related diagrams and a fingerprinted `scope.json` listing included and omitted content. Only retained sources are verified; unselected sources remain unchecked. Missing related diagrams stop delivery. `--mode focused` alone changes the diagram requirement, without selecting content.

## Optional HTML reader

```bash
npm run build
npm run demo:export
# Open dist-examples/ahatrace-demo.html locally.

# Or export your own material:
npm run cli -- export .local/project.json -o .local/project.html
```

Five generated demos cover a cache request, singleflight, retry, TTL, and a document-only payment example. HTML files are build output and are excluded from Git. To develop the reader, run `npm run dev` after building.

![Optional project reader](docs/screenshots/project-map.png)

## Scope and data

The scanner reads local text without executing the target project. Builtin mode supports limited JS/TS AST analysis; opt-in Graphify adds Python/Rust/C#/Go/Java AST analysis from isolated selected snapshots. Other languages receive file-level nodes. Repeat `--source` to select root-relative files, directories or `file.ts:20-60` excerpts under one repository root; excerpts preserve real line ranges and hashes, with file-level nodes only. Default budgets are 150 candidate files and 6 MiB of source text; configure them with `--max-files` and `--max-bytes` (0 removes the corresponding budget). The material contract still caps each package at 500 sources, 2000 nodes, 8000 edges and 8 MiB JSON. Analyze larger repositories in separate module packages. The Skill standardizes scope, evidence, main flows, counterexamples and delivery review; convergence across agents has not been empirically verified. Static relationships and teaching simulations do not prove production behavior or learning gains.

Use `search --query` for ranked name/path lookup with match reasons and same-name candidates; explicit `--include-source` searches saved source ranges and returns bounded hit windows. Pass a verified node ID to `context` or `plan`. Search scores express lexical relevance, not correctness.

JS/TS scanning recognizes top-level arrows and function expressions, default function entries and explicit re-export aliases. In-memory symbol binding uses selected snapshots only, excludes shadowed names and reports unresolved or conflicting exports. It does not load the target tsconfig or dependencies. Try `examples/function-entry`; see [coverage and limitations](docs/USAGE.md#扫描覆盖范围).

When sources change, `impact --repo-root` identifies review candidates across nodes, lessons, tours and diagrams; optional `--include-callers` follows static caller entries. Add `--include-diff` for bounded before/after source snippets with actual line coordinates, using retained local snapshots. It preserves the original material and distinguishes evidence from references and structural associations.

The tool has no telemetry. Material read by the skill enters your current agent context and follows that host's data policies. Raw scan JSON can contain source text; sharing exports omit source bodies by default. The optional `explain --ai` adapter sends a request only when explicitly invoked with your model configuration. Read [SECURITY.md](SECURITY.md) before sharing sensitive material.

## Development

```bash
npm ci
npm run check
npm run test:skill
npm run test:cli
npx playwright install chromium
npm run test:e2e
npm run test:e2e:production
npm run demo:export
npm run test:delivery
npm run format:check
```

See [testing and CI](docs/VERIFICATION.md), [contributing](CONTRIBUTING.md), and the [changelog](CHANGELOG.md). Detailed authoring and CLI documentation is currently in Chinese. The single agent rule file is [AGENTS.md](AGENTS.md).

## License

[MIT](LICENSE).
