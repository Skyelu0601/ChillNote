# ChillScript 全自动零预算增长引擎 (`scripts/growth/`)

本目录与线上正式服务 `server/` 完全物理隔离，所有音视频拉取、本地 Whisper 转写、轮播卡片渲染及 Upload-Post 矩阵发布均在本地运行（**转写 API 成本为 $0**，不消耗正式服额度与 IP）。

## 核心能力（一套流水线，双端同时铺量）

1. **原话轮播矩阵（`podcast-receipts` 模式）**：自动监控英文创作者与 AI 赛道播客/长访谈 RSS，提取一字不差的高密度原话 + 精确时间戳 + 全文总字数，自动渲染 `1080×1350` 高清轮播卡片（PNG）。
2. **爆款口播 X 光解剖（`script-xray` 模式）**：针对 3 分钟以内的短视频（TikTok / Instagram Reels / YouTube Shorts），自动计算总时长、精确字数、每分钟语速（WPM）、前 3 秒钩子字数，并按时间轴排布完整逐字稿。
3. **Upload-Post 矩阵自动发布（`upload_post_client.py`）**：
   - 自动识别你在 Upload-Post 绑定的账号（Profile）与已连接的平台（TikTok Photo Mode、Instagram Carousel、Threads、X、LinkedIn 等）。
   - 主贴保持 100% 纯干货原话，同时利用 `first_comment` 在发帖瞬间自动抢一楼首评引导 ChillScript，避免主贴降权。
   - 本地台账 `output/growth/ledger.json` 自动记录已处理与已发布内容，永不重复发帖。
4. **官网程序化 SEO 长尾页自动上线（`--write-seo` + `publish_seo_pages.py`）**：
   - 每次提取的精确时间戳原话与节目元信息自动写入 `website/src/data/transcripts/`，由 Next.js 自动生成 `/transcripts/[slug]` 静态检索页并加入 `/sitemap.xml`。
   - `python3 scripts/growth/publish_seo_pages.py --push` 会在构建验证通过后，**仅隔离提交并推送 `website/src/data/transcripts/*.json`**（绝不触碰工作区其他未提交代码），自动触发 Vercel 上线新文章。
   - 随时运行 `python3 scripts/growth/seo_status.py --check-live` 可一键查看本地与线上已收录的 SEO 工具页和播客文章数量。

## 首次配置（仅需 1 次）

打开仓库根目录下的 `.env.growth.local`（已被 `.gitignore` 保护，不会上传到 GitHub），填入你的 Upload-Post API Key：

```dotenv
UPLOAD_POST_API_KEY=在这里粘贴你的密钥
UPLOAD_POST_USER=
UPLOAD_POST_PLATFORMS=
```

验证账号与已绑定平台连接：

```bash
python3 scripts/growth/upload_post_client.py --list-profiles
```

## 常用命令

```bash
# 1. 自动从 feeds.json 抓取 1 期最新未处理节目 -> 本地转写 -> 渲染轮播图 -> 同步官网 SEO 数据 -> Upload-Post 自动发布
python3 scripts/growth/pipeline.py --limit 1 --write-seo --publish

# 2. 指定任意单条 TikTok / Instagram Reel / YouTube / 播客链接直接生成并发布
python3 scripts/growth/pipeline.py --url "https://..." --write-seo --publish

# 3. 针对本地已下载的 MP3/MP4 文件直接跑转写与出图
python3 scripts/growth/pipeline.py --audio-file "/path/to/episode.mp3" --creator "Creator Name" --title "Episode Title"
```

## 后续扩展多账号矩阵

当你新增第 2、第 3 个垂直矩阵账号并绑入 Upload-Post 的不同 Profile 后，只需在 `scripts/growth/feeds.json` 的 `profiles` 中新增对应 `upload_post_user`，并在 `sources` 中把不同赛道的播客/频道指向对应的 `profile_key`，流水线即可按赛道全自动分流投递。
