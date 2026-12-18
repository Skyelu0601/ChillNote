# Android 注册转化（1.3.5 已上线，待真实注册验收）

2026-10-31 用户选择将安装量广告的参考操作从试用改为**新账号完成注册**，不统计老用户登录。Firebase 标准事件名使用 `sign_up`，不是把现有 `start_trial` 改名。

## 实现

- 邮箱 OTP 验证成功、Google ID token 换取会话成功、Apple PKCE 换取会话成功后，在保存登录会话之后检查新账号。
- Auth 返回的 `user.created_at` 必须处于本次认证流程开始至成功返回之间。邮箱从首次发送验证码前开始计时，重发保留原时间；Google 从 ID token 交换前开始；Apple 使用已保存的 PKCE 开始时间。
- 不以“第一次在本机登录”或“最近一天创建”作为新账号判断。恢复会话、刷新 token、审核账号密码登录没有埋点调用。
- 只有明确的认证流程、有效创建时间、最长一小时的流程以及接近设备当前时间的服务端会话签发时间才允许记录；异常或缺失证据不猜测。
- 仅发送 `method`（email / google / apple），不发送邮箱、账号 ID、token。账号 ID 的 SHA-256 仅保存在本机用于重复回调去重。
- Debug 和 Firebase 配置缺失时不发送。统计失败不能中断登录。

## 边界

这是客户端根据 Auth 创建时间与认证流程窗口判断的新注册信号，并非服务端一次性注册凭证。依赖设备与 Auth 时钟基本一致；秒级时钟误差可能影响窗口边界，偏差超过五秒时跳过。不要将其描述为严格的全局 exactly-once 注册账本。

邮箱流程丢失、过期、跨设备完成、账号已创建但首次请求响应丢失后重新认证等情形可能漏计。不会补报升级前的历史注册。此版本不修改 Supabase Auth 配置、共享后端或数据库。

## 控制台状态与后续

- **2026-11-03 最新指令：用户要求只检查本次，并删除自动监控；不再安排自动检查或自动切换参考动作。Google Ads「美国」仍须保持暂停，恢复投放需用户明确授权。以下定时跟进记录为历史。**
- 2026-11-03 实查 Production：1.3.5（29）为 `Available on Google Play`，页面显示 `Released on Nov 3 5:35 PM`。用户确认包含 1.3.4 修复；当前工作区版本为 1.3.5（29），AuthRepository 中 email/google/apple 注册调用及 FirebaseSignUpAnalytics 的 `SIGN_UP` 发送均仍存在。后续验收应以 1.3.5（29）为基线，不再等待 1.3.4 审核。
- 本次 GA4 属性 552552914 的 Events → Recent events 搜索 `sign_up` 为 `No results found`；主页过去 30 分钟活跃用户为 0。尚无可核对的新版本真实注册接收证据，不能由此断言没有注册或回传故障，未导入注册转化或切换 Ads 参考动作。Events 另显示 `start_trial` 的活跃数据流为 ChillScript Android，但未核对事件时间、版本、次数或广告来源，不能宣称试用广告归因已验证；`purchase` 显示 No stream data detected。

- 2026-11-02 用户解锁后已恢复访问并实查：Publishing overview 的 Changes in review 列出 Production 1.3.4 / Start full rollout；Production 显示 `Release 1.3.4 in review`，该版本报告链接确认 versionCode=28。Test and release 的 Latest production release 仍为 1.3.3（27）、100%。因此 1.3.4（28）仍在审核、未正式上线，本轮不进入新版真实注册验收，不导入/切换注册参考动作，不修改或恢复广告。锁屏阻断已解除；后续继续从审核状态检查。

- 2026-10-31 北京时间 21:49 自动跟进：Mac 处于锁定状态，Safari 无法访问；本轮未能核实 1.3.4（28）审核/上线或注册接收，没有更改广告或发布配置。已通知用户需要手动解锁；同一锁屏阻断持续时不重复通知，恢复访问后继续核验。

- **2026-10-31 用户后续要求暂停「美国」广告系列，已核实 Paused。继续跟进新版上线与真实注册，确认后通知，不自动恢复投放。先前注册参考动作切换仅可在保持 Paused 的情况下执行；恢复投放必须另获用户明确授权。**

- Google Ads 账号 828-072-8017 的全部七个转化中没有注册事件；Android GA4 导入选择器也没有 `sign_up`，Create event 按钮不可用。
- 2026-10-31 北京时间 20:31：Android 1.3.4（28）已上传 Production 并提交审核，`completed`、`rollout: 1.0`，审核通过后全量发布。尚未核实正式可用，也未创建注册转化或改变广告系列。当前线上仍参考 `ChillScript Android start_trial`，预算 $50/day、目标 CPI $1。
- 用户已授权上线并收到真实注册后执行下述导入及参考动作切换，无须重复请求确认。现有 `android` 自动跟进已更新，保持每六小时检查；未满足条件不得提前切换。
- 新版上线后，先验证真实新账号的 `sign_up` 到达 Android 数据流，再导入为 `ChillScript Android sign_up`，Sign-up 分类、One、不使用金额，不加入账户默认目标。
- 在广告系列「美国」保留 Install volume 和 Users likely to perform an in-app action，将参考动作改为该注册转化，保持预算与 CPI。
- 保留 first_open、start_trial 和 RevenueCat purchase 的原有统计，新增广告归因注册列。以最终试用数量、每次试用成本及注册到试用转化率评估，而非只追求廉价注册。

## 验证

- `assembleDebug` 通过。
- `SignUpTrackerTest`（新账号、旧账号、最近创建的已有账号、邮箱/Apple、重复回调、无效时间、时钟异常、时区、队列失败）、`TrialStartTrackerTest`、`OAuthPkceProtocolTest` 通过。
- 尚未验证 Release 真机注册、GA4 生产接收和 Google Ads 归因；未发送伪造生产事件。
- 本轮发布 `verifyReleaseSigning bundleRelease`（含 R8、lintVital）及 `jarsigner` 校验通过；未重复运行 Debug、单元测试、完整 Lint、本地化或设备测试。
- 发布产物：`android/app/build/outputs/bundle/release/app-release.aab`，14,275,547 bytes，SHA-256 `1294167cd44501473e9e0813283822e4bac15d0ae3de350004965237da3783b4`。

参考：[Google 推荐事件](https://developers.google.com/analytics/devguides/collection/ga4/reference/recommended-events)、[Supabase OTP](https://supabase.com/docs/reference/javascript/auth-signinwithotp)。
