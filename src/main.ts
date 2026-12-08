import {
	InstanceBase,
	InstanceStatus,
	type JsonValue,
	type OSCMetaArgument,
	type SharedUdpSocket,
	type SomeCompanionConfigField,
} from '@companion-module/base'
import { GetConfigFields, normalizeConfig, resolveTargets, type ModuleConfig } from './common/config.js'
import type { MadMapperHost } from './common/host.js'
import { boolArg, decodeOsc, argsToValue, isTruthy } from './common/osc.js'
import {
	OscQueryMissing,
	bankNames,
	collectRanges,
	fetchOscQuery,
	flattenValues,
	graft,
	sameStructure,
	type OscQueryNode,
	type ParamInfo,
} from './common/oscquery.js'
import { DIALECT, LAYOUTS, bankPath, conductorPath, cueLayout, useLayout } from './dialect.js'
import { livePathsForMovies } from './common/movies.js'
import { cueLabel, type CueTarget } from './common/util.js'
import { UpdateVariableDefinitions, UpdateVariableValues, type VariablesSchema } from './variables.js'
import { UpgradeScripts } from './upgrades.js'
import { UpdateActions, type ActionsSchema } from './actions.js'
import { UpdateFeedbacks, type FeedbacksSchema } from './feedbacks.js'
import { UpdatePresets } from './presets.js'
import {
	EMPTY_STRUCTURE,
	extractStructure,
	parseSetup,
	structurePathsForBank,
	type CueState,
	type ProjectStructure,
} from './structure.js'
import { LISTENED_BRANCHES, OscQueryListener, fetchHostInfo, isListenable } from './listen.js'

type Mm6Config = ModuleConfig & {
	/** receive /master, /surfaces and /fixtures over OSC Query LISTEN instead of polling them */
	listen: boolean
}

const normalizeMm6Config = (config: Partial<Mm6Config> | undefined): Mm6Config => ({
	...normalizeConfig(config),
	listen: config?.listen !== false,
})

const LISTEN_FIELD: SomeCompanionConfigField = {
	type: 'checkbox',
	id: 'listen',
	label: 'Receive master, surfaces and fixtures as they change (OSC Query LISTEN)',
	description: 'Off: they are polled like the rest.',
	width: 6,
	default: true,
	isVisibleExpression: '$(options:oscQueryEnabled)',
}

export type ModuleSchema = {
	config: Mm6Config
	secrets: undefined
	actions: ActionsSchema
	feedbacks: FeedbacksSchema
	variables: VariablesSchema
}

export { UpgradeScripts }

/**
 * MadMapper 6's full tree is several MB (the cue grid alone is ~1 MB per bank), so it is never read whole.
 * Every poll reads the small branches that hold live state; every STRUCTURE_POLL_EVERY polls the branches
 * that list media, modules, surfaces, fixtures and parameters are read too.
 */
const LIVE_PATHS = ['/master', '/outputs', '/surfaces', '/modules', '/application/view', '/media/select_by_name']
const STRUCTURE_PATHS = ['/media', '/fixtures', '/application']
/** Branches without which the lists would lose items (a project without fixtures may not publish /fixtures) */
const REQUIRED_FOR_STRUCTURE = ['/media', '/surfaces', '/modules', '/master']
const STRUCTURE_POLL_EVERY = 10
/** Least time between two attempts to open the LISTEN websocket */
const LISTEN_RETRY_MS = 10000

export default class ModuleInstance extends InstanceBase<ModuleSchema> implements MadMapperHost {
	config!: Mm6Config

	/** Last known value of every OSC address (from OSC Query, feedback, or what we sent) */
	readonly state = new Map<string, JsonValue>()
	structure: ProjectStructure = EMPTY_STRUCTURE
	oscQueryConnected = false
	lastSent = ''
	/** Declared range of each parameter, from OSC Query */
	readonly ranges = new Map<string, [number, number]>()
	/** Writable parameters by path (types and ranges), for "Any parameter" */
	paramIndex = new Map<string, ParamInfo>()
	/** Live cue grid of each bank, from <bank>/setup */
	cueStates: Record<string, CueState[]> = {}

	private pollTimer: NodeJS.Timeout | undefined
	private pollCount = 0
	private polling = false
	private refreshTimer: NodeJS.Timeout | undefined
	private feedbackSocket: SharedUdpSocket | undefined
	private destroyed = false

