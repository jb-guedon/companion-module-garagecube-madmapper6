import type { JsonValue } from '@companion-module/base'
import { argsToValue } from './osc.js'
import type { Dialect } from './dialect.js'
import { MEDIA_RESERVED, MODULE_RESERVED, byName } from './util.js'

/** A node of an OSC Query tree (https://github.com/Vidvox/OSCQueryProposal) */
export interface OscQueryNode {
	FULL_PATH?: string
	CONTENTS?: Record<string, OscQueryNode>
	TYPE?: string
	VALUE?: unknown[]
	RANGE?: Array<{ MIN?: number; MAX?: number; VALS?: unknown[] } | null>
	ACCESS?: number
	DESCRIPTION?: string
}

export type ParamKind = 'float' | 'int' | 'bool' | 'string' | 'trigger' | 'other'

/** A writable parameter (for "Any parameter") */
export interface ParamInfo {
	path: string
	kind: ParamKind
	min?: number
	max?: number
}

/** A DMX fixture or a group of fixtures */
export interface FixtureInfo {
	/** Path below /fixtures, e.g. "led/versapar/vresapar-10" */
	path: string
	/** Names shown in MadMapper, e.g. "led / versapar / vresapar-10" */
	label: string
	isGroup: boolean
}

/** A cue or a scene of the grid */
export interface CueInfo {
	name: string
	/** Position in the grid, when MadMapper reports it (6) */
	column?: number
	/** 1 – 32 for cues, 0 for the scene row */
	row?: number
	/** Button colour (0xRRGGBB), when MadMapper reports it (6) */
	color?: number
}

/** What both versions learn about the project (used for dropdowns, presets and variables) */
export interface CommonStructure {
	media: string[]
	/** media with playback controls (movies, image sequences): they have play_forward and report their position */
	movies: string[]
	/** media with an audio track (audio_enabled, audio_level…) */
	audioMedia: string[]
	/** media id (OSC name) -> name shown in MadMapper */
	mediaLabels: Record<string, string>
	modules: string[]
	surfaces: string[]
	fixtures: FixtureInfo[]
	videoOutputs: number
	/** Bank names, as MadMapper lists them in the active bank's choices */
	banks: string[]
	/** bank -> cues */
	cues: Record<string, CueInfo[]>
	/** bank -> scenes */
	scenes: Record<string, CueInfo[]>
	/** size of the cue grid used for the presets */
	columns: number
	rows: number
	params: ParamInfo[]
}

export const EMPTY_COMMON: CommonStructure = {
	media: [],
	movies: [],
	audioMedia: [],
	mediaLabels: {},
	modules: [],
	surfaces: [],
	fixtures: [],
	videoOutputs: 1,
	banks: ['Bank-1'],
	cues: {},
	scenes: {},
	columns: 8,
	rows: 4,
	params: [],
}

/** Maximum number of parameters offered in the "Any parameter" dropdown */
export const MAX_PARAMS = 5000

/** MadMapper answered that the address does not exist (a branch the project or this version has not got) */
export class OscQueryMissing extends Error {
	constructor(readonly path: string) {
		super(`HTTP 404 for ${path}`)
	}
}

export async function fetchOscQuery(
	host: string,
	port: number,
	path: string,
	timeoutMs: number,
): Promise<OscQueryNode> {
	const url = `http://${host}:${port}${encodePath(path)}`
	const response = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) })
	if (response.status === 404) throw new OscQueryMissing(path)
	if (!response.ok) throw new Error(`HTTP ${response.status} for ${path}`)
	const json: unknown = await response.json()
	if (!json || typeof json !== 'object') throw new Error(`Invalid OSC Query reply for ${path}`)
	return json
}

function encodePath(path: string): string {
	if (!path || path === '/') return '/'
	return path
		.split('/')
		.map((segment) => encodeURIComponent(segment))
		.join('/')
}

