# Google Ads 试用与收入回传

## 数据链路

- 试用：Android 成功购买回调验证 RevenueCat 权益 → Firebase `start_trial` → Google Ads。
- 收入：Android 将 Firebase Analytics 的 `appInstanceId` 关联到 RevenueCat 客户 → RevenueCat Firebase 集成发送 `purchase` → GA4 → Google Ads。
- 免费试用为零收入；首次扣款（含试用转付费）、续费和非订阅购买由 RevenueCat 服务端发送。客户端不自行发送购买金额，以免重复计数或遗漏 App 未打开时的扣款。
- `appInstanceId` 必须来自 Firebase Analytics，不是 Firebase Installations ID、推送 token 或 Firebase App ID。不要改变既有账号系统和 RevenueCat App User ID。

## Android 实现

`FirebaseRevenueAttribution` 在 RevenueCat 初始化后、用户身份确认后（含购买前）读取 Analytics 标识并调用 `setFirebaseAppInstanceID`。异步结果只关联请求开始时的同一 RevenueCat 客户；账号切换后丢弃旧结果。

最多等待 1.5 秒后继续业务，标识缺失或 SDK 失败不能阻止购买。超时后的有效结果可以补关联，但不会重复启动购买。Debug 和 Firebase 配置缺失时不关联；失败后在下一次身份确认或购买前重试。标识不写入日志。

既有 `start_trial` 的真实试用判断和本机去重保持不变，详见 [试用转化](FIREBASE_TRIAL_CONVERSIONS.md)。RevenueCat 另发的 `rc_trial_start` 不再导入为第二份试用转化。

## 控制台目标配置

- GA4 属性：`552552914`；Android 数据流：`15628812822`，包名 `com.sponteoai.chillscript`。
- RevenueCat 项目：`projf930a6c7`；Google Play App：`app453c73f826`。
- RevenueCat → Integrations → Firebase → Google Analytics：Android Firebase App ID 与该数据流一致；Measurement Protocol API secret 仅保存在控制台，不能写入代码、仓库或报告。
- 收入使用 USD、Gross revenue（商店分成前），关闭 sandbox events 和额外的邮箱匹配。此收入不代表银行净到账；退款和税费另行核对。
- Google Ads 账号：`828-072-8017`。保留“美国”广告系列预算 $50/day、安装量优化和目标 CPI $1；2026-10-31 已按用户要求将目标用户改为 `Users likely to perform an in-app action`，参考动作选择 `ChillScript Android start_trial`，保存后重新打开设置确认。
- `first_open` 由 Firebase SDK 自动采集；Google Ads 已单独导入 `ChillScript Android first_open`，Secondary、One、30 天点击窗口、不使用金额、不包含在账户级目标。保留原 Google Play 安装转化作为安装优化来源，不将两者相加当作独立下载人数。
- 试用使用已有 `ChillScript Android start_trial`，按 One 计数、90 天点击归因窗口；不要新建重复试用转化。
- 收入从 GA4 导入 RevenueCat 的 `purchase`，设为 Secondary、Every、按事件金额计价，且不加入账户默认出价目标。不要将旧 Google Play purchases 与此事件相加。

以上为目标配置，保存状态与上线验证记录见下方。仅改代码不代表线上生效。

## 观察方式

广告系列列表已保存并应用列集 **ChillScript 试用与收入**，包含：

- **广告带来的试用**：All conversions，仅筛选 `ChillScript Android start_trial`。
- **广告带来的收入（RevenueCat）**：All conversion value，仅筛选 `ChillScript Android revenue (RevenueCat)`，Money 格式。
- **广告带来的首次打开**：All conversions，仅筛选 `ChillScript Android first_open`；统计 Google Ads 归因的首次打开，不是 Analytics 的所有来源首次打开总量。已保存并应用到上述列集。

三列沿用 Google Ads 广告互动日期口径，后续转化会回填；并非严格的逐用户 D14 队列报表。需要 D14 时单独限定获客批次与每位用户的观察时长。首次打开转化刚导入时为零不代表没有用户打开，也不承诺补回导入前的全部历史数据。

在 Google Ads 按 Conversion action 分开看试用和 RevenueCat 购买的 All conversions、All conversion value。安装量优化期间，次要收入动作不会进入普通 Conversions / Conversion value；不要直接把所有动作的金额相加。

