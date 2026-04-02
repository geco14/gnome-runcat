import Gio from 'gi://Gio'
import Gtk from 'gi://Gtk'
import GObject from 'gi://GObject'
import GLib from 'gi://GLib'
import St from 'gi://St'

import * as Main from 'resource:///org/gnome/shell/ui/main.js'
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js'
import { trySpawnCommandLine } from 'resource:///org/gnome/shell/misc/util.js'
import { type PopupMenu, PopupMenuItem, PopupSeparatorMenuItem } from 'resource:///org/gnome/shell/ui/popupMenu.js'
import { type Extension, gettext as _ } from 'resource:///org/gnome/shell/extensions/extension.js'

import {
	SYSTEM_MONITOR_COMMAND,
	enumToDisplayingItems,
	gioSettingsKeys,
	gObjectProperties,
	gObjectPropertyNames,
} from './constants.js'

import { getAnimationInterval, spritesGenerator } from './utils.js'
import createCpuGenerator, { MAX_CPU_UTILIZATION, type CpuData } from './dataProviders/cpu.js'
import createRamGenerator, { type RamData } from './dataProviders/ram.js'
import createGpuGenerator, { type GpuData } from './dataProviders/gpu.js'
import createNetGenerator, { type NetData } from './dataProviders/net.js'
import createDiskGenerator, { type DiskData } from './dataProviders/disk.js'
import type { DisplayingItems, DisplayingItemsOption, CharacterState, WithInheritedGObjectParams } from './types'



