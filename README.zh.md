<div align="center">
  <img src="https://raw.githubusercontent.com/ybniaobu/dsh-3d-viewer/main/assets/icon-180.png" alt="3D Viewer 图标" width="96" height="96">
  <h1 align="center">3D Viewer</h1>
</div>

[English](https://github.com/ybniaobu/dsh-3d-viewer/blob/main/README.md) | 中文

[![GitHub](https://img.shields.io/badge/GitHub-ybniaobu-181717?logo=github&logoColor=white&style=flat-square)](https://github.com/ybniaobu/dsh-3d-viewer) [![npm](https://img.shields.io/badge/npm-dsh--3d--viewer-CB3837?logo=npm&logoColor=white&style=flat-square)](https://www.npmjs.com/package/dsh-3d-viewer?activeTab=readme)

在 DSH 右侧边栏预览会话工作区中的 3D 模型和纹理。可旋转，缩放，切换视角、材质与环境，并播放内嵌动画。支持 FBX、OBJ、glTF、GLB、DAE、STL 模型，以及 PNG、JPEG、TGA、EXR、HDR 纹理。

![3D Viewer 预览](https://raw.githubusercontent.com/ybniaobu/dsh-3d-viewer/main/assets/preview.gif)

预览 GIF 中的角色与动画来自 [Mixamo](https://www.mixamo.com/) 的 **CATWALK WALKING ON X BOT**。

## 安装

插件通过 npm 包 `dsh-3d-viewer` 分发。

### 从 npm 安装（推荐）

1. 打开 DSH Desktop，点击侧边栏的 **Plugins（插件）**。
2. 点击 **Add plugin（添加插件）** → **Install a third-party plugin（安装第三方插件）**。
3. 输入 `dsh-3d-viewer`，需要固定版本时写 `dsh-3d-viewer@0.3.2`。
4. **Registry** 选择 npm 官方源（国内也可用 npmmirror）。
5. 点击 **Install**，在 **Installed plugins（已安装插件）** 中确认 **3D Viewer** 为 **On**。

### 从本地目录安装（可选）

1. 把插件目录解压到任意位置。
2. 打开 DSH Desktop，点击侧边栏的 **Plugins（插件）**。
3. 点击 **Add plugin（添加插件）** → **Install a third-party plugin（安装第三方插件）**。
4. 填入插件目录的绝对路径（例如 `F:\plugins\dsh-3d-viewer`），点击 **Install**。
5. 在 **Installed plugins（已安装插件）** 中确认 **3D Viewer** 为 **On**。

插件代码在 DSH 进程中运行，请只安装可信来源。

### 运行要求

- DSH Desktop 0.4.0-rc.1 或后续任意 0.4.x 版本。
- 支持 WebGL 2。
- 模型或纹理位于会话工作区。

## 使用

打开右侧边栏，进入 **Files**（macOS 为 `Cmd + P`，Windows/Linux 为 `Ctrl + P`），点击支持的文件。

**模型预览**：拖拽旋转，滚轮缩放，右键拖拽平移。工具栏可复位视角、自动旋转，以及切换网格和线框。点击坐标轴（或聚焦后按 Enter/Space）切换视角。坐标轴仅支持点击，不支持拖拽旋转。材质和环境选择器位于右上角。模型包含动画片段时，底部提示上方会显示动画栏：可播放/暂停、按名称选择片段、拖动进度条跳转，并选择 `0.5×` 到 `2×` 的播放速度。切换片段会回到该片段第一帧，同时保持当前播放/暂停状态。

**纹理预览**：滚轮以当前浏览区域中心缩放，放大后拖拽平移。使用适应窗口或双击复位。垂直翻转用于处理上下颠倒的源图。元信息显示尺寸、位深和缩放比例。

大文件和首次切换环境可能需要几秒。大型 FBX 文件解析期间会分片让出主线程，关闭预览会立即取消加载。没有预览时先刷新页面，再重启 DSH。

### 插件设置

在 **插件** → **3D 查看器** → **设置** 中可以配置：

- **渲染质量**：自动（按设备性能）、高质量、均衡、低质量或高级（自定义）。高级模式会从当前设备自动判定的档位开始，可调整 **MSAA**（自动、关闭、2×、4×、8×）、**阴影**（自动、关闭、512–4096）以及下方的后处理设置；SSAO 会直接显示当前设备档位对应的低、中或高档。MSAA 和阴影的自动选项也跟随设备档位。MSAA 和阴影更改在下次打开模型预览时生效。渲染分辨率（包括最大像素比）由插件按质量档位和设备自动控制。
- **后处理（位于渲染质量的高级（自定义）中）**：可调整**色调映射**（ACES、Neutral、AgX、Reinhard）、**画面曝光**（0.5–2.0）和 **SSAO**（自动、关闭、低、中、高）。SSAO 跟随设备档位（自动会解析为低、中或高），采样数和双 Pass 可分离深度感知降噪半径会随档位增加。更改会立即应用到已打开的模型预览。其他渲染质量档位使用内置后处理值。地面网格和阴影不参与后处理，保持原始外观。
- **内存预算**：自动（按设备性能）、低、均衡、高或高级（自定义）。自动模式按设备选择低、均衡或高档位。高级模式可调整**纹理内存预算**（自动、512 MB–4 GB）、**纹理分辨率上限**（自动、原始、8K、4K、2K、1K）、**纹理预览缓存**（自动、关闭、64、128、256、512 MB）、**模型文件大小上限**（自动、512 MB、1 GB、2 GB）、**模型文件读取缓存**（自动、关闭、32、64、128 MB）和**纹理解码并发**（自动、1、2、3、4）。所有自动选项都按设备档位解析。
- **外观主题**：模型和纹理预览可选择跟随 DSH、浅色或深色，已打开的预览会立即切换。
- **记住材质与环境**：开启时，上次选择的材质和环境会沿用到新打开的模型预览。关闭后，每次新预览都从原始材质和自然环境开始，当前预览中的修改不会留给下一次。
- **恢复默认**：渲染质量高级（自定义）中的“恢复设备默认”会同时重置 MSAA、阴影、色调映射、曝光和 SSAO，设置页底部可恢复全部设置。

## 支持格式

### 模型预览

| 格式 | 支持内容 |
| --- | --- |
| **FBX** | 网格、层级、材质、内嵌贴图、动画、节点数据 |
| **OBJ** | 多边形、分组、法线、UV、顶点色、线/点、MTL、常用贴图 |
| **glTF / GLB** | 动画、蒙皮、内嵌资源、外部 `.bin` 与贴图 |
| **DAE** | COLLADA 网格、材质、外部贴图与动画 |
| **STL** | ASCII/二进制、中性 PBR 材质、二进制顶点色 |

- 忽略模型自带的灯光、相机和音频。
- 外部贴图从工作区读取。
- FBX 外部贴图缺失时使用白色占位。
- OBJ 缺少 MTL 时使用默认材质，贴图缺失时使用白色占位。
- glTF/GLB 的外部 `.bin` 和贴图必须存在于工作区，缺失会导致资源加载失败。
- glTF 的 Draco、Meshopt、KTX2 扩展不支持。
- DDS、KTX2、PVR 等无内置解码器的格式不支持。
- MTL 的 `map_Ks` / `map_Ns` 尚未完整映射到 PBR。

### 纹理预览

| 格式 | 解码数据 | 预览 |
| --- | --- | --- |
| **PNG** | 8-bit RGBA | 直接显示，保留 alpha |
| **JPG / JPEG** | 8-bit RGBA | 直接显示，保留 alpha |
| **TGA** | 8-bit RGBA | 直接显示，保留 alpha |
| **EXR** | 16-bit half 或 32-bit float，1–4 通道 | 色调映射到 SDR |
| **HDR** | Radiance RGBE，默认 16-bit half | 色调映射到 SDR |

- EXR、HDR 使用曝光 1 和 Reinhard 色调映射后输出 sRGB。
- EXR 和 HDR 预览在支持 WebGL2 时使用 GPU 色调映射，否则回退到 half-float CPU 路径。
- 预览图像按资源地址、文件版本和格式缓存。缓存最多保留 4 项，容量上限由内存预算控制；自动模式下低内存设备为 64 MiB、均衡设备为 128 MiB、高性能设备为 256 MiB。

## 开发

### 代码结构

| 区域 | 主要文件 |
| --- | --- |
| 宿主与打包 | `config/index.js`、`config/plugin-options.js`、`config/cordis.patch.yml`、`locale/*.json`、`package.json` |
| 核心 | `src/core/`：字节工具、格式注册、资源限制、纹理头部、模型统计、缓存清理、Worker |
| 客户端注册 | `src/client.js`、`src/client/document-bytes.js`、`src/core/formats.js`、`src/core/texture-formats.js` |
| 懒加载运行时 | `src/runtime.js`、`src/texture-runtime.js`、`src/ui/lazy.js`、`src/ui/lazy-viewer.js`、`src/ui/hooks.js`、`src/core/chunk-require.js` |
| 懒加载 UI chunk | `client.ui.model.js`、`client.ui.styles.js`、`client.ui.texture.js`、`client.locales.*.js` |
| UI | `src/ui/`：框架、坐标轴、控件、偏好，`ui/model/` 与 `ui/texture/` 分别为两个查看器 |
| 场景 | `src/scene/`：渲染器、相机、材质、环境、网格、后处理 |
| 加载器 | `src/loaders/`：模型分派、`workspace/` 工作区读取与纹理加载、`formats/` 格式加载器 |
| 第三方代码 | `src/vendor/`：修改过的 FBX Loader |
| 构建与测试 | `scripts/build.mjs`、`tests/run.mjs`、`tests/**/*.mjs` |

`locale/*.json` 是唯一的本地化源文件：每个文件同时包含 Host 使用的 `meta` 和运行时使用的 `messages`。构建会从这些 JSON 生成英文、中文入口字典以及其余六种语言的懒加载 chunk。`src/client.js` 是轻量入口，只注册文档预览并读取文档字节。模型和纹理槽位共用 `src/ui/lazy-viewer.js` 的懒加载外壳；模型查看器 UI 从 `client.ui.model.js` 加载，`src/runtime.js` 负责完整 Three.js 场景运行时、场景初始化和格式加载器的懒加载分派。`src/texture-runtime.js` 是更小的纯纹理运行时，包含解码器和 WebGL 预览流程，供独立 TGA、EXR、HDR 纹理预览使用，因此这些预览不会下载 3D 场景运行时。格式加载器、样式表、非中英文语言字典和纹理查看器都拆成独立的包内懒加载 chunk。入口只保留中英文字典，作为 DSH 的回退语言。

### 测试与构建

需要 Node.js 24.22.3+（24.x）或 26.13.1+。

```sh
npm ci
npm test
npm run build
```

每个测试文件在独立进程中运行。`npm run build` 会清理并重建 `dist/`，在 `.build/` 生成构建元数据和体积报告，并执行原始大小与 gzip 大小的 chunk 预算检查。重建后的 `dist/` 需与源码、版本变更一起提交。CI 使用 Node.js 24.22.3，并检查 dist 是否过期。React 19 由 DSH 运行时提供，本地 React 依赖仅用于测试和构建解析。

## 许可证

MIT，见 [LICENSE](https://github.com/ybniaobu/dsh-3d-viewer/blob/main/LICENSE)。第三方声明见 [THIRD_PARTY_NOTICES.md](https://github.com/ybniaobu/dsh-3d-viewer/blob/main/THIRD_PARTY_NOTICES.md)，包括 Three.js（MIT）与 Poly Haven HDRI（CC0）。React 由 DSH 提供。
