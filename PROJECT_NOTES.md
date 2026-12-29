# 书籍效果图生成器（book-mockup-cn）开发笔记

## 1. 项目概览
- **技术栈**：纯前端静态 Web 应用（零后端、无需编译），基于 **Three.js r185 + Vue 3 (ESM) + PDF.js + Mediabunny (WebCodecs)**。
- **支持模式**：`书籍`（胶装 / 骑马订 / 方脊精装 / 圆脊精装）、`海报`、`360° 包装盒`。
- **核心文件**：
  - `index.html`：入口骨架、`importmap`、主题/语言前置脚本、`script.js` 版本参数（当前为 `?v=1797582000023`）。
  - `assets/js/script.js`：核心业务与 3D 建模（未压缩 esbuild 打包，可直接编辑生效）。
  - `assets/js/rainbow.js`：通用 UI 控件（`UploadCard` 等）、国际化、存储与弹窗基础设施。
  - `assets/css/style.css` / `assets/css/rainbow.css`：样式表。
  - `assets/js/vendor/`：本地化的 Three.js、GLTFExporter、PDF.js（含 worker/cmaps/wasm）、Mediabunny。

## 2. 本地启动预览
由于使用了原生 ES Modules 和 `importmap`，**不能直接双击 `index.html`（`file://`）打开**，需通过本地静态服务器访问：

```bash
cd book-mockup-cn
python3 -m http.server 8080
```

浏览器访问 `http://localhost:8080/`。每次修改 `assets/js/script.js` 后，建议同步递增 `index.html` 中 `script.js?v=...` 的版本号（或 `Cmd + Shift + R` 强制刷新）避免浏览器缓存旧脚本。

## 3. 近期已完成改动（2026-12-26 ~ 2026-12-29）

### 2026-12-29
1. **发布至 GitHub 与 GitHub Pages**
   - 公开仓库：`https://github.com/papepopo97-bot/book-mockup-cn`（`main` 分支）
   - 线上地址：`https://papepopo97-bot.github.io/book-mockup-cn/`
   - 新增 `.nojekyll` 避免 Jekyll 过滤静态资源。

2. **函套开口灰板厚度裱纸包边 + 四角 45° 斜接**（`assets/js/script.js`）
   - `createSlipcaseGeometry`：将函套开口处（`x = xOpen`）的四条厚度面改为沿四角对角线精确拼接的 45° 斜角梯形，分别绑定正面/背面/顶面/底面材质；引入 `wrapW = outerW + wall`、`uRim = wall / wrapW`，将对应外表面靠开口边 `wall` 宽度的条带真实折到厚度面上。
   - 半圆抽拉缺口弧形内壁保持 `bookSlipcaseEdge` 纯色（模拟冲切灰板切面），内腔五面保持 `bookSlipcaseInner`。
   - `getArtworkAspectMessage`：函套正/背/顶/底推荐宽高比已计入灰板厚度 `wall`。

3. **方脊精装 / 圆脊精装裱纸包边**（`assets/js/script.js`）
   - `createBookCoverGeometry` / `createBookSpineGeometry` / `createBookModel`：新增 `wrapEdge` 参数，仅在 `hardcover-square` 与 `hardcover-round` 上启用（不影响平装、骑马订、线装与环衬）。
   - 前后封面图按真实展开连续折到上口、下口、前口三条厚度面（兼容直角与圆角封面及翻开动画），书脊侧内部端面与内封面保持原样；通过独立 `surfaceKey` 隔离 90° 折痕法线顶点，避免平滑串色。
   - 书脊图上下边缘同步折到书脊顶底厚度面，并与前后封面保持相同的垂直 UV 比例（`wrapH = height + 2 * thickness`）。

### 2026-12-26 ~ 2026-12-27

1. **书口 / 上书口 / 下书口清空交互统一**（`assets/js/script.js`）
   - `removeBookEdgeArtwork` 改为调用 `clearArtwork(side)`，并将 `bookEdgeSides` 加入 `removableDefaultArtworkSides`。
   - 点击右侧 `×` 后与“封面”上传栏一致：显示 **“未选择文件”** + **上传图标**，隐藏缩略图与 `×` 按钮。

2. **“上下切口”拆分为“上书口”和“下书口”**（`assets/js/script.js`）
   - 界面 `书籍 → 图片` 中拆分为独立上传栏：`上书口`（`book-page-top`）与 `下书口`（`book-page-bottom`），补全中韩文案与纵横比校验。
   - 新增独立 3D 材质 `mockupMaterials.bookPageBottom`，并在胶装/精装页块（`createBookPageBlockGeometry`）、翻页薄片（`turningPage`）和骑马订页组（`createSaddleFolioGeometry`）中将顶面（`+y`）与底面（`-y`）分别绑定到 `bookPageTop` 和 `bookPageBottom`。

3. **书口 / 上书口 / 下书口未选文件时保留默认内页纸纹**（`assets/js/script.js`）
   - 新增 `getDefaultPageEdgeTexture(side)`，当书口/上书口/下书口为“未选择文件”状态时，3D 材质自动回退至内嵌默认纸页条纹贴图（仍支持叠加“切口色”，导出 PNG/MP4/GLB 正常保留）。

4. **精装书新增独立“飘口”调节项**（`assets/js/script.js`）
   - 新增参数 `bookOverhang`（默认 `3 mm`，范围 `0 ~ 15 mm`，步进 `0.1 mm`），仅在 **方脊精装** 和 **圆脊精装** 下显示。
   - 在 `装订` 面板中作为与 `堵头布`、`书槽` 平级的独立 `h3` 小节（位于 `书槽` 后方，子项为 `尺寸 (mm)`）。
   - `createBookModel` 实时根据 `bookOverhang` 计算封面超出书芯的尺寸；飘口为 `0 mm`（齐口）时自动隐藏堵头布。

5. **骑马订书脊与三边书口形态及色调修复**（`assets/js/script.js`）
   - **修复内页中空 Bug**：`createSaddleStitchModel` 中 `turningGeometry = sheetsGeometry.clone()` 原先共享 `userData` 引用，导致静止内页 `foldedSheets` 全部被映射到隐藏材质；已改为独立拷贝 `turningGeometry.userData`。
   - **书脊与书口形态**：引入 `SADDLE_SPINE_ASPECT = 0.65` 实现紧致椭圆 U 型同心套折书脊；设置 `SADDLE_MAX_CREEP_MM = 3.5` 与封面退让步距，形成对称阶梯状微凸书口；修复三边书口连续 UV 映射。
   - **柔和三边书口色调**：`folioCount = 16`、`innerFoldRadius = 0.08 mm`、`paperThickness = folioPitch * 0.9`，夹层材质 `bookSaddleCrevice` 调整为柔和浅暖纸灰 `#d8d4ca` 并在 `applyBookPageEdgeColor` 中与“切口色”联动，色感与精装书口统一。

## 4. 换电脑继续开发提示
- **线上仓库直取**：项目已同步至 `https://github.com/papepopo97-bot/book-mockup-cn`，回家后可直接 `git clone https://github.com/papepopo97-bot/book-mockup-cn.git` 或下载 `https://github.com/papepopo97-bot/book-mockup-cn/archive/refs/heads/main.zip`。
- **本地压缩包**：解压后将 `book-mockup-cn` 设为 Antigravity 工作区，新对话首句可直接发送：
> 请先阅读 `PROJECT_NOTES.md`，然后帮我本地启动预览，我们继续修改这个程序。
