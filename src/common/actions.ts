import type { CompanionActionDefinitions, DropdownChoice } from '@companion-module/base'
import { DIALECT } from '../dialect.js'
import type { MadMapperHost } from './host.js'
import { parseArgString } from './osc.js'
import {
	BLEND_MODES,
	COLUMN_CHOICES,
	CURRENT_COLUMN,
	MASTER_LEVELS,
	MASTER_SWITCHES,
	MEDIA_COMMANDS,
	AUDIO_SWITCHES,
	LOOPING_MODES,
	PLAYBACK_COMMANDS,
	ON_OFF_TOGGLE,
	PARAM_MODES,
	SET_INC_DEC,
	VIDEO_OUTPUT_PROPS,
	byName,
	cleanName,
	cleanPath,
	cueTarget,
	fixturePath,
	masterPath,
	modulePath,
	outputPath,
	surfacePath,
	toFloat,
	toInt,
	toText,
	type Choice,
} from './util.js'

type OnOffToggle = 'on' | 'off' | 'toggle'
type SetIncDec = 'set' | 'inc' | 'dec'
type CueOptions = {
	bank: number
	method: 'cell' | 'name'
	column: string
	row: number
	name: string
}
type SceneOptions = {
	bank: number
	method: 'cell' | 'name'
	column: string
	name: string
}

/** Actions that exist in both modules, with the same options and the same behaviour */
export type CommonActionsSchema = {
	// master
	master_level: { options: { target: string; mode: SetIncDec; value: number } }
	engine_speed: { options: { mode: SetIncDec | 'reset'; value: number } }
	master_switch: { options: { target: string; state: OnOffToggle } }
	master_color: { options: { target: string; color: number } }
	bpm_set: { options: { mode: SetIncDec; value: number } }
	bpm_command: { options: { command: 'TAP' | 'Resync' } }
	ableton_link: { options: { state: OnOffToggle } }
	// media & modules
	media_select: {
		options: {
			method: 'name' | 'index' | 'next' | 'previous'
			name: string
			index: number
		}
	}
	media_select_type: {
		options: { direction: 'next' | 'previous'; mediaType: string }
	}
	media_command: { options: { name: string; command: string } }
	media_library: { options: { operation: 'add' | 'remove'; value: string } }
	media_playback: { options: { name: string; command: string } }
	media_looping: { options: { name: string; mode: string } }
	media_play_speed: {
		options: { name: string; mode: SetIncDec; value: number }
	}
	media_position: { options: { name: string; mode: SetIncDec; value: number } }
	media_audio_switch: {
		options: { name: string; prop: string; state: OnOffToggle }
	}
	media_audio_level: {
		options: { name: string; mode: SetIncDec; value: number }
	}
	module_select: {
		options: {
			method: 'name' | 'index' | 'next' | 'previous'
			name: string
			index: number
		}
	}
	module_active: { options: { name: string; state: OnOffToggle } }
	// surfaces
	surface_visible: { options: { surface: string; state: OnOffToggle } }
	surface_opacity: {
		options: { surface: string; mode: SetIncDec; value: number }
	}
	surface_color: { options: { surface: string; color: number } }
	surface_blend: { options: { surface: string; blend: string } }
	surface_fx: { options: { surface: string; state: OnOffToggle } }
	surface_select: { options: { surface: string } }
	// fixtures
	fixture_luminosity: {
		options: { fixture: string; mode: SetIncDec; value: number }
	}
	fixture_visible: { options: { fixture: string; state: OnOffToggle } }
	fixture_color: { options: { fixture: string; color: number } }
	fixture_select: { options: { fixture: string } }
	// outputs
	output_video: {
		options: { index: number; prop: string; state: OnOffToggle }
	}
	output_snapshot: { options: { kind: string; index: number } }
	// cues
	bank_select: { options: { bank: number } }
	cue_play: { options: CueOptions }
	scene_play: { options: SceneOptions }
	column_start: {
		options: {
			bank: number
			method: 'number' | 'next' | 'previous'
			column: number
		}
	}
	cue_navigate: { options: { bank: number; command: string } }
	// application
	app_fullscreen: { options: { state: OnOffToggle } }
	preview_text: { options: { text: string } }
	light_recorder: {
		options: { command: 'start_recording' | 'stop_recording' }
	}
	// generic
	set_parameter: { options: { path: string; mode: string; value: string } }
	custom_osc: { options: { path: string; args: string } }
	refresh_state: { options: Record<string, never> }
}

export const choices = (list: Choice[]): DropdownChoice<string>[] => list.map((c) => ({ id: c.id, label: c.label }))

export const nameChoices = (names: string[], labels: Record<string, string> = {}): DropdownChoice<string>[] =>
	names.map((n) => ({ id: n, label: labels[n] ?? n }))

