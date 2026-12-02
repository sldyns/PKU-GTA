# PKU-GTA · 燕园自由行

基于 PKU-3D 校园的独立浏览器游戏。玩家从北京大学西门出发，可以走、跑、骑公路自行车，在五四运动场驾驶轻型飞机。地图、模型、贴图、解码器和人物动作均随仓库提供。游戏运行时使用本站资源。

## 本地试玩

需要 Python 3.9+ 和支持 WebGL 2 的现代浏览器。下列命令在仓库根目录运行。

```sh
python3 scripts/campus.py build
python3 -m http.server 4173 --bind 127.0.0.1 --directory dist
```

打开 [本地游戏](http://127.0.0.1:4173/)。构建与试玩可离线进行。用于重制第三方 JavaScript 运行库的开发依赖单独列在锁文件中。

| 操作 | 键位 |
| --- | --- |
| 步行、奔跑、环顾 | WASD 或方向键，Shift 加速，拖动画面环顾 |
| 上下自行车、登离飞机 | 靠近载具按 F。离开前先停稳 |
| 骑车 | W 蹬踏，A / D 转向，S 刹车，松开后滑行 |
| 驾机 | W 加油，A / D 转向或侧倾，R 拉升，C 压低机头，S 收油刹车 |
| 暂停与导航 | Esc、M 或点击雷达。点击地图或地点可设导航点，滚轮或按钮缩放，拖动平移 |
| 触屏 | 左侧方向键、右侧交互与升降键，拖动场景环顾 |

飞机停在五四运动场南侧，可沿场地向北起飞。暂停菜单提供西门、未名湖和起降点三个快速出发点。载具会留在停放的位置。导航显示目标方向与直线距离，并在可用时绘制校园地面路网建议路线。飞行采用街机操控和建筑轮廓近似碰撞。自由探索使用独立的游戏 HUD、地图、声效和角色动作。

## 维护校园素材

PKU-3D 是校园建模来源。PKU-GTA 在 `campus/` 收录一份可分发构建快照，连同来源、许可和每个文件的 SHA-256 一起提交 Git。玩家只需克隆本仓库。场景缓存、启动包和离线回退均随版本固定。

上游完成校园构建后，在本仓库运行：

```sh
python3 scripts/campus.py sync ../pku
python3 scripts/campus.py verify
python3 scripts/campus.py build
npm test
```

导入会先暂存并校验文件，再替换本地校园目录。核对 `campus/campus.lock.json` 的场景哈希与文件变化，并实际试玩西门、湖畔和起降场，再提交升级。锁文件中的 `checkoutHeadAtImport` 记录导入时的上游工作区提交。构建可能包含额外的本地改动，文件指纹是精确复现该快照的依据。适配器从上游网站包保留校园公共运行库，并为游戏提供独立入口。上游入口边界发生变化会中止导入。

## 角色与渲染

校外远景使用固定版本 OpenFreeMap / OpenMapTiles 的 OSM 街廓。原始 25 块矢量数据与生成的几何都收在 `art/surroundings/`，用于空中视野的地平线过渡。建筑高度优先采用瓦片属性，缺少高度时使用示意体量。地面和飞行仍使用 PKU-3D 的活动边界。安装开发依赖后可运行 `node scripts/surroundings.mjs` 从随仓库的瓦片重建。

人物使用带纹理、法线、粗糙度和骨骼的 Rocketbox 角色。步行与奔跑使用不同的动作捕捉素材，骑行用同一套骨骼对齐车把和踏板。公路车和轻型飞机各有三档模型，按投影尺寸切换。默认使用 PKU-3D 的原生高画质。暂停菜单的「操作」页可切换额外的远景树木与屋顶分级，设置会保存在当前浏览器。两种模式都保留近景模型、阴影和反射。车辆与角色参与校园深度测试、受光和反射。GPU 帧队列仍由 PKU-3D 控制。

`game/` 包含游戏源码和随站分发的运行库，`art/` 包含可直接使用的美术素材、模型和许可证。重新打包 JS 依赖可运行 `npm ci && node scripts/vendor.mjs`。角色提取脚本接受固定版本 Avatar Studio 的 ethan_casual.glb 或 mei_casual.glb，保留原始网格与图像。独立的奔跑动作可用 `node scripts/sprint.mjs` 从随仓库提供的 Microsoft Rocketbox FBX 重建。完整素材来源见 [署名](CREDITS.html) 及[校园数据许可](campus/DATA_LICENSE.md)。

## 独立 GitHub Pages

`.github/workflows/pages.yml` 在 main 上执行测试、校验校园素材、构建并上传本站。仓库发布后，Pages 构建源选择 GitHub Actions。网站使用相对路径，可以部署在 `/PKU-GTA/`，与 PKU-3D 分开发布。
