// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 geco14 <https://github.com/geco14>
import Gio from 'gi://Gio'
import { LOG_PREFIX } from '../constants.js'


// eslint-disable-next-line no-underscore-dangle
Gio._promisify(Gio.File.prototype, 'load_contents_async')

export type DiskData = { usedGb: number; totalGb: number; readMbps: number; writeMbps: number }

type IoStats = { readSectors: number; writeSectors: number; time: number }

// Physical block devices only (no partitions, no loop/dm/md)
const PHYSICAL_DISK_RE = /^(sd[a-z]+|nvme\d+n\d+|hd[a-z]+|vd[a-z]+|mmcblk\d+)$/

export default async function* (mountFn: () => string): AsyncGenerator<DiskData, DiskData, void> {
	let prevIo = await getIoStats()

	while (true) {
		const currIo = await getIoStats()
		const spaceData = getSpaceData(mountFn())

		const dtSec = (currIo.time - prevIo.time) / 1_000
		const SECTOR = 512
		const MB = 1024 * 1024

		const readMbps = dtSec > 0
			? Math.max(0, (currIo.readSectors - prevIo.readSectors) * SECTOR / dtSec / MB)
			: 0
		const writeMbps = dtSec > 0
			? Math.max(0, (currIo.writeSectors - prevIo.writeSectors) * SECTOR / dtSec / MB)
			: 0

		prevIo = currIo

		yield { ...spaceData, readMbps, writeMbps }
	}
}

function getSpaceData(mount: string): { usedGb: number; totalGb: number } {
	const GB = 1024 ** 3

	try {
		const info = Gio.file_new_for_path(mount).query_filesystem_info(
			`${Gio.FILE_ATTRIBUTE_FILESYSTEM_SIZE},${Gio.FILE_ATTRIBUTE_FILESYSTEM_FREE}`,
			null,
		)
		const total = info.get_attribute_uint64(Gio.FILE_ATTRIBUTE_FILESYSTEM_SIZE)
		const free = info.get_attribute_uint64(Gio.FILE_ATTRIBUTE_FILESYSTEM_FREE)

		return { totalGb: total / GB, usedGb: Math.max(0, (total - free)) / GB }
	} catch (e) {
		console.error(`${LOG_PREFIX}: Failed to read disk space for ${mount}`, e)

		return { usedGb: 0, totalGb: 0 }
	}
}

async function getIoStats(): Promise<IoStats> {
	try {
		const file = Gio.file_new_for_path('/proc/diskstats')
		// eslint-disable-next-line @typescript-eslint/no-explicit-any
		const [bytes] = await (file as any).load_contents_async(null)
		const text = new TextDecoder().decode(bytes)

		let readSectors = 0
		let writeSectors = 0

		for (const line of text.split('\n')) {
			const parts = line.trim().split(/\s+/)
			if (parts.length < 14) continue
			const name = parts[2]
			if (!PHYSICAL_DISK_RE.test(name)) continue
			readSectors += parseInt(parts[5], 10) || 0
			writeSectors += parseInt(parts[9], 10) || 0
		}

		return { readSectors, writeSectors, time: Date.now() }
	} catch (e) {
		console.error(`${LOG_PREFIX}: Failed to read /proc/diskstats`, e)

		return { readSectors: 0, writeSectors: 0, time: Date.now() }
	}
}
