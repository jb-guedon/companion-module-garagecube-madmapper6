import { combineRgb, type CompanionPresetDefinitions, type CompanionPresetSection } from '@companion-module/base'
import { DIALECT } from '../dialect.js'
import type { ModuleSchema } from '../main.js'
import type { MadMapperHost } from './host.js'
import { MAX_MOVIES } from './movies.js'
import type { CueInfo } from './oscquery.js'
import { bankKey } from './variables.js'

export const WHITE = combineRgb(255, 255, 255)
export const BLACK = combineRgb(0, 0, 0)
export const GREEN = combineRgb(0, 160, 60)
export const RED = combineRgb(200, 30, 30)
export const AMBER = combineRgb(230, 140, 0)
export const BLUE = combineRgb(0, 70, 140)
export const GREY = combineRgb(50, 50, 50)

const MAX_GRID = 8
const MAX_LIST = 64

export type Presets = CompanionPresetDefinitions<ModuleSchema>
export type Section = CompanionPresetSection<ModuleSchema>

export const style = (
	text: string,
	bgcolor = GREY,
	size: 'auto' | '14' | '18' = 'auto',
): {
	text: string
	size: 'auto' | '14' | '18'
	color: number
	bgcolor: number
	show_topbar: false
} => ({
	text,
	size,
	color: WHITE,
	bgcolor,
	show_topbar: false,
})

/** Short button text for a navigation command ("Start next cue" -> "START\nNEXT CUE") */
function navText(label: string): string {
	const words = label.toUpperCase().split(' ')
	return words.length > 1 ? `${words[0]}\\n${words.slice(1).join(' ')}` : words[0]
}

export interface CommonPresetHooks {
	/** Extra presets for the "Navigation & banks" group (created by the caller in `presets`) */
	navigationExtras?: (bank: string) => string[]
}

/**
 * Presets both modules offer: master, cue grid, cues of the project, surfaces, fixtures, outputs, media, status.
 * Returns the sections in order; the caller may insert its own.
 */