	/** Parameters are subscribed to when something reads them: only what buttons and variables use is pushed */
	private readonly listener = new OscQueryListener({
		onOpen: (url) => {
			this.log('info', `MadMapper pushes ${LISTENED_BRANCHES.join(', ')} (LISTEN on ${url})`)
			this.pollCount = 0 // re-read what changed while the socket was closed
		},
		onClose: (reason, wasOpen) => {
			this.log(wasOpen ? 'info' : 'debug', `LISTEN unavailable, polling ${LISTENED_BRANCHES.join(', ')}: ${reason}`)
		},
		onValues: (values) => {
			const now = Date.now()
			for (const path of values.keys()) this.pushedAt.set(path, now)
			this.applyValues(values)
		},
		onPathChange: (command, path) => {
			this.log('debug', `${command} ${path}`)
			this.pollCount = 0
		},
	})
	/** When each pushed parameter last arrived: a poll that started earlier must not overwrite it */
	private readonly pushedAt = new Map<string, number>()
	private listenAttemptAt = 0
	private listenStarting = false

	constructor(internal: unknown) {
		super(internal)
	}

	async init(config: Mm6Config): Promise<void> {
		this.config = normalizeMm6Config(config)
		this.updateDefinitions()
		this.start()
	}

	async destroy(): Promise<void> {
		this.destroyed = true
		this.stop()
	}

	async configUpdated(config: Mm6Config): Promise<void> {
		this.stop()
		this.config = normalizeMm6Config(config)
		this.listener.reset()
		this.pushedAt.clear()
		this.state.clear()
		this.ranges.clear()
		this.paramIndex = new Map()
		this.cueStates = {}
		this.structure = EMPTY_STRUCTURE
		this.oscQueryConnected = false
		this.updateDefinitions()
		this.start()
	}

	getConfigFields(): SomeCompanionConfigField[] {
		return [...GetConfigFields(true), LISTEN_FIELD]
	}

	// ---------------------------------------------------------------------------
	// Lifecycle

	private start(): void {
		this.destroyed = false
		this.pollCount = 0
		this.listenAttemptAt = 0
		this.setupFeedbackListener()

		if (this.config.oscQueryEnabled) {
			this.updateStatus(InstanceStatus.Connecting, 'Waiting for OSC Query')
			void this.poll()
		} else {
			// OSC over UDP has no handshake: we can only assume it works
			const { host, oscPort } = resolveTargets(this.config)
			this.updateStatus(InstanceStatus.Ok, `Sending OSC to ${host}:${oscPort}`)
		}
		this.refreshNow()
	}

	private stop(): void {
		if (this.pollTimer) clearTimeout(this.pollTimer)
		this.pollTimer = undefined
		if (this.refreshTimer) clearTimeout(this.refreshTimer)
		this.refreshTimer = undefined
		this.listener.close()
		if (this.feedbackSocket) {
			try {
				this.feedbackSocket.close()
			} catch {
				// already closed
			}
			this.feedbackSocket = undefined
		}
	}

	updateDefinitions(): void {
		UpdateActions(this)
		UpdateFeedbacks(this)
		UpdateVariableDefinitions(this)
		UpdatePresets(this)
	}

	// ---------------------------------------------------------------------------
	// OSC Query polling

