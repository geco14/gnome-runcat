<img height="165" src="src/resources/se.kolesnikov.runcat.svg" alt="RunCat for GNOME Shell Logo" align="right" />

# RunCat for GNOME Shell — Extended Monitoring Fork

> **This is a personal fork** of [win0err/gnome-runcat](https://github.com/win0err/gnome-runcat) maintained by [@geco14](https://github.com/geco14).
> It extends the original extension with detailed system monitoring directly in the GNOME top bar menu.

**RunCat** provides a key-frame animation to the GNOME Shell top bar.
Animation speed changes depending on CPU usage.

<br />

![RunCat for GNOME Shell](assets/runcat-header.gif)

## What's new in this fork

### CPU
- **User / kernel breakdown** — shows how much CPU is used by user processes vs the kernel (`user: X% | sys: Y%`)
- **Package temperature** — reads from `/sys/class/hwmon` via `coretemp` (Intel) or `k10temp` (AMD)

### GPU
- **Multi-backend support** — AMD discrete, NVIDIA discrete, and Intel iGPU are all detected and shown simultaneously
- **AMD** — utilization via `gpu_busy_percent`, VRAM via `mem_info_vram_*`, temperature via the card's hwmon
- **NVIDIA** — utilization, VRAM and temperature via `nvidia-smi`
- **Intel iGPU** — frequency-based load (`gt_cur_freq_mhz / gt_max_freq_mhz`); no dedicated temperature sensor on iGPU

### Network
- Download (↓) and upload (↑) speed in real time, calculated from `/proc/net/dev` across all physical interfaces

### Disk
- **Space usage** — used / total for any configurable mount point (default: `/`)
- **Read / write speed** — aggregated I/O across all physical disks from `/proc/diskstats`

### Settings
Every new feature can be toggled independently from the extension preferences:

| Setting | Description |
|---|---|
| CPU usage | Show / hide the CPU row |
| CPU user/kernel breakdown | Show `user: X% \| sys: Y%` detail |
| CPU temperature | Show package temperature |
| RAM usage | Show / hide RAM row |
| Discrete GPU | Show AMD or NVIDIA GPU (expandable) |
| → GPU temperature | Show GPU °C |
| → VRAM usage | Show used / total VRAM |
| Intel iGPU | Show Intel integrated GPU row |
| Network speed | Show ↓ / ↑ speed |
| Disk (expandable) | Show / hide disk section |
| → Disk space | Show used / total for mount point |
| → Disk I/O | Show R/W speed |
| → Mount point | Configurable (default: `/`) |

---

## Installation

### From source (this fork)

```bash
git clone https://github.com/geco14/gnome-runcat.git
cd gnome-runcat
npm i
make install
```

Then restart GNOME Shell and enable the extension:
```bash
gnome-extensions enable runcat@kolesnikov.se
```

> **Note:** after installation, recompile the GSettings schema:
> ```bash
> glib-compile-schemas ~/.local/share/gnome-shell/extensions/runcat@kolesnikov.se/schemas/
> ```
> or simply run `make install` which handles this automatically.

### Managing preferences
- Right-click the extension icon on the top bar → **Settings**
- Or: GNOME Extensions → RunCat → ⚙️
- Or directly via dconf: `dconf list /org/gnome/shell/extensions/runcat/`

---

## Development

```bash
npm i              # install dependencies (once)
npm run build      # compile TypeScript
npm run test       # run all tests
npm run test:lint  # lint only
```

---

## Credits

Original extension by [Sergei Kolesnikov](https://github.com/win0err) — [win0err/gnome-runcat](https://github.com/win0err/gnome-runcat)

Cat images by [Takuto Nakamura](https://github.com/Kyome22) — [macOS RunCat](https://kyome.io/runcat/index.html)

Extended monitoring fork by [@geco14](https://github.com/geco14)

---

_Licensed under [GPL-3.0](LICENSE)_
