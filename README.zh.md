<div align="center">
  <img src="https://raw.githubusercontent.com/ybniaobu/dsh-3d-viewer/main/assets/icon-180.png" alt="3D Viewer 图标" width="96" height="96">
  <h1 align="center">3D Viewer</h1>
</div>

[English](https://github.com/ybniaobu/dsh-3d-viewer/blob/main/README.md) | 中文

[![GitHub](https://img.shields.io/badge/GitHub-ybniaobu-181717?logo=github&logoColor=white&style=flat-square)](https://github.com/ybniaobu/dsh-3d-viewer) [![npm](https://img.shields.io/badge/npm-dsh--3d--viewer-CB3837?logo=npm&logoColor=white&style=flat-square)](https://www.npmjs.com/package/dsh-3d-viewer?activeTab=readme)

在 DSH 右侧边栏预览会话工作区中的 3D 模型和纹理。可旋转，缩放，切换视角、材质与环境，并播放内嵌动画。支持 FBX、OBJ、glTF、GLB、DAE、STL 模型，以及 PNG、JPEG、TGA、EXR、HDR 纹理。

![3D Viewer 预览](https://raw.githubusercontent.com/ybniaobu/dsh-3d-viewer/main/assets/preview.gif)

## 安装

插件通过 npm 包 `dsh-3d-viewer` 分发。Three.js 运行时与格式解码器只在打开预览时加载。

### 从 npm 安装（推荐）

1. 打开 DSH Desktop，点击侧边栏的 **Plugins（插件）**。
2. 点击 **Add plugin（添加插件）** → **Install a third-party plugin（安装第三方插件）**。
3. 输入 `dsh-3d-viewer`，需要固定版本时写 `dsh-3d-viewer@0.3.1`。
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

- DSH Desktop 0.3.0-rc.1 或后续任意 0.3.x 版本（例如 0.3.0、0.3.1）。
- 支持 WebGL 2。
- 模型或纹理位于会话工作区。

## 使用

打开右侧边栏，进入 **Files**（`Mod+P`），点击支持的文件。

**模型预览**：拖拽旋转，滚轮缩放，右键拖拽平移。工具栏可复位视角、自动旋转，以及切换网格和线框；点击坐标轴（或聚焦后按 Enter/Space）切换视角；坐标轴仅支持点击，不支持拖拽旋转；材质和环境选择器位于右上角。模型包含动画片段时，底部提示上方会显示动画栏：可播放/暂停、按名称选择片段、拖动进度条跳转，并选择 `0.5×` 到 `2×` 的播放速度。切换片段会回到该片段第一帧，同时保持当前播放/暂停状态。

**纹理预览**：滚轮以当前浏览区域中心缩放，放大后拖拽平移。使用适应窗口或双击复位；垂直翻转用于处理上下颠倒的源图。元信息显示尺寸、位深和缩放比例。

大文件和首次切换环境可能需要几秒。没有预览时先刷新页面，再重启 DSH。

## 支持格式

### 模型预览

| 格式 | 支持内容 |
| --- | --- |
| **FBX** | 网格、层级、材质、内嵌贴图、动画、节点数据 |
| **OBJ** | 多边形、分组、法线、UV、顶点色、线/点、MTL、常用贴图 |
| **glTF / GLB** | 动画、蒙皮、内嵌资源、外部 `.bin` 与贴图 |
| **DAE** | COLLADA 网格、材质、外部贴图与动画 |
| **STL** | ASCII/二进制、中性 PBR 材质、二进制顶点色 |

说明：

- 忽略模型自带的灯光、相机和音频。
- 外部贴图从工作区读取。
- FBX 外部贴图缺失时只告警。
- OBJ 缺少 MTL 时使用默认材质，贴图缺失时使用白色占位。
- glTF/GLB 的外部 `.bin` 和贴图必须存在于工作区，缺失会导致资源加载失败。
- glTF 的 Draco、Meshopt、KTX2 扩展不支持。
- DDS、KTX2、PVR 等无内置解码器的格式不支持。
- MTL 的 `map_Ks` / `map_Ns` 尚未完整映射到 PBR。
- STL 没有材质和动画。

### 纹理预览

| 格式 | 解码数据 | 预览 |
| --- | --- | --- |
| **PNG** | 8-bit RGBA | 直接显示，保留 alpha |
| **JPG / JPEG** | 8-bit RGBA | 直接显示，保留 alpha |
| **TGA** | 8-bit RGBA | 直接显示，保留 alpha |
| **EXR** | 16-bit half 或 32-bit float，1–4 通道 | 色调映射到 SDR |
| **HDR** | Radiance RGBE，默认 16-bit half | 色调映射到 SDR |

- EXR、HDR 使用曝光 1 和 Reinhard 色调映射后输出 sRGB。
- HDR 预览在支持 WebGL2 时使用 GPU 色调映射，否则回退到 half-float CPU 路径。
- 预览按资源地址、版本和格式缓存（普通 160 MiB，低内存 64 MiB）。

## 代码结构

| 区域 | 主要文件 |
| --- | --- |
| 宿主与打包 | `index.js`、`cordis.patch.yml`、`package.json` |
| 核心 | `src/core/`：字节工具、格式注册、资源限制、纹理头部、模型统计、Worker |
| 客户端注册 | `src/client.js`、`src/client/document-bytes.js`、`src/core/formats.js`、`src/core/texture-formats.js` |
| 懒加载运行时 | `src/runtime.js`、`src/ui/viewer-runtime.js`、`src/core/chunk-require.js` |
| 懒加载 UI chunk | `client.ui.styles.js`、`client.ui.texture.js`、`client.locales.*.js` |
| UI | `src/ui/`：框架、坐标轴、控件、偏好；`ui/model/` 与 `ui/texture/` 分别为两个查看器 |
| 场景 | `src/scene/`：渲染器、相机、材质、环境、网格、后处理 |
| 加载器 | `src/loaders/`：模型分派、`workspace/` 工作区读取与纹理加载、`formats/` 格式加载器 |
| 第三方代码 | `src/vendor/`：修改过的 FBX Loader |
| 构建与测试 | `build.mjs`、`tests/run.mjs`、`tests/**/*.mjs` |

`src/client.js` 只负责注册预览和客户端字节读取；`src/runtime.js` 持有 Three.js、场景初始化和格式懒加载分派。UI 入口不直接导入 Three.js；场景代码和纹理 WebGL 预览随懒加载运行时加载。样式、非中英文语言字典和纹理查看器同样是包内 UI chunk；中英文字典保留在入口中，作为 DSH 的回退语言。

## 开发

### 环境要求

- Node.js 24.22.3 或更高的 24.x 版本，或 Node.js 26.13.1 或更高版本。
- npm，并使用仓库中的 `package-lock.json`。

在仓库根目录安装依赖：

```sh
npm ci
```

### 测试

```sh
npm test
```

每个 `tests/**/*.mjs` 文件都在独立的 Node.js 进程中运行，浏览器 shim 和 Worker mock 不会在测试之间串扰。测试覆盖格式加载、工作区读取、渲染器池、SSR、纹理解码和 model-viewer effect 生命周期，不需要启动 DSH，也不需要真实 GPU。

### 构建

```sh
npm run build
```

构建会写出 `dist/client.js`、懒加载运行时、格式与纹理 chunk、UI 样式/语言/纹理 chunk，以及 EXR/HDR Worker。插件版本号会嵌入运行时 HDRI URL，因此修改 `package.json` 后必须重新构建，并把更新后的 `dist/` 与源码一起提交。

### 工作流

1. 修改 `src/` 下的源码。
2. 运行 `npm run build`。
3. 运行 `npm test`。
4. 将 `src/`、重新生成的 `dist/` 以及版本或 lockfile 变更一起提交。

如果使用本地目录链接安装，重建后需要重新加载 DSH，以载入新的客户端 bundle。

CI 使用 Node.js 24.22.3，并在重新构建产生的 `dist/client.js` 或懒加载 chunk 与仓库不一致时失败。运行时 React 19 由 DSH 提供；本地 React 依赖只用于测试和构建解析，生产 bundle 保持 React external。

## 许可证

MIT，见 [LICENSE](https://github.com/ybniaobu/dsh-3d-viewer/blob/main/LICENSE)。第三方声明见 [THIRD_PARTY_NOTICES.md](https://github.com/ybniaobu/dsh-3d-viewer/blob/main/THIRD_PARTY_NOTICES.md)，包括 Three.js（MIT）与 Poly Haven HDRI（CC0）。React 由 DSH 提供。
