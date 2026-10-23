# 网站指纹切换器（Manifest V3）

## 安装
1. Chrome 打开 chrome://extensions，开启开发者模式。
2. 点击“加载已解压的扩展程序”，选择此文件夹（Chrome 119+）。
3. 点击扩展 → 管理网站规则，添加域名，选择配置并保存。
4. 重新加载已打开的网页。以后访问匹配网站会自动应用。

## 三种配置
- 默认：不修改当前浏览器。
- 美国：en-US / en，America/New_York，自动计算夏令时。
- 日本：ja-JP / ja，Asia/Tokyo。

美国和日本是区域模拟预设，不是从真实第三方设备采集的完整指纹。保留本机真实 UA、Client Hints、屏幕、字体、CPU、GPU、Canvas、WebGL、音频等参数。无代理功能，不改变 IP，不隔离 Cookie 或账号。

## 匹配与生效
域名包含子域名，最长域名优先。对子域名设“默认”可以覆盖父域名设置。仅支持 HTTP/HTTPS，端口和路径不参与匹配；URL 输入自动提取域名。不同标签页可同时使用不同配置。

MAIN 世界内容脚本使用 document_start、持久化预注册，在正常文档页面脚本前应用；网络请求使用持久化 DNR 规则修改 Accept-Language。导航请求按目标框架域名，资源请求按发起框架域名。第三方 iframe 使用它自己的域名规则；about:blank、data/blob、Worker 和 Service Worker 不覆盖。Worker 请求头与其 JS 值可能不一致。

配置保存时两个 Chrome API 无法构成原子事务，极短更新窗口内新导航可能读到混合配置；请等保存成功再访问。接口调用失败会尝试恢复旧规则并显示错误。后台重启/浏览器重启时会从本地配置恢复。

## 实际覆盖与限制
覆盖 navigator.language/languages、Accept-Language、Intl.DateTimeFormat 默认时区/语言、Date 本地 getter/getTimezoneOffset 和 toLocale 系列。显式指定时区受尊重。

不覆盖 Date 构造、本地 setter、Date() / toString / toDateString / toTimeString、其他 Intl 类默认语言以及 Worker 环境。因此它用于区域功能测试和有限指纹切换，不是完整设备虚拟化，修改痕迹可以被检测，不保证通过风控。

## 验证
把此文件夹作为 HTTP 静态站点运行，为 localhost 配置规则，再访问 verify.html；分别观察语言、时区、偏移量、小时与原生日期字符串。Network 面板查看 Accept-Language。规则清空后重新加载应还原原环境。

运行自动化逻辑验证：node tests.mjs

权限：storage 保存本地规则；scripting 注入脚本；declarativeNetRequest 修改请求头；HTTP/HTTPS 主机权限用于对所配置网站应用。没有上传数据的代码，无远程依赖。



## v1.1 正则匹配
- 支持域名和主机名正则两种规则。原域名规则保留并自动兼容。
- 正则匹配完整 hostname（不含协议、端口、路径），忽略大小写，不使用 /.../ 分隔符。锚点可省略。
- 域名规则始终优先，最长域名优先；正则按界面从上到下优先。默认配置可排除匹配。
- 例：^(?:[a-z0-9-]+\.)*google\.(?:com|co\.jp|co\.uk|com\.au|de|fr|ca)$
  包含这些 Google 域名及其子域名；不代表完整 Google 全球域名清单，不含 YouTube 等独立品牌。可继续扩充后缀白名单。避免 google.*，它会匹配非 Google 拥有的域名。
- 使用正则需要 userScripts 权限和 Chrome 120+。Chrome 138+ 在扩展详情开启“允许用户脚本”；120–137 开启开发者模式。升级后先重新加载扩展并确认权限，再保存规则。
- 任意正则无法直接作为 content-script 匹配模式，因此使用预注册 MAIN 世界用户脚本，在 document_start 同步计算主机名规则，无异步读取配置的页面竞态。使用的代码仅来自本地插件与序列化配置，不下载脚本。
- 正则同时经 JS 和 Chrome DNR RE2 校验，不支持反向引用/前后查找等 RE2 不支持的语法。失败不保存。
- 存在正则时所有请求头统一按请求目标主机名匹配（包括第三方资源）；页面接口按框架自身主机名匹配。仅域名模式保留原来的发起框架请求头策略。
- 保存成功后刷新网页。启动恢复失败会显示 ! 徽标，详情见弹窗/设置页。