	private async poll(): Promise<void> {
		if (this.destroyed || !this.config.oscQueryEnabled || this.polling) return
		this.polling = true
		const withStructure = this.pollCount % STRUCTURE_POLL_EVERY === 0 || !this.oscQueryConnected
		this.pollCount++
		let pollAgainNow = false
		const startedAt = Date.now()
		try {
			// pushed branches are still read with the structure, which catches anything LISTEN missed
			const listening = this.listener.isOpen
			const paths = [
				...LIVE_PATHS.filter((path) => !listening || !LISTENED_BRANCHES.includes(path)),
				DIALECT.activeBankPath,
				...this.structure.banks.map((bank) => `${bankPath(bank)}/setup`),
				...this.structure.conductorBanks.map(conductorPath),
				...livePathsForMovies(this.structure.movies),
			]
			// which cue root answers tells the layout (6.1 or 6.2)
			if (withStructure) {
				paths.push(
					...STRUCTURE_PATHS,
					...LISTENED_BRANCHES,
					...LAYOUTS.map((layout) => `${layout.cueRoot}/active_bank`),
				)
			}
			const read = await this.read(paths)
			const first = [...read.values()][0]
			if ([...read.values()].every((r) => r.status === 'rejected')) {
				throw first?.status === 'rejected' ? first.reason : new Error('OSC Query unreachable')
			}

			let bankBranches: string[] = []
			if (withStructure) {
				const answering = LAYOUTS.find((layout) => read.get(`${layout.cueRoot}/active_bank`)?.status === 'fulfilled')
				if (answering && answering !== cueLayout()) {
					useLayout(answering)
					this.log('info', `Cue banks under ${answering.cueRoot} (MadMapper ${answering.id} layout)`)
					this.structure = { ...this.structure, banks: [], conductorBanks: [] }
					this.cueStates = {}
					this.pollCount = 0
					pollAgainNow = true
					return
				}
				// the banks just listed, not the ones known so far, so that a new bank is classified on this read
				const listed = read.get(DIALECT.activeBankPath)
				const bankTree: OscQueryNode = { CONTENTS: {} }
				if (listed?.status === 'fulfilled') graft(bankTree, DIALECT.activeBankPath, listed.value)
				const banks = bankNames(bankTree, DIALECT)
				bankBranches = (banks.length ? banks : EMPTY_STRUCTURE.banks).flatMap(structurePathsForBank)
				for (const [path, result] of await this.read(bankBranches)) read.set(path, result)
			}

			const values = new Map<string, JsonValue>()
			const tree: OscQueryNode = { CONTENTS: {} }
			for (const [path, result] of read) {
				if (result.status !== 'fulfilled') continue
				flattenValues(result.value, path, values)
				collectRanges(result.value, path, this.ranges)
				graft(tree, path, result.value)
			}

			// live cue grid
			for (const bank of this.structure.banks) {
				const setup = values.get(`${bankPath(bank)}/setup`)
				if (setup !== undefined) this.cueStates[bank] = parseSetup(setup)
			}

			// a failed branch would make media, surfaces or banks vanish from the lists: wait for a complete read.
			// A bank branch MadMapper says does not exist (a 6.2 cue bank has no conductor) is an answer, not a failure.
			const answered = (path: string): boolean => {
				const result = read.get(path)
				return (
					result?.status === 'fulfilled' || (result?.status === 'rejected' && result.reason instanceof OscQueryMissing)
				)
			}
			const structureComplete =
				REQUIRED_FOR_STRUCTURE.every((path) => read.get(path)?.status === 'fulfilled') && bankBranches.every(answered)
			if (withStructure && structureComplete) {
				const structure = extractStructure(tree)
				if (!sameStructure(structure, this.structure)) {
					const banksChanged =
						structure.banks.join() !== this.structure.banks.join() ||
						structure.conductorBanks.join() !== this.structure.conductorBanks.join()
					this.structure = structure
					this.paramIndex = new Map(structure.params.map((p) => [p.path, p]))
					this.log(
						'debug',
						`Project: ${structure.media.length} media, ${structure.surfaces.length} surfaces, ${structure.fixtures.length} fixtures, banks ${structure.banks.join(', ')}, conductors ${structure.conductorBanks.join(', ')}`,
					)
					this.updateDefinitions()
					// new banks: read their live branches right away
					if (banksChanged) this.pollCount = 0
				}
			} else if (this.cueListChanged()) {
				this.pollCount = 0 // cue grid edited in MadMapper: re-read the structure on the next poll
			}

			for (const [path, pushed] of this.pushedAt) if (pushed >= startedAt) values.delete(path)
			this.applyValues(values)
			this.setOscQueryConnected(true)
			void this.startListening()
		} catch (e) {
			this.setOscQueryConnected(false, e instanceof Error ? e.message : String(e))
		} finally {
			this.polling = false
			if (!this.destroyed && this.config.oscQueryEnabled) {
				// back off a little while MadMapper is not reachable
				const delay = pollAgainNow
					? 0
					: this.oscQueryConnected
						? this.config.pollInterval
						: Math.max(this.config.pollInterval, 3000)
				this.pollTimer = setTimeout(() => void this.poll(), delay)
			}
		}
	}

	/** Open the LISTEN websocket if MadMapper offers it; until it is open, the pushed branches are polled */
	private async startListening(): Promise<void> {
		if (!this.config.listen || this.listener.isOpen || this.listener.isConnecting || this.listenStarting) return
		if (Date.now() - this.listenAttemptAt < LISTEN_RETRY_MS) return
		this.listenAttemptAt = Date.now()
		this.listenStarting = true
		try {
			const { host, queryPort } = resolveTargets(this.config)
			const info = await fetchHostInfo(host, queryPort, Math.max(1500, this.config.pollInterval * 4))
			if (!info.listen) {
				this.log('debug', 'MadMapper does not offer LISTEN: polling everything')
				return
			}
			const ports = [...new Set([info.wsPort ?? queryPort, queryPort])]
			if (!this.destroyed) this.listener.connect(ports.map((port) => `ws://${host}:${port}`))
		} catch (e) {
			this.log('debug', `HOST_INFO not read, polling everything: ${e instanceof Error ? e.message : String(e)}`)
		} finally {
			this.listenStarting = false
		}
	}

