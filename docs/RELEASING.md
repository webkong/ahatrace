# Release preparation and installation

This document covers the first GitHub draft and installation of a prepared archive. Maintainer steps are in Chinese; the installation commands below work for English and Chinese readers.

## 发行准备

发布前必须逐项审查并提交所有功能和发行改动，不要只给旧提交打标签。本地工作区未提交时只能演练候选资产；远程发行工作流要求干净的已审查提交。GitHub 仓库的实际所有者、仓库名、可见性和权限需事先确认；`OWNER/REPO` 在本文中仅是待替换的占位符，不表示仓库已经存在。先检查本地远程及目标仓库，再决定是否需要创建仓库或配置 `origin`。

发行准备只生成本地资产，不创建仓库、提交、推送、打标签或发布 npm。远程推送、创建草稿和公开发布分别按授权执行。草稿和远程工作流通过也不代表已经公开发布。

## Install a prepared archive

Requires Node.js **22.12 or later** and npm. Obtain these four files from the actual release channel and keep them together: `ahatrace-1.0.0.tgz`, `SHA256SUMS`, `release-manifest.json`, and `RELEASE_NOTES.md`. Verify all three files listed in `SHA256SUMS` before installing. A checksum downloaded alongside the files detects corruption, but by itself does not authenticate the publisher.

### macOS or Linux (bash)

In the directory containing the four files:

```bash
if command -v sha256sum >/dev/null 2>&1; then
  sha256sum -c SHA256SUMS
else
  shasum -a 256 -c SHA256SUMS
fi
```

Continue only when every listed file reports `OK`:

```bash
install_prefix="$HOME/.local/share/ahatrace"
npm install --prefix "$install_prefix" --omit=optional --ignore-scripts --no-audit --no-fund "$PWD/ahatrace-1.0.0.tgz"
node "$install_prefix/node_modules/ahatrace/bin/ahatrace.mjs" install-skill
node "$install_prefix/node_modules/ahatrace/bin/ahatrace.mjs" doctor
```

### Windows (PowerShell)

In the directory containing the four files, verify each file and stop if any check fails:

```powershell
foreach ($name in @('ahatrace-1.0.0.tgz', 'release-manifest.json', 'RELEASE_NOTES.md')) {
  $escaped = [regex]::Escape($name)
  $lines = @(Get-Content .\SHA256SUMS | Where-Object { $_ -match "^[0-9A-Fa-f]{64}  $($escaped)$" })
  if ($lines.Count -ne 1) { throw "Missing or duplicate checksum: $name" }
  $actual = (Get-FileHash -LiteralPath (Join-Path (Get-Location) $name) -Algorithm SHA256 -ErrorAction Stop).Hash
  if ($actual -ne $lines[0].Substring(0, 64)) { throw "SHA256 mismatch: $name" }
  Write-Host "$name OK"
}
```

Then install:

```powershell
$installPrefix = Join-Path $env:LOCALAPPDATA 'AhaTrace'
$archive = Join-Path (Get-Location) 'ahatrace-1.0.0.tgz'
npm install --prefix $installPrefix --omit=optional --ignore-scripts --no-audit --no-fund $archive
if ($LASTEXITCODE -ne 0) { throw 'AhaTrace installation failed' }
$ahatrace = Join-Path $installPrefix 'node_modules/ahatrace/bin/ahatrace.mjs'
node $ahatrace install-skill
if ($LASTEXITCODE -ne 0) { throw 'Skill installation failed' }
node $ahatrace doctor
```

The default installer targets Codex and respects `CODEX_HOME`. To choose another location, pass `--agent claude-code`, `--agent agents`, or `--target <skills-parent-directory>` after `install-skill`. Add `--uninstall` with the same location options to remove the link; it does not remove an unrelated skill. Keep the installation directory and downloaded archive: the Skill links to the installed runtime, and npm may refer back to the local archive during later changes. Start a new agent session in the project to analyze. `doctor` reports runtime availability, not a completed visual review.

The archive includes the compiled CLI, complete Skill and offline HTML template. Core commands require neither a source checkout nor development dependencies. `guide` works without a browser and records the skipped browser checks. Actual font inspection with `finalize` and PNG previews require the optional `@playwright/test` package and Chromium; they are not installed by the initial command. To add them explicitly in bash:

```bash
npm install --prefix "$install_prefix" --no-save --ignore-scripts --no-audit --no-fund '@playwright/test@^1.58.2'
node "$install_prefix/node_modules/@playwright/test/cli.js" install chromium
```

Or in PowerShell:

```powershell
npm install --prefix $installPrefix --no-save --ignore-scripts --no-audit --no-fund '@playwright/test@^1.58.2'
if ($LASTEXITCODE -ne 0) { throw 'Playwright installation failed' }
node (Join-Path $installPrefix 'node_modules/@playwright/test/cli.js') install chromium
```

These optional commands download the package and browser. Linux may also need Playwright's system dependencies. Installation and CLI details are in [the usage guide](USAGE.md).

