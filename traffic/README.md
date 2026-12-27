# 博客访问统计

统计服务单独部署到 stats.xusun.eu.cc。只有页面加载和站内换页会发送事件，刷新会计入新的浏览量，访问量不等于访客人数。数据从上线后开始积累。统计密钥与 GitHub 令牌相互独立，不能把两者提交到仓库。

## 本地检查

在 Firefly 目录下用 Node.js 24 运行 `node traffic/test.mjs`。测试在内存数据库中执行，不连接 Cloudflare。

## 首次部署

先确认 Cloudflare 账户、域名归属和额度，并检查 stats.xusun.eu.cc 未绑定其他服务。以下 PowerShell 命令从 Firefly 仓库根目录执行。若数据库已存在，先核对归属，跳过创建步骤。

```powershell
Set-Location traffic
$wrangler = "..\node_modules\.bin\wrangler.cmd"
& $wrangler login
& $wrangler whoami
& $wrangler d1 create xusun-traffic
```

将创建结果中的数据库 UUID 填入下面的提示。使用本地配置副本，避免把账户配置提交进 Git。

```powershell
$id = [guid](Read-Host "数据库 UUID")
Copy-Item wrangler.toml wrangler.local.toml
Add-Content wrangler.local.toml ('database_id = "' + $id.ToString() + '"')
& $wrangler d1 execute xusun-traffic --remote --file schema.sql --config wrangler.local.toml
& $wrangler deploy --config wrangler.local.toml
& $wrangler secret put REPORT_KEY --config wrangler.local.toml
```

在密码管理器中生成并保存独立的 64 位随机十六进制字符串，在最后一步的交互提示中粘贴。不要在聊天或命令行参数中输入。确认定时任务已启用，每小时第 12 分钟清理超过 7 天的明细。数据库的每日总数持续保留，平台备份和日志遵循账户各自的设置。

随后发布博客前后台，打开博客首页再切换到文章页，登录后台的「访问统计」，输入统计密钥并刷新。检查当天计数、客户端与网络位置。关闭统计可在博客页脚「访问统计与隐私」中操作。统计依赖客户端上报，拦截器和伪造请求可能影响结果。