	/** Read several branches at once; each answer, or why it failed, by path */
	private async read(paths: string[]): Promise<Map<string, PromiseSettledResult<OscQueryNode>>> {
		const { host, queryPort } = resolveTargets(this.config)
		const timeout = Math.max(1500, Math.min(5000, this.config.pollInterval * 4))
		const unique = [...new Set(paths)]
		const results = await Promise.allSettled(unique.map(async (path) => fetchOscQuery(host, queryPort, path, timeout)))
		return new Map(unique.map((path, i) => [path, results[i]]))
	}

	/** True when the cues listed in the live setup differ from the ones the presets were built from */
	private cueListChanged(): boolean {
		const key = (c: { column?: number; row?: number; name: string; color?: number }): string =>
			`${c.column}/${c.row}/${c.name}/${c.color}`
		// scenes listed from by_name (setup empty) have no grid position and nothing in setup to compare with
		const inGrid = (c: { column?: number }): boolean => c.column !== undefined
		for (const bank of this.structure.banks) {
			const live = (this.cueStates[bank] ?? []).map(key).sort()
			const known = [...(this.structure.cues[bank] ?? []), ...(this.structure.scenes[bank] ?? [])]
				.filter(inGrid)
				.map(key)
				.sort()
			if (live.join('|') !== known.join('|')) return true
		}
		return false
	}

	private setOscQueryConnected(connected: boolean, error?: string): void {
		if (connected === this.oscQueryConnected) return
		this.oscQueryConnected = connected
		// a socket to a MadMapper that no longer answers HTTP may be half-open, and would never report closing
		if (!connected) this.listener.close()
		if (connected) {
			const { host, queryPort } = resolveTargets(this.config)
			this.log('info', `Connected to MadMapper OSC Query on ${host}:${queryPort}`)
			this.updateStatus(InstanceStatus.Ok)
		} else {
			this.log('warn', `MadMapper OSC Query not reachable: ${error ?? 'unknown error'}`)
			this.updateStatus(
				InstanceStatus.ConnectionFailure,
				'OSC Query not reachable (check its port, usually the OSC port: 8010): commands are still sent, but lists and feedbacks are not updated',
			)
		}
		this.scheduleRefresh()
	}

	/** Force an immediate full read of the project (used by the "Refresh" action) */
	async refreshFromOscQuery(): Promise<void> {
		if (!this.config.oscQueryEnabled) return
		if (this.pollTimer) clearTimeout(this.pollTimer)
		this.pollCount = 0
		await this.poll()
	}

	// ---------------------------------------------------------------------------
	// Cue state: MadMapper 6 reports it in <bank>/setup

	cueStatesOf(bank: string): CueState[] {
		return this.cueStates[bank] ?? []
	}

	/** Column of the "current column": the one of the cue started last */
	private currentColumn(bank: string): number {
		const cues = this.cueStatesOf(bank)
		return cues.find((c) => c.isLastStarted)?.column ?? cues.find((c) => c.isPlaying)?.column ?? 0
	}

	cueIsPlaying(t: CueTarget): boolean {
		const cues = this.cueStatesOf(t.bank)
		if (t.method === 'name') return !!t.name && cues.some((c) => c.name === t.name && c.isPlaying)
		const column = t.column === 'current' ? this.currentColumn(t.bank) : Number(t.column)
		return cues.some((c) => c.column === column && c.row === t.row && c.isPlaying)
	}

	columnIsPlaying(bank: string, column: number): boolean {
		return this.cueStatesOf(bank).some((c) => c.column === column && c.isPlaying)
	}

	lastCueOf(bank: string): string {
		return this.cueStatesOf(bank).find((c) => c.isLastStarted)?.name ?? ''
	}

	noteCueStarted(target: CueTarget | { bank: string; column: number }): void {
		// the next poll of <bank>/setup tells what really plays
		this.log('debug', `Started ${'scene' in target ? cueLabel(target) : `column ${target.column}`}`)
	}

	// ---------------------------------------------------------------------------
	// OSC feedback listener