export default class RunCatIndicator extends PanelMenu.Button
	implements WithInheritedGObjectParams<typeof gObjectProperties> {

	declare menu: PopupMenu
	declare idleThreshold: number
	declare displayingItems: DisplayingItems
	declare isSpeedInverted: boolean
	declare useCustomSystemMonitor: boolean
	declare customSystemMonitorCommand: string
	declare currentText: string
	declare currentIcon: Gio.Icon
	declare tooltip_text: string

	static {
		GObject.registerClass({ Properties: gObjectProperties }, this)
	}

	#extension: Extension
	#sourceIds: Record<string, number> = {}
	#cpuMenuItem!: PopupMenuItem
	#ramMenuItem!: PopupMenuItem
	#gpuMenuItem!: PopupMenuItem
	#iGpuMenuItem!: PopupMenuItem
	#netMenuItem!: PopupMenuItem
	#diskMenuItem!: PopupMenuItem
	#showCpu = true
	#showCpuBreakdown = true
	#showCpuTemp = true
	#showRam = true
	#showGpu = true
	#showGpuTemp = true
	#showGpuMem = true
	#showIGpu = true
	#showNet = true
	#showDisk = true
	#showDiskSpace = true
	#showDiskIo = true
	#diskMount = '/'
	#dataProviders: Record<string, AsyncGenerator> = { cpu: createCpuGenerator(), ram: createRamGenerator(), net: createNetGenerator(), disk: createDiskGenerator(() => this.#diskMount) }
	#gpuProvider: Generator<GpuData, GpuData, void> = createGpuGenerator()
	#data: { cpu: CpuData; ram: RamData; gpu: GpuData; net: NetData; disk: DiskData } = { cpu: { util: 0, user: 0, system: 0, tempC: null }, ram: { usedGb: 0, totalGb: 0 }, gpu: [], net: { rxMbps: 0, txMbps: 0 }, disk: { usedGb: 0, totalGb: 0, readMbps: 0, writeMbps: 0 } }
	#icons!: Record<CharacterState, ReturnType<typeof spritesGenerator>>
	#formatter = new Intl.NumberFormat(undefined, {
		maximumFractionDigits: 0,
		style: 'percent',
	})

	constructor(extension: Extension) {
		super(0.5, 'RunCat', false)

		this.#extension = extension

		this.#initSettingsListeners()
		this.#initUi()
		this.#initIcons()
		this.#initSources() // async
	}

	async refreshData() {
		const [{ value: cpuValue }, { value: ramValue }, { value: netValue }, { value: diskValue }] = await Promise.all([
			this.#dataProviders.cpu.next(),
			this.#dataProviders.ram.next(),
			this.#dataProviders.net.next(),
			this.#dataProviders.disk.next(),
		])

		this.#data.cpu = cpuValue as CpuData
		this.#data.ram = ramValue as RamData
		this.#data.gpu = this.#gpuProvider.next().value as GpuData
		this.#data.net = netValue as NetData
		this.#data.disk = diskValue as DiskData
	}


	repaintUi() {
		let utilization = this.#data?.cpu.util
		let isActive = utilization > this.idleThreshold / 100

		if (this.isSpeedInverted) {
			utilization = MAX_CPU_UTILIZATION - utilization
			isActive = true  // always active when speed is inverted
		}

		const characterState: CharacterState = isActive ? 'active' : 'idle'
		const [sprite, spritesCount] = this.#icons[characterState].next().value

		this.currentIcon = sprite
		this.currentText = this.#formatter.format(this.#data.cpu.util)

		const { util, user, system, tempC } = this.#data.cpu
		const cpuTempPart = (this.#showCpuTemp && tempC !== null) ? `  |  ${tempC.toFixed(0)}\u00b0C` : ''
		const cpuBreakdownPart = this.#showCpuBreakdown
			? `  (user: ${this.#formatter.format(user)} | sys: ${this.#formatter.format(system)})`
			: ''
		const cpuStr = this.#showCpu
			? `CPU: ${this.#formatter.format(util)}${cpuBreakdownPart}${cpuTempPart}`
			: null
		const ramStr = this.#showRam
			? `RAM: ${this.#data.ram.usedGb.toFixed(1)} / ${this.#data.ram.totalGb.toFixed(1)} GB`
			: null
		const gpuStr = (this.#showGpu && this.#data.gpu.length > 0)
			? this.#data.gpu
				.filter(g => g.label !== 'GPU Intel' || this.#showIGpu)
				.map(g => {
					if (g.label === 'GPU Intel') return `${g.label}: ${g.utilPct}% (freq rel.)`
					const t = (this.#showGpuTemp && g.tempC !== null) ? `  |  ${g.tempC.toFixed(0)}\u00b0C` : ''
					const mem = (this.#showGpuMem && g.totalGb > 0) ? ` | ${g.usedGb.toFixed(1)} / ${g.totalGb.toFixed(1)} GB` : ''
					return `${g.label}: ${g.utilPct}%${mem}${t}`
				}).join('\n')
			: (this.#showIGpu ? this.#data.gpu.filter(g => g.label === 'GPU Intel').map(g => `${g.label}: ${g.utilPct}% (freq rel.)`).join('\n') || null : null)
		const netStr = this.#showNet
			? `NET: \u2193 ${formatNetSpeed(this.#data.net.rxMbps)} | \u2191 ${formatNetSpeed(this.#data.net.txMbps)}`
			: null
		const { usedGb: dUsed, totalGb: dTotal, readMbps, writeMbps } = this.#data.disk
		let diskStr: string | null = null
		if (this.#showDisk) {
			const spacePart = (this.#showDiskSpace && dTotal > 0) ? `${dUsed.toFixed(0)} / ${dTotal.toFixed(0)} GB` : null
			const ioPart = this.#showDiskIo ? `R: ${formatNetSpeed(readMbps)}  W: ${formatNetSpeed(writeMbps)}` : null
			const parts = [spacePart, ioPart].filter(Boolean).join('  |  ')
			if (parts) diskStr = `Disk (${this.#diskMount}): ${parts}`
		}
		this.tooltip_text = [cpuStr, ramStr, gpuStr, netStr, diskStr]
			.filter((v): v is string => v !== null)
			.join('\n')

		const animationInterval = getAnimationInterval(utilization, spritesCount)

		this.#sourceIds.repaintUi = GLib.timeout_add(
			GLib.PRIORITY_DEFAULT,
			animationInterval,
			() => this.repaintUi(),
		)

		return GLib.SOURCE_REMOVE
	}

	#initIcons() {
		this.#icons = {
			idle: spritesGenerator(this.#extension.path, 'idle'),
			active: spritesGenerator(this.#extension.path, 'active'),
		}

		const [sprite] = this.#icons.idle.next().value

		this.currentIcon = sprite
	}

	#initUi() {
		const builder = new Gtk.Builder({ translationDomain: this.#extension.uuid })

		builder.add_from_file(`${this.#extension.path}/resources/ui/extension.ui`)

		const box = builder.get_object<St.BoxLayout>('box')
		const label = builder.get_object<St.Label>('label')

		this.bind_property(
			gObjectPropertyNames.currentText,
			label, 'text',
			GObject.BindingFlags.DEFAULT,
		)

		this.bind_property_full(
			gObjectPropertyNames.displayingItems,
			label, 'visible',
			GObject.BindingFlags.SYNC_CREATE,
			// Types are broken, see https://github.com/gjsify/ts-for-gir/issues/154
			// eslint-disable-next-line @typescript-eslint/no-explicit-any
			(_, { percentage }: DisplayingItems) => [true, percentage] as any,
			null,
		)

		const icon = builder.get_object<St.Icon>('icon')

		this.bind_property(
			gObjectPropertyNames.currentIcon,
			icon, 'gicon',
			GObject.BindingFlags.DEFAULT,
		)

		this.bind_property_full(
			gObjectPropertyNames.displayingItems,
			icon, 'visible',
			GObject.BindingFlags.SYNC_CREATE,
			// Types are broken, see https://github.com/gjsify/ts-for-gir/issues/154
			// eslint-disable-next-line @typescript-eslint/no-explicit-any
			(_, { character }: DisplayingItems) => [true, character] as any,
			null,
		)

		box.add_child(icon)
		box.add_child(label)

		this.add_child(box)

		this.#cpuMenuItem = new PopupMenuItem('CPU: …', { reactive: false })
		this.#ramMenuItem = new PopupMenuItem('RAM: …', { reactive: false })
		this.#gpuMenuItem = new PopupMenuItem('GPU: …', { reactive: false })
		this.#gpuMenuItem.visible = false
		this.#iGpuMenuItem = new PopupMenuItem('GPU Intel: …', { reactive: false })
		this.#iGpuMenuItem.visible = false
		this.#netMenuItem = new PopupMenuItem('NET: …', { reactive: false })
		this.#diskMenuItem = new PopupMenuItem('Disk: \u2026', { reactive: false })
		this.menu.addMenuItem(this.#cpuMenuItem)
		this.menu.addMenuItem(this.#ramMenuItem)
		this.menu.addMenuItem(this.#gpuMenuItem)
		this.menu.addMenuItem(this.#iGpuMenuItem)
		this.menu.addMenuItem(this.#netMenuItem)
		this.menu.addMenuItem(this.#diskMenuItem)
		this.menu.addMenuItem(new PopupSeparatorMenuItem())

		this.menu.connect('open-state-changed', (_m: PopupMenu, open: boolean): undefined => {
			if (open) {
				this.#updateMenuItems()
				this.#sourceIds.menuRefresh = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 1_000, () => {
					this.#updateMenuItems()
					return GLib.SOURCE_CONTINUE
				})
			} else {
				if (this.#sourceIds.menuRefresh) {
					GLib.source_remove(this.#sourceIds.menuRefresh)
					delete this.#sourceIds.menuRefresh
				}
			}
		})

		this.menu.addAction(
			_('Open System Monitor'),
			() => {
				const command = this.useCustomSystemMonitor
					? this.customSystemMonitorCommand
					: SYSTEM_MONITOR_COMMAND

				try {
					trySpawnCommandLine(command)
				} catch (e: unknown) {
					if (e instanceof Error) {
						Main.notifyError(
							_('Execution of “%s” failed').format(command),
							e.message,
						)
					}

					console.error(e)
				}
			},
		)

		this.menu.addMenuItem(new PopupSeparatorMenuItem())
		this.menu.addAction(_('Settings'), () => {
			try {
				this.#extension.openPreferences()
			} catch (e: unknown) {
				if (e instanceof Error) {
					Main.notifyError(_('Failed to open extension settings'), e.message)
				}

				console.error(e)
			}
		})
	}

	#initSettingsListeners() {
		const settings = this.#extension.getSettings()

		settings.bind(
			gioSettingsKeys.INVERT_SPEED,
			this, gObjectPropertyNames.isSpeedInverted,
			Gio.SettingsBindFlags.DEFAULT,
		)

		settings.bind(
			gioSettingsKeys.IDLE_THRESHOLD,
			this, gObjectPropertyNames.idleThreshold,
			Gio.SettingsBindFlags.DEFAULT,
		)

		settings.bind(
			gioSettingsKeys.customSystemMonitor.ENABLED,
			this, gObjectPropertyNames.useCustomSystemMonitor,
			Gio.SettingsBindFlags.DEFAULT,
		)

		settings.bind(
			gioSettingsKeys.customSystemMonitor.COMMAND,
			this, gObjectPropertyNames.customSystemMonitorCommand,
			Gio.SettingsBindFlags.DEFAULT,
		)

		// sync enum that cannot be binded
		const updateDisplayingItems = () => {
			const option = settings.get_enum(gioSettingsKeys.DISPLAYING_ITEMS) as DisplayingItemsOption

			this.displayingItems = enumToDisplayingItems[option]
		}

		updateDisplayingItems()
		settings.connect(`changed::${gioSettingsKeys.DISPLAYING_ITEMS}`, updateDisplayingItems)

		// Monitor items visibility
		const syncMonitorSettings = () => {
			const m = gioSettingsKeys.monitorItems
			this.#showCpu = settings.get_boolean(m.SHOW_CPU)
			this.#showCpuBreakdown = settings.get_boolean(m.SHOW_CPU_BREAKDOWN)
			this.#showCpuTemp = settings.get_boolean(m.SHOW_CPU_TEMP)
			this.#showRam = settings.get_boolean(m.SHOW_RAM)
			this.#showGpu = settings.get_boolean(m.SHOW_GPU)
			this.#showGpuTemp = settings.get_boolean(m.SHOW_GPU_TEMP)
			this.#showGpuMem = settings.get_boolean(m.SHOW_GPU_MEM)
			this.#showIGpu = settings.get_boolean(m.SHOW_IGPU)
			this.#showNet = settings.get_boolean(m.SHOW_NET)
			this.#showDisk = settings.get_boolean(m.SHOW_DISK)
			this.#showDiskSpace = settings.get_boolean(m.SHOW_DISK_SPACE)
			this.#showDiskIo = settings.get_boolean(m.SHOW_DISK_IO)
			this.#diskMount = settings.get_string(m.DISK_MOUNT)
		}

		syncMonitorSettings()
		for (const key of Object.values(gioSettingsKeys.monitorItems)) {
			settings.connect(`changed::${key}`, syncMonitorSettings)
		}
	}

	async #initSources() {
		await this.refreshData()

		this.#sourceIds.refreshData = GLib.timeout_add(
			GLib.PRIORITY_DEFAULT,
			3_000,
			() => {
				this.refreshData()

				return GLib.SOURCE_CONTINUE
			},
		)

		this.#sourceIds.repaintUi = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 0, () => this.repaintUi())
	}

	#updateMenuItems() {
		const { util, user, system, tempC } = this.#data.cpu
		const cpuTempPart = (this.#showCpuTemp && tempC !== null) ? `  |  ${tempC.toFixed(0)}°C` : ''
		const cpuBreakdownPart = this.#showCpuBreakdown
			? `  (user: ${this.#formatter.format(user)} | sys: ${this.#formatter.format(system)})`
			: ''
		this.#cpuMenuItem.label.text = `CPU: ${this.#formatter.format(util)}${cpuBreakdownPart}${cpuTempPart}`
		this.#cpuMenuItem.visible = this.#showCpu

		this.#ramMenuItem.label.text = `RAM: ${this.#data.ram.usedGb.toFixed(1)} / ${this.#data.ram.totalGb.toFixed(1)} GB`
		this.#ramMenuItem.visible = this.#showRam

		// discrete GPU
		const discrete = this.#data.gpu.find(g => g.label !== 'GPU Intel')
		if (this.#showGpu && discrete) {
			const memPart = (this.#showGpuMem && discrete.totalGb > 0) ? ` | ${discrete.usedGb.toFixed(1)} / ${discrete.totalGb.toFixed(1)} GB` : ''
			const gpuTempPart = (this.#showGpuTemp && discrete.tempC !== null) ? `  |  ${discrete.tempC.toFixed(0)}°C` : ''
			this.#gpuMenuItem.label.text = `${discrete.label}: ${discrete.utilPct}%${memPart}${gpuTempPart}`
			this.#gpuMenuItem.visible = true
		} else {
			this.#gpuMenuItem.visible = false
		}

		// Intel iGPU
		const intel = this.#data.gpu.find(g => g.label === 'GPU Intel')
		if (this.#showIGpu && intel) {
			this.#iGpuMenuItem.label.text = `GPU Intel: ${intel.utilPct}% (freq rel.)`
			this.#iGpuMenuItem.visible = true
		} else {
			this.#iGpuMenuItem.visible = false
		}

		this.#netMenuItem.label.text = `NET: ↓ ${formatNetSpeed(this.#data.net.rxMbps)} | ↑ ${formatNetSpeed(this.#data.net.txMbps)}`
		this.#netMenuItem.visible = this.#showNet

		if (this.#showDisk) {
			const { usedGb, totalGb, readMbps, writeMbps } = this.#data.disk
			const spacePart = (this.#showDiskSpace && totalGb > 0) ? `${usedGb.toFixed(0)} / ${totalGb.toFixed(0)} GB` : null
			const ioPart = this.#showDiskIo ? `R: ${formatNetSpeed(readMbps)}  W: ${formatNetSpeed(writeMbps)}` : null
			const parts = [spacePart, ioPart].filter(Boolean).join('  |  ')
			this.#diskMenuItem.label.text = `Disk (${this.#diskMount}): ${parts || '—'}`
			this.#diskMenuItem.visible = true
		} else {
			this.#diskMenuItem.visible = false
		}
	}

	destroy() {
		// destroy sources
		GLib.source_remove(this.#sourceIds.refreshData)
		GLib.source_remove(this.#sourceIds.repaintUi)
		if (this.#sourceIds.menuRefresh) {
			GLib.source_remove(this.#sourceIds.menuRefresh)
		}

		super.destroy()
	}
}

function formatNetSpeed(mbps: number): string {
	if (mbps >= 1) return `${mbps.toFixed(1)} MB/s`
	return `${(mbps * 1024).toFixed(0)} KB/s`
}
