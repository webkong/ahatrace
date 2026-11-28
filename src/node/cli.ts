#!/usr/bin/env node
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { parseArgs } from 'node:util';
import { scanRepository } from './scanner';
import { parseProjectJSON } from '../core/project';
import { importProject } from '../core/importers';
import { embedProject, scopeProject, type ShareScope } from '../core/delivery';
import { projectContext } from '../core/context';
import { searchProject } from '../core/search';
import { sourceImpact } from '../core/source-impact';
import { applyLesson } from '../core/lesson';
import { applyTour } from '../core/tour';
import {
  createAssessment,
  scoreAssessment,
  evaluateAssessments,
  type AssessmentPhase,
} from '../core/assessment';
import { verifyAssessmentArtifacts } from './assessment';
import { applyDiagrams } from '../core/diagrams';
import { writeGuide, checkGuide } from './guide';
import { reviewTemplate, reviewGuide } from './review';
import { verifySources } from './evidence';
import { buildReadingPlan } from '../core/reading-plan';
import { renderMarkdown } from '../core/markdown';
import { runExperiment } from '../core/simulation';
import { authorExplanation } from './author';
import { writeAtomic } from './files';

const help = `AhaTrace（知因）— Skill 主入口，HTML 按需导出

由当前 Agent 完成讲解，无需启动网页、构建 HTML 或额外模型密钥。

  scan <目录> -o project.json       本地静态扫描（不执行被分析代码）
      --source <相对路径[:起始行-结束行]> 可重复选择文件/目录；不传则扫描整个目录
                                  路径相对扫描根目录；片段不解析符号与调用
      --max-files <整数>           候选文件预算，默认 150；0 取消该预算
      --max-bytes <整数>           正文字节预算，默认 6291456；0 取消该预算
                                  仍受 500 来源 / 2000 节点 / 8000 关系 / 8 MiB JSON 契约约束
      --cache <目录>              内容与解析器版本缓存；重扫当前快照，不更新旧讲解
      --engine graphify --graphify-root <目录> --python <解释器>
                                  显式本地 AST；Python/Rust/C#/Go/Java，跨语言 FFI 不猜测
  import <图谱.json> -o project.json 转换 UA / Graphify 图谱
  validate <project.json>           校验材料及引用关系
  search <project.json> --query "符号或路径"
                                  词面排序、匹配理由、来源与同名候选
      --limit <1–50>              结果上限，默认 12；不自动选择符号
      --include-source            同时检索已存正文并返回真实行列命中片段
      --vocabulary <词表.json>     显式中文→已有图词汇映射，公开展开，不自动消歧
  context <project.json>            输出 Agent 可读 JSON 上下文
      --query "cache"              按名称、职责和层搜索，空白或无匹配失败
      --nodes <id,id>              指定节点；与 query、from/to 互斥
      --from <id> --to <id>        提取有向路径
      --limit <1–50>              节点上限，默认 12
                                  scope 列出省略节点/关系和裁剪前同名候选
      --include-source            按证据行号取快照片段，附真实行列和省略原因
                                  每来源至多 3000 字符、合计 24000 字符
  lesson <project.json> --draft lesson.json -o learned.json
      --replace                   明确更新已有同 ID 知识点
  diagram <project.json> --draft diagrams.json -o visual.json
      --replace                   明确更新已有同 ID 图解
  tour <project.json> --draft tour.json -o narrated.json
                                  合并有来源、问题、图解、前置、例子和判断题的语义导览
  guide <project.json> -o <新目录>   输出 guide.md、已渲染 SVG 与 project.json
                                  关联内置模型时附 experiments.json 与单变量对照
      --concept <id> | --nodes <id,id> 只交付指定知识点/节点，附带指纹覆盖的 scope.json
      --mode focused              局部范围默认 focused；整项目默认 project，要求三类图
      --include-source            将源码正文附带在图解包（默认不含）
      --audience newcomer|experienced 交付对应受众的阅读路径（finalize 同样支持）
      --png                       附 PNG 并用于文档配图（需要本机已有 Playwright Chromium）
  finalize <project.json> -o <新目录> --repo-root <源码根目录>
                                  统一来源/实际字形/图文验收并附 verification.json
                                  同样支持 concept/nodes；仅核验交付范围保留的来源
      --archify-root <安装目录>     显式采用 Archify 专用编译器生成 SVG；不自动安装
  check <图文包目录>               核对指纹、图文/范围一致性，复算已附教学模型报告
  review-template <图文包目录> [-o review.json] 生成绑定成品指纹的待填复核表
  review <图文包目录> --draft review.json -o <新目录>
                                  记录逐图语义与视觉复核；Agent 自查与真人复核分别标识
  verify-sources <project.json> --repo-root <源码根目录>
                                  来源新鲜度与受影响对象；不执行项目
  impact <project.json> --repo-root <源码根目录>
                                  来源变化/未核验时需复核的节点、知识点、导览与图解
      --include-callers           另追踪静态调用入口及关系端点；不证明运行影响
      --include-diff              按需返回新旧源码行差异，正文受预算限制
      --limit <1–200>             完整传播后限制展示，默认 50
  plan <project.json> --audience <newcomer|experienced>
       --question "理解任务" --background "已有基础" [-o plan.json]
                                  根据入口与依赖提出阅读计划
      --query "events" | --nodes <id,id> 限定锚点，追踪相关依赖与调用入口
      --limit <1–50>              步骤上限；结果列出省略节点和歧义关系
  markdown <project.json> [-o notes.md]  兼容的文字快照；完整图解交付使用 guide
  simulate <singleflight|retry|ttl> [--params '{"enabled":false}']
                                  输出参数、时间帧、指标与模型假设
  assess <project.json> --phase pre|post|transfer [-o tasks.json]
                                  输出无答案的理解/迁移任务及作答模板
  score <project.json> --draft attempt.json --evidence-root <产物根目录>
  evaluate <project.json> --draft attempts.json --evidence-root <产物根目录>
                                  复算分数、配对耗时与迁移表现；实际任务须核验证据指纹
                                  真人、Agent 和测试夹具分别记录；不虚构学习收益
  export <project.json> -o page.html 按需导出交互 HTML（先 npm run build）
      --concept <id>               仅该概念与必要前置（也适用 markdown）
      --nodes <id,id>              选定节点子图（也适用 markdown）
      --include-source            附带范围内完整来源正文

impact、search、context、markdown、simulate 默认写 stdout，也可用 -o 原子写入文件。
独立模型适配为可选兼容入口，Skill 不默认使用：
  explain <project.json> --question "问题" --ai -o explained.json
      --background "已有基础" --include-source（可选）
配置：AHATRACE_API_KEY、AHATRACE_BASE_URL、AHATRACE_MODEL；仅 explain --ai
会主动发起模型请求。Skill 所读内容进入当前 Agent 的上下文。
`;

