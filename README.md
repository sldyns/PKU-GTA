# PKU-GTA · Yanyuan Free Roam

**[Play in your browser](https://sldyns.github.io/PKU-GTA/)** · [简体中文](README.zh-CN.md) · [Release v0.2.0](https://github.com/sldyns/PKU-GTA/releases/tag/v0.2.0)

Ride through Peking University’s West Gate, walk the shore of Weiming Lake, or fly a helicopter over campus and parachute past Boya Pagoda. PKU-GTA is an unofficial, third-person browser game set on the [PKU-3D campus](https://github.com/sldyns/PKU-3D).

## Gameplay trailer

<a href="https://sldyns.github.io/PKU-GTA/art/trailer/yanyuan-trailer.mp4"><picture><source media="(prefers-reduced-motion: no-preference)" type="image/avif" srcset="docs/media/trailer-60fps.avif"><img src="docs/media/boya-parachute.jpg" width="960" alt="Gameplay trailer: ride through the West Gate, walk by Weiming Lake and parachute past Boya Pagoda. Select to watch with sound."></picture></a>

**[▶ Watch with sound · 34 seconds · 1440p at 60 fps](https://sldyns.github.io/PKU-GTA/art/trailer/yanyuan-trailer.mp4)** · [Download the original MP4](https://github.com/sldyns/PKU-GTA/releases/download/v0.2.0/pku-gta-gameplay-trailer-1440p60.mp4)

## Choose a starting point

| Start | First thing to try |
| --- | --- |
| [Outside the West Gate](https://sldyns.github.io/PKU-GTA/) | The road bike is beside you. Press **F** to mount, then **W** to pedal through the gate and across Alumni Bridge. |
| [Weiming Lake footpath](https://sldyns.github.io/PKU-GTA/?start=lake-path) | Follow the lakeside path on foot. Click the scene and move the mouse to look across the water as you walk. |
| [East Gate lawn](https://sldyns.github.io/PKU-GTA/?start=east-lawn) | The red-and-white EC135 is parked on the grass. Take off here for a view of the lake, the pagoda and the sports fields. |

<table>
  <tr>
    <td width="50%"><a href="https://sldyns.github.io/PKU-GTA/"><img src="docs/media/west-gate-bike.jpg" alt="A student riding a road bike outside the red doors of the West Gate"></a><br><strong>Ride in through the West Gate</strong></td>
    <td width="50%"><a href="https://sldyns.github.io/PKU-GTA/?start=lake-path"><img src="docs/media/lakeside-walk.jpg" alt="A student walking along the tree-lined shore of Weiming Lake"></a><br><strong>Walk the shore of Weiming Lake</strong></td>
  </tr>
  <tr>
    <td width="50%"><a href="https://sldyns.github.io/PKU-GTA/?start=east-lawn"><img src="docs/media/campus-flight.jpg" alt="The red EC135 in flight above a playing field with Weiming Lake to its left"></a><br><strong>Fly from the east lawn toward the lake</strong></td>
    <td width="50%"><a href="https://sldyns.github.io/PKU-GTA/?start=east-lawn"><img src="docs/media/boya-parachute.jpg" alt="Gliding under an open canopy with Boya Pagoda to the left and Weiming Lake ahead"></a><br><strong>Parachute past Boya Pagoda</strong></td>
  </tr>
</table>

## Controls

| Mode | Controls |
| --- | --- |
| On foot | **WASD** or the **arrow keys** to move, **Shift** to run, **Space** to jump. Click the scene to look around with the mouse. |
| Road bike | **F** to mount. **W** to pedal, **Shift** to sprint, release **W** to coast. Steer with the mouse while moving forward, or use **A / D**. Hold **S** to brake, then push backwards with one foot. Stop and press **F** to dismount. |
| Helicopter | **F** to board. **R / C** to climb or descend, **W / S** to fly forward or back, **A / D** to turn. Release the flight controls to hover. Land and press **F** to get out. |
| Parachute | Press **F** in flight to exit and open the canopy automatically. **A / D** steer, **W** glides forward and **S** slows the descent for landing. |
| Map | Press **M** or **Esc**, or click the minimap. Click the map to set a waypoint. A suggested ground route appears when one is available. |

The in-game interface is in Chinese. **地图** opens the map. Under **操作** (controls), **清晰** (Clear) is the default and **动态** (Dynamic) adjusts resolution to frame time. On a touchscreen, drag to look around and use the on-screen movement and vehicle buttons.

## Run locally

Use Python 3.9 or later and a browser with WebGL 2. After cloning this repository, run the following from its root. The campus, models and game runtime are included.

```sh
python3 scripts/campus.py build
python3 -m http.server 4173 --bind 127.0.0.1 --directory dist
```

Open [the local game](http://127.0.0.1:4173/). A standalone checkout can build and play offline.

## Campus, credits and license

Game **v0.2.0** uses the [PKU-3D 2.1.0 campus](https://github.com/sldyns/PKU-3D/releases/tag/v2.1.0). PKU-3D maintains the buildings, terrain and walking surfaces. PKU-GTA maintains the shared character originals, vehicles and game controls. See the [development guide](docs/DEVELOPMENT.md) for the asset workflow.

The game code and original documentation use the [MIT License](LICENSE). Campus geography and the map visible in these screenshots include data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) under the [campus data license](campus/DATA_LICENSE.md). Character models, vehicles and other third-party assets have their own terms. See the [full asset credits](https://sldyns.github.io/PKU-GTA/CREDITS.html).
