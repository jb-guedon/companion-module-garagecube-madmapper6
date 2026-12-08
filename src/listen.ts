import type { JsonValue } from '@companion-module/base'
import { argsToValue, decodeOsc } from './common/osc.js'

/**
 * Branches whose values MadMapper pushes over OSC Query LISTEN, Companion's own changes included.
 * Measured on MadMapper 6.2 (madtouch): /media and the cue banks push nothing, so they stay polled.
 */
export const LISTENED_BRANCHES = ['/master', '/surfaces', '/fixtures']

export const isListenable = (path: string): boolean => LISTENED_BRANCHES.some((branch) => path.startsWith(`${branch}/`))

/** OSC Query notices that the namespace changed (a rename reports its new path) */
const PATH_COMMANDS = new Set(['PATH_ADDED', 'PATH_REMOVED', 'PATH_RENAMED', 'PATH_CHANGED'])

const CONNECT_TIMEOUT_MS = 5000

export interface HostInfo {
	listen: boolean
	/** websocket port MadMapper advertises; it can be stale after a relaunch, so the OSC Query port is tried next */
	wsPort: number | undefined
}

export async function fetchHostInfo(host: string, port: number, timeoutMs: number): Promise<HostInfo> {
	const response = await fetch(`http://${host}:${port}/?HOST_INFO`, { signal: AbortSignal.timeout(timeoutMs) })
	if (!response.ok) throw new Error(`HTTP ${response.status} for HOST_INFO`)
	const info = (await response.json()) as { EXTENSIONS?: Record<string, unknown>; WS_PORT?: unknown }
	return {
		listen: info?.EXTENSIONS?.LISTEN === true,
		wsPort: typeof info?.WS_PORT === 'number' ? info.WS_PORT : undefined,
	}
}

export interface ListenEvents {
	onOpen(url: string): void
	/** wasOpen: false when no url accepted the connection */
	onClose(reason: string, wasOpen: boolean): void
	onValues(values: Map<string, JsonValue>): void
	onPathChange(command: string, path: string): void
}

/**
 * LISTEN subscriptions over the websocket MadMapper advertises in HOST_INFO.
 * The OSC Query server forgets subscriptions when the socket closes, so they are re-sent on every open.
 */
export class OscQueryListener {
	private socket: WebSocket | undefined
	private readonly listened = new Set<string>()

	constructor(private readonly events: ListenEvents) {}

	get isOpen(): boolean {
		return this.socket?.readyState === WebSocket.OPEN
	}

	get isConnecting(): boolean {
		return this.socket?.readyState === WebSocket.CONNECTING
	}

	/** Open the first of the urls that accepts a connection */
	connect(urls: string[]): void {
		this.close()
		this.tryConnect(urls, [])
	}

	/** Subscribe to one parameter; sent now if the socket is open, else when it opens */
	listen(path: string): void {
		if (this.listened.has(path)) return
		this.listened.add(path)
		if (this.isOpen) this.send('LISTEN', path)
	}

	/** Close and drop every subscription (another MadMapper or project) */
	reset(): void {
		this.close()
		this.listened.clear()
	}

	close(): void {
		const socket = this.socket
		this.socket = undefined
		if (socket && socket.readyState !== WebSocket.CLOSED) socket.close()
	}

	private tryConnect(urls: string[], failures: string[]): void {
		const [url, ...rest] = urls
		if (!url) {
			this.events.onClose(failures.join('; '), false)
			return
		}
		const socket = new WebSocket(url)
		socket.binaryType = 'arraybuffer'
		this.socket = socket
		const timeout = setTimeout(() => socket.close(), CONNECT_TIMEOUT_MS)
		let opened = false

		socket.addEventListener('open', () => {
			clearTimeout(timeout)
			if (this.socket !== socket) return
			opened = true
			for (const path of this.listened) this.send('LISTEN', path)
			this.events.onOpen(url)
		})
		socket.addEventListener('message', (event: MessageEvent) => {
			if (this.socket === socket) this.receive(event.data)
		})
		socket.addEventListener('close', (event: CloseEvent) => {
			clearTimeout(timeout)
			if (this.socket !== socket) return
			this.socket = undefined
			const reason = `${url} closed (code ${event.code}${event.reason ? `, ${event.reason}` : ''})`
			if (opened) this.events.onClose(reason, true)
			else this.tryConnect(rest, [...failures, reason])
		})
	}

	private send(command: 'LISTEN', path: string): void {
		this.socket?.send(JSON.stringify({ COMMAND: command, DATA: path }))
	}

	/** Values arrive as binary OSC packets; namespace notices as JSON text, or as binary frames holding JSON */
	private receive(data: unknown): void {
		if (typeof data === 'string') {
			this.pathNotice(data)
			return
		}
		if (!(data instanceof ArrayBuffer)) return
		const buffer = Buffer.from(data)
		if (buffer[0] === 0x7b /* { */) {
			this.pathNotice(buffer.toString('utf8'))
			return
		}
		const values = new Map<string, JsonValue>()
		try {
			for (const msg of decodeOsc(buffer)) {
				const value = argsToValue(msg.args)
				if (value !== undefined) values.set(msg.address, value)
			}
		} catch {
			return // a malformed frame must not drop the socket
		}
		if (values.size) this.events.onValues(values)
	}

	private pathNotice(text: string): void {
		let message: unknown
		try {
			message = JSON.parse(text)
		} catch {
			return
		}
		if (!message || typeof message !== 'object') return
		const { COMMAND: command, DATA: data } = message as { COMMAND?: unknown; DATA?: unknown }
		if (typeof command !== 'string' || !PATH_COMMANDS.has(command)) return
		const path = data && typeof data === 'object' ? (data as { NEW?: unknown }).NEW : data
		if (typeof path === 'string') this.events.onPathChange(command, path)
	}
}