function shareScope(concept: string | undefined, nodes: string | undefined): ShareScope {
  if (concept !== undefined && nodes !== undefined)
    throw new Error('--concept 和 --nodes 不能同时使用');
  if (concept !== undefined) {
    if (!concept.trim()) throw new Error('--concept 不能为空');
    return { kind: 'concept', id: concept };
  }
  if (nodes !== undefined) {
    const nodeIds = [...new Set(nodes.split(','))];
    if (nodeIds.some((id) => !id.trim())) throw new Error('--nodes 不能包含空节点');
    return { kind: 'path', nodeIds };
  }
  return { kind: 'project' };
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      output: { type: 'string', short: 'o' },
      concept: { type: 'string' },
      nodes: { type: 'string' },
      'include-source': { type: 'boolean' },
      'include-callers': { type: 'boolean' },
      'include-diff': { type: 'boolean' },
      query: { type: 'string' },
      from: { type: 'string' },
      to: { type: 'string' },
      limit: { type: 'string' },
      draft: { type: 'string' },
      replace: { type: 'boolean' },
      params: { type: 'string' },
      mode: { type: 'string' },
      png: { type: 'boolean' },
      question: { type: 'string' },
      background: { type: 'string' },
      ai: { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
      'repo-root': { type: 'string' },
      'max-files': { type: 'string' },
      'max-bytes': { type: 'string' },
      source: { type: 'string', multiple: true },
      audience: { type: 'string' },
      'archify-root': { type: 'string' },
      engine: { type: 'string' },
      'graphify-root': { type: 'string' },
      python: { type: 'string' },
      cache: { type: 'string' },
      vocabulary: { type: 'string' },
      phase: { type: 'string' },
      'evidence-root': { type: 'string' },
    },
  });
  const [command, input] = positionals;
  if (!command || values.help) {
    console.log(help);
    return;
  }
  const allowed: Record<string, string[]> = {
    scan: [
      'output',
      'max-files',
      'max-bytes',
      'source',
      'engine',
      'graphify-root',
      'python',
      'cache',
    ],
    import: ['output'],
    validate: [],
    context: ['output', 'query', 'nodes', 'from', 'to', 'limit', 'include-source'],
    search: ['output', 'query', 'limit', 'include-source', 'vocabulary'],
    lesson: ['output', 'draft', 'replace'],
    tour: ['output', 'draft', 'replace'],
    assess: ['output', 'phase'],
    score: ['output', 'draft', 'evidence-root'],
    evaluate: ['output', 'draft', 'evidence-root'],
    diagram: ['output', 'draft', 'replace'],
    guide: ['output', 'mode', 'include-source', 'png', 'concept', 'nodes', 'audience', 'repo-root'],
    finalize: [
      'output',
      'mode',
      'include-source',
      'png',
      'repo-root',
      'archify-root',
      'concept',
      'nodes',
      'audience',
    ],
    check: [],
    'review-template': ['output'],
    review: ['output', 'draft'],
    'verify-sources': ['output', 'repo-root'],
    impact: ['output', 'repo-root', 'include-callers', 'include-diff', 'limit'],
    plan: ['output', 'audience', 'question', 'background', 'query', 'nodes', 'limit'],
    markdown: ['output', 'concept', 'nodes', 'include-source'],
    simulate: ['output', 'params'],
    export: ['output', 'concept', 'nodes', 'include-source'],
    explain: ['output', 'question', 'background', 'ai', 'include-source'],
  };
  if (!Object.hasOwn(allowed, command)) throw new Error(`未知命令：${command}\n${help}`);
  for (const key of Object.keys(values))
    if (!allowed[command].includes(key)) throw new Error(`${command} 不支持选项 --${key}`);
  if (!input || positionals.length !== 2)
    throw new Error('请提供一个输入路径或实验名；使用 --help 查看示例');
  if (
    [
      'scan',
      'import',
      'lesson',
      'tour',
      'diagram',
      'guide',
      'finalize',
      'export',
      'explain',
      'review',
    ].includes(command) &&
    !values.output
  )
    throw new Error('请用 -o 指定输出文件');
  const emit = async (value: unknown, markdown = false) => {
    const content = markdown ? String(value) : JSON.stringify(value, null, 2) + '\n';
    if (values.output) await writeAtomic(values.output, content);
    else process.stdout.write(content);
  };
  if (command === 'simulate') {
    await emit(runExperiment(input, values.params ? parseProjectJSON(values.params) : {}));
    return;
  }
  if (command === 'scan') {
    if (values.engine !== undefined && !['builtin', 'graphify'].includes(values.engine))
      throw new Error('--engine 仅支持 builtin / graphify');
    if (values.cache !== undefined && !values.cache.trim()) throw new Error('--cache 不能为空');
    const budget = (name: 'max-files' | 'max-bytes') => {
      const value = values[name];
      if (value === undefined) return undefined;
      if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value)))
        throw new Error(`--${name} 必须是非负安全整数；0 表示取消该预算`);
      return Number(value);
    };
    const project = await scanRepository(input, {
      maxFiles: budget('max-files'),
      maxBytes: budget('max-bytes'),
      sources: values.source,
      engine: values.engine as 'builtin' | 'graphify' | undefined,
      graphifyRoot: values['graphify-root'],
      python: values.python,
      cacheDir: values.cache,
    });
    await emit(project);
    console.log(
      `已扫描 ${new Set(project.sources.map((s) => s.path)).size} 个文件、${project.sources.length} 份来源快照、${project.nodes.length} 个节点、${project.edges.length} 条关系 → ${values.output}`,
    );
    return;
  }
  if (command === 'check') {
    console.log(JSON.stringify(await checkGuide(input), null, 2));
    return;
  }
  if (command === 'review-template') {
    await emit(await reviewTemplate(input));
    return;
  }
  if (command === 'review') {
    if (!values.draft) throw new Error('请用 --draft 提供实际逐图复核记录');
    console.log(
      JSON.stringify(
        await reviewGuide(
          input,
          parseProjectJSON(await readFile(values.draft, 'utf8')),
          values.output!,
        ),
        null,
        2,
      ),
    );
    return;
  }
  const project = importProject(parseProjectJSON(await readFile(input, 'utf8')));
  if (['assess', 'score', 'evaluate'].includes(command)) {
    const fingerprint = createHash('sha256').update(JSON.stringify(project)).digest('hex');
    if (command === 'assess')
      await emit(
        createAssessment(project, fingerprint, (values.phase ?? 'pre') as AssessmentPhase),
      );
    else {
      if (!values.draft) throw new Error('请用 --draft 提供真实作答记录（evaluate 使用记录数组）');
      const draft = parseProjectJSON(await readFile(values.draft, 'utf8'));
      const result =
        command === 'score'
          ? scoreAssessment(project, fingerprint, draft)
          : evaluateAssessments(project, fingerprint, draft);
      const records = command === 'score' ? [draft] : (draft as unknown[]);
      const artifactChecks = [];
      for (const record of records)
        artifactChecks.push(
          ...(await verifyAssessmentArtifacts(project, record, values['evidence-root'])),
        );
      await emit({ ...result, artifactChecks });
    }
    return;
  }
  if (command === 'impact') {
    if (!values['repo-root']) throw new Error('请用 --repo-root 指定原始扫描/导入来源根目录');
    await emit(
      sourceImpact(
        project,
        await verifySources(project, values['repo-root'], { includeDiff: values['include-diff'] }),
        {
          includeCallers: values['include-callers'],
          includeDiff: values['include-diff'],
          limit: values.limit === undefined ? undefined : Number(values.limit),
        },
      ),
    );
    return;
  }
  if (command === 'search') {
    if (values.vocabulary !== undefined && !values.vocabulary.trim())
      throw new Error('--vocabulary 路径不能为空');
    await emit(
      searchProject(project, {
        query: values.query ?? '',
        limit: values.limit === undefined ? undefined : Number(values.limit),
        includeSource: values['include-source'],
        vocabulary:
          values.vocabulary !== undefined
            ? (parseProjectJSON(await readFile(values.vocabulary, 'utf8')) as Record<
                string,
                string[]
              >)
            : undefined,
      }),
    );
    return;
  }
  if (command === 'verify-sources') {
    if (!values['repo-root']) throw new Error('请用 --repo-root 指定原始扫描/导入来源根目录');
    const checks = await verifySources(project, values['repo-root']);
    await emit({ checks, stale: checks.filter((s) => s.status === 'stale').length });
    if (checks.some((s) => s.status === 'stale')) process.exitCode = 1;
    return;
  }
  if (command === 'plan') {
    if (values.audience && !['newcomer', 'experienced'].includes(values.audience))
      throw new Error('--audience 仅支持 newcomer / experienced');
    await emit(
      buildReadingPlan(project, {
        audience: values.audience as 'newcomer' | 'experienced' | undefined,
        task: values.question,
        known: values.background,
        query: values.query,
        nodeIds: values.nodes?.split(','),
        limit: values.limit === undefined ? undefined : Number(values.limit),
      }),
    );
    return;
  }
  if (command === 'validate') {
    console.log(
      `校验通过：${project.title} / ${project.nodes.length} 节点 / ${project.concepts.length} 知识点`,
    );
    return;
  }
  if (command === 'context') {
    await emit(
      projectContext(project, {
        query: values.query,
        nodeIds: values.nodes?.split(','),
        from: values.from,
        to: values.to,
        limit: values.limit === undefined ? undefined : Number(values.limit),
        includeSource: values['include-source'],
      }),
    );
    return;
  }
  if (command === 'lesson') {
    if (!values.draft) throw new Error('请用 --draft 提供当前 Agent 编写的讲解 JSON');
    await emit(
      applyLesson(project, parseProjectJSON(await readFile(values.draft, 'utf8')), values.replace),
    );
    return;
  }
  if (command === 'tour') {
    if (!values.draft) throw new Error('请用 --draft 提供 Agent 编写的语义导览');
    await emit(
      applyTour(project, parseProjectJSON(await readFile(values.draft, 'utf8')), values.replace),
    );
    return;
  }
  if (command === 'diagram') {
    if (!values.draft) throw new Error('请用 --draft 提供当前 Agent 编写的图解 JSON');
    await emit(
      applyDiagrams(
        project,
        parseProjectJSON(await readFile(values.draft, 'utf8')),
        values.replace,
      ),
    );
    return;
  }
  if (command === 'guide' || command === 'finalize') {
    if (values.mode !== undefined && !['project', 'focused'].includes(values.mode))
      throw new Error('--mode 仅支持 project / focused');
    const result = await writeGuide(project, values.output!, {
      scope: shareScope(values.concept, values.nodes),
      mode: values.mode as 'project' | 'focused' | undefined,
      includeSource: values['include-source'],
      png: values.png,
      repoRoot: values['repo-root'],
      renderCheck: command === 'finalize',
      archifyRoot: values['archify-root'],
      audience: values.audience as 'newcomer' | 'experienced' | undefined,
    });
    console.log(
      `已生成图文指南 → ${result.guide}（${result.diagrams} 张 SVG${values.png ? ' + PNG' : ''}；HTML 按需导出）`,
    );
    return;
  }
  if (command === 'import') {
    await emit(project);
    console.log(`已转换 → ${values.output}`);
    return;
  }
  if (command === 'export' || command === 'markdown') {
    const scope = shareScope(values.concept, values.nodes);
    const selected = scopeProject(project, scope, values['include-source']);
    if (command === 'markdown') {
      await emit(renderMarkdown(selected), true);
      return;
    }
    let template: string;
    try {
      template = await readFile(new URL('../../dist-portable/index.html', import.meta.url), 'utf8');
    } catch {
      throw new Error(
        '离线模板未构建，请在知因安装目录运行 npm run build；对话、Markdown 与实验不需要此构建',
      );
    }
    await writeAtomic(values.output!, embedProject(template, selected));
    console.log(
      `已导出离线材料 → ${values.output}（${values['include-source'] ? '包含' : '不包含'}源文件正文）`,
    );
    return;
  }
  if (!values.ai)
    throw new Error(
      '独立模型生成需要显式添加 --ai；Skill 请由当前 Agent 编写草稿后使用 lesson 命令',
    );
  if (!values.question) throw new Error('请用 --question 提供一个具体问题');
  const endpoint = process.env.AHATRACE_BASE_URL ?? process.env.WANXING_BASE_URL,
    apiKey = process.env.AHATRACE_API_KEY ?? process.env.WANXING_API_KEY,
    model = process.env.AHATRACE_MODEL ?? process.env.WANXING_MODEL;
  if (!endpoint || !apiKey || !model)
    throw new Error('请设置 AHATRACE_BASE_URL、AHATRACE_API_KEY、AHATRACE_MODEL');
  console.log(
    `正在向配置的模型发送选定节点${values['include-source'] ? '及有限源码片段' : '摘要（不附带源码正文）'}；生成后需内容审核。`,
  );
  const next = await authorExplanation(project, {
    endpoint,
    apiKey,
    model,
    question: values.question,
    background: values.background,
    includeSource: values['include-source'],
  });
  await emit(next);
  console.log(`已生成待审核材料 → ${values.output}`);
}
main().catch((error) => {
  console.error(`知因：${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
