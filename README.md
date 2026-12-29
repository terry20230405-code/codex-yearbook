# Codex Yearbook · Codex 年度报告

用一条命令，把你电脑上的 Codex 会话变成一本可以翻页的中文年报。想知道哪天最忙、常在哪个时段写代码，或者今年说了多少次「继续」？翻到最后一页，还可以揭晓年度称号。

A local, interactive year in review for Codex. Generates a standalone HTML report in Chinese. No API key, server, telemetry or npm install. Unofficial community project.

![虚构数据演示，包含封面、活跃日历、月份统计和年度称号](preview.png)

## 生成你的报告

安装 [Node.js 24 LTS 或更新版本](https://nodejs.org/)。从 GitHub 的 **Code → Download ZIP** 下载并解压，在包含 yearbook.mjs 的文件夹打开终端，运行

~~~sh
node yearbook.mjs
~~~

用浏览器打开 output 文件夹中的 HTML。HTML 已包含完整正文；手机文件预览即使禁用 JavaScript，也可以向下滚动阅读。支持 JavaScript 时启用翻页，手机采用直接切换，桌面保留翻页动画。默认统计本地时区的今年，并显示识别出的仓库名称和工作目录名称，支持方向键、点击和左右滑动。已存在的报告不会被覆盖，可通过 --out 指定新文件名。

## 直接交给 Codex

复制下面这段话给能访问本地会话目录的 Codex 即可。也可以自行检查代码后运行。

> 请下载 https://github.com/terry20230405-code/codex-yearbook 到本地新目录，检查 Node.js 版本和源码，运行 node yearbook.mjs 为我生成今年的年度报告。使用默认设置，按本机保存的项目名称生成报告，并将普通会话单独统计。只在本机处理。不要上传日志或生成结果。完成后给我 HTML 文件路径。

## 更多用法

~~~sh
# 只看虚构演示，不读取本机日志
node yearbook.mjs --demo

# 指定年份、封面昵称和输出位置
node yearbook.mjs --year 2026 --name Alex --out output/alex.html

# 指定本地会话目录
node yearbook.mjs --dir "./sessions"

# 可选，用匿名项目编号生成适合分享前检查的版本
node yearbook.mjs --anonymous-projects --out output/anonymous.html
~~~

默认扫描 CODEX_HOME 下的 sessions，未设置时使用用户主目录下的 .codex/sessions。Windows 用户可在资源管理器输入 %USERPROFILE%\.codex\sessions。其他设备、云端和已删除的记录不会自动补齐。指定 --dir 时，仅在该目录名为 sessions 时读取同级的本机项目资料，避免混入本机其他目录的项目归属。

## 数据与隐私

- 逐行读取 .jsonl 和 .jsonl.zst。同一文件中优先使用 UserMessage 完成事件，再补入带回合 ID 的旧版 user_message。相同回合只计一次。只有旧版事件时也支持无 ID 消息。混合日志中无法关联回合的旧消息可能漏计。过滤已识别的子智能体和自动审核。
- 项目优先读取本机 Codex 的项目名称、项目根目录和会话归属，包括 ChatGPT 项目的可读名称。支持当前的 state_5.sqlite / .codex-global-state.sqlite，以及旧版 .codex-global-state.json；仅以只读方式查询项目资料，不读取数据库中的聊天原文。资料不可用时，继续使用日志中 Git 的 repository_url，再向上查找本地工作目录的 .git 与 origin 信息。向上查找不会越过 Codex 普通会话的目录边界，避免把容器仓库当成项目。子目录、同一远端仓库的不同检出目录及 worktree 归入同一个仓库项目；不同仓库或路径即使同名也分别统计，并添加数字后缀区分。没有仓库信息的普通目录作为“工作目录”统计。
- 普通会话与项目资料缺失分别统计。已保存项目归属的会话按真实名称归类；未关联项目的 Codex 日期目录（Codex/YYYY-MM-DD/...）会话，以及本机标记为未选择项目的会话，计为普通会话，不再把 work、ze 等会话目录名当成项目。确实缺少项目资料时才显示缺失数量，不将 ChatGPT 内部项目 ID 当成可读名称。这些消息仍计入全年总数。项目识别不会根据聊天内容猜测主题，也不会递归搜寻聊天目录中的所有仓库；仅存在于附件、下载或工具命令中的项目可能无法关联。已移动或删除的目录若缺少日志仓库信息，只能按原工作目录回退或归为未关联。
- 默认将识别出的仓库名称或工作目录名称写入报告；使用 --anonymous-projects 可改为项目编号。旧版 --show-projects 参数仍兼容，同时使用时匿名选项优先。报告不写入完整路径、远端地址或凭据。名称优先使用 Codex 中保存的项目名称；仓库信息作为后备，无 origin 的本地仓库使用仓库根目录名。项目改名或会话重新归类后，使用本机当前保存的名称与归属。分组只在本机读取元数据，不执行 Git 命令或联网；本地工作目录中后来变更的仓库信息可能与历史不同。
- 常用词采用预设中英文词表，按包含该词的消息数统计。称号按时段、用词、连续天数和已识别项目数匹配。
- Token 按每份有用户消息的日志估算。用年内最后一次累计值减去上一年末的基线，负数按零处理，缓存已包含在输入中。继承历史、统计缺失及计数重置可能影响结果。费用计算器只提供自填单价估算。
- 生成器不发送网络请求。HTML 不包含聊天原文，但默认包含项目名称，以及昵称、活跃日期、模型标签和其他汇总信息。分享前请检查。请勿在 Issue 中粘贴私人日志。

## 开发

运行 `node --test test.mjs`。解析和词表在 yearbook.mjs，项目归属识别在 projects.mjs，本机项目资料读取在 project-index.mjs，正文与称号规则在 report.mjs，排版与交互动画在 template.html。请使用虚构数据复现问题。仓库采用文件白名单，新增源码时请同步更新 .gitignore。

MIT · 非 OpenAI 官方项目。
