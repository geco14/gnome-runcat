// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 geco14 <https://github.com/geco14>
import Gio from 'gi://Gio'
import { LOG_PREFIX } from '../constants.js'


// eslint-disable-next-line no-underscore-dangle
Gio._promisify(Gio.File.prototype, 'load_contents_async')

export type NetData = { rxMbps: number; txMbps: number }

type NetStats = { rx: number; tx: number; time: number }

export default async function* (): AsyncGenerator<NetData, NetData, void> {
	let prev = await getNetStats()

	while (true) {
		const curr = await getNetStats()
		const dtSec = (curr.time - prev.time) / 1_000

		if (dtSec <= 0) {
			prev = curr
			yield { rxMbps: 0, txMbps: 0 }
			continue
		}

		const rxBytes = Math.max(0, curr.rx - prev.rx)
		const txBytes = Math.max(0, curr.tx - prev.tx)

		prev = curr
		yield {
			rxMbps: (rxBytes / dtSec) / (1024 * 1024),
			txMbps: (txBytes / dtSec) / (1024 * 1024),
		}
	}
}

async function getNetStats(): Promise<NetStats> {
	try {
		const file = Gio.file_new_for_path('/proc/net/dev')
		// eslint-disable-next-line @typescript-eslint/no-explicit-any
		const [bytes] = await (file as any).load_contents_async(null)
		const text = new TextDecoder().decode(bytes)

		// First two lines are headers
		const lines = text.split('\n').slice(2)
		let totalRx = 0
		let totalTx = 0

		for (const line of lines) {
			const trimmed = line.trim()
			if (!trimmed) continue

			const colonIdx = trimmed.indexOf(':')
			if (colonIdx === -1) continue

			const iface = trimmed.slice(0, colonIdx).trim()
			// Skip loopback
			if (iface === 'lo') continue

			const values = trimmed.slice(colonIdx + 1).trim().split(/\s+/)
			// /proc/net/dev columns: rx_bytes rx_packets ... (8 cols) tx_bytes tx_packets ...
			totalRx += parseInt(values[0], 10) || 0
			totalTx += parseInt(values[8], 10) || 0
		}

		return { rx: totalRx, tx: totalTx, time: Date.now() }
	} catch (e) {
		console.error(`${LOG_PREFIX}: Failed to read /proc/net/dev`, e)
		return { rx: 0, tx: 0, time: Date.now() }
	}
}
