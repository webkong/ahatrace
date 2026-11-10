# 图解创作契约

完整项目交付架构（role=architecture）、核心流程（role=flow）、关键机制（role=mechanism）三类图解。局部链路或单知识点用 finalize --mode focused，至少一张相关图，不补造项目架构。

## 构图先于渲染

参考 Archify 的主链路构图方法：先决定图要回答的问题，按真实连接安排相邻节点，再放分支、存储和返回通道。构图需要 Agent 判断，扫描文件图和自动矩阵不能代替。

- 架构：聚合协作模块，保留关键控制权、持久化和运行边界。主链相邻，存储靠近它的读写者；次要功能可以移到正文或局部图。
- 流程：主路径先读懂，再安排成功/失败条件与结果。条件写在相关连线上，避免一条蛇形线穿过整个画布。
- 机制：并发/跨语言选 sequence；阶段恢复选 state；反事实/故障前后选 comparison。role 决定阅读位置，kind 决定图形形式。
- 节点标题简短，detail 保留一两行职责或关键字段；段落与长代码放 explanation。代码标识优先完整换行，必要时用易懂的短标题，把原标识放 detail。
- 一图一问题，每张图都有 question、conclusion、explanation 和真实来源。教学时序/反事实标 inferred，只有实际运行取得的证据才能用 observed。
- 默认深色工程画布；theme=light 可导出浅色版本。语义颜色与图标表示职责：frontend 界面、backend 处理、database 存储、queue 排队/消息、gate 判断、external 外部系统。tone 的 warning/danger 必须同时有文字说明。

## 草稿示例

diagram 命令接收 `{ "diagrams": [...] }`。下面是局部流程的形状示例，引用需换成当前 Project 中核实的 ID：

```json
{
  "diagrams": [
    {
      "id": "usage-commit",
      "title": "用量与游标一起提交",
      "question": "为什么不会留下已计用量配旧游标？",
      "conclusion": "增量与 checkpoint 同事务提交，失败时一起回滚。解析器去重仍须另行验证。",
      "explanation": "按实际数据库函数核对事务边界。聚合唯一键并不自动保证事件只累加一次。",
      "role": "flow",
      "kind": "flow",
      "evidence": "inferred",
      "sourceIds": ["s:0"],
      "nodeIds": ["file:database.ts"],
      "lanes": ["数据库事务"],
      "mainPath": ["usage", "cursor", "commit"],
      "nodes": [
        {
          "id": "usage",
          "label": "写入增量",
          "type": "database",
          "pos": [20, 40],
          "width": 200,
          "lane": 0,
          "rank": 0
        },
        {
          "id": "cursor",
          "label": "保存新游标",
          "type": "database",
          "pos": [360, 40],
          "width": 200,
          "lane": 0,
          "rank": 1
        },
        {
          "id": "commit",
          "label": "提交或回滚",
          "type": "gate",
          "pos": [700, 40],
          "width": 200,
          "lane": 0,
          "rank": 2
        }
      ],
      "edges": [
        { "source": "usage", "target": "cursor", "label": "同一事务" },
        { "source": "cursor", "target": "commit", "label": "同时完成" }
      ]
    }
  ]
}
```

完整可核查样例为 examples/cache-diagrams.json，来源是 examples/cache-service。

## 布局与字段

