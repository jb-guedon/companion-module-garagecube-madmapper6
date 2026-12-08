/**
 * MadMapper 6 OSC address space.
 * Sources: https://docs.madmapper.com/madmapper/6/11.-live-performance-and-control/osc-commands-and-channels-list
 * and a real MadMapper 6 OSC Query tree.
 *
 *   /master/…                              levels, freezes, colours, Global_BPM — same as MadMapper 5
 *   /media/<media>/select|assign|…         media (singular: /media)
 *   /modules/<module>/active|select        modules
 *   /surfaces/<surface>/…                  visible, opacity, blend_mode, color, FX — same as MadMapper 5
 *   /surfaces/<folder>/<surface>/…         surfaces inside a folder; the folder has visible, opacity and color
 *   /fixtures/<group>/…/<fixture>/…        DMX fixtures and groups — same as MadMapper 5
 *   /outputs/Video-Output-N, Laser-Output-N, Video-Buffer-N, Laser-Buffer-N, DMX-Output-N
 *   /timelines/active_bank, /timelines/Bank-N/…   conductor, cue grid (by_cell, by_name, columns), setup
 *   /timelines/editor/…                    timeline editor transport
 */
import type { Dialect } from './common/dialect.js'
import { columnSegment, oscKey, toInt, type Choice } from './common/util.js'

export const bankPath = (bank: unknown): string => `/timelines/Bank-${toInt(bank, 1, 1)}`
export const conductorPath = (bank: unknown): string => `${bankPath(bank)}/conductor`

/** Address of a cell of the grid (its commands and parameters are below it) */
export function cellPath(bank: unknown, column: unknown, scene: boolean, row: unknown): string {
	const rowSegment = scene ? 'scene_row_1' : `cue_row_${toInt(row, 1, 1, 32)}`
	return `${bankPath(bank)}/by_cell/${columnSegment(column)}/${rowSegment}`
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
	activeBankPath: '/timelines/active_bank',
	bankPath,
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
	cuePath: (t) =>
		t.method === 'name'
			? `${bankPath(t.bank)}/by_name/${oscKey(t.name)}/play`
			: `${cellPath(t.bank, t.column, t.scene, t.row)}/play`,
	navigation: [
		{ id: 'start_cell_on_next_row', label: 'Start next row' },
		{ id: 'start_cell_on_previous_row', label: 'Start previous row' },
		{ id: 'start_cell_on_next_column', label: 'Start next column' },
		{ id: 'start_cell_on_previous_column', label: 'Start previous column' },
	],
	navigationPath: (bank, command) => `${bankPath(bank)}/by_cell/${command}`,
	reportsCueState: true,
}