- 每天：花费、安装、每次安装成本、归因试用次数、每次试用成本。
- 试用成熟后：成功付费人数、成熟试用转付费率、实际收入与 ROAS。
- 7 天试用年费：获客批次至少观察 10–14 天，再看 30 天退款及补收。D14 指每位用户获客后的 14 天，不是当天收入除以当天广告花费。
- Google Ads 归因窗口和回传限制不等同于无限期用户 LTV；不能承诺给历史无标识订单补齐归因。

## 验证与上线记录

- **2026-11-03 最新状态：1.3.5（29）已实查为 Google Play 正式可用，包含注册统计的当前代码仍保留；GA4 近期事件未发现 `sign_up`，未切换广告参考动作。用户要求只检查本次并删除自动监控；不再自动跟进或自动切换，广告保持暂停。具体证据见 [注册转化](FIREBASE_SIGNUP_CONVERSIONS.md)。**

- **2026-10-31 最新状态：用户要求暂停广告，已在 Google Ads 核实「美国」为 Paused。保持暂停，禁止自动恢复投放，只有用户后续明确授权才可启用。预算配置 $50/day 与目标 CPI $1 保留。继续跟进 1.3.4（28）上线和真实注册接收，确认后通知用户；注册转化导入/参考动作替换如满足先前条件，仅可在维持 Paused 的情况下进行。自然流注册可验证 GA4 接收，但不能证明 Google Ads 归因；不为验证而恢复投放。自动跟进规则已更新。**

- 2026-10-31：按用户要求，`YouTube channel subscriptions`（7860403408）与 `YouTube follow-on views`（7860379917）均由 Primary 改为 Secondary。保存后返回全部转化列表核实，两者 Action optimization 为 Secondary、Included in account-level goals 为 No。仅保留观察，不作为默认出价目标；未修改 App 广告系列预算、CPI 或参考动作。

- 2026-10-31 后续需求：用户选择安装量优化参考「新账号注册」，排除老账号登录。已补 `sign_up` 客户端实现并通过 Debug 构建与 18 项相关测试。用户随后授权发布，1.3.4（28）于北京时间 20:31 上传 Production 并成功提交审核（completed / rollout 1.0），Release 构建、R8、lintVital、签名校验通过；未确认上线，尚未切换 Google Ads。线上仍参考 `start_trial`。用户已授权新版上线且收到真实注册后切为 `sign_up`，保留 $50/day 与 CPI $1，自动跟进已更新。前置条件和边界见 [注册转化](FIREBASE_SIGNUP_CONVERSIONS.md)。

- 2026-10-31：`assembleDebug` 通过；`RevenueAttributionLinkTest` 与 `TrialStartTrackerTest` 共 8 项测试通过。
- 已确认 GA4 Android 数据流存在并在过去 48 小时收流量。
- 账号持有人已创建 `RevenueCat Android` Measurement Protocol API secret；RevenueCat Firebase 集成已保存，Android App ID 与 GA4 数据流一致，USD / Gross revenue，sandbox events 与 hashed email matching 关闭。尚无集成投递事件。
- Google Ads 已创建并复查 `ChillScript Android revenue (RevenueCat)`：Firebase `purchase`、Secondary、Every、90 天点击窗口，不包含在账户级目标；安装后窗口也为 90 天，动态金额缺失时默认 USD 0。
- 已核对既有 `ChillScript Android start_trial`（ID `7863778944`）：Firebase `start_trial`、不使用金额、One、安装后和点击窗口均为 90 天，保留其原有 Primary 与不包含在账户级目标的设置。
- Android 1.3.3（27）于北京时间 2026-10-31 09:35 提交 Production，Google Play Submission 31 显示 10:03 Published、Start full rollout。Release 构建、lintVital 和签名验证通过。
- 2026-10-31 配置首次打开归因时，Google Ads 三个专用指标均仍为零；设置已保存不等于真实试用和收入链路已验收成功。
- 发布后验收：真实客户具有 `$firebaseAppInstanceId`；RevenueCat 生产事件成功发送；GA4 收到金额/币种正确的 `purchase`；广告来源用户对应转化在 Google Ads 出现；核对同一笔订单没有多来源重复累计。免费试用事件不携带估算年费。

参考：[RevenueCat Firebase 集成](https://www.revenuecat.com/docs/integrations/third-party-integrations/firebase-integration)、[Google 应用转化](https://support.google.com/google-ads/answer/13823256)、[Measurement Protocol 归因限制](https://developers.google.com/analytics/devguides/collection/protocol/ga4/use-cases)。
