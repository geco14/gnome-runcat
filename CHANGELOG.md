# Changelog — Extended Monitoring Fork

This fork is based on [win0err/gnome-runcat](https://github.com/win0err/gnome-runcat) v31.
All changes below are additions on top of the original codebase.

---

## Fork by [@geco14](https://github.com/geco14) — based on v31

### New features

#### CPU
- **User / kernel breakdown** — the CPU menu row now optionally shows `user: X% | sys: Y%` to distinguish user-space load from kernel load
- **Package temperature** — reads CPU temperature from `/sys/class/hwmon` using the `coretemp` driver (Intel) or `k10temp` driver (AMD)

#### GPU — multi-backend support
- **AMD discrete GPU** — utilization via `gpu_busy_percent`, VRAM via `mem_info_vram_*`, temperature via the card's own hwmon sensor
- **NVIDIA discrete GPU** — utilization, VRAM and temperature queried via `nvidia-smi`
- **Intel iGPU** — frequency-based load estimate (`gt_cur_freq_mhz / gt_max_freq_mhz`); shown as a separate menu row alongside any discrete GPU
- AMD and NVIDIA are no longer mutually exclusive with Intel iGPU — all detected GPUs are shown simultaneously

#### Network
- New **NET** menu row showing real-time download (↓) and upload (↑) speed
- Data sourced from `/proc/net/dev`, aggregated across all physical interfaces (loopback excluded)
- Speed automatically formatted as MB/s or KB/s

#### Disk
- New **Disk** menu row showing:
  - **Space usage** — used / total GB for a configurable mount point
  - **Read / write speed** — aggregated I/O across all physical block devices from `/proc/diskstats`
- Mount point is configurable from the preferences (default: `/`)

### Settings — granular toggles
Every new metric can be enabled or disabled individually from the extension preferences (**Monitoring** section):

| Key | Default | Description |
|---|---|---|
| `show-cpu` | on | CPU usage row |
| `show-cpu-breakdown` | on | User/kernel split in CPU row |
| `show-cpu-temp` | on | CPU package temperature |
| `show-ram` | on | RAM usage row |
| `show-gpu` | on | Discrete GPU row (expandable) |
| `show-gpu-temp` | on | GPU temperature |
| `show-gpu-mem` | on | GPU VRAM usage |
| `show-igpu` | on | Intel iGPU row |
| `show-net` | on | Network speed row |
| `show-disk` | on | Disk section (expandable) |
| `show-disk-space` | on | Disk space usage |
| `show-disk-io` | on | Disk read/write speed |
| `disk-mount` | `/` | Mount point to monitor |

### Files added
- `src/dataProviders/net.ts` — network speed provider
- `src/dataProviders/disk.ts` — disk space and I/O provider
- `src/dataProviders/gpu.ts` — rewritten to support multiple GPU backends simultaneously

### Files modified
- `src/dataProviders/cpu.ts` — extended with user/kernel breakdown and temperature
- `src/indicator.ts` — wired all new providers and settings into the menu and tooltip
- `src/constants.ts` — added `monitorItems` settings keys
- `src/prefs.ts` — added bindings for all new settings
- `src/resources/ui/preferences.ui` — added Monitoring section with all new toggles
- `src/schemas/org.gnome.shell.extensions.runcat.gschema.xml` — added all new GSettings keys
- `src/metadata.json` — updated URL and description for the fork
- `README.md` — rewritten to document the fork

---

## Upstream history

For the original changelog see the [upstream repository](https://github.com/win0err/gnome-runcat).
