import Gio from 'gi://Gio'
import { LOG_PREFIX } from '../constants.js'


export const MAX_CPU_UTILIZATION = 1.0

export type CpuData = { util: number; user: number; system: number; tempC: number | null }

type CpuStats = { active: number; total: number; user: number; system: number }


// eslint-disable-next-line no-underscore-dangle
Gio._promisify(Gio.File.prototype, 'load_contents_async')

let GTop: typeof import('gi://GTop').default | undefined

try {
	({ default: GTop } = await import('gi://GTop'))

	GTop.glibtop_init()
} catch {
	console.error(`${LOG_PREFIX}: GTop is not installed. Falling back to /proc/stat parsing`)
}


export default async function* (): AsyncGenerator<CpuData, CpuData, void> {
	let prev = await getCpuStats()

	while (true) {
		const curr = await getCpuStats()

		const totalDiff = Math.max(curr.total - prev.total, MAX_CPU_UTILIZATION)
		let util = (curr.active - prev.active) / totalDiff
		let user = (curr.user - prev.user) / totalDiff
		let system = (curr.system - prev.system) / totalDiff

		if (Number.isNaN(util) || !Number.isFinite(util)) {
			const data = JSON.stringify({ curr, prev })

			console.log(`${LOG_PREFIX}: cpu utilization is ${util}, data: ${data}`)

			util = 0
			user = 0
			system = 0
		}

		prev = curr

		yield { util, user, system, tempC: readCpuTempC() }
	}
}



async function getCpuStats(): Promise<CpuStats> {
	try {
		if (!GTop) {
			return getCpuStatsFallback()
		}

		const cpu = new GTop.glibtop_cpu()

		GTop.glibtop_get_cpu(cpu)

		return {
			active: cpu.user + cpu.sys + cpu.nice,
			total: cpu.total,
			user: cpu.user + cpu.nice,
			system: cpu.sys,
		}
	} catch (e) {
		console.error(`${LOG_PREFIX}: ${e}`)

		return { active: 0, total: 0, user: 0, system: 0 }
	}
}


async function getCpuStatsFallback(): Promise<CpuStats> {
	const procStatFile = Gio.File.new_for_path('/proc/stat')

	const [bytes] = await procStatFile.load_contents_async(null)
	const contents = new TextDecoder('utf-8').decode(bytes)

	const data = contents
		.split('\n')
		.filter(line => line.startsWith('cpu'))
		.reduce<Record<string, CpuStats>>(
			(acc, line) => {
				const [name, data] = parseCpuLine(line)

				acc[name] = data

				return acc
			},
			{},
		)

	return data['cpu']

}

function parseCpuLine(line: string): [string, CpuStats] {
	const [name, ...values] = line.trim().split(/[\s]+/)

	// see `man proc_stat` and glibtop's `glibtop_get_cpu_s function` in cpu.c
	// user nice sys idle iowait irq softirq steal ...
	const [user, nice, sys, idle] = values.map(n => parseInt(n, 10))

	return [
		name,
		{
			active: user + sys + nice,
			total: user + nice + sys + idle,
			user: user + nice,
			system: sys,
		},
	]
}

function readCpuTempC(): number | null {
	try {
		const hwmon = Gio.file_new_for_path('/sys/class/hwmon')
		const en = hwmon.enumerate_children('standard::name', Gio.FileQueryInfoFlags.NONE, null)
		let info: Gio.FileInfo | null

		while ((info = en.next_file(null)) !== null) {
			const base = `/sys/class/hwmon/${info.get_name()}`

			try {
				const [, nameBytes] = Gio.file_new_for_path(`${base}/name`).load_contents(null)
				const hwmonName = new TextDecoder().decode(nameBytes).trim()

				// coretemp = Intel package temp, k10temp = AMD die temp
				if (hwmonName !== 'coretemp' && hwmonName !== 'k10temp') continue

				const [, tempBytes] = Gio.file_new_for_path(`${base}/temp1_input`).load_contents(null)
				const milliC = parseInt(new TextDecoder().decode(tempBytes).trim(), 10)

				if (!Number.isNaN(milliC)) return milliC / 1000
			} catch (_e) { void _e }
		}
	} catch (_e) { void _e }

	return null
}
