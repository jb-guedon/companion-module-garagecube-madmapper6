/**
 * MadMapper 6 OSC address space.
 * Sources: https://docs.madmapper.com/madmapper/6/11.-live-performance-and-control/osc-commands-and-channels-list
 * and real MadMapper 6.1 and 6.2 OSC Query trees.
 *
 *   /master/…                              levels, freezes, colours, Global_BPM — same as MadMapper 5
 *   /media/<media>/select|assign|…         media (singular: /media)
 *   /modules/<module>/active|select        modules
 *   /surfaces/<surface>/…                  visible, opacity, blend_mode, color, FX — same as MadMapper 5
 *   /fixtures/<group>/…/<fixture>/…        DMX fixtures and groups — same as MadMapper 5
 *   /outputs/Video-Output-N, Laser-Output-N, Video-Buffer-N, Laser-Buffer-N, DMX-Output-N
 *   cue banks, by name, in one of two layouts (see CueLayout):
 *     6.1  /timelines/active_bank, /timelines/<bank>/…   conductor, cue grid (by_cell/col_N), columns, setup
 *     6.2  /show/active_bank, /show/<bank>/…             cue grid (by_cell/task_N), tasks, setup;
 *                                                       the conductor is a bank of its own (<bank>/conductor)
 *   <cue root>/editor/…                    timeline editor transport
 */
import type { Dialect } from './common/dialect.js'
import { columnSegment, oscKey, toInt, type Choice, type CueTarget } from './common/util.js'

/** How the cue banks are laid out: MadMapper 6.2 moved them from /timelines to /show and renamed the grid */
export interface CueLayout {
	id: '6.1' | '6.2'
	/** "/timelines" or "/show" */
	cueRoot: string
	/** Prefix of a grid column: "col" (col_N) or "task" (task_N) */
	columnPrefix: string
	/** A cue row and the scene row of a column */
	cueRow(row: number): string
	sceneRow: string
	/** Below a bank: "columns" or "tasks" */
	columns: string
	/** MadMapper's name of each navigation command; the ids stay those of 6.1 so buttons work on both */
	navigation: Record<string, { command: string; label: string }>
	/** True when every bank has its own conductor (6.1); in 6.2 conductors are banks of their own */
	conductorInBank: boolean
}

const NAVIGATION_IDS = [
	'start_cell_on_next_row',
	'start_cell_on_previous_row',
	'start_cell_on_next_column',
	'start_cell_on_previous_column',
] as const

export const LAYOUT_6_1: CueLayout = {
	id: '6.1',
	cueRoot: '/timelines',
	columnPrefix: 'col',
	cueRow: (row) => `cue_row_${row}`,
	sceneRow: 'scene_row_1',
	columns: 'columns',
	navigation: {
		start_cell_on_next_row: { command: 'start_cell_on_next_row', label: 'Start next row' },
		start_cell_on_previous_row: { command: 'start_cell_on_previous_row', label: 'Start previous row' },
		start_cell_on_next_column: { command: 'start_cell_on_next_column', label: 'Start next column' },
		start_cell_on_previous_column: { command: 'start_cell_on_previous_column', label: 'Start previous column' },
	},
	conductorInBank: true,
}

export const LAYOUT_6_2: CueLayout = {
	id: '6.2',
	cueRoot: '/show',
	columnPrefix: 'task',
	cueRow: (row) => `cues_${row}`,
	sceneRow: 'scenes_1',
	columns: 'tasks',
	navigation: {
		start_cell_on_next_row: { command: 'start_cell_on_next_line', label: 'Start next line' },
		start_cell_on_previous_row: { command: 'start_cell_on_previous_line', label: 'Start previous line' },
		start_cell_on_next_column: { command: 'start_cell_on_next_task', label: 'Start next task' },
		start_cell_on_previous_column: { command: 'start_cell_on_previous_task', label: 'Start previous task' },
	},
	conductorInBank: false,
}

export const LAYOUTS: CueLayout[] = [LAYOUT_6_2, LAYOUT_6_1]

let layout: CueLayout = LAYOUT_6_1

/** The layout of the open project, found by main.ts from which cue root answers */
export const cueLayout = (): CueLayout => layout

export function useLayout(next: CueLayout): void {
	layout = next
}

export const bankPath = (bank: string): string => `${layout.cueRoot}/${oscKey(bank)}`
export const conductorPath = (bank: string): string => `${bankPath(bank)}/conductor`
export const editorPath = (): string => `${layout.cueRoot}/editor`