- id 使用小写字母开头的 slug，最长 64。重复 ID 默认拒绝，明确更新才用 diagram --replace。
- sourceIds/nodeIds/conceptIds 引用 Project；图内 edges 与 mainPath 引用图内节点。mainPath 中相邻节点必须存在有向关系，用于突出主路径。
- 推荐用 nodes[].pos=[x,y]、width 自由构图，全部节点同时提供 pos。坐标相对图形内容，画布会裁掉多余的上/左空白；同一坐标系也用于 via 和 labelAt。不是任意 SVG 输入。节点不超过 24，大图拆解。
- width 为 160–420；高度随文本自动测量。为真实标签预留间距，中文标签常需 100–180 的水平通道。相连节点尽量中心对齐；不要让路由器修补本可避免的构图问题。
- groups=[{id,label,nodeIds}] 自动包围实际成员，表达真实职责或运行边界；不能框入非成员。多层边界慎用，不以装饰分组冒充隔离。
- edges 支持 label、dashed、sourceSide/targetSide（left/right/top/bottom）。自动路由优先；测得问题后可用 via=[[x,y],...] 指定正交通道，labelAt=[x,y] 修复标签位置。条件/协议写在关系上，不能改成远处编号表。
- 路由按物理距离、转弯、已有关系和节点障碍选择。节点碰撞、路径穿节点、标签遮挡或空间不足会报错；修节点布局/端口后重新导出，不删条件、不隐藏文字。
- lane/rank 保留为简单布局与旧材料兼容。lanes 为 1–4 个列名，lane/rank 从 0 起；非自由构图时每格一个节点。
- sequence 使用 lane 排列参与者，不接受 pos。edges 顺序是消息先后，标签直接写在消息上；dashed 可表达返回，内部动作用自调用。每个参与者一列。
- 整图、nodes、edges、steps 均可添加 `sourceRefs: [{sourceId,line,endLine?}]`，以真实源码行号绑定依据；不是填写行号便证明断言为真。图内节点可用 projectNodeId 绑定 Project 节点；stateRole 为 initial/normal/final。
- 可选 steps=[{id,title,body,nodeIds,edgeIndices?,sourceRefs?}] 将文字步骤绑定到图内对象与从 0 开始的边索引。Markdown 逐步展开；HTML 支持选步骤聚焦对象、点对象定位步骤，步骤按钮可用键盘操作。
- SVG 渲染器只接受契约中的文本、枚举和有界数值；不接受脚本、HTML、自定义 SVG、URL、字体或外部资源。未知字段拒绝。

## 生成与验收

```bash
node "<runner>" diagram .ahatrace/learned.json --draft .ahatrace/diagrams.json -o .ahatrace/visual.json
node "<runner>" finalize .ahatrace/visual.json --repo-root ./src -o .ahatrace/project-guide
node "<runner>" check .ahatrace/project-guide
# 本机已有 Playwright Chromium 时，额外提供 PNG
node "<runner>" finalize .ahatrace/visual.json --repo-root ./src -o .ahatrace/project-guide-png --png
```

finalize 输出 guide.md、diagrams/*.svg、project.json 和 verification.json；--png 额外生成 PNG 并让指南引用 PNG。需要本机已有 Playwright Chromium 做内部验收，无需 Vite、HTML 构建或模型密钥。来源过期时停止发布，未提供有效快照的来源记为 unverified。guide 是无浏览器兼容导出，收据明确跳过浏览器检查。已有目标目录拒绝覆盖，使用新目录。默认移除源码正文，--include-source 才附带。

交付前打开实际图片：主链路是否一眼可读、文字是否完整、关系标签是否靠近对应箭头、有没有穿框/遮挡/不必要绕线、分支条件与来源是否一致。架构、流程、机制不能全是同一种卡片矩阵。检查真实字形 BBox 和图文引用，再目视核对构图与语义；JSON 合法、文件存在不能证明图清楚。对话展示关键图预览，并链接唯一 guide.md 入口。

## 可选 Archify 原生编译

finalize 可附加 `--archify-root /本地安装/archify`，目录下需有完整 renderers、schemas、assets 等运行文件。本工具不自动下载或安装外部运行时。architecture/flow/sequence/state 分别转为 architecture/workflow/sequence/lifecycle；由原生编译器做其图型几何检查，再提取无脚本、无外部资源的 SVG，并检查实际字形。

内置渲染仍为默认，HTML 阅读器也使用内置渲染器。原生编译会重新布局 workflow 和 lifecycle，不保证像素位置相同；comparison 明确拒绝，不静默换图型。当前仅 architecture 支持分组边界适配，其他图型有 groups 时拒绝而不丢弃。原生 sequence 不支持自调用：紧接真实入站消息的内部动作保存为该消息的“随后内部操作”注释，其他无法保真的形态报错。原始图和步骤始终保留在 project.json 与 Markdown 中。

Archify 是显式选择的本地可执行程序，不是本项目内置依赖；当前适配实测基于 7e45f36c66de1254d5ad6ba1d878f6499ea269fd，其他版本需重新回归。
