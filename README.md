# 安伴 · 家庭照护

林秀兰出门散步，女儿陈悦想知道妈妈今天好不好。妈妈只要点一下「我很好」，就能等到女儿回一声「收到」。要不要分享客厅画面、位置和手环读数，妈妈可以分别决定。

**[双端同屏](https://khalilzheng.cn/anban-care/)** · [父母端](https://khalilzheng.cn/anban-care/?view=parent) · [子女端](https://khalilzheng.cn/anban-care/?view=child) · [作品集案例](https://khalilzheng.cn/anban/)

[![安伴父母端与子女端，展示母女间的呼叫、日程和健康概览](docs/preview.webp)](https://khalilzheng.cn/anban-care/)

[国内外设计参考](docs/research.md) · [可选的局域网服务](docs/lan.md) · [视觉素材与提示词](docs/artwork.md)

## 动手体验

打开[双端同屏](https://khalilzheng.cn/anban-care/)即可体验母女互动。手机上可以切换身份，也可以用两台手机扫码绑定。使用虚构数据即可，通话、设备和求助都是模拟。

| 从这里开始 | 在另一端试试 | 两边会看到什么 |
| --- | --- | --- |
| 女儿点「问平安」 | 妈妈点「我很好」，女儿点「回个收到」 | 妈妈看到回应时间。只有女儿主动确认才会显示「已回应」 |
| 妈妈点「出门散步」，约好半小时后回家 | 在「场景演示」选择超过回家时间 | 页面提醒女儿联系妈妈。普通报平安保留散步约定，点「到家报平安」同时完成两件事 |
| 女儿添加提醒 | 妈妈选择接受或婉拒 | 已接受的日程到点后优先显示，可以推迟十分钟。跨日未完成的事项归到「过往日程」 |
| 女儿查看客厅 | 妈妈在「我的」暂停画面分享 | 正在查看的示意图也会隐藏。卫生间仅模拟雷达事件 |
| 妈妈点「紧急求助」 | 女儿接手，联系妈妈，确认安全 | 挂断模拟通话不会自动结束求助。妈妈也可主动撤销误报 |

### 安装到手机桌面并接收通知

1. 两台手机分别打开[安伴在线版](https://khalilzheng.cn/anban-care/)。Android 在浏览器菜单中选「安装应用」或「添加到主屏幕」。[iPhone 和 iPad](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/) 需 16.4 或更高版本，在 Safari 的分享菜单里选「添加到主屏幕」。
2. **两台手机都从桌面图标打开**，检查是否已有长期绑定。桌面应用和浏览器可能分开保存数据，若未绑定，在桌面应用内按下文步骤出码、扫码和核对。父母请用安伴内的「扫一扫」，以免系统相机另开浏览器。
3. 两边各点顶部铃铛，选择相同的提醒类别，点「开启本机通知」并授权。点「发送测试通知」，确认本机通知栏能看到「安伴 · 演示」。锁屏显示和声音还取决于系统通知、勿扰和电池设置。
4. 关闭子女端页面，在父母端发起模拟求助。再添加一条将来的日程，等同步成功后关掉两端页面。点日程通知会打开日程页，求助与异常会回到首页。查看共享详情仍需两端恢复直连。

| 事件 | 开启通知并长期绑定后 |
| --- | --- |
| 紧急求助、手环求助 | 父母端联网提交后，服务立即尝试通知子女 |
| 模拟心率异常、手环离线、疑似跌倒 | 子女接收异常提示。疑似跌倒留出 15 秒回应时间 |
| 新建或接受的日程 | 到期时通知双方。自动生成的日常样例不推送。完成、删除或稍后提醒会更新计划 |
| 散步晚归 | 到约定时间仍未报到家时提醒子女，与位置开关无关 |

通知默认关闭。单机演示可给自己发通知，临时配对、局域网房间和离线文件不使用云推送。绑定变化后需重新开启。可随时在铃铛中关闭本机通知。请联网完成关闭，再清理浏览器数据。

### 两台手机扫码配对

1. **子女手机**打开[子女端](https://khalilzheng.cn/anban-care/?view=child)，点顶部「配对」，选择「我是子女，出示配对码」。请保持二维码打开，邀请 5 分钟内有效。
2. **父母手机**用系统相机扫描二维码，在浏览器里打开并同意配对。也可以在[父母端](https://khalilzheng.cn/anban-care/?view=parent)点「配对 → 我是父母，扫一扫」，使用后置相机、选择截图或粘贴邀请。
3. **核对两边的四位数字**。快捷配对默认勾选「长期绑定这两台手机」。两边都保留勾选，数字一致时由子女点「数字一致，确认配对」。看到「已连接」后，试着从父母端报平安，再用子女端发一条提醒。

任一方取消勾选，或浏览器无法保存绑定时，仅本次配对有效。借来的手机请使用这种方式。旧版临时配对没有保存绑定，升级后请在两台手机上刷新并重新配对一次。不要公开邀请链接、二维码或回传码。

如果快捷配对不可用，让两部手机连上允许设备互访的同一 Wi-Fi。子女点「配对 → 同一 Wi-Fi 互扫」，父母扫码同意后会显示回传码。子女留在原页面点「扫描回传码」，扫完再核对数字。互扫默认仅本次有效，无需公共配对服务。如果两端都勾选长期绑定，后续自动重连会使用网络配对服务。

### 再次打开安伴

- **自动找回家人**　两部手机各自用原来的浏览器打开[安伴](https://khalilzheng.cn/anban-care/)，不必再选身份。先打开的一方会显示「已绑定」，另一方上线后自动尝试连接。刷新、解锁回到页面、重新联网也会触发恢复。打开多个标签页时，请在当前页使用。
- **等待连接**　锁屏、关闭浏览器或切到后台时，页面直连可能暂停。已授权的系统推送独立工作。父母端仍可操作，子女端暂停显示共享内容。连接恢复后，以父母端最新状态和分享权限为准。未确认的子女操作不会自动重发，请核对后再试。
- **连不上时**　请将两边页面都切到前台。点「已绑定 → 立即重连」或换个网络。两端都需要支持 WebRTC，快捷配对和长期绑定建议使用 HTTPS。部分蜂窝、访客或企业网络会阻止直连。更换手机、改用其他浏览器、清除站点数据或退出隐私模式后，可能要重新配对。
- **解除绑定**　点顶部「已连接」或「已绑定」，选「解除绑定」并确认。在线时会通知对方一起解除。对方离线时，本机立即停止自动连接，请在另一台手机上也手动解除。本机原有演示记录保留。

## 系统架构

```mermaid
flowchart TB
  accTitle: 安伴双手机配对和家庭记录的流向
  Mother["父母端"] <--> State["model.js · 家庭状态与日程时钟"]
  State <--> Store[("父母手机 · 本地记录")]
  State -->|按分享开关筛选| Family["family.js · 数据过滤与操作校验"]
  Family -->|校验后的请求| State
  Family <-->|状态与回执| Link["link.js · WebRTC 数据通道"]
  Link <--> Daughter["子女端"]
  Pair["pair.js · 扫码与重连"] --> Link
  Pair <--> Identity["binding.js · 本机绑定与核验"]
  State -->|授权后仅发匿名事件和时间| Relay["通知服务 · 到期队列"]
  Tick["GitHub Actions 定时检查"] --> Relay
  Relay --> Push["浏览器推送服务"]
  Push --> SW["sw.js · 本机系统通知"]
  classDef person fill:#fff1da,stroke:#bf7930,color:#613b11
  classDef data fill:#e0f4ec,stroke:#268069,color:#134739
  class Mother,Daughter person
  class State,Store,Family,Identity data
```

## 技术设计

- **平安回应**　每次报平安都有独立编号。子女端只能确认当前那一条，旧回应不会覆盖新消息。当天的状态在跨日时清空，家庭动态保留历史。普通问候不会解除求助。
- **连接恢复**　`pair.js` 管理重连和解除绑定，`qr.js` 在本机识别图像，`quick.js` 和 `direct.js` 建立数据通道。恢复连接会重新核验对端，再同步当前允许分享的快照。

### 推送服务

- `mobile.js` 负责安装和权限界面，`notify.js` 管理本机订阅。`sw.js` 只缓存安伴公开界面资源。锁屏显示通用类型，点击时仅打开安伴内固定入口。
- [通知服务](https://anban-care-push.khalilzheng.chatgpt.site)运行 `relay/worker.mjs`，用 D1 保存推送订阅、随机设备和家庭标识的摘要、角色、通知偏好、匿名任务与时间、重试和限频状态。日程文字、健康数值、地图、配对密钥和联系人不随推送上传。事件到期超过一天会清理，设备 410 天不更新会清理，注销后删除本机订阅和由本机创建的任务。
- [定时检查](https://github.com/khalilyong221/anban-care/actions/workflows/reminders.yml)约每 5 分钟请求一次 `POST /v1/tick`，只处理已到期任务。该接口不接受通知内容或收件地址。GitHub 可能[延迟、跳过或暂停计划任务](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule)。即时求助和报警在事件提交时单独处理。服务接受请求不代表对方已收到，更不代表家人已接手。
- 自行部署时，执行 `node tools/build-relay.cjs` 生成 `dist/relay/index.js`，按 `relay/schema.sql` 创建数据库并绑定为 `DB`。将同一对 P-256 VAPID 公私钥的 Base64URL 编码分别配置为受保护的运行环境变量 `VAPID_PUBLIC_KEY` 和 `VAPID_PRIVATE_KEY`。私钥不得写进仓库或客户端。更换域名时同步更新 Worker 的允许来源、前端通知地址、定时任务和安装清单。若平台提供原生定时器，可直接调用 `scheduled`，停用重复的定时任务。

### 演示边界

- 人物、室内画面、手环读数、趋势图、路线、来电及求助都是模拟。没有接入监控设备、电话、定位、麦克风或急救服务，无法用于医疗判断或救援。扫码时相机取景与选中的截图仅在当前浏览器内识别。
- 父母端首页可切换大字或听朗读。「我的」里也能开启特大字。字号只保存在本机。朗读需要浏览器支持中文语音。页面关闭后不会继续采集或生成新的设备异常。后台通知依赖网络、系统授权、推送服务和已上传的事件，可能延迟或漏收。紧急情况请直接电话求助。
- 静态版使用同源 `localStorage` 和 `storage` 事件。不同浏览器配置、隐私窗口或不同站点不共享数据。部分浏览器对 `file://` 的存储有限制，可使用同屏模式或启动本机服务。
- 扫码配对以父母手机上的记录为准。子女手机只显示本次共享的演示记录，原有本地存档不会被覆盖。父母端「我的」可暂停客厅画面、外出位置或健康数据。日程、留言、求助和单独约定的回家时间仍会同步。请使用虚构数据。
- 快捷配对和自动重连通过 [PeerJS](https://peerjs.com/client/getting-started) 协商连接，通过 [Cloudflare STUN](https://developers.cloudflare.com/realtime/turn/) 发现可直连的地址。协商涉及随机标识和网络地址。绑定后的连接标识会重复使用。应用不使用 TURN 中继。普通单机演示和仅本次的同 Wi-Fi 互扫不联系这两个服务。
- 双方确认后，在直连通道内建立独立于邀请的长期凭据。浏览器的 `anban.binding.v1` 只保存本机角色、随机标识和配对密钥。请勿分享站点存储内容。每次重连用 Web Crypto 校验双方凭据和当前 WebRTC 通道，通过后才交换家庭记录。长期密钥不写入二维码、网址或信令消息。
- 另可使用 [Node.js 局域网房间](docs/lan.md)。房间链接含口令，持有链接的同网设备都能操作完整样例。房间使用明文 HTTP，只适合可信网络内的演示。

## 本地运行与测试

下载这个仓库即可双击 `index.html`，无需安装依赖。也可以在仓库根目录用 Node.js 24 生成单文件 `dist/安伴-双端体验.html`，包含界面、图片、脚本和第三方许可。单文件可离线体验同屏操作，使用快捷扫码和自动重连仍需联网。

```sh
node tools/export.cjs
```

[自动检查](https://github.com/khalilyong221/anban-care/actions/workflows/check.yml)在推送到主分支或提交拉取请求时运行。完整测试需要 Node.js 24、npm 和 Chrome。`npm ci` 按锁文件安装 Playwright 供二维码和页面测试使用。局域网测试在本机创建临时服务。

```sh
npm ci --ignore-scripts
npm test
node tools/build-relay.cjs
node tests/mobile-browser.cjs
npm run export
npm run test:daily
```

以下是其他浏览器回归测试，最后三项会联系公共配对服务。

```sh
node tests/daily.cjs
node tests/interface.cjs
node tests/room-browser.cjs
node tests/direct.cjs
node tests/pair-camera.cjs
node tests/pair-quick.cjs
node tests/pair-quick.cjs --quick --open-link
node tests/pair-quick.cjs --quick --once
node tests/rebind.cjs --extra
```

### 发布路径

安伴是独立项目。GitHub Pages 从本仓库 `main` 分支根目录发布到 [khalilzheng.cn/anban-care/](https://khalilzheng.cn/anban-care/)。[个人网站仓库](https://github.com/khalilyong221/khalilyong221.github.io/tree/main/anban)维护案例、界面截图和跳转入口。两个仓库分别发布，运行和导出安伴只需要本仓库。

## 原创者与第三方许可

**[Khalil Zheng](https://github.com/khalilyong221)** · [个人作品集](https://khalilzheng.cn/)

第三方许可包括 [Lucide](assets/lucide-LICENSE.txt)、[qrcode](vendor/qrcode-LICENSE.txt)、[jsQR](vendor/jsQR-LICENSE.txt) 和 [PeerJS 1.5.5](vendor/peerjs-LICENSE.txt)。