export function paramChoices(self: MadMapperHost): DropdownChoice<string>[] {
	return self.structure.params.map((p) => {
		const range = p.min !== undefined && p.max !== undefined ? ` [${p.min} – ${p.max}]` : ''
		return { id: p.path, label: `${p.path}  (${p.kind}${range})` }
	})
}

export function fixtureChoices(self: MadMapperHost): DropdownChoice<string>[] {
	return self.structure.fixtures.map((f) => ({
		id: f.path,
		label: f.isGroup ? `${f.label} (group)` : f.label,
	}))
}

/** Cue or scene names of every bank, for dropdowns */
export const allNames = (byBank: Record<number, { name: string }[]>): string[] =>
	[...new Set(Object.values(byBank).flatMap((list) => list.map((c) => c.name)))].sort(byName)

/** Apply set / inc / dec to the known current value */
export function computeValue(
	self: MadMapperHost,
	path: string,
	mode: unknown,
	value: number,
	fallback: number,
): number {
	if (mode === 'set') return value
	const current = self.getNumber(path) ?? fallback
	return mode === 'dec' ? current - value : current + value
}

/** Clamp to the range MadMapper declares for the parameter */
export function clampTo(self: MadMapperHost, path: string, value: number, fallback: [number, number]): number {
	const [min, max] = self.rangeOf(path, fallback)
	return Math.min(max, Math.max(min, value))
}

export function sendColor(self: MadMapperHost, base: string, color: unknown): void {
	const rgb = toInt(color, 0xffffff) & 0xffffff
	self.sendFloat(`${base}/red`, ((rgb >> 16) & 0xff) / 255)
	self.sendFloat(`${base}/green`, ((rgb >> 8) & 0xff) / 255)
	self.sendFloat(`${base}/blue`, (rgb & 0xff) / 255)
}

/** Send a value to any parameter, encoded according to the type MadMapper reports */
export function sendParam(self: MadMapperHost, path: string, mode: unknown, rawValue: unknown): void {
	const param = self.getParam(path)
	// unknown address: a number goes as a float, anything else as text
	const kind = param?.kind ?? (Number.isFinite(Number(rawValue)) || mode !== 'set' ? 'float' : 'string')
	const [min, max] = self.rangeOf(path, [param?.min ?? -Infinity, param?.max ?? Infinity])
	const clamp = (v: number): number => Math.min(max, Math.max(min, v))
	if (mode === 'trigger' || kind === 'trigger') {
		self.sendTrigger(path)
		return
	}
	if (mode === 'on' || mode === 'off' || mode === 'toggle') {
		const on = mode === 'on' ? true : mode === 'off' ? false : !self.getBool(path)
		if (kind === 'float') self.sendFloat(path, on ? (Number.isFinite(max) ? max : 1) : Number.isFinite(min) ? min : 0)
		else if (kind === 'string') self.sendString(path, on ? '1' : '0')
		else self.sendBool(path, on)
		return
	}
	if (kind === 'string') {
		self.sendString(path, toText(rawValue))
		return
	}
	const step = Number(rawValue)
	if (!Number.isFinite(step)) {
		self.log('warn', `"${toText(rawValue)}" is not a number for ${path}`)
		return
	}
	const current = self.getNumber(path) ?? 0
	const value = clamp(mode === 'inc' ? current + step : mode === 'dec' ? current - step : step)
	if (kind === 'int' || kind === 'bool') self.sendInt(path, value)
	else self.sendFloat(path, value)
}

