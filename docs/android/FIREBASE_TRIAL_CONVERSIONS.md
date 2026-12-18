# Android 试用转化与 Google Ads

Android 使用 Firebase Analytics 上报 `start_trial`，用于 Google Ads 获取试用用户。
Firebase 使用与推送相同的四项本地 / CI 配置，见 [Firebase 推送配置](FIREBASE_PUSH_SETUP.md)。
构建时生成 Firebase 所需资源（包括 `google_app_id`），不提交 `google-services.json`。

## 触发条件

- 只在 RevenueCat 新购买成功回调内检查 `pro` 权益。
- 权益必须有效、属于当前购买商品、来源为 Google Play，且 `periodType == TRIAL`。
- 不以付费墙是否展示免费试用判断；取消、失败、待付款、普通付费、恢复购买及权益刷新均不生成事件。
- Debug 构建关闭 Analytics 采集；Release 排除 RevenueCat sandbox 订单。
- 同一购买 token 在本机持久化去重。token 仅用于本地 SHA-256 去重，不上报。
- 事件仅附带商品 ID，不上报账号、邮箱、订单 token 或笔记内容。SDK 仍会采集标准安装与应用使用事件。
- 缺少 Firebase 配置时不采集；上报失败不能中断购买成功处理。
- 未配置 RevenueCat 时的旧 BillingClient 备用路径缺少可靠试用状态，故不猜测或生成试用转化。

本机去重不能保证卸载重装后的全局唯一性，也不能保证离线队列最终成功送达。
这里不补报旧试用，也不替代 RevenueCat 服务端的订阅收入统计。

## 上线与控制台步骤

1. 发布包含这些改动且带有 Firebase / RevenueCat 配置的 Android 版本。
2. 在 Firebase 项目中确认已启用 Google Analytics，且 Android 数据流包名为 `com.sponteoai.chillscript`。
3. 将该 Analytics 属性与正确的 Google Ads 账号关联。此操作在控制台完成，代码无法代替。
4. 真实用户完成一次试用后，确认 Analytics 收到 `start_trial`，将其标记为关键事件。
5. Google Ads → Goals → Conversions → 新建应用转化 → Google Analytics，导入该 Android 数据流的 `start_trial`，设为 Primary。
6. App 广告系列 → Settings → Bidding → In-app actions，选择 `start_trial`。目标成本按每次试用计算，不能沿用每次安装成本。

关联或标记后，Google 的同步可能需要 24–48 小时。不要把现有 Google Play purchases 转化改名成 `start_trial`。
切换优化目标前，应确认事件真实到达并设置合理预算；此代码改动不修改线上广告系列或预算。

## 验证边界

`TrialStartTrackerTest` 覆盖去重、非试用/失效/不匹配权益、非 Play 商店、测试订单及上报失败。
`assembleDebug` 检查 SDK 与应用集成可编译；测试订单被刻意排除，不能用于证明生产 Ads 归因已经工作。
生产验收还需在发布后确认真实 `start_trial` 在 Analytics 和 Google Ads 中出现。

参考：[Firebase 资源配置](https://firebase.google.com/docs/projects/multiprojects)、
[RevenueCat 权益状态](https://www.revenuecat.com/docs/customers/customer-info)、
[Google Ads 应用转化](https://support.google.com/google-ads/answer/6255257?hl=en)。
