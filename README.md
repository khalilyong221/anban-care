# 安伴 · 家庭照护

林秀兰想去公园走走。她和女儿陈悦约好半小时后回家，可以只分享时间，也可以让女儿看到路线。如果还没等到回家消息，安伴会提醒女儿联系妈妈。需要帮助时，妈妈可以直接发出求助，并看到女儿是否已经接手。

**[双端同屏](https://khalilzheng.cn/anban-care/)** · [父母端](https://khalilzheng.cn/anban-care/?view=parent) · [子女端](https://khalilzheng.cn/anban-care/?view=child) · [作品集案例](https://khalilzheng.cn/anban/)

[![安伴父母端与子女端，展示母女间的呼叫、日程和健康概览](docs/preview.webp)](https://khalilzheng.cn/anban-care/)

[国内外设计参考](docs/research.md) · [可选的局域网服务](docs/lan.md) · [视觉素材与提示词](docs/artwork.md)

## 两台手机扫码配对

1. **子女手机**打开[子女端](https://khalilzheng.cn/anban-care/?view=child)，点顶部「配对」，选择「我是子女，出示配对码」。请保持二维码打开，邀请 5 分钟内有效。
2. **父母手机**用系统相机扫描二维码，在浏览器里打开并同意配对。也可以在[父母端](https://khalilzheng.cn/anban-care/?view=parent)点「配对 → 我是父母，扫一扫」，使用后置相机、选择截图或粘贴邀请。
3. **核对两边的四位数字**。一致时由子女点「数字一致，确认配对」。两个页面都显示「已配对」后，试着从父母端报平安，再用子女端发一条提醒。

如果快捷配对不可用，让两部手机连上允许设备互访的同一 Wi-Fi。子女点「配对 → 同一 Wi-Fi 互扫」，父母扫码同意后会显示回传码。子女留在原页面点「扫描回传码」，扫完再核对数字。这种方式无需公共配对服务。

两种方式都需要浏览器支持 WebRTC，保持两端页面打开。快捷配对可尝试跨网络直连，部分蜂窝网络、访客 Wi-Fi 或企业网络可能阻止连接。刷新、锁屏、切后台或网络变化可能导致断开。点「已配对 → 断开配对」可主动结束，重连需要重新扫码。不要公开邀请链接、二维码或回传码。

## 开始体验

在线版可直接体验，也可下载源码，解压后双击 `index.html`。静态版无需安装依赖。桌面宽度足够时默认两端并排，手机顶部可切换视角。「场景演示」提供模拟事件和重置入口。用两个标签页时，在同一浏览器分别选择父母端和子女端。

| 试用场景 | 操作 | 可以观察到什么 |
| --- | --- | --- |
| 约好回家 | 父母端在「我的」关闭外出位置，选择出门散步，约好半小时后回家。到「场景演示」模拟超过回家时间 | 女儿只看到约定，没有地图。妈妈可以调整时间、取消约定或到家报平安。到期提醒与紧急求助彼此独立 |
| 陪伴 | 妈妈点「打给女儿」，女儿接听。或用子女端的气泡按钮留言 | 两端有同一通话计时，任意一端可以挂断。妈妈可以朗读并快捷回复留言 |
| 家庭日程 | 女儿添加一个提醒。妈妈点日程查看，选择接受或婉拒 | 接受后才显示到点提醒，可以推迟十分钟。女儿能区分接受、完成、婉拒 |
| 居家守护 | 在子女端打开客厅示意图，在父母端「我的」关闭客厅画面分享 | 查看中的画面也会隐藏。卫生间仅显示雷达事件，没有图像 |
| 一键求助 | 妈妈按「紧急求助」，女儿点「我来处理」，联系妈妈，再确认安全 | 接手后双方仍能看到求助，模拟通话结束不会自动结案。妈妈也能主动撤销误报 |
| 设备异常 | 演练卫浴疑似跌倒、手环心率提醒、手环按键求助或离线 | 雷达事件先询问本人，15 秒无回应再升级。离线停止读数和地图更新，手机仍可求助 |

## 演示边界

- 人物、室内画面、手环读数、趋势图、路线、来电及求助都是模拟。没有接入监控设备、电话、定位、麦克风或急救服务，无法用于医疗判断或救援。扫码时相机取景与选中的截图仅在当前浏览器内识别。
- 父母端支持特大字，可从「我的」开启。朗读使用浏览器语音合成，需要设备支持中文语音。提醒依赖页面运行，关闭后无系统推送，后台标签页可能被浏览器延迟。
- 静态版使用同源 `localStorage` 和 `storage` 事件。不同浏览器配置、隐私窗口或不同站点不共享数据。部分浏览器对 `file://` 的存储有限制，可使用同屏模式或启动本机服务。
- 扫码配对以父母手机上的记录为准。子女手机只显示本次共享的演示记录，原有本地存档不会被覆盖。父母端「我的」可暂停客厅画面、外出位置或健康数据。日程、留言、求助和单独约定的回家时间仍会同步。请使用虚构数据。
- 启用快捷配对时，[PeerJS](https://peerjs.com/client/getting-started) 负责交换临时连接信息，[Cloudflare STUN](https://developers.cloudflare.com/realtime/turn/) 用于发现可直连的地址。双方的网络地址会参与连接协商。应用不使用 TURN 中继。家庭记录在确认后通过 WebRTC 数据通道交换。普通单机演示和同 Wi-Fi 互扫不使用这两个服务。
- 另可使用 [Node.js 局域网房间](docs/lan.md)。房间链接含口令，持有链接的同网设备都能操作完整样例。房间使用明文 HTTP，只适合可信网络内的演示。

## 实现与测试

- `model.js` 负责求助、通话、日程、留言、外出和设备状态。网页和本地房间共享同一套逻辑。
- `pair.js` 管理配对与确认，`qr.js` 处理图像，`quick.js` 和 `direct.js` 建立数据通道。`link.js` 负责有序同步、请求确认与心跳，`family.js` 校验操作和过滤共享字段。
- 静态部署保留根目录的 HTML、CSS 和全部 JS，以及 `assets/`、`vendor/` 和 `docs/preview.webp`。相机扫码建议使用 HTTPS 和系统浏览器。
- Node.js 22 或更高版本可运行下列测试。浏览器测试需要 Playwright 和 Chrome。最后一项会联系公共配对服务，其余可在本地运行。

```sh
node --test tests/model.test.cjs tests/walk.test.cjs tests/lan.test.cjs tests/family.test.cjs tests/qr.test.cjs
node tests/interface.cjs
node tests/room-browser.cjs
node tests/direct.cjs
node tests/pair-camera.cjs
node tests/pair-quick.cjs
node tests/pair-quick.cjs --quick --open-link
```

## 项目信息

[Khalil Zheng](https://github.com/khalilyong221) · [个人作品集](https://khalilzheng.cn/)

第三方许可包括 [Lucide](assets/lucide-LICENSE.txt)、[qrcode](vendor/qrcode-LICENSE.txt)、[jsQR](vendor/jsQR-LICENSE.txt) 和 [PeerJS 1.5.5](vendor/peerjs-LICENSE.txt)。
