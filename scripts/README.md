# Scripts

- `scripts/ops`: 部署与运维脚本
- `scripts/assets`: 资源与图标处理脚本
- `scripts/ai`: AI Skill 提示词一致性检查
- `scripts/i18n`: 国际化治理与质检脚本
- `scripts/email-dashboard`: 仅在本机运行的私人邮件看板

## 邮件看板

在 Mac 的 Finder 中双击仓库根目录的 `打开邮件看板.command`。它会自动打开浏览器，展示线上邮件发送统计和逐封记录；关闭弹出的终端窗口即可停止。页面支持按时间、邮件类型、状态筛选和按邮箱搜索。不会发送邮件或更改线上数据。

使用前需保持本机现有的 Node.js 和生产服务器 SSH 登录可用。看板只监听本机 `127.0.0.1`，每次启动会生成新的随机访问地址；请不要分享该地址或看板截图中的用户邮箱。如果提示连接失败，先检查网络和 SSH 登录。

根目录保留了兼容入口：

- `./deploy.sh` -> `scripts/ops/deploy.sh`
- `python3 process_icon.py` -> `scripts/assets/process_icon.py`
- `python3 update_app_icon.py` -> `scripts/assets/update_app_icon.py`

## Ops 命令

- `bash scripts/ops/deploy.sh`: 部署后端到生产服务器
- `sudo bash scripts/ops/setup-certbot-renew.sh`: 安装 Certbot 自动续签计划任务，避免 API 证书过期

## i18n 命令

- `npm run i18n:normalize`: 规范化 `Localizable.xcstrings`（补齐语言、修复空项、清理 `new`）
- `npm run i18n:reports`: 生成 `docs/i18n` 交付文档
- `npm run lint:i18n`: 国际化质量门禁检查
- `npm run i18n:stale`: 扫描 `stale` 条目，输出可安全清理的列表
- `npm run i18n:stale:apply`: 删除源码中已无引用的 `stale` 条目
- `npm run i18n:empty`: 扫描缺翻译内容的空条目，输出可安全清理的列表
- `npm run i18n:empty:apply`: 删除源码中已无引用的空条目

## AI Skill 检查

- `python3 scripts/ai/check_skill_prompt_parity.py`：检查 iOS、Android 当前对话使用的公共规则、10 个 Skill、Caption 设置格式和 Repurpose 平台规则是否一致，并确认 Humanizer 保留完整 29 条规则。它不验证模型实际生成质量；相关原生单元测试验证请求与设置的传入。
