# A 版英文设计对齐预览

只生成总览供设计审阅，不生成商店上传用的逐张图片、不展开多语言、不上传。

- `a-aligned-brand-v1.png`：按原 A 对齐的英文标题、品牌名、功能标签与版式；下方界面展示沿用原 A 生成稿，仅用于视觉对照。
- `a-real-ui-review-v1.png`：相同标题与版式，换成用户的真实 iOS 截图。原 A 生成稿重画过界面间距，因此真实截图的内部间距、显示范围不完全相同；不能称为逐像素复刻。
- `a-reference-comparison-v1.jpg`：上方原 A，下方新版设计对齐预览。
- `a-aligned-brand-v1-colors.json`：每个标题文字片段的颜色与边界记录。

用色逐项：第 1 张标题全黑；第 2 张只有最后句号蓝；第 3 张仅最后句号蓝，其他标题白；第 4 张只有 next 与最后句号蓝，idea 黑；第 5 张 Ready.、Set. 白，Record. 蓝。品牌浅底黑蓝、黑底全白，第 1 张蓝底 Script 使用较深蓝色。

各行字号、位置、界面宽度、起始高度与圆角在 `../a-reference-layout.json` 单独记录；预览使用 macOS SF Condensed Black 与 Times New Roman Bold。字体来自本机，无法确定原生成稿字体名称，字形仍可能略有差别。

重新制作：`python3.12 store/screenshots/preview_a.py`。请先认可设计，再把逐词用色与逐行排版接入正式多语言生成工具；目前 `generate.py` 仍是暂停的第一轮草稿版，不是这张预览的正式生成器。
