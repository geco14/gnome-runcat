import Gio from 'gi://Gio'
import { LOG_PREFIX } from '../constants.js'


// eslint-disable-next-line no-underscore-dangle
Gio._promisify(Gio.File.prototype, 'load_contents_async')

let GTop: typeof import('gi://GTop').default | undefined

try {
	({ default: GTop } = await import('gi://GTop'))
} catch {
	console.error(`${LOG_PREFIX}: GTop is not installed. Falling back to /proc/meminfo parsing`)
}

export type RamData = { usedGb: number; totalGb: number }

export default async function* (): AsyncGenerator<RamData, RamData, void> {
	while (true) {
		yield await getRamData()
	}
}

async function getRamData(): Promise<RamData> {
	const GB = 1024 ** 3

	if (GTop) {
		const mem = new GTop.glibtop_mem()
		GTop.glibtop_get_mem(mem)

		if (mem.total === 0) return { usedGb: 0, totalGb: 0 }

		// used = total - free - buffers - cached (actual application usage)
		const used = mem.total - mem.free - mem.buffer - mem.cached
		return {
			usedGb: Math.max(0, used) / GB,
			totalGb: mem.total / GB,
		}
	}

	// Fallback: parse /proc/meminfo (values in kB)
	try {
		const file = Gio.file_new_for_path('/proc/meminfo')
		// eslint-disable-next-line @typescript-eslint/no-explicit-any
		const [contents] = await (file as any).load_contents_async(null)
		const text = new TextDecoder().decode(contents)

		const lines = text.split('\n')
		const getValue = (key: string): number => {
			const line = lines.find(l => l.startsWith(key))
			if (!line) return 0
			return parseInt(line.split(/\s+/)[1], 10)
		}

		const totalKb = getValue('MemTotal:')
		const availableKb = getValue('MemAvailable:')

		if (totalKb === 0) return { usedGb: 0, totalGb: 0 }

		const GB_FROM_KB = 1024 ** 2
		return {
			usedGb: Math.max(0, totalKb - availableKb) / GB_FROM_KB,
			totalGb: totalKb / GB_FROM_KB,
		}
	} catch (e) {
		console.error(`${LOG_PREFIX}: Failed to read /proc/meminfo`, e)
		return { usedGb: 0, totalGb: 0 }
	}
}
