import { DIALECT, bankPath, conductorPath, cueLayout } from './dialect.js'
import {
	EMPTY_COMMON,
	childNames,
	collectParams,
	extractCommon,
	findNode,
	type CommonStructure,
	type CueInfo,
	type OscQueryNode,
} from './common/oscquery.js'
import { byName } from './common/util.js'

/** Live state of a cue, from <bank>/setup */
export interface CueState {
	name: string
	column: number
	/** 1 – 32 for cues, 0 for the scene row */
	row: number
	color: number
	isPlaying: boolean
	isLastStarted: boolean
}

export interface ProjectStructure extends CommonStructure {
	/** Banks with a conductor: every bank in 6.1, the conductor banks in 6.2 */
	conductorBanks: string[]
	markers: string[]
}

export const EMPTY_STRUCTURE: ProjectStructure = { ...EMPTY_COMMON, conductorBanks: [], markers: [] }

const toColor = (rgba: unknown): number => {
	if (!Array.isArray(rgba) || rgba.length < 3) return 0
	const c = (v: unknown): number => Math.max(0, Math.min(255, Math.round(Number(v) * 255) || 0))
	return (c(rgba[0]) << 16) | (c(rgba[1]) << 8) | c(rgba[2])
}

/** Parse the JSON string MadMapper publishes in <bank>/setup */
export function parseSetup(value: unknown): CueState[] {
	const raw = Array.isArray(value) ? value[0] : value
	if (typeof raw !== 'string' || !raw.trim()) return []
	let list: unknown
	try {
		list = JSON.parse(raw)
	} catch {
		return []
	}
	if (!Array.isArray(list)) return []
	return list
		.filter((e): e is Record<string, unknown> => !!e && typeof e === 'object')
		.map((e) => ({
			name: typeof e.name === 'string' ? e.name : '',
			column: Number(e.column) || 0,
			row: Number(e.cue_row) || 0,
			color: toColor(e.color),
			isPlaying: e.is_playing === true,
			isLastStarted: e.is_last_started === true,
		}))
		.filter((e) => e.name && e.column > 0)
}

/** "Any parameter" skips the cue grid (thousands of cells, played with the cue actions) and the setup strings */
const skipParam = (path: string): boolean => /^\/(timelines|show)\/[^/]+\/(by_cell|by_name|setup)(\/|$)/.test(path)

/**
 * Branches read for each bank when the structure is refreshed. The per-bank conductor tells conductor banks apart
 * (6.2), by_name lists the scenes when setup is empty.
 */
export const structurePathsForBank = (bank: string): string[] => [
	`${bankPath(bank)}/setup`,
	conductorPath(bank),
	`${bankPath(bank)}/by_name`,
]

/** Extract everything the dropdowns, presets and variables need from a partial tree */
export function extractStructure(root: OscQueryNode): ProjectStructure {
	const common = extractCommon(root, DIALECT)
	const conductorBanks = common.banks.filter((bank) => !!findNode(root, conductorPath(bank))?.CONTENTS)
	const banks = cueLayout().conductorInBank
		? common.banks
		: common.banks.filter((bank) => !conductorBanks.includes(bank))

	const markerSet = new Set<string>()
	for (const bank of conductorBanks) {
		for (const name of childNames(root, `${conductorPath(bank)}/markers`)) {
			if (name !== 'go_to_marker_by_name') markerSet.add(name)
		}
	}

	const cues: Record<string, CueInfo[]> = {}
	const scenes: Record<string, CueInfo[]> = {}
	let columns = 0
	let rows = 0
	for (const bank of banks) {
		const cells = parseSetup(findNode(root, `${bankPath(bank)}/setup`)?.VALUE)
			.map(({ name, column, row, color }) => ({ name, column, row, color }))
			.sort((a, b) => a.column - b.column || a.row - b.row)
		cues[bank] = cells.filter((c) => c.row > 0)
		scenes[bank] = cells.filter((c) => c.row === 0)
		if (cells.length === 0) {
			const byNameNode = findNode(root, `${bankPath(bank)}/by_name`)
			scenes[bank] = Object.entries(byNameNode?.CONTENTS ?? {})
				.map(([key, node]) => ({ name: node.DESCRIPTION || key }))
				.sort((a, b) => byName(a.name, b.name))
		}
		for (const c of cells) {
			columns = Math.max(columns, c.column)
			rows = Math.max(rows, c.row)
		}
	}

	return {
		...common,
		banks,
		conductorBanks,
		cues,
		scenes,
		columns: columns || EMPTY_COMMON.columns,
		rows: rows || EMPTY_COMMON.rows,
		params: collectParams(root, skipParam),
		markers: [...markerSet].sort(byName),
	}
}