/** Options shared by actions and feedbacks, built from the open project */
// eslint-disable-next-line @typescript-eslint/explicit-module-boundary-types -- the literal option types are what the schemas check
export function commonOptions(self: MadMapperHost) {
	const s = self.structure
	const cueNames = allNames(s.cues)
	const sceneNames = allNames(s.scenes)
	return {
		bank: {
			id: 'bank',
			type: 'dropdown',
			label: 'Bank',
			default: 1,
			choices: s.banks.map((b) => ({ id: b, label: `Bank-${b}` })),
			allowCustom: true,
		},
		surface: {
			id: 'surface',
			type: 'dropdown',
			label: 'Surface',
			default: s.surfaces[0] ?? '',
			choices: nameChoices(s.surfaces, s.surfaceLabels),
			allowCustom: true,
		},
		fixture: {
			id: 'fixture',
			type: 'dropdown',
			label: 'Fixture or group',
			default: s.fixtures[0]?.path ?? '',
			choices: fixtureChoices(self),
			allowCustom: true,
			minChoicesForSearch: 8,
		},
		media: {
			id: 'name',
			type: 'dropdown',
			label: 'Media',
			default: s.media[0] ?? '',
			choices: nameChoices(s.media, s.mediaLabels),
			allowCustom: true,
			minChoicesForSearch: 10,
		},
		movie: {
			id: 'name',
			type: 'dropdown',
			label: 'Movie / image sequence',
			default: s.movies[0] ?? '',
			choices: nameChoices(s.movies, s.mediaLabels),
			allowCustom: true,
			minChoicesForSearch: 10,
		},
		audioMedia: {
			id: 'name',
			type: 'dropdown',
			label: 'Movie with audio',
			default: s.audioMedia[0] ?? '',
			choices: nameChoices(s.audioMedia, s.mediaLabels),
			allowCustom: true,
		},
		module: {
			id: 'name',
			type: 'dropdown',
			label: 'Module',
			default: s.modules[0] ?? '',
			choices: nameChoices(s.modules),
			allowCustom: true,
		},
		param: {
			id: 'path',
			type: 'dropdown',
			label: 'Parameter',
			default: '/master/master_level',
			choices: paramChoices(self),
			allowCustom: true,
			minChoicesForSearch: 10,
		},
		state: {
			id: 'state',
			type: 'dropdown',
			label: 'State',
			default: 'toggle',
			choices: choices(ON_OFF_TOGGLE),
		},
		mode: {
			id: 'mode',
			type: 'dropdown',
			label: 'Mode',
			default: 'set',
			choices: choices(SET_INC_DEC),
		},
		percent: {
			id: 'value',
			type: 'number',
			label: 'Value (%)',
			default: 100,
			min: 0,
			max: 100,
			step: 1,
			range: true,
		},
		color: {
			id: 'color',
			type: 'colorpicker',
			label: 'Colour',
			default: 0xffffff,
			returnType: 'number',
		},
		/** bank, target (grid position or name), column, row, name — same for "play a cue" and "cue is playing" */
		cue: [
			{
				id: 'method',
				type: 'dropdown',
				label: 'Target',
				default: 'cell',
				choices: choices([
					{ id: 'cell', label: 'Grid position' },
					{ id: 'name', label: 'Name' },
				]),
			},
			{
				id: 'column',
				type: 'dropdown',
				label: 'Column',
				default: '1',
				choices: choices([CURRENT_COLUMN, ...COLUMN_CHOICES]),
				allowCustom: true,
				isVisibleExpression: `$(options:method) == 'cell'`,
			},
			{
				id: 'row',
				type: 'number',
				label: 'Row',
				default: 1,
				min: 1,
				max: DIALECT.maxCueRow,
				asInteger: true,
				isVisibleExpression: `$(options:method) == 'cell'`,
			},
			{
				id: 'name',
				type: 'dropdown',
				label: 'Cue',
				default: cueNames[0] ?? '',
				choices: nameChoices(cueNames),
				allowCustom: true,
				isVisibleExpression: `$(options:method) == 'name'`,
			},
		],
		scene: [
			{
				id: 'method',
				type: 'dropdown',
				label: 'Target',
				default: 'cell',
				choices: choices([
					{ id: 'cell', label: 'Column' },
					{ id: 'name', label: 'Name' },
				]),
			},
			{
				id: 'column',
				type: 'dropdown',
				label: 'Column',
				default: '1',
				choices: choices(DIALECT.sceneInCurrentColumn ? [CURRENT_COLUMN, ...COLUMN_CHOICES] : COLUMN_CHOICES),
				allowCustom: true,
				isVisibleExpression: `$(options:method) == 'cell'`,
			},
			{
				id: 'name',
				type: 'dropdown',
				label: 'Scene',
				default: sceneNames[0] ?? '',
				choices: nameChoices(sceneNames),
				allowCustom: true,
				isVisibleExpression: `$(options:method) == 'name'`,
			},
		],
	} as const
}

const SELECT_METHODS = (what: string) => [
	{ id: 'name', label: 'By name' },
	{ id: 'index', label: 'By index' },
	{ id: 'next', label: `Next ${what}` },
	{ id: 'previous', label: `Previous ${what}` },
]