export function walk(node: OscQueryNode, basePath: string, visit: (path: string, node: OscQueryNode) => void): void {
	const path = node.FULL_PATH || basePath || '/'
	visit(path, node)
	for (const [key, child] of Object.entries(node.CONTENTS ?? {})) {
		if (child && typeof child === 'object') walk(child, path === '/' ? `/${key}` : `${path}/${key}`, visit)
	}
}

/** Collect every node holding a VALUE into `out` (path -> value) */
export function flattenValues(node: OscQueryNode, basePath: string, out: Map<string, JsonValue>): void {
	walk(node, basePath, (path, n) => {
		if (Array.isArray(n.VALUE)) {
			const value = argsToValue(n.VALUE.map(normalizeValue))
			if (value !== undefined) out.set(path, value)
		}
	})
}

/** Collect the numeric range declared for each parameter (path -> [min, max]) */
export function collectRanges(node: OscQueryNode, basePath: string, out: Map<string, [number, number]>): void {
	walk(node, basePath, (path, n) => {
		const r = Array.isArray(n.RANGE) ? n.RANGE[0] : undefined
		if (r && typeof r.MIN === 'number' && typeof r.MAX === 'number') out.set(path, [r.MIN, r.MAX])
	})
}

function normalizeValue(value: unknown): JsonValue | undefined {
	if (value === null || value === undefined) return undefined
	if (typeof value === 'number') return Math.round(value * 1e6) / 1e6
	if (typeof value === 'string' || typeof value === 'boolean') return value
	if (Array.isArray(value)) return value.map((v) => normalizeValue(v) ?? null)
	if (typeof value === 'object') return value as JsonValue
	return undefined
}

export function findNode(root: OscQueryNode, path: string): OscQueryNode | undefined {
	let node: OscQueryNode | undefined = root
	for (const segment of path.split('/').filter(Boolean)) {
		node = node?.CONTENTS?.[segment]
		if (!node) return undefined
	}
	return node
}

export function childNames(root: OscQueryNode, path: string): string[] {
	const node = findNode(root, path)
	return node?.CONTENTS ? Object.keys(node.CONTENTS) : []
}

/** Put a sub-tree fetched on its own at its place in a (partial) tree */
export function graft(root: OscQueryNode, path: string, node: OscQueryNode): void {
	const segments = path.split('/').filter(Boolean)
	if (segments.length === 0) {
		Object.assign(root, node)
		return
	}
	let parent = root
	for (const segment of segments.slice(0, -1)) {
		parent.CONTENTS ??= {}
		parent.CONTENTS[segment] ??= { CONTENTS: {} }
		parent = parent.CONTENTS[segment]
	}
	parent.CONTENTS ??= {}
	parent.CONTENTS[segments[segments.length - 1]] = node
}

export function kindOfType(type: string | undefined): ParamKind | undefined {
	if (!type) return undefined
	const t = type.replace(/[[\]]/g, '')
	if (t === '' || t === 'N' || t === 'I') return 'trigger'
	if (t === 'T' || t === 'F') return 'bool'
	if (t === 'f' || t === 'd') return 'float'
	if (t === 'i' || t === 'h') return 'int'
	if (t === 's' || t === 'S' || t === 'c') return 'string'
	return 'other'
}

export const isFolder = (node: OscQueryNode | undefined): node is OscQueryNode =>
	!!node && typeof node === 'object' && !node.TYPE && !!node.CONTENTS

/** Every fixture or group: a node with a "luminosity" parameter (the "children" settings nodes excepted) */
function collectFixtures(node: OscQueryNode | undefined, relPath: string, labels: string[], out: FixtureInfo[]): void {
	for (const [key, child] of Object.entries(node?.CONTENTS ?? {})) {
		if (key === 'children' || !isFolder(child)) continue
		if (!child.CONTENTS?.luminosity?.TYPE) continue
		const path = relPath ? `${relPath}/${key}` : key
		const label = [...labels, child.DESCRIPTION || key]
		const isGroup = Object.entries(child.CONTENTS ?? {}).some(
			([k, c]) => k !== 'children' && isFolder(c) && !!c.CONTENTS?.luminosity?.TYPE,
		)
		out.push({ path, label: label.join(' / '), isGroup })
		collectFixtures(child, path, label, out)
	}
}