export function commonPresets(self: MadMapperHost, presets: Presets, hooks: CommonPresetHooks = {}): Section[] {
	const s = self.structure
	const v = (name: string): string => `$(${self.label}:${name})`
	const sections: Section[] = []

	// ---------------------------------------------------------------------------
	// Master

	const master: string[] = []
	for (const [target, text] of [
		['freeze_engine', 'FREEZE\\nENGINE'],
		['freeze_video_output', 'FREEZE\\nVIDEO'],
		['freeze_dmx_output', 'FREEZE\\nDMX'],
		['test_pattern', 'TEST\\nPATTERN'],
	] as const) {
		const id = `master_${target}`
		master.push(id)
		presets[id] = {
			type: 'simple',
			name: text.replace('\\n', ' '),
			style: style(text),
			steps: [
				{
					down: [{ actionId: 'master_switch', options: { target, state: 'toggle' } }],
					up: [],
				},
			],
			feedbacks: [
				{
					feedbackId: 'master_switch',
					options: { target },
					style: { bgcolor: RED, color: WHITE },
				},
			],
		}
	}
	const level = (id: string, name: string, text: string, mode: 'set' | 'inc' | 'dec', value: number, bg = GREY) => {
		master.push(id)
		presets[id] = {
			type: 'simple',
			name,
			style: style(text, bg),
			steps: [
				{
					down: [
						{
							actionId: 'master_level',
							options: { target: 'master_level', mode, value },
						},
					],
					up: [],
				},
			],
			feedbacks:
				mode === 'set' && value === 0
					? [
							{
								feedbackId: 'param_compare',
								options: {
									path: '/master/master_level',
									operator: 'lte',
									value: '0',
								},
								style: { bgcolor: RED, color: WHITE },
							},
						]
					: [],
		}
	}
	level('master_full', 'Master level 100 %', `MASTER\\n${v('master_level')}%`, 'set', 100, BLUE)
	level('master_blackout', 'Blackout (master level 0 %)', 'BLACK\\nOUT', 'set', 0, BLACK)
	level('master_up', 'Master level +10 %', 'MASTER\\n+10%', 'inc', 10)
	level('master_down', 'Master level -10 %', 'MASTER\\n-10%', 'dec', 10)
	master.push('bpm_tap', 'ableton_link')
	presets.bpm_tap = {
		type: 'simple',
		name: 'Tap tempo',
		style: style(`TAP\\n${v('bpm')}`),
		steps: [
			{
				down: [{ actionId: 'bpm_command', options: { command: 'TAP' } }],
				up: [],
			},
		],
		feedbacks: [],
	}
	presets.ableton_link = {
		type: 'simple',
		name: 'Ableton Link',
		style: style('LINK'),
		steps: [
			{
				down: [{ actionId: 'ableton_link', options: { state: 'toggle' } }],
				up: [],
			},
		],
		feedbacks: [
			{
				feedbackId: 'ableton_link',
				options: {},
				style: { bgcolor: GREEN, color: WHITE },
			},
		],
	}
	sections.push({ id: 'master', name: 'Master', definitions: master })

	// ---------------------------------------------------------------------------
	// Cue grid of the first bank

	const bank = s.banks[0] ?? 'Bank-1'
	const columns = Math.min(s.columns, MAX_GRID)
	const rows = Math.min(s.rows, MAX_GRID)
	const cueAt = (column: number, row: number): CueInfo | undefined =>
		(s.cues[bank] ?? []).find((c) => c.column === column && c.row === row)

	const cueButton = (id: string, name: string, text: string, column: string, row: number, bg = GREY): string => {
		presets[id] = {
			type: 'simple',
			name,
			style: style(text, bg, text.length > 12 ? '14' : 'auto'),
			steps: [
				{
					down: [
						{
							actionId: 'cue_play',
							options: { bank, method: 'cell', column, row, name: '' },
						},
					],
					up: [],
				},
			],
			feedbacks: [
				{
					feedbackId: 'cue_playing',
					options: { bank, method: 'cell', column, row, name: '' },
					style: { bgcolor: GREEN, color: WHITE },
				},
			],
		}
		return id
	}

	const gridGroups = []
	for (let column = 1; column <= columns; column++) {
		const ids: string[] = []
		for (let row = 1; row <= rows; row++) {
			const cue = cueAt(column, row)
			ids.push(
				cueButton(
					`cue_c${column}_r${row}`,
					`Cue column ${column}, row ${row}${cue ? ` (${cue.name})` : ''}`,
					cue ? cue.name : `CUE\\n${column}.${row}`,
					String(column),
					row,
					cue?.color || GREY,
				),
			)
		}
		const sceneId = `scene_c${column}`
		ids.push(sceneId)
		presets[sceneId] = {
			type: 'simple',
			name: `Scene of column ${column}`,
			style: style(`SCENE\\n${column}`, BLUE),
			steps: [
				{
					down: [
						{
							actionId: 'scene_play',
							options: {
								bank,
								method: 'cell',
								column: String(column),
								name: '',
							},
						},
					],
					up: [],
				},
			],
			feedbacks: [
				{
					feedbackId: 'scene_playing',
					options: { bank, method: 'cell', column: String(column), name: '' },
					style: { bgcolor: GREEN, color: WHITE },
				},
			],
		}
		gridGroups.push({
			id: `grid_col_${column}`,
			type: 'simple' as const,
			name: `Column ${column}`,
			presets: ids,
		})
	}

	const current: string[] = []
	for (let row = 1; row <= rows; row++) {
		current.push(
			cueButton(`cue_current_r${row}`, `Cue row ${row} of the current column`, `CUE\\nROW ${row}`, 'current', row),
		)
	}

	const columnStarts: string[] = []
	for (let column = 1; column <= columns; column++) {
		const id = `column_${column}`
		columnStarts.push(id)
		presets[id] = {
			type: 'simple',
			name: `Start column ${column}`,
			style: style(`COLUMN\\n${column}`),
			steps: [
				{
					down: [
						{
							actionId: 'column_start',
							options: { bank, method: 'number', column },
						},
					],
					up: [],
				},
			],
			feedbacks: [
				{
					feedbackId: 'column_playing',
					options: { bank, column },
					style: { bgcolor: GREEN, color: WHITE },
				},
			],
		}
	}
	for (const [key, text, method] of [
		['column_prev', '◀ COLUMN', 'previous'],
		['column_next', 'COLUMN ▶', 'next'],
	] as const) {
		columnStarts.push(key)
		presets[key] = {
			type: 'simple',
			name: `Start ${method} column`,
			style: style(text, BLUE),
			steps: [
				{
					down: [{ actionId: 'column_start', options: { bank, method, column: 1 } }],
					up: [],
				},
			],
			feedbacks: [],
		}
	}

	const nav: string[] = []
	for (const command of DIALECT.navigation) {
		const id = `nav_${command.id.replace(/\W+/g, '_')}`
		nav.push(id)
		presets[id] = {
			type: 'simple',
			name: command.label,
			style: style(navText(command.label), BLUE, '14'),
			steps: [
				{
					down: [
						{
							actionId: 'cue_navigate',
							options: { bank, command: command.id },
						},
					],
					up: [],
				},
			],
			feedbacks: [],
		}
	}
	nav.push(...(hooks.navigationExtras?.(bank) ?? []))
	for (const b of s.banks) {
		const id = `bank_${bankKey(b)}`
		nav.push(id)
		presets[id] = {
			type: 'simple',
			name: `Select ${b}`,
			style: style(`BANK\\n${b.replace(/^Bank-(\d+)$/, '$1')}`),
			steps: [{ down: [{ actionId: 'bank_select', options: { bank: b } }], up: [] }],
			feedbacks: [
				{
					feedbackId: 'bank_selected',
					options: { bank: b },
					style: { bgcolor: BLUE, color: WHITE },
				},
			],
		}
	}

	sections.push({
		id: 'cue_grid',
		name: `Cue grid (${bank})`,
		description: 'Cues by position and the scene of each column, the current column, columns, navigation and banks',
		definitions: [
			...gridGroups,
			{
				id: 'cue_current',
				type: 'simple',
				name: 'Current column',
				presets: current,
			},
			{
				id: 'cue_columns',
				type: 'simple',
				name: 'Columns',
				presets: columnStarts,
			},
			{
				id: 'cue_nav',
				type: 'simple',
				name: 'Navigation & banks',
				presets: nav,
			},
		],
	})

	// ---------------------------------------------------------------------------
	// Every cue of the project, by name

	const namedGroups = s.banks
		.filter((b) => (s.cues[b] ?? []).length > 0)
		.map((b) => {
			const ids = (s.cues[b] ?? []).slice(0, MAX_LIST * 2).map((cue, i) => {
				const id = `cue_b${bankKey(b)}_${i}`
				const where = cue.column && cue.row ? ` (column ${cue.column}, row ${cue.row})` : ''
				presets[id] = {
					type: 'simple',
					name: `${b}: ${cue.name}${where}`,
					style: style(cue.name, cue.color || GREY, '14'),
					steps: [
						{
							down: [
								{
									actionId: 'cue_play',
									options: {
										bank: b,
										method: 'name',
										column: '1',
										row: 1,
										name: cue.name,
									},
								},
							],
							up: [],
						},
					],
					feedbacks: [
						{
							feedbackId: 'cue_playing',
							options: {
								bank: b,
								method: 'name',
								column: '1',
								row: 1,
								name: cue.name,
							},
							style: { bgcolor: GREEN, color: WHITE },
						},
					],
				}
				return id
			})
			return {
				id: `cues_bank_${bankKey(b)}`,
				type: 'simple' as const,
				name: b,
				presets: ids,
			}
		})
	if (namedGroups.length) {
		sections.push({
			id: 'cues_by_name',
			name: 'Cues of the project',
			description: DIALECT.reportsCueState
				? 'One button per cue, in its MadMapper colour; green while it plays'
				: 'One button per cue; green on the last cue started from Companion',
			definitions: namedGroups,
		})
	}

	// ---------------------------------------------------------------------------
	// Surfaces

	const surfaces: string[] = []
	for (const [i, surface] of s.surfaces.slice(0, MAX_LIST).entries()) {
		const id = `surface_${i}`
		surfaces.push(id)
		presets[id] = {
			type: 'simple',
			name: `Show / hide ${surface}`,
			style: style(surface, BLACK, '14'),
			steps: [
				{
					down: [
						{
							actionId: 'surface_visible',
							options: { surface, state: 'toggle' },
						},
					],
					up: [],
				},
			],
			feedbacks: [
				{
					feedbackId: 'surface_visible',
					options: { surface },
					style: { bgcolor: GREEN, color: WHITE },
				},
			],
		}
	}
	if (surfaces.length) sections.push({ id: 'surfaces', name: 'Surfaces', definitions: surfaces })

	// ---------------------------------------------------------------------------
	// Fixtures: one on/off button per group, then per fixture

	const fixtureButton = (path: string, label: string, i: number): string => {
		const id = `fixture_${i}`
		const short = label.split(' / ').pop() ?? label
		presets[id] = {
			type: 'simple',
			name: `On / off ${label}`,
			style: style(short, BLACK, '14'),
			steps: [
				{
					down: [
						{
							actionId: 'fixture_visible',
							options: { fixture: path, state: 'toggle' },
						},
					],
					up: [],
				},
			],
			feedbacks: [
				{
					feedbackId: 'fixture_visible',
					options: { fixture: path },
					style: { bgcolor: AMBER, color: WHITE },
				},
			],
		}
		return id
	}
	const fixtures = s.fixtures.slice(0, MAX_LIST * 2).map((f, i) => ({ f, i }))
	const groups = fixtures.filter(({ f }) => f.isGroup)
	const singles = fixtures.filter(({ f }) => !f.isGroup)
	if (fixtures.length) {
		sections.push({
			id: 'fixtures',
			name: 'Fixtures (DMX)',
			definitions: [
				...(groups.length
					? [
							{
								id: 'fixture_groups',
								type: 'simple' as const,
								name: 'Groups',
								presets: groups.map(({ f, i }) => fixtureButton(f.path, f.label, i)),
							},
						]
					: []),
				...(singles.length
					? [
							{
								id: 'fixture_singles',
								type: 'simple' as const,
								name: 'Fixtures',
								presets: singles.map(({ f, i }) => fixtureButton(f.path, f.label, i)),
							},
						]
					: []),
			],
		})
	}

	// ---------------------------------------------------------------------------
	// Modules

	const modules: string[] = []
	for (const [i, name] of s.modules.slice(0, MAX_LIST).entries()) {
		const id = `module_${i}`
		modules.push(id)
		presets[id] = {
			type: 'simple',
			name: `Activate / deactivate ${name}`,
			style: style(name.replace(/_/g, ' '), BLACK, '14'),
			steps: [
				{
					down: [{ actionId: 'module_active', options: { name, state: 'toggle' } }],
					up: [],
				},
			],
			feedbacks: [
				{
					feedbackId: 'module_active',
					options: { name },
					style: { bgcolor: GREEN, color: WHITE },
				},
			],
		}
	}
	if (modules.length) sections.push({ id: 'modules', name: 'Modules', definitions: modules })

	// ---------------------------------------------------------------------------
	// Outputs

	const outputs: string[] = []
	for (let index = 1; index <= s.videoOutputs; index++) {
		for (const [prop, label] of [
			['enabled', 'OUT'],
			['show_test_pattern', 'TEST'],
		] as const) {
			const id = `video_output_${index}_${prop}`
			outputs.push(id)
			presets[id] = {
				type: 'simple',
				name: `Video output ${index}: ${prop === 'enabled' ? 'enable' : 'test pattern'}`,
				style: style(`${label}\\n${index}`),
				steps: [
					{
						down: [
							{
								actionId: 'output_video',
								options: { index, prop, state: 'toggle' },
							},
						],
						up: [],
					},
				],
				feedbacks: [
					{
						feedbackId: 'output_state',
						options: {
							kind: 'Video-Output',
							index,
							videoProp: prop,
							laserProp: 'enabled',
						},
						style: {
							bgcolor: prop === 'enabled' ? GREEN : AMBER,
							color: WHITE,
						},
					},
				],
			}
		}
	}
	sections.push({ id: 'outputs', name: 'Outputs', definitions: outputs })

	// ---------------------------------------------------------------------------
	// Media

	const mediaNav: string[] = []
	for (const [key, text, method] of [
		['media_prev', '◀ MEDIA', 'previous'],
		['media_next', 'MEDIA ▶', 'next'],
	] as const) {
		mediaNav.push(key)
		presets[key] = {
			type: 'simple',
			name: text,
			style: style(`${text}\\n${v('selected_media')}`, BLUE, '14'),
			steps: [
				{
					down: [
						{
							actionId: 'media_select',
							options: { method, name: '', index: 1 },
						},
					],
					up: [],
				},
			],
			feedbacks: [],
		}
	}
	const mediaButtons = s.media.slice(0, MAX_LIST).map((name, i) => {
		const id = `media_${i}`
		const label = s.mediaLabels[name] ?? name
		presets[id] = {
			type: 'simple',
			name: `Assign ${label}`,
			style: style(label, GREY, '14'),
			steps: [
				{
					down: [
						{ actionId: 'media_command', options: { name, command: 'select' } },
						{ actionId: 'media_command', options: { name, command: 'assign' } },
					],
					up: [],
				},
			],
			feedbacks: [
				{
					feedbackId: 'media_selected',
					options: { name },
					style: { bgcolor: GREEN, color: WHITE },
				},
			],
		}
		return id
	})
	const moviePlay = s.movies.slice(0, MAX_MOVIES).map((name, i) => {
		const id = `movie_play_${i}`
		const label = s.mediaLabels[name] ?? name
		presets[id] = {
			type: 'simple',
			name: `Play / pause ${label}`,
			style: style(`▶/❚❚\\n${label}`, GREY, '14'),
			steps: [
				{
					down: [
						{
							actionId: 'media_playback',
							options: { name, command: 'toggle' },
						},
					],
					up: [],
				},
			],
			feedbacks: [
				{
					feedbackId: 'media_playback',
					options: { name, state: 'Forward' },
					style: { bgcolor: GREEN, color: WHITE },
				},
			],
		}
		return id
	})
	const movieButtons = s.movies.slice(0, MAX_MOVIES).map((name, i) => {
		const id = `movie_time_${i}`
		const label = s.mediaLabels[name] ?? name
		presets[id] = {
			type: 'simple',
			name: `Time left of ${label}`,
			style: style(label, GREY, '14'),
			steps: [{ down: [], up: [] }],
			feedbacks: [
				{
					feedbackId: 'media_time',
					options: { name, show: 'remaining', warn: 10 },
				},
			],
		}
		return id
	})
	sections.push({
		id: 'media',
		name: 'Media',
		definitions: [
			{
				id: 'media_nav',
				type: 'simple',
				name: 'Navigation',
				presets: mediaNav,
			},
			...(moviePlay.length
				? [
						{
							id: 'media_movie_play',
							type: 'simple' as const,
							name: 'Movie play / pause (green while playing)',
							description: 'One button per movie or image sequence of the open project',
							presets: moviePlay,
						},
					]
				: []),
			...(movieButtons.length
				? [
						{
							id: 'media_movie_time',
							type: 'simple' as const,
							name: 'Movie time left (red under 10 s)',
							description: 'One button per movie of the open project: the time left, as mm:ss',
							presets: movieButtons,
						},
					]
				: []),
			...(mediaButtons.length
				? [
						{
							id: 'media_items',
							type: 'simple' as const,
							name: 'Select & assign to the selected surfaces',
							description: 'Generated from the media bin of the open project',
							presets: mediaButtons,
						},
					]
				: []),
		],
	})

	// ---------------------------------------------------------------------------
	// Status

	presets.status = {
		type: 'simple',
		name: 'Connection status',
		style: style(DIALECT.statusText, RED),
		steps: [{ down: [{ actionId: 'refresh_state', options: {} }], up: [] }],
		feedbacks: [
			{
				feedbackId: 'osc_query_connected',
				options: {},
				style: { bgcolor: GREEN, color: WHITE },
			},
		],
	}
	sections.push({ id: 'status', name: 'Status', definitions: ['status'] })

	return sections
}
