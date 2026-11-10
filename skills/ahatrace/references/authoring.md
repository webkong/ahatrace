# 材料与命令契约

仅在需要保存讲解、处理范围或扩展参数时读取。`<runner>` 指 Skill 目录内 `scripts/ahatrace.mjs` 的绝对路径。

## 输入、查询与输出

- scan 的输入是目录；优先指定业务子目录。支持的扩展名与扫描预算由项目 CLI 控制；隐藏目录、软链接、依赖及构建目录跳过。扫描目录本身可以位于隐藏创作目录内。
- import 接受知因、UA、Graphify JSON；validate 验证完整材料。单份输入最多 8 MiB。
- context 可选 `--query`、`--nodes id,id`、`--from id --to id` 三种互斥范围；不指定时选前 12 个节点。`--limit` 为 1–50，过长路径明确拒绝，不截成假路径。
- context 默认仅含来源元数据。`--include-source` 每来源最多 3000 字符，总计最多 24000 字符；`truncated` 为 true 时需按路径补读。最多输出 200 条范围内关系；顶层 truncated 表示节点/关系被裁剪。
- context、simulate、markdown 默认 stdout，也支持 `-o`。stdout 为 context/simulate 的单个 JSON 或 Markdown，没有混入成功日志。
- `markdown` 和 `export` 均支持 `--concept id` 或 `--nodes id,id`，两者互斥。概念会附带必要前置；nodes 表示节点子图，本身不保证顺序构成有向路径。
- Markdown/HTML 默认移除来源正文，保留讲解、来源路径与 hash。`--include-source` 会附带范围内完整正文。
- 单文件输出原子替换；输入、参数、引用或生成失败时旧输出保留。更新同 ID 讲解需要 `lesson --replace`。finalize 统一验收并附 verification.json，check 核对其文件指纹；guide 保留无需浏览器的兼容路径，收据明确跳过实际字形检查。图文包只写新目录，已有目录拒绝覆盖；图解字段与实际渲染验收见 [图解契约](visual-authoring.md)。

## 当前 Agent 编写讲解

先读取 context 和实际来源，再生成草稿；不把 JSON 写作委托给另一个模型接口。草稿是一个完整 Concept 外加 `nodeIds`，示例：

```json
{
  "id": "lesson:shared-promise",
  "title": "为什么共享同一个 Promise 能合并回源？",
  "summary": "同一进程内，用 Key 对应的在途 Promise 让多个调用者等待同一次查询。",
  "goal": "能说明它的合并条件与进程边界。",
  "prerequisites": [],
  "misconception": "进程内 Map 不能保证多个进程全局只查询一次。",
  "explanation": [
    {
      "title": "先检查在途任务",
      "body": "根据实际读取的源码描述检查、登记和清理顺序，引用真实路径与行号；不要照抄此占位说明作为事实。"
    }
  ],
  "experiment": "singleflight",
  "sourceIds": ["s:0"],
  "nodeIds": ["file:cache.ts"],
  "questions": [
    {
      "id": "lesson:shared-promise:q1",
      "prompt": "四个独立进程使用各自的 Map，能保证合计只回源一次吗？",
      "options": ["能", "不能"],
      "answer": 1,
      "explanation": "各进程拥有独立内存，合并只在各自进程内发生。"
    }
  ]
}
```

sourceIds/nodeIds 由实际 context 获取。Concept 可附 sourceRefs=[{sourceId,line,endLine?}] 精确引用；Source 的 hashScope 为 file 或 excerpt，片段必须保留真实 startLine/endLine。分享移除正文后，仍靠范围与 hash 核验片段。verify-sources --repo-root 返回 current/stale/unverified 及受影响对象，不能把字节一致当作断言语义已核实。id、题目 id 在材料内唯一；前置必须存在且无环；答案从 0 开始。实验可省略，只接受现有三种。未知顶层草稿字段拒绝；完整契约由运行时校验。没有来源时允许空 sourceIds，但工具会补充未核实警告，不能伪造来源 ID。

lesson 将新概念关联到 nodeIds 指定的节点。替换时保留其他概念，按新 nodeIds 更新这个概念的关联。随后对完整 Project 校验，包含题目、来源、前置和导览引用。

只有通用概念且无仓库材料时，Agent 可直接写 Project JSON：`schemaVersion: 1`、唯一 id、title、description、revision（如 authored-v1）、ISO createdAt、`sourceKind: authored`、sources/nodes/edges/tour 数组、concepts 和 warnings。concepts 中不带 nodeIds。无来源时明确标记，再运行 validate；需要主题来源时向用户取得或在其授权范围内检索，不拿自行编写的解释充当独立证明。

## 实验参数

| 模型         | 参数（省略则采用默认值）                                                                  | 关键边界                                               |
| ------------ | ----------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| singleflight | concurrency=12（1–100），duration=120（10–1000 ms），enabled=true                         | 单进程、同 Key、同时到达、成功回源                     |
| retry        | attempts=3（1–5），timeout=200（50–1000 ms），latency=450（20–2000 ms），idempotent=false | 服务端立即提交，延迟的是响应；幂等是假定持久、原子去重 |
| ttl          | keys=200（10–1000），jitter=10（0–30 秒），seed=42（1–2147483646）                        | 基础 TTL 60 秒，每 Key 到期当秒访问一次；只分散峰值    |

数值要求范围内整数，布尔值必须是真正 JSON boolean；未知参数、非有限数值或未知模型直接失败。重复使用同样参数可得到同样结果。
