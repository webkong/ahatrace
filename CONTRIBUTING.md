# 贡献指南

欢迎贡献可复核的机制讲解、迁移题、实验模型和图谱适配。开发规则以根目录 `AGENTS.md` 为唯一依据，内容格式见 `docs/USAGE.md`。

## 知识点贡献

优先提交一份小而完整的材料：目标、来源、机制、误区、前置、一个新情景题，适合时绑定已有实验。说明哪些是来源事实、作者推断和模型假设。不要附带真实密钥、个人便签或无关私有源文件。

从 `examples/payment-retry.ahatrace.json` 或 `examples/cache-project.ahatrace.json` 开始。运行 CLI validate，查看完整流程，导出 HTML 并断网打开。内容审核与工程测试分别记录，不能用“测试通过”代替主题审核。

## 代码贡献

```bash
npm ci
npm run build
npm run dev
```

新增模型先定义参数和不变量；新增适配器保留身份映射，损坏输入显式失败。保持 `core`、`node` 和浏览器边界。

Skill 源文件仅维护在 `skills/ahatrace`；当前 Agent 拥有推理与写作，纯核心拥有计算与数据规则，CLI 不重复实现规则。默认使用链路不得依赖 HTML 构建、常驻网页或额外模型配置。

交付前运行 `npm run check`、`npm run test:skill` 和 `npm run test:e2e`。修改来源、契约或阅读器时按使用指南再生成相应数据、Schema 和离线演示。

## 问题报告

请描述输入格式、复现步骤、期望与实际结果、浏览器/Node 版本，以及能够公开的最小样例。内容错误请标明具体题目或结论、依据与修正建议；不要仅贴含有私有信息的完整 HTML。
