# Pachat Dark

**Non-invasive Dark Mode for Pachat Desktop on macOS / macOS 版 Pachat 桌面端无侵入式暗黑模式**

[English](#english) · [中文说明](#中文说明)

## Preview / 效果预览

| Chat View / 聊天主界面 | Group Chat & Info Drawer / 多 Agent 群聊与群信息抽屉 |
| :---: | :---: |
| ![Pachat Dark Chat View](assets/preview-chat.jpg) | ![Pachat Dark Group Chat & Drawer](assets/preview-group-drawer.jpg) |

---

<a id="english"></a>

## English

Zero modification to `/Applications/Pachat.app` — preserves Apple code signing, Electron ASAR integrity, auto-updates, notifications, and microphone permissions, while keeping all icons, avatars, emojis, and images 100% original.

### Why This Exists

Pachat Desktop (Electron 45) currently ships in light mode only and enables Electron `ElectronAsarIntegrity` + `OnlyLoadAppFromAsar` fuses, so patching `app.asar` breaks code signing and gets wiped on update. Meanwhile, Chromium's built-in force-dark flag (`--blink-settings=forceDarkModeEnabled=true`) distorts icons and avatars into inverted or cutout silhouettes.

**Pachat Dark** takes a clean, zero-patch approach using Pachat Desktop's built-in `PACHAT_URL` support:

1. **Localhost Reverse Proxy (`proxy.mjs`)**: A tiny, zero-dependency Node.js proxy bound strictly to `127.0.0.1:18472 -> https://pachat.ai` that transparently streams HTTP, SSE, and WebSockets.
2. **Algorithmic HSL Dark Palette**: Dynamically remaps 100+ light neutral grays, pastel tints, inset `box-shadow` selection rings, and `--st-bg`/`--st-ink` status tokens while leaving icons, avatars, emojis, and photos untouched.
3. **SVG Background Knock-out (`#pachat-unwhite`)**: Removes pure-white backgrounds from Pachat's `mix-blend-mode: multiply` 3D illustrations so they float cleanly on dark modals instead of turning dark/muddy.
4. **Live-Reloadable Hand-Tuned CSS (`dark.css`)**: Refines the 3-column desktop hierarchy (Agent Rail, Conversation List, Chat Canvas), message bubbles, Markdown blocks, switches, radio cards, and sidebar status cards.
5. **Native Dark Chrome**: Launches `Pachat.app` with `PACHAT_URL=http://127.0.0.1:18472` and `--force-dark-mode` (native macOS dark scrollbars & window chrome only — **no** Blink auto-inversion).

### Requirements

- macOS with `/Applications/Pachat.app` installed
- Node.js 18+ (zero external npm packages needed)

### Install

```bash
git clone https://github.com/R0llingGravity/pachat-dark.git
cd pachat-dark
./install.sh
```

After installation, open **Pachat Dark** from Spotlight or `/Applications/Pachat Dark.app`.

#### First-Time Sign-In Note

Because Pachat Dark loads from `http://127.0.0.1:18472`, sign in **once** using **Email verification code (`Send code`)** instead of Google OAuth (Google OAuth redirects back to `https://pachat.ai`). After that, your login session persists automatically.

### Customize Colors Live

Edit `~/.pachat-dark/dark.css`, save, and press `Cmd+R` in Pachat — changes apply immediately without restarting the app.

If you modify `~/.pachat-dark/proxy.mjs`, restart the background proxy:

```bash
launchctl kickstart -k gui/$(id -u)/ai.pachat.dark.proxy
```

### Uninstall

```bash
./uninstall.sh
```

To switch back to light mode temporarily, just quit Pachat (`Cmd+Q`) and open regular `/Applications/Pachat.app`.

### Notes for the Pachat Team

If you are building official Dark Mode into Pachat, feel free to reuse any palette choices or edge-case findings from `dark.css` and `proxy.mjs`:

- White-background 3D illustrations relying on `mix-blend-mode: multiply` (`.ng-art`, `.am-art`, `.cf-art`, `.ig-art`, `.ip-art`, `.cb-art`)
- Inset `box-shadow` selection & focus rings (`.sp-radio`, `.sp-tier.on .sp-radio`, `.choice.on`, `.pk-tile.on`)
- Toggle switch knobs (`.mp-sw:after`) and disabled CTA states (`.ng-cta:disabled`, `.cg-cta:disabled`)
- Status card CSS variables (`--st-bg`, `--st-ink` on `.pc-status` and `.st-tag`)
- Syncing Electron `BrowserWindow.backgroundColor` with `nativeTheme`

---

<a id="中文说明"></a>

## 中文说明

不改动 `/Applications/Pachat.app` 本体——完整保留 Apple 代码签名、Electron ASAR 完整性校验、官方自动更新、系统通知与麦克风权限，同时保证所有图标、头像、表情与聊天图片 100% 保持原貌。

### 实现原理

当前版本 Pachat 桌面端（Electron 45）仅内置浅色主题，并开启了 `ElectronAsarIntegrity` 和 `OnlyLoadAppFromAsar` 熔断校验，无法直接解包改 `app.asar`；而用 Chromium 自带强制暗黑参数（`--blink-settings=forceDarkModeEnabled=true`）会把图标和头像反成「透底」剪影。

**Pachat Dark** 利用客户端原生支持的 `PACHAT_URL` 环境变量，采用零侵入方案实现原生级暗黑体验：

1. **本机零依赖反向代理（`proxy.mjs`）**：仅监听 `127.0.0.1:18472 -> https://pachat.ai`，透明流式转发 HTTP、SSE 实时消息与 WebSocket。
2. **通用 HSL 亮度重映射引擎**：自动压暗全站 100+ 种浅灰、浅马卡龙底色、`box-shadow` 单选内描边以及 `--st-bg`/`--st-ink` 状态变量，完全不对图标、头像和图片做反色。
3. **SVG 色键抠白（`#pachat-unwhite`）**：自动抠除原版依赖 `mix-blend-mode: multiply` 溶进白底的 3D 小人插画的纯白底色，使其在深色弹窗中自然悬浮、不发黑。
4. **可热更新的手调配色（`dark.css`）**：单独精修左侧 Agent 栏 / 会话列表 / 聊天主画布三层暗色层次，以及聊天气泡、Markdown 代码块/表格、开关圆点、单选卡片、分段按钮与侧边栏状态卡片。
5. **原生暗黑窗体**：以 `PACHAT_URL=http://127.0.0.1:18472` 配合 `--force-dark-mode` 启动（仅启用 macOS 原生深色窗口与滚动条，**不开** Blink 自动反色）。

### 环境要求

- macOS，已安装官方 `/Applications/Pachat.app`
- Node.js 18 及以上（零第三方依赖，无需 `npm install`）

### 安装与使用

```bash
git clone https://github.com/R0llingGravity/pachat-dark.git
cd pachat-dark
./install.sh
```

安装完成后，直接从 Spotlight 或 `/Applications` 打开 **Pachat Dark.app** 即可。

#### 首次登录提示

由于访问地址变为本机 `http://127.0.0.1:18472`，**首次请使用邮箱验证码（`Send code`）登录一次**（不要点 Google 登录，因为 OAuth 会跳回外网 `https://pachat.ai`）。登过一次后 Cookie 会自动持久化，后续无需重复登录。

### 实时自定义配色

直接编辑 `~/.pachat-dark/dark.css` 保存，然后在 Pachat 窗口按 **`Cmd+R`** 即可秒生效，无需重启应用。

如果修改了 `~/.pachat-dark/proxy.mjs`，执行以下命令重启后台代理：

```bash
launchctl kickstart -k gui/$(id -u)/ai.pachat.dark.proxy
```

### 卸载

```bash
./uninstall.sh
```

若只是临时想切回浅色模式，`Cmd+Q` 退出后直接打开原版 `/Applications/Pachat.app` 即可，原应用始终未被修改。

### 给 Pachat 官方团队的参考清单

如果官方后续开发原生暗黑模式，欢迎直接参考 `dark.css` 与 `proxy.mjs` 中已经踩过的细节：

- 依赖 `mix-blend-mode: multiply` 溶进白底的 3D 插画（`.ng-art`、`.am-art`、`.cf-art`、`.ig-art`、`.ip-art`、`.cb-art`）
- 用 `inset box-shadow` 绘制的单选与聚焦描边（`.sp-radio`、`.sp-tier.on .sp-radio`、`.choice.on`、`.pk-tile.on`）
- 开关滑块圆点（`.mp-sw:after`）与禁用态主按钮（`.ng-cta:disabled`、`.cg-cta:disabled`）
- 侧边栏状态卡片变量（`.pc-status` 与 `.st-tag` 的 `--st-bg`、`--st-ink`）
- Electron 端 `BrowserWindow.backgroundColor` 随 `nativeTheme` 同步

---

## License

MIT
