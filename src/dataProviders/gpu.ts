import Gio from 'gi://Gio'
import GLib from 'gi://GLib'
import { LOG_PREFIX } from '../constants.js'


// eslint-disable-next-line no-underscore-dangle
Gio._promisify(Gio.File.prototype, 'load_contents_async')

export type GpuEntry = { label: string; utilPct: number; usedGb: number; totalGb: number; tempC: number | null }
export type GpuData = GpuEntry[]

type DiscreteBackend =
	| { kind: 'amd'; basePath: string }
	| { kind: 'nvidia' }
	| { kind: 'none' }

type IntegratedBackend =
	| { kind: 'intel'; cardPath: string }
	| { kind: 'none' }

type Backends = { discrete: DiscreteBackend; integrated: IntegratedBackend }

let backends: Backends | undefined

export default function* (): Generator<GpuData, GpuData, void> {
	while (true) {
		yield getGpuData()
	}
}

function getGpuData(): GpuData {
	if (!backends) {
		backends = detectBackends()
		console.log(`${LOG_PREFIX}: GPU backends: discrete=${backends.discrete.kind} integrated=${backends.integrated.kind}`)
	}

	const entries: GpuData = []

	if (backends.discrete.kind === 'amd') {
		const r = readAmd(backends.discrete.basePath)
		if (r) entries.push({ label: 'GPU AMD', ...r })
	} else if (backends.discrete.kind === 'nvidia') {
		const r = readNvidia()
		if (r) entries.push({ label: 'GPU NVIDIA', ...r })
	}

	if (backends.integrated.kind === 'intel') {
		const r = readIntel(backends.integrated.cardPath)
		if (r) entries.push({ label: 'GPU Intel', ...r })
	}

	return entries
}

function detectBackends(): Backends {
	let discreteBackend: DiscreteBackend = { kind: 'none' }
	let integratedBackend: IntegratedBackend = { kind: 'none' }

	// Scan DRM for AMD and Intel iGPU
	try {
		const drm = Gio.file_new_for_path('/sys/class/drm')
		const en = drm.enumerate_children('standard::name', Gio.FileQueryInfoFlags.NONE, null)

		let info: Gio.FileInfo | null
		while ((info = en.next_file(null)) !== null) {
			const name = info.get_name()
			if (!/^card\d+$/.test(name)) continue
			const basePath = `/sys/class/drm/${name}/device`
			const cardPath = `/sys/class/drm/${name}`

			// AMD discrete
			if (discreteBackend.kind === 'none' &&
				Gio.file_new_for_path(`${basePath}/gpu_busy_percent`).query_exists(null)) {
				discreteBackend = { kind: 'amd', basePath }
				continue
			}

			// Intel iGPU
			if (integratedBackend.kind === 'none') {
				try {
					const vendorFile = Gio.file_new_for_path(`${basePath}/vendor`)
					if (vendorFile.query_exists(null)) {
						const [, bytes] = vendorFile.load_contents(null)
						const vendor = new TextDecoder().decode(bytes).trim()
						if (vendor === '0x8086' &&
							Gio.file_new_for_path(`${cardPath}/gt_cur_freq_mhz`).query_exists(null)) {
							integratedBackend = { kind: 'intel', cardPath }
						}
					}
				} catch (_e) { void _e }
			}
		}
	} catch (_e) { void _e }

	// NVIDIA discrete (if not already found AMD)
	if (discreteBackend.kind === 'none' &&
		Gio.file_new_for_path('/proc/driver/nvidia').query_exists(null)) {
		discreteBackend = { kind: 'nvidia' }
	}

	return { discrete: discreteBackend, integrated: integratedBackend }
}

type GpuReading = { utilPct: number; usedGb: number; totalGb: number; tempC: number | null }

function readAmd(basePath: string): GpuReading | null {
	const readFileSync = (path: string): string => {
		const [, contents] = Gio.file_new_for_path(path).load_contents(null)
		return new TextDecoder().decode(contents).trim()
	}

	try {
		const utilPct = parseInt(readFileSync(`${basePath}/gpu_busy_percent`), 10)
		const usedBytes = parseInt(readFileSync(`${basePath}/mem_info_vram_used`), 10)
		const totalBytes = parseInt(readFileSync(`${basePath}/mem_info_vram_total`), 10)

		return {
			utilPct: Number.isNaN(utilPct) ? 0 : utilPct,
			usedGb: Number.isNaN(usedBytes) ? 0 : usedBytes / 1024 ** 3,
			totalGb: Number.isNaN(totalBytes) ? 0 : totalBytes / 1024 ** 3,
			tempC: readAmdTempC(basePath),
		}
	} catch (e) {
		console.error(`${LOG_PREFIX}: Failed to read AMD GPU data`, e)
		return null
	}
}

function readNvidia(): GpuReading | null {
	try {
		const [ok, stdout] = GLib.spawn_command_line_sync(
			'/usr/bin/nvidia-smi --query-gpu=utilization.gpu,memory.used,memory.total,temperature.gpu --format=csv,noheader,nounits',
		)

		if (!ok || !stdout) return null

		const text = new TextDecoder().decode(stdout).trim()
		const parts = text.split(',').map((s: string) => s.trim())
		if (parts.length < 3) return null

		const utilPct = parseInt(parts[0], 10)
		const usedMb = parseInt(parts[1], 10)
		const totalMb = parseInt(parts[2], 10)
		const tempRaw = parseInt(parts[3], 10)

		if (Number.isNaN(utilPct)) return null

		return {
			utilPct,
			usedGb: Number.isNaN(usedMb) ? 0 : usedMb / 1024,
			totalGb: Number.isNaN(totalMb) ? 0 : totalMb / 1024,
			tempC: Number.isNaN(tempRaw) ? null : tempRaw,
		}
	} catch (e) {
		console.error(`${LOG_PREFIX}: Failed to read NVIDIA GPU data`, e)
		return null
	}
}

function readIntel(cardPath: string): GpuReading | null {
	const readFileSync = (path: string): string => {
		const [, contents] = Gio.file_new_for_path(path).load_contents(null)
		return new TextDecoder().decode(contents).trim()
	}

	try {
		const cur = parseInt(readFileSync(`${cardPath}/gt_cur_freq_mhz`), 10)
		const max = parseInt(readFileSync(`${cardPath}/gt_max_freq_mhz`), 10)

		if (Number.isNaN(cur) || Number.isNaN(max) || max === 0) return null

		return {
			utilPct: Math.round((cur / max) * 100),
			usedGb: 0,
			totalGb: 0,
			tempC: null, // iGPU condivide il pacchetto CPU, nessun sensore dedicato
		}
	} catch (e) {
		console.error(`${LOG_PREFIX}: Failed to read Intel GPU data`, e)
		return null
	}
}

function readAmdTempC(basePath: string): number | null {
	try {
		const hwmonDir = Gio.file_new_for_path(`${basePath}/hwmon`)
		const en = hwmonDir.enumerate_children('standard::name', Gio.FileQueryInfoFlags.NONE, null)
		let info: Gio.FileInfo | null

		while ((info = en.next_file(null)) !== null) {
			const tempPath = `${basePath}/hwmon/${info.get_name()}/temp1_input`
			if (!Gio.file_new_for_path(tempPath).query_exists(null)) continue

			const [, bytes] = Gio.file_new_for_path(tempPath).load_contents(null)
			const milliC = parseInt(new TextDecoder().decode(bytes).trim(), 10)

			if (!Number.isNaN(milliC)) return milliC / 1000
		}
	} catch (_e) { void _e }

	return null
}