## 本地准备与验收

在源码目录检查待提交内容和目标版本，确认改动范围与来源；不要把本机配置、凭据、日志、缓存或测试产物加入提交。准备环境后运行：

```bash
git status --short
git diff --check
npm ci
npx playwright install chromium
npm run check
npm run test:skill -- --require-browser
npm run test:cli
npm run test:e2e
npm run test:e2e:production
npm run demo:export
npm run test:delivery
npm run format:check
npm run release:prepare
npm run test:release -- --archive dist-release/github/ahatrace-1.0.0.tgz --require-browser
```

Linux 缺少浏览器系统库时，可按需执行 `npx playwright install --with-deps chromium`。`release:prepare` 在 `dist-release/github/` 生成以下资产；安装验收必须读取其中同一个 `.tgz`，不能在测试时另打包一个不同归档：

| 资产                    | 用途                                                     |
| ----------------------- | -------------------------------------------------------- |
| `ahatrace-1.0.0.tgz`    | 含编译 CLI、完整 Skill 和离线 HTML 模板的安装包          |
| `SHA256SUMS`            | 其他三个文件的 SHA256 校验值                             |
| `release-manifest.json` | 发行资产清单                                             |
| `RELEASE_NOTES.md`      | 新用户版本说明，来源为 [v1.0.0 说明](releases/v1.0.0.md) |

GitHub 的标签源码归档由 GitHub 提供，不作为上述安装资产重新构建。检查安装包内容、版本与校验值，并查阅本地验收结果；本地通过不代表远程三系统工作流已通过。源代码、完整检查及验收要求见[测试文档](VERIFICATION.md)。

## 审核提交、标签与草稿

1. 确认真实 `OWNER/REPO`、可见性、访问权限和 Git 远程；占位符必须替换为已确认值。检查 `git status --short`、提交差异、依赖锁、发行白名单和资产。提交前轮及本轮已审查的文件，保留无关工作。记录完整的已审查提交 SHA，并确认它位于 `main`、版本与 `v1.0.0` 一致。
2. 获得远程操作授权后，把该提交推送到目标仓库 `main`。针对同一已审查 SHA 创建注释标签 `v1.0.0`，先验证标签指向和 `main` 祖先关系，再推送标签。不得移动已有的已发布标签或使用未审查工作区内容。
3. 推送 `v*` 标签触发发布工作流；也可在标签已存在时手动运行 `release.yml`，填写 `tag=v1.0.0` 和完整 `expected_sha`。手动重试前先检查已有运行和草稿，避免重复操作。工作流核对版本及 `main` 祖先关系，运行检查、浏览器验收，并在 Linux、macOS、Windows 安装验证同一归档；这些门禁通过后才创建草稿 Release，不发布 npm。
4. 在实际仓库的 Actions 页面查看各项运行结果，在 Releases 页面确认草稿、标签、提交 SHA 和四个资产。流水线固定同一个 Actions artifact ID 和原始归档 SHA256，安装前后均核对，并在上传后检查 GitHub 返回的四份资产摘要和大小。下载资产，按上面的步骤再次核对 SHA256，并核对版本说明和安装效果。草稿检查成功不代表对外发布。
5. 经明确授权并完成人工审核后，由维护者在 GitHub 草稿页面选择发布。发布后再次核对标签、公开页面及下载；再以实际发布日期在后续提交更新 `CHANGELOG.md`，不要为改日期移动已发布标签。

创建草稿前后会通过 GitHub API 重新解析远端标签（包括注释标签）并核对提交与远端 `main` 关系，避免只信任验收开始时的本地引用。远端查询与创建并非原子操作；创建仓库后应配置发行标签规则，限制 `v*` 标签更新和删除，人工发布前仍需再次核对。若创建后检查失败，草稿保持未公开，维护者必须处理该失败，不能直接点击发布。

手动运行提供的 `expected_sha` 用于绑定维护者确认的提交；标签推送路径使用触发事件的 SHA，只能证明本次运行与该事件一致。是否完成代码审查仍由推送标签前的人工流程和仓库规则负责，机器门禁不能代替审查。已有 Release 的检查会成功分页查询后才判断不存在，API 错误直接停止；并发手动创建仍须维护者协调。

## 失败、撤回与修订

门禁失败时先查看 Actions 日志并修复原因；若中途已有草稿，检查它是否缺少资产并保持未公开。工作流发现该标签已有 Release 时会失败退出，不覆盖既有资产；由维护者审核后再决定如何处理草稿或重试。提交变化需要重新审核、重新准备并验证对应资产，不能把旧归档与新标签混用。

未公开的草稿可由有权限的维护者删除或修订；标签是否保留或删除需先确认使用情况和授权。若内容已经公开，删除 Release、改成草稿或删除标签都无法撤回已下载的副本；应保留问题记录，通知受影响用户并按需要发布经过新审核和新版本号的修订。不要覆盖已公开资产或移动已发布标签来伪装原版本从未存在。
