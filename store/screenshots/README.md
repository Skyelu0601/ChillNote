# ChillScript 商店截图

统一替代旧 iOS 与 Android 截图生成器。采用已选 A 版：蓝、暖白、黑交替；保留品牌名、重点词和标点的独立用色；原始界面不重绘。顺序为珊瑚色封面、收藏、转录、AI Skills、Chillo、提词录制。封面插画与文字独立，方便多语言复用。简繁中文与日语不添加句号。中文、日文与韩文大标题使用思源黑体 Heavy，每个标题块使用相同字号，按最长一行统一适配，字距略微增加；校验保证相邻标题和封面说明至少有 8 个设计像素的间隔。

## 生成

在仓库根目录运行（本机 Python 3.12 已有 Pillow）：

```bash
python3.12 store/screenshots/generate.py --platform both
python3.12 store/screenshots/generate.py --platform ios --language zh-Hans
python3.12 store/screenshots/generate.py --platform android --language en
```

- `copy.json`：英语、简繁中文、日语、韩语、德语、法语、西班牙语、葡萄牙语，共 9 套；所有新增标题和功能标签均从该资源读取。
- 西语共用于西班牙与拉美，葡语共用于巴西与葡萄牙；英语 App Store 四地区共用。
- 支持 `--android-chat /绝对路径/真实截图.png` 替换 Android Chillo 素材。
- `--output-root` 可指定其他本地导出目录。仅覆盖新工具固定的 01–06 文件，不清空任意用户目录。
- 输入素材以脚本位置定位，与运行目录无关。缺少任一平台素材时先报错，不用 iOS 图替代 Android 图。
- 中日韩大标题字体随工具保存在 `assets/fonts/`，附 SIL Open Font License；功能标签、封面说明与其他语言仍使用 macOS 系统字体。其他机器需相同系统字体和 Pillow。

## 产物

- `output/app-store/<locale>/`：1290×2796、RGB PNG，供 iPhone 6.9 英寸截图组使用。
- `output/google-play/<locale>/images/phoneScreenshots/`：1080×1920、RGB PNG，兼容 Fastlane Supply 目录结构。
- `output/previews/<ios|android>/<language>.png`：每种语言六张总览。
- `output/previews/<ios|android>/all-languages.jpg`：全语言总览。
- `output/previews/<ios|android>/validation.json`：标题边界、字号、界面裁切范围与来源文件摘要。

尺寸依据：[Apple 截图规格](https://developer.apple.com/help/app-store-connect/reference/app-information/screenshot-specifications/)、[Google Play 截图规格](https://support.google.com/googleplay/android-developer/answer/9866151)。输出无透明通道。平板与其他设备截图不在本次范围内。

## Duo 素材

- [适配核对图](design-review/iphone-duo/adaptation/)：`note-open.png` 与 `note-closed.png`，分别记录展开、折叠状态的笔记界面；从根目录 `output/ios-duo-adaptation/` 移入。
- [原始界面截图](source-captures/duo/)：供 Duo 截图生成器使用的内屏、外屏素材。
- [商店导出图](output/iphone-duo/)：已制作的商店图片、预览及上传记录。

## 上传

生成脚本只制作本地素材，不上传。预览确认后，使用现有上传入口，显式指定新版目录：

```bash
# store/app-store/ 内，VERSION 替换为目标 App Store 版本号
bundle exec fastlane ios upload_screenshots version:VERSION screenshots_path:../screenshots/output/app-store

# store/google-play/ 内，CODE 替换为 Internal testing 已存在的版本号
bundle exec fastlane android upload_screenshots version_code:CODE screenshots_path:../screenshots/output/google-play
```

上传会替换对应语言的线上手机截图，应先目视检查目标平台、语言和顺序。本次没有修改现有正式截图目录，也没有上传商店。

## 验证

```bash
python3.12 -m unittest discover -s store/screenshots -p 'test_*.py'
python3.12 store/screenshots/validate.py
```

验证实际文件尺寸、色彩模式、六张顺序、语言完整性、地区共用图片和标题边界，并校验源截图未变化。不能替代母语审校或商店审核。