/** Bank names: the choices of the active bank parameter, in MadMapper's order, else the Bank-N nodes */
export function bankNames(root: OscQueryNode, dialect: Dialect): string[] {
	const active = findNode(root, dialect.activeBankPath)
	const vals = Array.isArray(active?.RANGE) ? active?.RANGE?.[0]?.VALS : undefined
	if (Array.isArray(vals)) return [...new Set(vals.map(String).filter(Boolean))]
	const parent = dialect.activeBankPath.replace(/\/[^/]+$/, '') || '/'
	return childNames(root, parent)
		.filter((name) => /^Bank-\d+$/.test(name))
		.sort(byName)
}

/** Writable parameters of a (partial) tree, for "Any parameter" */
export function collectParams(root: OscQueryNode, skip: (path: string) => boolean = () => false): ParamInfo[] {
	const params: ParamInfo[] = []
	walk(root, '/', (path, node) => {
		const kind = kindOfType(node.TYPE)
		if (!kind || path === '/' || skip(path)) return
		if (node.ACCESS !== undefined && (node.ACCESS & 2) === 0) return // read-only
		const range = Array.isArray(node.RANGE) ? node.RANGE[0] : undefined
		params.push({
			path,
			kind,
			min: typeof range?.MIN === 'number' ? range.MIN : undefined,
			max: typeof range?.MAX === 'number' ? range.MAX : undefined,
		})
	})
	return params.sort((a, b) => byName(a.path, b.path)).slice(0, MAX_PARAMS)
}

/** Media, modules, surfaces, fixtures, outputs and banks: read the same way in both versions */
export function extractCommon(
	root: OscQueryNode,
	dialect: Dialect,
): Omit<CommonStructure, 'cues' | 'scenes' | 'columns' | 'rows' | 'params'> {
	const mediaNode = findNode(root, dialect.mediaRoot)
	const media = Object.entries(mediaNode?.CONTENTS ?? {})
		.filter(([name, node]) => !MEDIA_RESERVED.has(name) && isFolder(node))
		.map(([name]) => name)
		.sort(byName)
	const hasChild = (name: string, child: string): boolean => !!mediaNode?.CONTENTS?.[name]?.CONTENTS?.[child]?.TYPE
	const movies = media.filter((name) => hasChild(name, 'play_forward') || hasChild(name, 'position_sec'))
	const audioMedia = media.filter((name) => hasChild(name, 'audio_enabled') || hasChild(name, 'audio_level'))
	const mediaLabels: Record<string, string> = {}
	for (const name of media) mediaLabels[name] = mediaNode?.CONTENTS?.[name]?.DESCRIPTION || name

	const modules = Object.entries(findNode(root, '/modules')?.CONTENTS ?? {})
		.filter(([name, node]) => !MODULE_RESERVED.has(name) && isFolder(node))
		.map(([name]) => name)
		.sort(byName)

	const surfaces = Object.entries(findNode(root, '/surfaces')?.CONTENTS ?? {})
		.filter(([name, node]) => name !== 'selected' && isFolder(node))
		.map(([name]) => name)
		.sort(byName)

	const fixtures: FixtureInfo[] = []
	collectFixtures(findNode(root, '/fixtures'), '', [], fixtures)

	const videoOutputs = Math.max(
		1,
		...childNames(root, '/outputs')
			.map((n) => /^Video-Output-(\d+)$/.exec(n))
			.filter((m): m is RegExpExecArray => m !== null)
			.map((m) => parseInt(m[1], 10)),
	)

	const found = bankNames(root, dialect)
	return {
		media,
		movies,
		audioMedia,
		mediaLabels,
		modules,
		surfaces,
		fixtures,
		videoOutputs,
		banks: found.length ? found : ['Bank-1'],
	}
}

export function sameStructure(a: unknown, b: unknown): boolean {
	return JSON.stringify(a) === JSON.stringify(b)
}
