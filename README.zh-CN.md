# PKU-GTA · 燕园自由行

**[在线试玩](https://sldyns.github.io/PKU-GTA/)** · [English](README.md) · [v0.2.0 发行说明](https://github.com/sldyns/PKU-GTA/releases/tag/v0.2.0)

从北京大学西门外骑车进校，沿未名湖散步，或驾驶直升机飞过校园，在博雅塔旁跳伞。PKU-GTA 是一款非官方的第三人称浏览器游戏，校园来自 [PKU-3D](https://github.com/sldyns/PKU-3D)。

## 游戏宣传片

<a href="https://sldyns.github.io/PKU-GTA/art/trailer/yanyuan-trailer.mp4"><picture><source media="(prefers-reduced-motion: no-preference)" type="image/avif" srcset="docs/media/trailer-60fps.avif"><img src="docs/media/boya-parachute.jpg" width="960" alt="实机宣传片：从西门骑进校园，漫步未名湖，再从直升机跳伞飞过博雅塔。点击观看有声版。"></picture></a>

**[▶ 播放有声版 · 34 秒 · 1440p / 60 帧](https://sldyns.github.io/PKU-GTA/art/trailer/yanyuan-trailer.mp4)** · [下载 MP4 原片](https://github.com/sldyns/PKU-GTA/releases/download/v0.2.0/pku-gta-gameplay-trailer-1440p60.mp4)

## 选个地方出发

| 起点 | 到了怎么玩 |
| --- | --- |
| [西校门外](https://sldyns.github.io/PKU-GTA/) | 公路自行车就在身旁。按 **F** 上车，按 **W** 蹬踏，从西门中央门洞骑进去，过校友桥。 |
| [未名湖畔步道](https://sldyns.github.io/PKU-GTA/?start=lake-path) | 沿湖岸步道散步。点击画面后，边走边移动鼠标就能环顾对岸。 |
| [东侧门恬园草坪](https://sldyns.github.io/PKU-GTA/?start=east-lawn) | 红白相间的 EC135 就停在草地上。从这里起飞，可以俯瞰未名湖、博雅塔和运动场。 |

<table>
  <tr>
    <td width="50%"><a href="https://sldyns.github.io/PKU-GTA/"><img src="docs/media/west-gate-bike.jpg" alt="学生骑着公路自行车经过西校门的红色门扇"></a><br><strong>从西校门骑车进校</strong></td>
    <td width="50%"><a href="https://sldyns.github.io/PKU-GTA/?start=lake-path"><img src="docs/media/lakeside-walk.jpg" alt="学生沿绿树环绕的未名湖岸步行"></a><br><strong>沿未名湖畔散步</strong></td>
  </tr>
  <tr>
    <td width="50%"><a href="https://sldyns.github.io/PKU-GTA/?start=east-lawn"><img src="docs/media/campus-flight.jpg" alt="红白色 EC135 飞过运动场，左侧能看到未名湖"></a><br><strong>从东侧门草坪飞向未名湖</strong></td>
    <td width="50%"><a href="https://sldyns.github.io/PKU-GTA/?start=east-lawn"><img src="docs/media/boya-parachute.jpg" alt="玩家撑开翼伞，左侧是博雅塔，前方是未名湖"></a><br><strong>从博雅塔旁滑翔而过</strong></td>
  </tr>
</table>

## 操作

| 模式 | 键位 |
| --- | --- |
| 步行 | **WASD** 或**方向键**移动，**Shift** 奔跑，**空格**跳跃。点击画面后移动鼠标即可环顾。 |
| 自行车 | 靠近按 **F** 上车。**W** 蹬踏，**Shift** 加速，松开 **W** 滑行。前进时随鼠标视角转向，也可用 **A / D**。按住 **S** 刹车，停稳后继续按住可单脚撑地倒车。停稳后按 **F** 下车。 |
| 直升机 | **F** 登机，**R / C** 爬升或下降，**W / S** 前飞或后退，**A / D** 转向。松开飞行按键可悬停，着陆后按 **F** 离机。 |
| 跳伞 | 飞行中按 **F** 离机并自动开伞。**A / D** 转向，**W** 向前滑翔，**S** 减速着陆。 |
| 地图 | 按 **M**、**Esc** 或点击小地图。点击地图设置导航点，有可用的地面路线时会显示建议走法。 |

游戏界面为中文。「操作」页里的渲染精度默认为「清晰」，也可选择随帧耗时调整分辨率的「动态」。在触屏上，拖动画面环顾，用屏幕上的方向键和载具按钮操作。

## 本地试玩

需要 Python 3.9 或更高版本，以及支持 WebGL 2 的浏览器。克隆仓库后，在根目录运行以下命令。校园、模型与游戏运行库均已随仓库提供。

```sh
python3 scripts/campus.py build
python3 -m http.server 4173 --bind 127.0.0.1 --directory dist
```

打开[本地游戏](http://127.0.0.1:4173/)。单独克隆游戏仓库即可离线构建和试玩。

## 校园来源、署名与许可

游戏 **v0.2.0** 使用 [PKU-3D 2.1.0 校园](https://github.com/sldyns/PKU-3D/releases/tag/v2.1.0)。建筑、地形和步行面由 PKU-3D 维护。共享人物原件、载具和游戏操作由 PKU-GTA 维护。同步校园和重建素材的方法见[开发文档](docs/DEVELOPMENT.md)。

游戏代码和原创文档使用 [MIT 许可证](LICENSE)。校园地理数据及上方截图中的地图包含 © [OpenStreetMap 贡献者](https://www.openstreetmap.org/copyright)的数据，详见[校园数据许可](campus/DATA_LICENSE.md)。角色、载具及其他第三方素材各自适用相应条款，见[完整素材署名](https://sldyns.github.io/PKU-GTA/CREDITS.html)。