export function commonActions(self: MadMapperHost): CompanionActionDefinitions<CommonActionsSchema> {
	const s = self.structure
	const o = commonOptions(self)
	const media = DIALECT.mediaRoot

	return {
		// -------------------------------------------------------------------------
		// Master

		master_level: {
			name: 'Master: set level',
			description: 'Master, video, audio, DMX, laser level (0 – 100 %) or audio input gain (0 – 400 %)',
			options: [
				{
					id: 'target',
					type: 'dropdown',
					label: 'Level',
					default: 'master_level',
					choices: choices(MASTER_LEVELS),
				},
				o.mode,
				{
					id: 'value',
					type: 'number',
					label: 'Value (%)',
					default: 100,
					min: 0,
					max: 400,
					step: 1,
				},
			],
			callback: (action) => {
				const path = masterPath(toText(action.options.target) || 'master_level')
				const next = computeValue(self, path, action.options.mode, toFloat(action.options.value) / 100, 1)
				self.sendFloat(path, clampTo(self, path, next, [0, path.endsWith('audio_input_level') ? 4 : 1]))
			},
		},

		engine_speed: {
			name: 'Master: engine speed',
			options: [
				{
					id: 'mode',
					type: 'dropdown',
					label: 'Mode',
					default: 'set',
					choices: [...choices(SET_INC_DEC), { id: 'reset', label: 'Reset' }],
				},
				{
					id: 'value',
					type: 'number',
					label: 'Speed (1 = normal)',
					default: 1,
					min: 0,
					max: 4,
					step: 0.05,
					isVisibleExpression: `$(options:mode) != 'reset'`,
				},
			],
			callback: (action) => {
				const path = masterPath('engine_speed')
				if (action.options.mode === 'reset') {
					self.sendTrigger(masterPath('reset_engine_speed'))
					self.setLocal(path, 1)
					return
				}
				const next = computeValue(self, path, action.options.mode, toFloat(action.options.value, 1), 1)
				self.sendFloat(path, clampTo(self, path, next, [0, 4]))
			},
		},

		master_switch: {
			name: 'Master: freeze / test pattern / overlays',
			options: [
				{
					id: 'target',
					type: 'dropdown',
					label: 'Parameter',
					default: 'freeze_engine',
					choices: choices(MASTER_SWITCHES),
				},
				o.state,
			],
			callback: (action) => {
				self.sendSwitch(masterPath(toText(action.options.target) || 'freeze_engine'), action.options.state)
			},
		},

		master_color: {
			name: 'Master: colour',
			description: 'Sets the red, green and blue components of the master video, laser or DMX colour',
			options: [
				{
					id: 'target',
					type: 'dropdown',
					label: 'Colour',
					default: 'video_color',
					choices: [
						{ id: 'video_color', label: 'Video colour' },
						{ id: 'laser_color', label: 'Laser colour' },
						{ id: 'dmx_color', label: 'DMX colour' },
					],
				},
				o.color,
			],
			callback: (action) => {
				const target = ['laser_color', 'dmx_color'].includes(toText(action.options.target))
					? toText(action.options.target)
					: 'video_color'
				sendColor(self, masterPath(target), action.options.color)
			},
		},

		bpm_set: {
			name: 'BPM: set tempo',
			options: [
				o.mode,
				{
					id: 'value',
					type: 'number',
					label: 'BPM',
					default: 120,
					min: 0,
					max: 999,
					step: 0.1,
				},
			],
			callback: (action) => {
				const path = masterPath('Global_BPM/BPM')
				const value = computeValue(self, path, action.options.mode, toFloat(action.options.value, 120), 120)
				self.sendFloat(path, Math.max(1, value))
			},
		},

		bpm_command: {
			name: 'BPM: tap / resync',
			options: [
				{
					id: 'command',
					type: 'dropdown',
					label: 'Command',
					default: 'TAP',
					choices: [
						{ id: 'TAP', label: 'Tap tempo' },
						{ id: 'Resync', label: 'Resync' },
					],
				},
			],
			callback: (action) => {
				self.sendTrigger(masterPath(`Global_BPM/${action.options.command === 'Resync' ? 'Resync' : 'TAP'}`))
			},
		},

		ableton_link: {
			name: 'BPM: Ableton Link',
			options: [o.state],
			callback: (action) => {
				self.sendSwitch(masterPath('Global_BPM/Ableton_Link'), action.options.state)
			},
		},

		// -------------------------------------------------------------------------
		// Media & modules

		media_select: {
			name: 'Media: select',
			options: [
				{
					id: 'method',
					type: 'dropdown',
					label: 'Select',
					default: 'name',
					choices: SELECT_METHODS('media'),
				},
				{ ...o.media, isVisibleExpression: `$(options:method) == 'name'` },
				{
					id: 'index',
					type: 'number',
					label: 'Index',
					default: 1,
					min: 0,
					max: 255,
					asInteger: true,
					isVisibleExpression: `$(options:method) == 'index'`,
				},
			],
			callback: (action) => {
				switch (action.options.method) {
					case 'index':
						self.sendInt(`${media}/select`, toInt(action.options.index, 1, 0, 255))
						break
					case 'next':
						self.sendTrigger(`${media}/next`)
						break
					case 'previous':
						self.sendTrigger(`${media}/previous`)
						break
					default: {
						const name = cleanName(action.options.name)
						if (!name) return
						self.sendTrigger(`${media}/${name}/select`)
						self.setLocal(`${media}/select_by_name`, s.mediaLabels[name] ?? name)
					}
				}
			},
		},

		media_select_type: {
			name: 'Media: next / previous of a type',
			options: [
				{
					id: 'direction',
					type: 'dropdown',
					label: 'Direction',
					default: 'next',
					choices: [
						{ id: 'next', label: 'Next' },
						{ id: 'previous', label: 'Previous' },
					],
				},
				{
					id: 'mediaType',
					type: 'dropdown',
					label: 'Media type',
					default: 'movie',
					choices: choices(DIALECT.mediaTypes),
				},
			],
			callback: (action) => {
				const direction = action.options.direction === 'previous' ? 'previous' : 'next'
				self.sendTrigger(`${media}/per_type_selection/${direction}_${toText(action.options.mediaType) || 'movie'}`)
			},
		},

		media_command: {
			name: 'Media: select / assign / restart',
			description: 'Acts on one media of the media bin',
			options: [
				o.media,
				{
					id: 'command',
					type: 'dropdown',
					label: 'Command',
					default: 'assign',
					choices: choices(MEDIA_COMMANDS),
				},
			],
			callback: (action) => {
				const name = cleanName(action.options.name)
				if (!name) return
				const command = toText(action.options.command) || 'assign'
				self.sendTrigger(`${media}/${name}/${command}`)
				if (command === 'select') self.setLocal(`${media}/select_by_name`, s.mediaLabels[name] ?? name)
			},
		},

		media_playback: {
			name: 'Media: movie / image sequence playback',
			description: 'Play, pause, restart or step through a movie or an image sequence',
			options: [
				o.movie,
				{
					id: 'command',
					type: 'dropdown',
					label: 'Command',
					default: 'toggle',
					choices: choices(PLAYBACK_COMMANDS),
				},
			],
			callback: (action) => {
				const name = cleanName(action.options.name)
				if (!name) return
				const base = `${media}/${name}`
				let command = toText(action.options.command) || 'toggle'
				if (command === 'toggle')
					command = toText(self.getValue(`${base}/play_mode`)) === 'Pause' ? 'play_forward' : 'pause'
				if (command === 'play_forward' || command === 'play_backward' || command === 'pause') {
					self.sendBool(`${base}/${command}`, true)
					self.setLocal(
						`${base}/play_mode`,
						command === 'play_forward' ? 'Forward' : command === 'play_backward' ? 'Backward' : 'Pause',
					)
				} else {
					self.sendTrigger(`${base}/${command}`)
				}
			},
		},

		media_looping: {
			name: 'Media: movie looping mode',
			options: [
				o.movie,
				{
					id: 'mode',
					type: 'dropdown',
					label: 'Looping mode',
					default: 'Loop',
					choices: choices(LOOPING_MODES),
				},
			],
			callback: (action) => {
				const name = cleanName(action.options.name)
				const mode = LOOPING_MODES.find((m) => m.id === action.options.mode)?.id ?? 'Loop'
				if (name) self.sendString(`${media}/${name}/looping_mode`, mode)
			},
		},

		media_play_speed: {
			name: 'Media: movie play speed',
			options: [
				o.movie,
				o.mode,
				{
					id: 'value',
					type: 'number',
					label: 'Speed (1 = normal)',
					default: 1,
					min: 0,
					max: 4,
					step: 0.05,
				},
			],
			callback: (action) => {
				const name = cleanName(action.options.name)
				if (!name) return
				const path = `${media}/${name}/play_speed`
				const next = computeValue(self, path, action.options.mode, toFloat(action.options.value, 1), 1)
				self.sendFloat(path, clampTo(self, path, next, [0, 4]))
			},
		},

		media_position: {
			name: 'Media: movie position',
			description: 'Jumps to a position of the movie, as a percentage of its length (0 = start, 100 = end)',
			options: [
				o.movie,
				o.mode,
				{
					id: 'value',
					type: 'number',
					label: 'Position (%)',
					default: 0,
					min: 0,
					max: 100,
					step: 1,
					range: true,
				},
			],
			callback: (action) => {
				const name = cleanName(action.options.name)
				if (!name) return
				const path = `${media}/${name}/position`
				const next = computeValue(self, path, action.options.mode, toFloat(action.options.value) / 100, 0)
				self.sendFloat(path, clampTo(self, path, next, [0, 1]))
			},
		},

		media_audio_switch: {
			name: 'Media: movie audio on / off',
			options: [
				o.audioMedia,
				{
					id: 'prop',
					type: 'dropdown',
					label: 'Parameter',
					default: 'audio_enabled',
					choices: choices(AUDIO_SWITCHES),
				},
				o.state,
			],
			callback: (action) => {
				const name = cleanName(action.options.name)
				const prop = AUDIO_SWITCHES.find((p) => p.id === action.options.prop)?.id ?? 'audio_enabled'
				if (name) self.sendSwitch(`${media}/${name}/${prop}`, action.options.state)
			},
		},

		media_audio_level: {
			name: 'Media: movie audio level',
			options: [o.audioMedia, o.mode, o.percent],
			callback: (action) => {
				const name = cleanName(action.options.name)
				if (!name) return
				const path = `${media}/${name}/audio_level`
				const next = computeValue(self, path, action.options.mode, toFloat(action.options.value) / 100, 1)
				self.sendFloat(path, clampTo(self, path, next, [0, 1]))
			},
		},

		media_library: {
			name: 'Media: add / remove file',
			options: [
				{
					id: 'operation',
					type: 'dropdown',
					label: 'Operation',
					default: 'add',
					choices: [
						{ id: 'add', label: 'Add a file (full path)' },
						{ id: 'remove', label: 'Remove a media (path or name)' },
					],
				},
				{
					id: 'value',
					type: 'textinput',
					label: 'File path / media',
					default: '',
					useVariables: true,
				},
			],
			callback: (action) => {
				const value = toText(action.options.value).trim()
				if (!value) return
				const operation = action.options.operation === 'remove' ? 'remove' : 'add'
				self.sendOsc(`${DIALECT.appMediaRoot}/${operation}`, [{ type: 's', value }])
			},
		},

		module_select: {
			name: 'Modules: select',
			options: [
				{
					id: 'method',
					type: 'dropdown',
					label: 'Select',
					default: 'name',
					choices: SELECT_METHODS('module'),
				},
				{ ...o.module, isVisibleExpression: `$(options:method) == 'name'` },
				{
					id: 'index',
					type: 'number',
					label: 'Index',
					default: 1,
					min: 0,
					max: 255,
					asInteger: true,
					isVisibleExpression: `$(options:method) == 'index'`,
				},
			],
			callback: (action) => {
				switch (action.options.method) {
					case 'index':
						self.sendInt('/modules/select', toInt(action.options.index, 1, 0, 255))
						break
					case 'next':
						self.sendTrigger('/modules/select_next')
						break
					case 'previous':
						self.sendTrigger('/modules/select_previous')
						break
					default: {
						const name = cleanName(action.options.name)
						if (name) self.sendTrigger(`${modulePath(name)}/select`)
					}
				}
			},
		},

		module_active: {
			name: 'Modules: activate / deactivate',
			options: [o.module, o.state],
			callback: (action) => {
				const name = cleanName(action.options.name)
				if (name) self.sendSwitch(`${modulePath(name)}/active`, action.options.state)
			},
		},

		// -------------------------------------------------------------------------
		// Surfaces

		surface_visible: {
			name: 'Surfaces: show / hide',
			options: [o.surface, o.state],
			callback: (action) => {
				const name = cleanName(action.options.surface)
				if (name) self.sendSwitch(`${surfacePath(name)}/visible`, action.options.state)
			},
		},

		surface_opacity: {
			name: 'Surfaces: opacity',
			options: [o.surface, o.mode, o.percent],
			callback: (action) => {
				const name = cleanName(action.options.surface)
				if (!name) return
				const path = `${surfacePath(name)}/opacity`
				const next = computeValue(self, path, action.options.mode, toFloat(action.options.value) / 100, 1)
				self.sendFloat(path, clampTo(self, path, next, [0, 1]))
			},
		},

		surface_color: {
			name: 'Surfaces: colour',
			description: 'Colour multiplied with the content of the surface',
			options: [o.surface, o.color],
			callback: (action) => {
				const name = cleanName(action.options.surface)
				if (name) sendColor(self, `${surfacePath(name)}/color`, action.options.color)
			},
		},

		surface_blend: {
			name: 'Surfaces: blend mode',
			options: [
				o.surface,
				{
					id: 'blend',
					type: 'dropdown',
					label: 'Blend mode',
					default: 'Over',
					choices: choices(BLEND_MODES),
				},
			],
			callback: (action) => {
				const name = cleanName(action.options.surface)
				if (name) self.sendString(`${surfacePath(name)}/blend_mode`, toText(action.options.blend) || 'Over')
			},
		},

		surface_fx: {
			name: 'Surfaces: FX on / off',
			description: 'Turns on or off the FX set on the surface in MadMapper',
			options: [o.surface, o.state],
			callback: (action) => {
				const name = cleanName(action.options.surface)
				if (name) self.sendSwitch(`${surfacePath(name)}/FX/Active`, action.options.state)
			},
		},

		surface_select: {
			name: 'Surfaces: select',
			description: 'Selects the surface in MadMapper (for example before assigning a media)',
			options: [o.surface],
			callback: (action) => {
				const name = cleanName(action.options.surface)
				if (name) self.sendTrigger(`${surfacePath(name)}/select`)
			},
		},

		// -------------------------------------------------------------------------
		// Fixtures (DMX)

		fixture_luminosity: {
			name: 'Fixtures: luminosity',
			description: 'Luminosity of a DMX fixture or of a whole group',
			options: [o.fixture, o.mode, o.percent],
			callback: (action) => {
				const fixture = cleanName(action.options.fixture)
				if (!fixture) return
				const path = `${fixturePath(fixture)}/luminosity`
				const next = computeValue(self, path, action.options.mode, toFloat(action.options.value) / 100, 1)
				self.sendFloat(path, clampTo(self, path, next, [0, 1]))
			},
		},

		fixture_visible: {
			name: 'Fixtures: on / off (visible)',
			options: [o.fixture, o.state],
			callback: (action) => {
				const fixture = cleanName(action.options.fixture)
				if (fixture) self.sendSwitch(`${fixturePath(fixture)}/visible`, action.options.state)
			},
		},

		fixture_color: {
			name: 'Fixtures: colour',
			options: [o.fixture, o.color],
			callback: (action) => {
				const fixture = cleanName(action.options.fixture)
				if (fixture) sendColor(self, `${fixturePath(fixture)}/color`, action.options.color)
			},
		},

		fixture_select: {
			name: 'Fixtures: select',
			options: [o.fixture],
			callback: (action) => {
				const fixture = cleanName(action.options.fixture)
				if (fixture) self.sendTrigger(`${fixturePath(fixture)}/select`)
			},
		},

		// -------------------------------------------------------------------------
		// Outputs

		output_video: {
			name: 'Outputs: video output settings',
			options: [
				{
					id: 'index',
					type: 'number',
					label: 'Video output',
					default: 1,
					min: 1,
					max: 64,
					asInteger: true,
				},
				{
					id: 'prop',
					type: 'dropdown',
					label: 'Parameter',
					default: 'enabled',
					choices: choices(VIDEO_OUTPUT_PROPS),
				},
				o.state,
			],
			callback: (action) => {
				const prop = toText(action.options.prop) || 'enabled'
				self.sendSwitch(`${outputPath('Video-Output', action.options.index)}/${prop}`, action.options.state)
			},
		},

		output_snapshot: {
			name: DIALECT.snapshotKinds.length > 1 ? 'Outputs: save snapshot / ILDA frame' : 'Outputs: save snapshot',
			options: [
				{
					id: 'kind',
					type: 'dropdown',
					label: 'Output',
					default: 'Video-Output',
					choices: choices(DIALECT.snapshotKinds),
				},
				{
					id: 'index',
					type: 'number',
					label: 'Number',
					default: 1,
					min: 1,
					max: 64,
					asInteger: true,
				},
			],
			callback: (action) => {
				const kind = DIALECT.snapshotKinds.some((k) => k.id === action.options.kind)
					? toText(action.options.kind)
					: 'Video-Output'
				const command = kind.startsWith('Laser') ? 'Save_ILDA_Frame' : 'Save_Video_Snapshot'
				self.sendTrigger(`${outputPath(kind, action.options.index)}/${command}`)
			},
		},

		// -------------------------------------------------------------------------
		// Cues

		bank_select: {
			name: 'Cues: select bank',
			options: [o.bank],
			callback: (action) => {
				const bank = toInt(action.options.bank, 1, 1)
				self.sendTrigger(`${DIALECT.bankPath(bank)}/select`)
				self.setLocal(DIALECT.activeBankPath, `Bank-${bank}`)
			},
		},

		cue_play: {
			name: 'Cues: play a cue',
			description: 'By position in the grid (or in the current column), or by name',
			options: [o.bank, ...o.cue],
			callback: (action) => {
				const target = cueTarget(action.options, false)
				if (target.method === 'name' && !target.name) return
				self.sendTrigger(DIALECT.cuePath(target))
				self.noteCueStarted(target)
			},
		},

		scene_play: {
			name: 'Cues: play a scene',
			description: 'The scene of a column, or a scene by name',
			options: [o.bank, ...o.scene],
			callback: (action) => {
				const target = cueTarget(action.options, true)
				if (target.method === 'name' && !target.name) return
				self.sendTrigger(DIALECT.cuePath(target))
				self.noteCueStarted(target)
			},
		},

		column_start: {
			name: 'Cues: start a column',
			description: 'Starts every cue of a column',
			options: [
				o.bank,
				{
					id: 'method',
					type: 'dropdown',
					label: 'Column',
					default: 'number',
					choices: [
						{ id: 'number', label: 'By number' },
						{ id: 'next', label: 'Next column' },
						{ id: 'previous', label: 'Previous column' },
					],
				},
				{
					id: 'column',
					type: 'number',
					label: 'Column number',
					default: 1,
					min: 1,
					max: 256,
					asInteger: true,
					isVisibleExpression: `$(options:method) == 'number'`,
				},
			],
			callback: (action) => {
				const bank = toInt(action.options.bank, 1, 1)
				const base = `${DIALECT.bankPath(bank)}/columns`
				switch (action.options.method) {
					case 'next':
						self.sendTrigger(`${base}/start_next`)
						break
					case 'previous':
						self.sendTrigger(`${base}/start_previous`)
						break
					default: {
						const path = `${base}/start_by_number`
						const column = Math.round(clampTo(self, path, toInt(action.options.column, 1, 1), [1, 256]))
						self.sendInt(path, column)
						self.noteCueStarted({ bank, column })
					}
				}
			},
		},

		cue_navigate: {
			name: 'Cues: navigate',
			options: [
				o.bank,
				{
					id: 'command',
					type: 'dropdown',
					label: 'Command',
					default: DIALECT.navigation[0]?.id ?? '',
					choices: choices(DIALECT.navigation),
				},
			],
			callback: (action) => {
				const command = DIALECT.navigation.some((c) => c.id === action.options.command)
					? toText(action.options.command)
					: (DIALECT.navigation[0]?.id ?? '')
				if (command) self.sendTrigger(DIALECT.navigationPath(action.options.bank, command))
			},
		},

		// -------------------------------------------------------------------------
		// Application

		app_fullscreen: {
			name: 'Application: fullscreen',
			options: [o.state],
			callback: (action) => {
				self.sendSwitch('/application/view/fullscreen', action.options.state)
			},
		},

		preview_text: {
			name: 'Application: preview text',
			description: 'Additional text displayed in the preview',
			options: [
				{
					id: 'text',
					type: 'textinput',
					label: 'Text',
					default: '',
					useVariables: true,
				},
			],
			callback: (action) => {
				self.sendString('/application/preview/additional_text', toText(action.options.text))
			},
		},

		light_recorder: {
			name: 'Application: MadLight recorder',
			options: [
				{
					id: 'command',
					type: 'dropdown',
					label: 'Command',
					default: 'start_recording',
					choices: [
						{ id: 'start_recording', label: 'Start recording' },
						{ id: 'stop_recording', label: 'Stop recording' },
					],
				},
			],
			callback: (action) => {
				const command = action.options.command === 'stop_recording' ? 'stop_recording' : 'start_recording'
				self.sendTrigger(`/application/mad_light_recorder/${command}`)
			},
		},

		// -------------------------------------------------------------------------
		// Generic

		set_parameter: {
			name: 'Any parameter: set / toggle / trigger',
			description: 'Last resort: every writable parameter of the project, encoded according to its type',
			options: [
				o.param,
				{
					id: 'mode',
					type: 'dropdown',
					label: 'Mode',
					default: 'set',
					choices: choices(PARAM_MODES),
				},
				{
					id: 'value',
					type: 'textinput',
					label: 'Value',
					default: '1',
					useVariables: true,
					isVisibleExpression: `$(options:mode) == 'set' || $(options:mode) == 'inc' || $(options:mode) == 'dec'`,
				},
			],
			callback: (action) => {
				const path = cleanPath(action.options.path)
				if (path) sendParam(self, path, action.options.mode, action.options.value)
			},
		},

		custom_osc: {
			name: 'Custom OSC message',
			description:
				'Any address (right-click a parameter in MadMapper > Copy OSC address). Arguments: f:0.5 i:3 s:text "text with spaces" true/false',
			options: [
				{
					id: 'path',
					type: 'textinput',
					label: 'OSC address',
					default: '/master/master_level',
					useVariables: true,
				},
				{
					id: 'args',
					type: 'textinput',
					label: 'Arguments (optional)',
					default: 'f:1',
					useVariables: true,
				},
			],
			callback: (action) => {
				const path = cleanPath(action.options.path)
				if (!path) return
				const args = parseArgString(toText(action.options.args), self.config.boolType)
				self.sendOsc(path, args)
				if (args.length === 1 && args[0].type !== 'b') self.setLocal(path, args[0].value)
			},
		},

		refresh_state: {
			name: 'Refresh project from MadMapper',
			description: 'Re-reads media, surfaces, fixtures, cues and parameters right away',
			options: [],
			callback: async () => {
				await self.refreshFromOscQuery()
			},
		},
	}
}
