# Contributing / 贡献指南

Contributions to source-backed explanations, transfer questions, experiment models, importers, and documentation are welcome. Issues and pull requests may be written in English or Chinese. Follow [AGENTS.md](AGENTS.md) for project rules and [the architecture](docs/ARCHITECTURE.md) for module boundaries.

## Local setup

Use Node.js 22.12+ and npm:

```bash
npm ci
npm run check
npm run test:skill
npm run test:cli
```

For reader changes, install Chromium and run the browser suite:

```bash
npx playwright install chromium
npm run test:e2e
npm run test:e2e:production
npm run demo:export
npm run test:delivery
```

Run `npm run format:check` before submitting. [Testing and CI](docs/VERIFICATION.md) explains output locations and coverage. Tests must not modify documentation screenshots or require real model credentials.

## Propose a change

Open an issue for a substantial new mechanism, dependency, or interface change so its scope can be discussed. Small fixes may go directly to a pull request. Describe the concrete problem, expected behavior, and relevant validation. Include a minimal public reproduction for defects; distinguish content corrections from software failures.

Keep each pull request focused. Preserve the default conversation/Markdown/JSON workflow without an HTML build or separate model account. Put data rules and deterministic calculations in `src/core`, filesystem and model adapters in `src/node`, and reader interactions in the browser modules.

When a change affects:

| Area                  | Validation                                                                         |
| --------------------- | ---------------------------------------------------------------------------------- |
| Core or Node behavior | `npm run check`, then relevant CLI/Skill flows                                     |
| Skill or installer    | `npm run test:skill`                                                               |
| Reader or HTML export | Both browser suites, generated demo export, and offline delivery tests             |
| Data contract         | Regenerate `docs/ahatrace.schema.json` with `npm run schema:generate`              |
| Teaching sources      | Regenerate fixtures with `npm run demo:generate`, review source hashes and content |
| Documentation         | Check relative links and keep the two README entry points consistent               |

Generated builds, HTML demos, logs, receipts, archives, and personal material are ignored. Do not add them to a pull request. Keep only curated documentation screenshots; update them deliberately when the interface changes.

Maintainers preparing a release should follow [release preparation and review](docs/RELEASING.md). Local packaging and passing local checks do not publish a release or establish that remote CI has passed.

## 贡献知识点

从 `examples/payment-retry.ahatrace.json` 或 `examples/cache-project.ahatrace.json` 开始，提交一份小而完整的材料：目标、来源、机制、误区、前置条件、迁移题，适合时绑定已有实验。明确区分来源事实、作者推断与模型假设；内容格式见[使用与创作指南](docs/USAGE.md)。

运行 CLI validate，核对来源，检查完整学习流程，必要时导出 HTML 并断网测试。结构校验和工程测试不能代替主题内容审核。新增实验应先说明参数、不变量和模型边界；导入器应保留身份映射并明确拒绝损坏输入。

## Community and reporting

Follow the [code of conduct](CODE_OF_CONDUCT.md). Do not attach proprietary projects, credentials, or personal notes to public reports. Report vulnerabilities according to [SECURITY.md](SECURITY.md).

Contributions are provided under the project's [MIT license](LICENSE).
