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

### 两台手机扫码配对

1. **子女手机**打开[子女端](https://khalilzheng.cn/anban-care/?view=child)，点顶部「配对」，选择「我是子女，出示配对码」。请保持二维码打开，邀请 5 分钟内有效。
2. **父母手机**用系统相机扫描二维码，在浏览器里打开并同意配对。也可以在[父母端](https://khalilzheng.cn/anban-care/?view=parent)点「配对 → 我是父母，扫一扫」，使用后置相机、选择截图或粘贴邀请。
3. **核对两边的四位数字**。快捷配对默认勾选「长期绑定这两台手机」。两边都保留勾选，数字一致时由子女点「数字一致，确认配对」。看到「已连接」后，试着从父母端报平安，再用子女端发一条提醒。

任一方取消勾选，或浏览器无法保存绑定时，仅本次配对有效。借来的手机请使用这种方式。旧版临时配对没有保存绑定，升级后请在两台手机上刷新并重新配对一次。不要公开邀请链接、二维码或回传码。

如果快捷配对不可用，让两部手机连上允许设备互访的同一 Wi-Fi。子女点「配对 → 同一 Wi-Fi 互扫」，父母扫码同意后会显示回传码。子女留在原页面点「扫描回传码」，扫完再核对数字。互扫默认仅本次有效，无需公共配对服务。如果两端都勾选长期绑定，后续自动重连会使用网络配对服务。

### 再次打开安伴

- **自动找回家人**　两部手机各自用原来的浏览器打开[安伴](https://khalilzheng.cn/anban-care/)，不必再选身份。先打开的一方会显示「已绑定」，另一方上线后自动尝试连接。刷新、解锁回到页面、重新联网也会触发恢复。打开多个标签页时，请在当前页使用。
- **等待连接**　锁屏、关闭浏览器或切到后台时，同步可能暂停，没有后台推送。父母端仍可操作，子女端暂停显示共享内容。连接恢复后，以父母端最新状态和分享权限为准。未确认的子女操作不会自动重发，请核对后再试。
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
  classDef person fill:#fff1da,stroke:#bf7930,color:#613b11
  classDef data fill:#e0f4ec,stroke:#268069,color:#134739
  class Mother,Daughter person
  class State,Store,Family,Identity data
```

## 技术设计

- **平安回应**　每次报平安都有独立编号。子女端只能确认当前那一条，旧回应不会覆盖新消息。当天的状态在跨日时清空，家庭动态保留历史。普通问候不会解除求助。
- **连接恢复**　`pair.js` 管理重连和解除绑定，`qr.js` 在本机识别图像，`quick.js` 和 `direct.js` 建立数据通道。恢复连接会重新核验对端，再同步当前允许分享的快照。

### 演示边界

- 人物、室内画面、手环读数、趋势图、路线、来电及求助都是模拟。没有接入监控设备、电话、定位、麦克风或急救服务，无法用于医疗判断或救援。扫码时相机取景与选中的截图仅在当前浏览器内识别。
- 父母端首页可切换大字或听朗读。「我的」里也能开启特大字。字号只保存在本机。朗读需要浏览器支持中文语音。关闭页面后无系统推送，后台提醒可能延迟。
- 静态版使用同源 `localStorage` 和 `storage` 事件。不同浏览器配置、隐私窗口或不同站点不共享数据。部分浏览器对 `file://` 的存储有限制，可使用同屏模式或启动本机服务。
- 扫码配对以父母手机上的记录为准。子女手机只显示本次共享的演示记录，原有本地存档不会被覆盖。父母端「我的」可暂停客厅画面、外出位置或健康数据。日程、留言、求助和单独约定的回家时间仍会同步。请使用虚构数据。
- 快捷配对和自动重连通过 [PeerJS](https://peerjs.com/client/getting-started) 协商连接，通过 [Cloudflare STUN](https://developers.cloudflare.com/realtime/turn/) 发现可直连的地址。协商涉及随机标识和网络地址。绑定后的连接标识会重复使用。应用不使用 TURN 中继。普通单机演示和仅本次的同 Wi-Fi 互扫不联系这两个服务。
- 双方确认后，在直连通道内建立独立于邀请的长期凭据。浏览器的 `anban.binding.v1` 只保存本机角色、随机标识和配对密钥。请勿分享站点存储内容。每次重连用 Web Crypto 校验双方凭据和当前 WebRTC 通道，通过后才交换家庭记录。长期密钥不写入二维码、网址或信令消息。
- 另可使用 [Node.js 局域网房间](docs/lan.md)。房间链接含口令，持有链接的同网设备都能操作完整样例。房间使用明文 HTTP，只适合可信网络内的演示。

## 本地运行与测试

下载这个仓库即可双击 `index.html`，无需安装依赖。也可以在仓库根目录用 Node.js 24 生成单文件 `dist/安伴-双端体验.html`，包含界面、图片、脚本和第三方许可。单文件可离线体验同屏操作，使用快捷扫码和自动重连仍需联网。

```sh
node tools/export.cjs
node --test tests/*.test.cjs
```

[自动检查](https://github.com/khalilyong221/anban-care/actions/workflows/check.yml)在推送到主分支或提交拉取请求时运行。单元测试只使用 Node 内置模块，局域网测试在本机创建临时服务。

以下浏览器测试还需安装 Chrome 和 Playwright，最后三项会联系公共配对服务。

```sh
npm install --no-save --package-lock=false playwright
node tests/daily.cjs
node tests/daily.cjs --export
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
