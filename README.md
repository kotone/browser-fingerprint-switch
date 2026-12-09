# 网站指纹切换器 v2.0（Manifest V3）

零外部依赖的 Chrome Manifest V3 扩展，按网站域名、通配符或主机名正则，快速切换 **6 大常用地区预设**与 **3 档渐进式防护等级**。

## 安装与加载

1. 打开 Chrome `chrome://extensions`，开启右上角「开发者模式」。
2. 点击「加载已解压的扩展程序」，选择本项目根目录（需 Chrome 120+）。
3. 点击浏览器工具栏扩展图标即可针对当前网站一键切换地区；或点击「管理全部规则与设置」进入完整配置页。

> 若使用「通配符」或「主机名正则」规则：Chrome 138+ 需在扩展详情页开启「允许用户脚本」；Chrome 120–137 保持开启开发者模式即可。

---

## 6 大地区预设

| 预设 | 语言 | Accept-Language | 时区（自动计算夏令时） | 模拟城市坐标 |
|---|---|---|---|---|
| 当前环境 (`default`) | 保持原生 | 保持原生 | 保持原生 | 保持原生 |
| 美国 · 纽约 (`us`) | `en-US`, `en` | `en-US,en;q=0.9` | `America/New_York` | 40.71, -74.01 |
| 日本 · 东京 (`jp`) | `ja-JP`, `ja` | `ja-JP,ja;q=0.9` | `Asia/Tokyo` | 35.68, 139.65 |
| 新加坡 (`sg`) | `en-SG`, `en` | `en-SG,en;q=0.9` | `Asia/Singapore` | 1.35, 103.82 |
| 中国香港 (`hk`) | `zh-HK`, `zh-TW`, `zh`, `en` | `zh-HK,zh-TW;q=0.9,zh;q=0.8,en;q=0.7` | `Asia/Hong_Kong` | 22.32, 114.17 |
| 中国台湾 · 台北 (`tw`) | `zh-TW`, `zh`, `en-US`, `en` | `zh-TW,zh;q=0.9,en-US;q=0.8,en;q=0.7` | `Asia/Taipei` | 25.03, 121.57 |
| 英国 · 伦敦 (`uk`) | `en-GB`, `en` | `en-GB,en;q=0.9` | `Europe/London` | 51.51, -0.13 |

---

## 3 档防护等级

全局可在设置页选定默认等级，任意单条网站规则也可独立覆盖：

1. **标准区域 (`standard`)**
   - 同步修改 `Accept-Language` 请求头与 `navigator.language / languages`
   - 完整代理 `Intl` 全家桶（`DateTimeFormat`、`NumberFormat`、`Collator`、`PluralRules`、`RelativeTimeFormat`、`ListFormat`、`DisplayNames`、`Segmenter`）及 `Number/BigInt/Array.prototype.toLocaleString`、`String.prototype.localeCompare`
   - 完整代理 `Date` 构造函数、`Date()`、`Date.parse`、`toString / toDateString / toTimeString`、本地 getter/setter、`toLocale*`
   - 同源 `about:blank` / `srcdoc` iframe 递归注入，以及 `Blob / Data` Worker 包装注入
   - 零 `globalThis` 属性残留，`Function.prototype.toString` 返回 `[native code]` 伪装
2. **增强定位与防泄露 (`enhanced`，默认推荐)**
   - 包含「标准区域」全部能力
   - 城市经纬度 `navigator.geolocation` 联动（含按站点稳定的微量偏移）
   - 浏览器级 `chrome.privacy.network.webRTCIPHandlingPolicy`（`disable_non_proxied_udp`）与页面侧 `RTCPeerConnection` `typ host` / 内网 IP / `.local` ICE 候选过滤
3. **深度全维指纹 (`full`)**
   - 包含「增强定位与防泄露」全部能力
   - DNR 请求头与 JS 侧同步规整 `User-Agent`、`Platform` 与 `Client Hints`（`Sec-CH-UA*` / `navigator.userAgentData`）
   - 按站点确定性规整 `hardwareConcurrency`、`deviceMemory`、`screen` 分辨率
   - 按「站点 + 地区」确定性微扰 Canvas 2D、WebGL（`VENDOR/RENDERER` 与 `readPixels`）及 AudioContext（同站点多次采样稳定一致，跨站点互不关联）

### 选档建议：为什么默认推荐「增强」而不是「深度」？

- **避免参数自相矛盾**：浏览器扩展工作在 JS 层，无法真正替换物理屏幕与 GPU 驱动。如果在大屏（2K/4K）窗口超过模拟屏幕宽度（`window.outerWidth > screen.width`），或伪装显卡名与底层 WebGL 能力不匹配，部分强风控站点反而更容易弹出验证码。
- **避免渲染性能与兼容副作用**：Canvas / WebGL / Audio 微扰涉及离屏拷贝与像素处理，在线作图、地图、网页游戏、PDF 或图形验证码站点可能出现卡顿或异常。
- **最佳实践**：全局默认保持 **增强定位与防泄露**（覆盖语言、时区、定位与 WebRTC 防泄露，最像真实用户且兼容性最好），仅在需要高强度跨站防硬件关联的少数站点上单独启用 **深度全维指纹**。

---

## 规则匹配与能力边界

- **优先级**：启用中的 `域名` 规则（包含子域名，越长越优先）始终高于 `通配符` 和 `主机名正则`；`通配符` 与 `正则` 按界面从上到下的顺序优先。
- **混合编译优化**：仅使用域名规则时采用 `chrome.scripting` + `requestDomains`；包含通配符或正则时，纯域名规则在 DNR 阶段依然使用 `requestDomains`，不占用有限的 `regexFilter` 配额。
- **边界声明**：本扩展不提供网络代理、不改变出口 IP、不隔离 Cookie 或账号登录态，亦不承诺绕过所有第三方站点的服务端风控。

---

## 项目结构

```text
manifest.json                   # MV3 清单 (v2.0.0)
package.json                    # 测试脚本入口
tests.mjs                       # 测试入口 (导入 tests/run.mjs)
src/
  shared/
    profiles.js                 # 6 大地区预设、3 档防护等级、标准 UA/Client Hints 构建
    rules.js                    # 规则校验、通配符转 RE2、优先级匹配、导入导出
    compiler.js                 # 脚本产物与 DNR 网络规则编译器
  inject/
    engine.js                   # MAIN 世界自包含注入引擎（Phase 1-3）
    profiles/{us,jp,sg,hk,tw,uk}.js
    levels/{standard,enhanced,full}.js
  background/
    service-worker.js           # 串行状态机、规则回滚、WebRTC 策略同步、Badge 更新
  ui/
    theme.css                   # 深色主题设计系统
    popup.html / popup.js       # 快捷弹窗（全局开关、当前站点一键切换）
    options.html / options.js   # 设置面板（档位卡片、规则治理、导入导出、测试）
    verify.html / verify.js     # v2.0 全方位指纹一致性自检台
tests/
  run.mjs                       # 自动化单测与集成测试套件
```

## 验证与测试

- 运行自动化测试套件：`node tests.mjs`（或 `npm test`）
- 本地页面自检：将本目录作为 HTTP 静态站点启动，在扩展中为 `localhost` 启用配置后访问 `http://localhost:<port>/src/ui/verify.html`。