	private setupFeedbackListener(): void {
		const port = this.config.feedbackPort
		if (!port) return
		try {
			const socket = this.createSharedUdpSocket('udp4', (message) => {
				try {
					const values = new Map<string, JsonValue>()
					for (const msg of decodeOsc(message)) {
						const value = argsToValue(msg.args)
						if (value !== undefined) values.set(msg.address, value)
					}
					this.applyValues(values)
				} catch (e) {
					this.log('debug', `Ignored malformed OSC packet: ${String(e)}`)
				}
			})
			socket.on('error', (err) => {
				this.log('error', `OSC feedback port ${port}: ${err.message}`)
			})
			socket.bind(port, undefined, () => {
				this.log('info', `Listening for OSC feedback on port ${port}`)
			})
			this.feedbackSocket = socket
		} catch (e) {
			this.log('error', `Could not open OSC feedback port ${port}: ${String(e)}`)
		}
	}

	// ---------------------------------------------------------------------------
	// State

	private applyValues(values: Map<string, JsonValue>): void {
		let changed = false
		for (const [path, value] of values) {
			const previous = this.state.get(path)
			if (previous === undefined || JSON.stringify(previous) !== JSON.stringify(value)) {
				this.state.set(path, value)
				changed = true
			}
		}
		if (changed) this.scheduleRefresh()
	}

	/**
	 * What a button or variable reads under a pushed branch is subscribed to, so that it arrives as it changes.
	 * Only once a poll has reported it: the variables read parameters a project may not have (laser levels).
	 */
	private current(path: string): JsonValue | undefined {
		const value = this.state.get(path)
		if (value !== undefined && this.config.listen && isListenable(path)) this.listener.listen(path)
		return value
	}

	getValue(path: string): JsonValue | undefined {
		return this.current(path)
	}

	getBool(path: string): boolean {
		return isTruthy(this.current(path))
	}

	/** Range declared by MadMapper for a parameter, or the fallback */
	rangeOf(path: string, fallback: [number, number]): [number, number] {
		return this.ranges.get(path) ?? fallback
	}

	getNumber(path: string): number | undefined {
		let value = this.current(path)
		if (Array.isArray(value)) value = value[0]
		if (typeof value === 'boolean') return value ? 1 : 0
		const n = Number(value)
		return value === null || value === undefined || value === '' || !Number.isFinite(n) ? undefined : n
	}

	getParam(path: string): ParamInfo | undefined {
		return this.paramIndex.get(path)
	}

	/** Optimistic update: remember what we just sent so toggles and feedbacks react immediately */
	setLocal(path: string, value: JsonValue): void {
		this.applyValues(new Map([[path, value]]))
	}

	private scheduleRefresh(): void {
		if (this.refreshTimer) return
		this.refreshTimer = setTimeout(() => {
			this.refreshTimer = undefined
			this.refreshNow()
		}, 30)
	}

	private refreshNow(): void {
		UpdateVariableValues(this)
		this.checkAllFeedbacks()
	}

	// ---------------------------------------------------------------------------
	// Sending

	sendOsc(path: string, args: OSCMetaArgument[] = []): void {
		if (!path.startsWith('/')) {
			this.log('warn', `Invalid OSC address "${path}"`)
			return
		}
		const { host, oscPort: port } = resolveTargets(this.config)
		this.log('debug', `OSC ${path} ${args.map((a) => `${a.type}:${String(a.value)}`).join(' ')}`)
		this.oscSend(host, port, path, args)
		this.lastSent = path
		UpdateVariableValues(this, true)
	}

	sendTrigger(path: string): void {
		this.sendOsc(path, this.config.triggerArg === 'one' ? [{ type: 'i', value: 1 }] : [])
	}

	sendBool(path: string, value: boolean): void {
		this.sendOsc(path, [boolArg(value, this.config.boolType)])
		this.setLocal(path, value)
	}

	sendFloat(path: string, value: number): void {
		this.sendOsc(path, [{ type: 'f', value }])
		this.setLocal(path, value)
	}

	sendInt(path: string, value: number): void {
		this.sendOsc(path, [{ type: 'i', value: Math.round(value) }])
		this.setLocal(path, Math.round(value))
	}

	sendString(path: string, value: string): void {
		this.sendOsc(path, [{ type: 's', value }])
		this.setLocal(path, value)
	}

	/** on / off / toggle helper for boolean parameters */
	sendSwitch(path: string, mode: unknown): void {
		const value = mode === 'on' ? true : mode === 'off' ? false : !this.getBool(path)
		this.sendBool(path, value)
	}
}
