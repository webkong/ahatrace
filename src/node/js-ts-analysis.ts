import path from 'node:path';
import ts from 'typescript';
import type { Project, Source } from '../core/project';
import type { SourceRef } from '../core/evidence';
import { scanSplitHint } from './scan-sources';

const virtualRoot = '/__ahatrace__';
const filename = (source: Source) => path.posix.join(virtualRoot, source.path);
const hasModifier = (node: ts.Node, kind: ts.SyntaxKind) =>
  ts.canHaveModifiers(node) && Boolean(ts.getModifiers(node)?.some((m) => m.kind === kind));
function unwrap(node: ts.Expression): ts.Expression {
  while (
    ts.isParenthesizedExpression(node) ||
    ts.isAsExpression(node) ||
    ts.isTypeAssertionExpression(node) ||
    ts.isSatisfiesExpression(node) ||
    ts.isNonNullExpression(node)
  )
    node = node.expression;
  return node;
}

/** Selected snapshots only. CompilerHost never falls back to disk, tsconfig, libraries or packages. */
export function analyzeJsTs(sources: Source[]) {
  const nodes: Project['nodes'] = [],
    edges: Project['edges'] = [],
    warnings: string[] = [];
  const byPath = new Map(sources.map((s) => [s.path, s]));
  const asts = new Map<string, ts.SourceFile>();
  for (const source of sources) {
    if (source.hashScope === 'excerpt') continue;
    if (!/^[cm]?[jt]sx?$/.test(source.language)) {
      if (source.language !== 'md')
        warnings.push(`${source.path} 仅建立文件节点；当前语法解析覆盖 JS/TS。`);
      continue;
    }
    const file = filename(source);
    asts.set(file, ts.createSourceFile(file, source.content, ts.ScriptTarget.Latest, true));
  }
  function resolve(owner: string, specifier: string) {
    if (!specifier.startsWith('.')) return undefined;
    const base = path.posix.normalize(path.posix.join(path.posix.dirname(owner), specifier));
    let candidates: string[];
    if (/\.jsx?$/.test(base)) {
      const stem = base.replace(/\.jsx?$/, '');
      candidates = ['.ts', '.tsx', '.d.ts', '.js', '.jsx'].map((ext) => stem + ext);
    } else if (/\.[mc]js$/.test(base)) {
      const stem = base.slice(0, -4),
        module = base.endsWith('.mjs') ? 'm' : 'c';
      candidates = [`.${module}ts`, `.d.${module}ts`, `.${module}js`].map((ext) => stem + ext);
    } else if (/\.[^/]+$/.test(base)) candidates = [base];
    else
      candidates = [
        ...['.ts', '.tsx', '.d.ts', '.js', '.jsx', '.mts', '.cts', '.mjs', '.cjs'].map(
          (ext) => base + ext,
        ),
        ...['.ts', '.tsx', '.d.ts', '.js', '.jsx', '.mts', '.cts', '.mjs', '.cjs'].map(
          (ext) => base + '/index' + ext,
        ),
      ];
    return candidates.find((candidate) => byPath.has(candidate));
  }
  const host: ts.CompilerHost = {
    getSourceFile: (name) => asts.get(name),
    getDefaultLibFileName: () => '',
    writeFile: () => {},
    getCurrentDirectory: () => virtualRoot,
    getCanonicalFileName: (name) => name,
    useCaseSensitiveFileNames: () => true,
    getNewLine: () => '\n',
    fileExists: (name) => asts.has(name),
    readFile: (name) => asts.get(name)?.text,
    resolveModuleNames: (names, owner) =>
      names.map((name) => {
        const target = resolve(path.posix.relative(virtualRoot, owner), name);
        if (!target) return undefined;
        const file = path.posix.join(virtualRoot, target);
        return asts.has(file) ? { resolvedFileName: file } : undefined;
      }),
  };
  const program = ts.createProgram(
    [...asts.keys()],
    {
      target: ts.ScriptTarget.Latest,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      jsx: ts.JsxEmit.Preserve,
      allowJs: true,
      noLib: true,
      types: [],
      noEmit: true,
      skipLibCheck: true,
    },
    host,
  );
  const checker = program.getTypeChecker();
  const owners = new Map<ts.Node, string>();
  const declarations = new Map<ts.Node, string>();
  const nodeIndex = new Map<string, Project['nodes'][number]>();
  const edgeIndex = new Map<string, Project['edges'][number]>();
  const invalid = new Set<string>();
  const moduleDependencies = new Map<string, Set<string>>();
  const ambiguousModules = new Set<string>();
  const typeOnlyUses = new Map<string, { start: number; end: number }[]>();
  const refAt = (source: Source, ast: ts.SourceFile, node: ts.Node): SourceRef => ({
    sourceId: source.id,
    line: ast.getLineAndCharacterOfPosition(node.getStart(ast)).line + 1,
    endLine: ast.getLineAndCharacterOfPosition(node.getEnd()).line + 1,
  });
  function edge(from: string, to: string, kind: string, source: Source, ref: SourceRef) {
    const key = JSON.stringify([from, to, kind]);
    const existing = edgeIndex.get(key);
    if (existing) {
      if (
        !existing.sourceRefs!.some(
          (r) => r.sourceId === ref.sourceId && r.line === ref.line && r.endLine === ref.endLine,
        )
      ) {
        if (existing.sourceRefs!.length < 40) existing.sourceRefs!.push(ref);
        else if (
          !warnings.includes(`${source.path} 的重复关系引用超过 40 处，后续位置未逐条列出。`)
        )
          warnings.push(`${source.path} 的重复关系引用超过 40 处，后续位置未逐条列出。`);
      }
      return;
    }
    if (edges.length >= 8000)
      throw new Error(`扫描结果超过 Project 契约上限 8000 关系；${scanSplitHint}`);
    const result: Project['edges'][number] = {
      id: `e:${edges.length}`,
      source: from,
      target: to,
      kind,
      evidence: kind === 'calls' ? 'inferred' : 'extracted',
      sourceIds: [source.id],
      sourceRefs: [ref],
      explanation:
        kind === 'calls'
          ? '已选快照内按词法绑定解析的标识符调用候选；归属所在顶层实现，含嵌套回调，不证明立即执行或运行时分派。'
          : '从声明或显式模块引用提取的静态关系，未经运行验证。',
    };
    edges.push(result);
    edgeIndex.set(key, result);
  }
  function register(
    source: Source,
    ast: ts.SourceFile,
    statement: ts.Node,
    declaration: ts.Node,
    implementation: ts.Node,
    name: string,
    kind: string,
  ) {
    const id = `symbol:${source.path}:${name}`,
      ref = refAt(source, ast, declaration);
    const comment = ts
      .getLeadingCommentRanges(source.content, statement.getFullStart())
      ?.map((c) =>
        source.content
          .slice(c.pos, c.end)
          .replace(/^\/\/?\*?|\*\/$/g, '')
          .trim(),
      )
      .join(' ');
    const node: Project['nodes'][number] = {
      id,
      label: name,
      kind,
      layer: '符号',
      summary: `${comment || '静态声明'} · ${source.path}:${ref.line}`,
      sourceIds: [source.id],
      sourceRefs: [ref],
      conceptIds: [],
    };
    const existing = nodeIndex.get(id);
    if (!existing) {
      nodes.push(node);
      nodeIndex.set(id, node);
    } else if (!ts.isFunctionDeclaration(declaration) || declaration.body)
      Object.assign(existing, node);
    if (nodes.length + byPath.size > 2000)
      throw new Error(`扫描结果超过 Project 契约上限 2000 节点；${scanSplitHint}`);
    declarations.set(declaration, id);
    declarations.set(implementation, id);
    owners.set(implementation, id);
    edge(`file:${source.path}`, id, 'contains', source, ref);
  }
  for (const source of sources) {
    const ast = asts.get(filename(source));
    if (!ast) continue;
    const diagnostics = program.getSyntacticDiagnostics(ast);
    if (diagnostics.length) {
      invalid.add(source.id);
      const first = diagnostics[0];
      const line = ast.getLineAndCharacterOfPosition(first.start ?? 0).line + 1;
      warnings.push(
        `${source.path}:${line} 存在 ${diagnostics.length} 个语法错误，仅保留文件节点，不提取该文件的符号和关系：${ts.flattenDiagnosticMessageText(first.messageText, ' ')}`,
      );
      continue;
    }
    for (const statement of ast.statements) {
      const module =
        (ts.isImportDeclaration(statement) || ts.isExportDeclaration(statement)) &&
        statement.moduleSpecifier;
      if (module && ts.isStringLiteral(module)) {
        const target = resolve(source.path, module.text);
        if (target) {
          const dependencies = moduleDependencies.get(source.path) ?? new Set<string>();
          dependencies.add(target);
          moduleDependencies.set(source.path, dependencies);
          edge(
            `file:${source.path}`,
            `file:${target}`,
            'imports',
            source,
            refAt(source, ast, statement),
          );
        } else
          warnings.push(
            `${source.path}:${refAt(source, ast, statement).line} 模块 ${module.text} 未解析到已选来源；不读取外部依赖或猜测别名。`,
          );
      }
      if (
        ts.isFunctionDeclaration(statement) ||
        ts.isClassDeclaration(statement) ||
        ts.isInterfaceDeclaration(statement)
      ) {
        const name =
          statement.name?.text ??
          (hasModifier(statement, ts.SyntaxKind.DefaultKeyword) ? 'default' : undefined);
        if (name)
          register(
            source,
            ast,
            statement,
            statement,
            statement,
            name,
            ts.isFunctionDeclaration(statement)
              ? 'function'
              : ts.isClassDeclaration(statement)
                ? 'class'
                : 'interface',
          );
      } else if (ts.isVariableStatement(statement)) {
        for (const declaration of statement.declarationList.declarations) {
          if (!ts.isIdentifier(declaration.name) || !declaration.initializer) continue;
          const fn = unwrap(declaration.initializer);
          if (ts.isArrowFunction(fn) || ts.isFunctionExpression(fn))
            register(source, ast, statement, declaration, fn, declaration.name.text, 'function');
        }
      } else if (ts.isExportAssignment(statement) && !statement.isExportEquals) {
        const fn = unwrap(statement.expression);
        if (ts.isArrowFunction(fn) || ts.isFunctionExpression(fn) || ts.isClassExpression(fn))
          register(
            source,
            ast,
            statement,
            statement,
            fn,
            'default',
            ts.isClassExpression(fn) ? 'class' : 'function',
          );
      }
    }
  }
  // The checker otherwise chooses one declaration for conflicting export-star names.
  // File dependencies remain, but imported call inference stops conservatively.
  for (const source of sources) {
    const ast = asts.get(filename(source));
    if (!ast || invalid.has(source.id)) continue;
    const diagnostics = program.getSemanticDiagnostics(ast);
    const conflicts = diagnostics.filter((d) => [2300, 2308, 2323, 2451, 2484].includes(d.code));
    if (conflicts.length) {
      ambiguousModules.add(source.path);
      const line = ast.getLineAndCharacterOfPosition(conflicts[0].start ?? 0).line + 1;
      warnings.push(
        `${source.path}:${line} 存在重复声明或导出冲突，停止经该模块及其依赖方推断导入调用；请核对显式导出和同名符号。`,
      );
    }
    typeOnlyUses.set(
      source.path,
      diagnostics
        .filter((d) => [1361, 1362].includes(d.code))
        .map((d) => ({ start: d.start ?? 0, end: (d.start ?? 0) + (d.length ?? 0) })),
    );
  }
  const ambiguityCache = new Map<string, boolean>();
  const hasAmbiguousDependency = (file: string) => {
    if (ambiguityCache.has(file)) return ambiguityCache.get(file)!;
    const queue = [file],
      seen = new Set<string>();
    for (let i = 0; i < queue.length; i++) {
      const current = queue[i];
      if (seen.has(current)) continue;
      seen.add(current);
      if (ambiguousModules.has(current)) {
        ambiguityCache.set(file, true);
        return true;
      }
      queue.push(...(moduleDependencies.get(current) ?? []));
    }
    ambiguityCache.set(file, false);
    return false;
  };
  for (const source of sources) {
    const ast = asts.get(filename(source));
    if (!ast || invalid.has(source.id)) continue;
    const walk = (node: ts.Node, parentOwner: string) => {
      const owner = owners.get(node) ?? parentOwner;
      if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
        const symbol = checker.getSymbolAtLocation(node.expression);
        const alias = symbol && Boolean(symbol.flags & ts.SymbolFlags.Alias);
        let importedFrom: string | undefined;
        for (const declaration of symbol?.declarations ?? []) {
          let ancestor: ts.Node | undefined = declaration;
          while (ancestor && !ts.isSourceFile(ancestor)) {
            if (ts.isImportDeclaration(ancestor) && ts.isStringLiteral(ancestor.moduleSpecifier)) {
              importedFrom = resolve(source.path, ancestor.moduleSpecifier.text);
              break;
            }
            ancestor = ancestor.parent;
          }
        }
        const typeOnly =
          (typeOnlyUses.get(source.path) ?? []).some(
            (r) => r.start <= node.expression.getStart(ast) && r.end >= node.expression.getEnd(),
          ) ||
          symbol?.declarations?.some((d) => {
            if (ts.isImportSpecifier(d)) return d.isTypeOnly || Boolean(d.parent.parent.isTypeOnly);
            if (ts.isImportClause(d)) return d.isTypeOnly;
            return false;
          });
        const binding =
          symbol && !typeOnly && (!alias || (importedFrom && !hasAmbiguousDependency(importedFrom)))
            ? alias
              ? checker.getAliasedSymbol(symbol)
              : symbol
            : undefined;
        const target =
          binding && Boolean(binding.flags & ts.SymbolFlags.Value)
            ? binding.declarations
                ?.filter((d) => alias || d.getSourceFile() === ast)
                .map((d) => declarations.get(d))
                .find(Boolean)
            : undefined;
        if (target) edge(owner, target, 'calls', source, refAt(source, ast, node));
        else if (typeOnly)
          warnings.push(
            `${source.path}:${refAt(source, ast, node).line} 调用 ${node.expression.text} 只有类型绑定，不能作为已解析的值调用。`,
          );
        else if (alias)
          warnings.push(
            `${source.path}:${refAt(source, ast, node).line} 调用 ${node.expression.text} 未绑定到已支持的完整声明；请补读导出、来源范围或包装器。`,
          );
      }
      ts.forEachChild(node, (child) => walk(child, owner));
    };
    walk(ast, `file:${source.path}`);
  }
  return { nodes, edges, warnings };
}