/** Address of a cell of the grid (its commands and parameters are below it) */
export function cellPath(bank: string, column: unknown, scene: boolean, row: unknown): string {
	const rowSegment = scene ? layout.sceneRow : layout.cueRow(toInt(row, 1, 1, 32))
	return `${bankPath(bank)}/by_cell/${columnSegment(column, layout.columnPrefix)}/${rowSegment}`
}

export const CONDUCTOR_COMMANDS: Choice[] = [
	{ id: 'play', label: 'Play' },
	{ id: 'pause', label: 'Pause' },
	{ id: 'toggle', label: 'Play / pause toggle' },
	{ id: 'stop', label: 'Stop' },
	{ id: 'play_from_beginning', label: 'Play from beginning' },
	{ id: 'go_to_next_marker', label: 'Next marker' },
	{ id: 'go_to_previous_marker', label: 'Previous marker' },
]

export const CONDUCTOR_PARAMS: Choice[] = [
	{ id: 'position', label: 'Position' },
	{ id: 'speed', label: 'Speed' },
	{ id: 'loop_start', label: 'Loop start' },
	{ id: 'loop_end', label: 'Loop end' },
]

export const CELL_PARAMS: Choice[] = [
	{ id: 'fade_time', label: 'Fade time' },
	{ id: 'position', label: 'Position' },
	{ id: 'loop_start', label: 'Loop start' },
	{ id: 'loop_end', label: 'Loop end' },
]

export const EDITOR_COMMANDS: Choice[] = [
	{ id: 'play', label: 'Play' },
	{ id: 'pause', label: 'Pause' },
	{ id: 'stop', label: 'Stop' },
	{ id: 'record_on', label: 'Record on' },
	{ id: 'record_off', label: 'Record off' },
	{ id: 'loop_on', label: 'Loop on' },
	{ id: 'loop_off', label: 'Loop off' },
	{ id: 'go_to_next_frame', label: 'Next frame' },
	{ id: 'go_to_previous_frame', label: 'Previous frame' },
	{ id: 'go_to_next_marker', label: 'Next marker' },
	{ id: 'go_to_previous_marker', label: 'Previous marker' },
	{ id: 'reenable_automation', label: 'Re-enable automation' },
]

export const DIALECT: Dialect = {
	product: 'MadMapper 6',
	statusText: 'MAD\\nMAPPER 6',
	mediaRoot: '/media',
	appMediaRoot: '/application/media',
	get activeBankPath() {
		return `${layout.cueRoot}/active_bank`
	},
	bankPath,
	columnsPath: (bank) => `${bankPath(bank)}/${layout.columns}`,
	mediaTypes: [
		{ id: 'movie', label: 'Movie' },
		{ id: 'image', label: 'Image' },
		{ id: 'image_folder', label: 'Image folder' },
		{ id: 'material', label: 'Material' },
		{ id: 'generator', label: 'Generator' },
		{ id: 'isf', label: 'ISF shader' },
		{ id: 'live_input', label: 'Live input' },
		{ id: 'syphon', label: 'Syphon / Spout' },
		{ id: 'montage', label: 'Montage' },
		{ id: 'quartz', label: 'Quartz' },
		{ id: 'laser_generator', label: 'Laser generator' },
		{ id: 'laser_material', label: 'Laser material' },
	],
	snapshotKinds: [
		{ id: 'Video-Output', label: 'Video output (snapshot)' },
		{ id: 'Video-Buffer', label: 'Video buffer (snapshot)' },
		{ id: 'Laser-Output', label: 'Laser output (ILDA frame)' },
		{ id: 'Laser-Buffer', label: 'Laser buffer (ILDA frame)' },
	],
	outputKinds: [
		{ id: 'Video-Output', label: 'Video output' },
		{ id: 'Laser-Output', label: 'Laser output' },
		{ id: 'Video-Buffer', label: 'Video buffer (enabled)' },
		{ id: 'Laser-Buffer', label: 'Laser buffer (enabled)' },
		{ id: 'DMX-Output', label: 'DMX output (enabled)' },
	],
	maxCueRow: 32,
	sceneInCurrentColumn: true,
	cuePath: (t: CueTarget) =>
		t.method === 'name'
			? `${bankPath(t.bank)}/by_name/${oscKey(t.name)}/play`
			: `${cellPath(t.bank, t.column, t.scene, t.row)}/play`,
	get navigation() {
		return NAVIGATION_IDS.map((id) => ({ id, label: layout.navigation[id].label }))
	},
	navigationPath: (bank, command) => {
		const name = layout.navigation[command]?.command ?? command
		return `${bankPath(bank)}/by_cell/${name}`
	},
	reportsCueState: true,
}
