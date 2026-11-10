# AhaTrace · 知因

读懂项目，知其所以然。

正式英文名为 **AhaTrace**，中文名为 **知因**。Aha 表示理解发生的瞬间，Trace 表示沿来源追踪原因与调用链。面向用户时使用 `AhaTrace（知因）` 或 `AhaTrace · 知因`。

## 使用标识

| 位置                   | 标识                                                        |
| ---------------------- | ----------------------------------------------------------- |
| 项目/package 标识      | `ahatrace`                                                  |
| Skill 调用             | `$ahatrace`                                                 |
| Skill 源目录           | `skills/ahatrace`                                           |
| 脚本入口               | `skills/ahatrace/scripts/ahatrace.mjs`                      |
| 目标项目的建议材料目录 | `.ahatrace/`                                                |
| 示例材料               | `*.ahatrace.json`                                           |
| JSON Schema            | `docs/ahatrace.schema.json`                                 |
| 运行时路径变量         | `AHATRACE_ROOT`                                             |
| 可选独立模型变量       | `AHATRACE_BASE_URL`、`AHATRACE_MODEL`、`AHATRACE_API_KEY`   |
| 完整演示               | `examples/ahatrace-demo.html`                               |
| 交付包                 | `ahatrace-v1.0.0-code-and-docs.zip`，顶层目录为 `ahatrace/` |

产品继续采用 **Skill 主入口，HTML 按需导出**。不需要先打开网页；HTML 用于交互阅读和分享。“万星项目”仅保留为内部代号，现有工作目录无需重命名。

## 从旧版迁移

在完整项目目录执行 `npm run skill:install`，随后在新的 Agent 会话中使用 `$ahatrace`。旧 `$wanxing` 入口不继续安装。若曾安装旧版，移除前应确认旧 `wanxing` 项是本项目的符号链接；只移除该链接，保留其他来源的目录。新安装器只管理 `ahatrace`，不会自动删除其他 Skill。

旧 `.wanxing/` 目录及 `*.wanxing.json` 材料无需转换。原生契约仍为 `schemaVersion: 1`，命令按内容读取 JSON，不按扩展名识别。可以继续用原路径，也可以自行重命名后使用；工具不会批量改动其他项目的文件。

优先使用 `AHATRACE_*` 环境变量。对应的 `WANXING_ROOT`、`WANXING_BASE_URL`、`WANXING_MODEL`、`WANXING_API_KEY` 保留为读取别名，每个新变量存在时优先使用新值。`AHATRACE_ROOT` 和旧别名都必须指向当前完整 AhaTrace 运行时。默认 Skill 不需要任何模型变量，只有显式 `explain --ai` 才发起独立模型请求。

阅读器在同一浏览器来源、相同材料身份下优先读取 `ahatrace:*` 记录，缺失时读取 `wanxing:*`，随后保存到新键；旧键不删除。清除学习记录或改主题后的新值优先，避免重新恢复旧状态。浏览器按来源隔离存储，跨域、换端口或重命名本地 HTML 路径后的记录不保证迁移。

已导出的旧 HTML 自带运行时代码，可继续独立打开。新 HTML 使用 `ahatrace-data` 数据容器；重新导出时使用当前构建模板。历史验收报告和日志保留当时的品牌及 hash，不能作为新版本的验收证据；本轮结果见 [品牌迁移验收](verification/brand-2026-11-10.md)。
