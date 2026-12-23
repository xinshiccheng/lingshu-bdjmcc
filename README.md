# 北斗影院 · 灵枢插件（bdjmcc）

给 [灵枢 Lingshu](https://github.com/kongtong9527/Lingshu-releases) iOS 客户端写的北斗影院（www.bdjmcc.com）专属插件：在灵枢里浏览连续剧、电影、动漫、综艺，搜索片名，进详情看简介、演职员与剧集列表。

- 插件 id：`bdjmcc`
- 版本：`1.0.0`
- 内容分级：`suggestive`（站点含成人分类，插件只暴露 连续剧/电影/动漫/综艺 四个常规分类）
- 最低运行时契约：`1.7.0`

## 文件清单

| 文件 | 用途 |
| --- | --- |
| `bdjmcc.plugin.js` | 插件本体（单文件，自包含） |
| `manifest.json` | 仓库索引，App「添加仓库」时读取 |
| `_fixtures/` | 合成页面快照，仅用于本地回归解析逻辑 |

## 已实现的能力

| 入口 | 说明 |
| --- | --- |
| 发现页 | 连续剧、电影、动漫、综艺 四个分区，每区取首页前 12 条 |
| 目录页 | 四个分类分页浏览（`/list/{分类id}/{页码}.html`） |
| 搜索 | 先尝试站内搜索入口，不可用时退化为四个分类首页按片名过滤 |
| 详情 | 标题、封面、简介、类型/地区/年份/主演/导演、全部剧集（按线路分组） |
| 播放 | 解析播放页里的 m3u8/mp4 直链；页面只有正版外链时明确报错 |

## 安装（自建仓库）

1. 在 GitHub 新建 **public** 仓库（本仓库即 `lingshu-bdjmcc`）。
2. 仓库根目录放 `bdjmcc.plugin.js` 与 `manifest.json`。
3. manifest 的 raw 地址：

   ```text
   https://raw.githubusercontent.com/<你的用户名>/lingshu-bdjmcc/main/manifest.json
   ```

4. 灵枢 App →「插件」→ 右上角「仓库」→「添加仓库」→ 粘贴 raw 地址 → 确认。
5. 安装「北斗影院」。

## 解析思路

站点是服务端渲染的影视站，没有公开 API：

- 列表页：`/list/{分类id}/{页码}.html`
- 详情页：`/v/{影片id}.html`
- 播放页：`/p/{影片id}/{线路}/{集数}.html`

插件不绑定具体模板 class，以 `href` 里的 `/v/`、`/p/` 链接作为锚点提取条目与剧集，模板小改版时容错更高；封面按 `data-original` → `data-src` → `src` 顺序取，自动跳过 `load.gif` 占位图。

## 本地验证

```bash
npm i -g lingshu-runtime

cd lingshu-bdjmcc
lingshu test bdjmcc --dir .
lingshu manifest --check bdjmcc --dir .

# 合成页面回归（不依赖源站）
lingshu run bdjmcc list --dir . --fixture _fixtures/list.html
lingshu run bdjmcc detail "http://www.bdjmcc.com/v/A0TEST1.html" --dir . --fixture _fixtures/detail.html
lingshu run bdjmcc play "http://www.bdjmcc.com/p/A0TEST1/1/1.html" --dir . --fixture _fixtures/play.html

# 在线（需能访问源站）
lingshu run bdjmcc list --dir .
lingshu run bdjmcc search "嫁金钗" --dir .
lingshu run bdjmcc detail "http://www.bdjmcc.com/v/A0KVX8Y07cgji.html" --dir .
```

## 已知限制

- **作者侧未能在线回归**：编写时源站对机房/海外出口 IP 全路径返回 `HTTP 503`（Envoy `upstream connect error`），只能按站点已知 URL 形态与通用影视站结构编写，并用合成页面验证解析。国内家宽/移动网络可正常打开，若你的网络下有条目解析不到，请把页面「查看源代码」片段发来，按真实 class 补锚点。
- 播放页多数只有「百度视频 / 优酷 / 爱奇艺 / 腾讯视频」正版平台外链，站内不一定有 m3u8。插件只在页面里确实出现 m3u8/mp4 时才返回播放地址，否则提示改用浏览器打开正版入口。
- 分类 id（`A051pCM47kBg2` 等）来自站点导航，站点改版后可能变化；变化时只需改插件顶部 `KIND_PATH`。
- 数据与版权归北斗影院及对应内容方所有，插件只做页面数据整理，不缓存、不转存任何视频。

## 免责声明

本项目是非官方第三方插件，与北斗影院、灵枢均无隶属关系。使用前请确认你所在地区访问该站点、观看其中内容的合法性，并遵守站点条款。插件按「现状」提供，不对站点可用性、内容合法性或播放质量作任何担保。
