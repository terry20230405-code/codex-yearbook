# Codex Yearbook · Codex 年度报告

用一条命令，把你电脑上的 Codex 会话变成一本可以翻页的中文年报。想知道哪天最忙、常在哪个时段写代码，或者今年说了多少次「继续」？翻到最后一页，还可以揭晓年度称号。

A local, interactive year in review for Codex. Generates a standalone HTML report in Chinese. No API key, server, telemetry or npm install. Unofficial community project.

![虚构数据演示，包含封面、活跃日历、月份统计和年度称号](preview.png)

## 生成你的报告

安装 [Node.js 24 LTS 或更新版本](https://nodejs.org/)。从 GitHub 的 **Code → Download ZIP** 下载并解压，在包含 yearbook.mjs 的文件夹打开终端，运行

~~~sh
node yearbook.mjs
~~~

用浏览器打开 output 文件夹中的 HTML。默认统计本地时区的今年，支持方向键、点击和左右滑动。已存在的报告不会被覆盖，可通过 --out 指定新文件名。

## 直接交给 Codex

复制下面这段话给能访问本地会话目录的 Codex 即可。也可以自行检查代码后运行。

> 请下载 https://github.com/terry20230405-code/codex-yearbook 到本地新目录，检查 Node.js 版本和源码，运行 node yearbook.mjs 为我生成今年的年度报告。使用默认匿名项目名，只在本机处理。不要上传日志或生成结果。完成后给我 HTML 文件路径。

## 更多用法

~~~sh
# 只看虚构演示，不读取本机日志
node yearbook.mjs --demo

# 指定年份、封面昵称和输出位置
node yearbook.mjs --year 2026 --name Alex --out output/alex.html

# 指定本地会话目录
node yearbook.mjs --dir "./sessions"

# 可选，显示真实目录末级名称，分享前请检查
node yearbook.mjs --show-projects --out output/personal.html
~~~

默认扫描 CODEX_HOME 下的 sessions，未设置时使用用户主目录下的 .codex/sessions。Windows 用户可在资源管理器输入 %USERPROFILE%\.codex\sessions。其他设备、云端和已删除的记录不会自动补齐。

## 数据与隐私

- 逐行读取 .jsonl 和 .jsonl.zst。同一文件中优先使用 UserMessage 完成事件，再补入带回合 ID 的旧版 user_message。相同回合只计一次。只有旧版事件时也支持无 ID 消息。混合日志中无法关联回合的旧消息可能漏计。过滤已识别的子智能体和自动审核。
- 项目按工作目录分组。默认仅写入编号，开启真实名称后同名目录会合并。常用词采用预设中英文词表，按包含该词的消息数统计。称号按时段、用词、连续天数和项目数匹配。
- Token 按每份有用户消息的日志估算。用年内最后一次累计值减去上一年末的基线，负数按零处理，缓存已包含在输入中。继承历史、统计缺失及计数重置可能影响结果。费用计算器只提供自填单价估算。
- 生成器不发送网络请求。HTML 不包含聊天原文，但包含昵称、活跃日期、模型标签和其他汇总信息。分享前请检查。请勿在 Issue 中粘贴私人日志。

## 开发

运行 `node --test test.mjs`。解析和词表在 yearbook.mjs，排版、动画与称号规则在 template.html。请使用虚构数据复现问题。仓库采用文件白名单，新增源码时请同步更新 .gitignore。

MIT · 非 OpenAI 官方项目。
