import { combineRgb, type CompanionFeedbackDefinitions, type JsonValue } from '@companion-module/base'
import { DIALECT } from '../dialect.js'
import { choices, commonOptions } from './actions.js'
import type { MadMapperHost } from './host.js'
import { clockTexts, movieTime } from './movies.js'
import {
	LASER_OUTPUT_PROPS,
	MASTER_SWITCHES,
	VIDEO_OUTPUT_PROPS,
	bankName,
	cleanName,
	cleanPath,
	cueTarget,
	fixturePath,
	masterPath,
	modulePath,
	outputPath,
	surfacePath,
	toInt,
	toText,
} from './util.js'

export const ACTIVE_STYLE = {
	bgcolor: combineRgb(0, 160, 60),
	color: combineRgb(255, 255, 255),
}
export const WARNING_STYLE = {
	bgcolor: combineRgb(200, 30, 30),
	color: combineRgb(255, 255, 255),
}

type CueOptions = {
	bank: string
	method: 'cell' | 'name'
	column: string
	row: number
	name: string
}
type SceneOptions = {
	bank: string
	method: 'cell' | 'name'
	column: string
	name: string
}

/** Feedbacks that exist in both modules, with the same options and the same behaviour */
export type CommonFeedbacksSchema = {
	master_switch: { type: 'boolean'; options: { target: string } }
	ableton_link: { type: 'boolean'; options: Record<string, never> }
	media_selected: { type: 'boolean'; options: { name: string } }
	media_playback: { type: 'boolean'; options: { name: string; state: string } }
	media_time: {
		type: 'advanced'
		options: { name: string; show: string; warn: number }
	}
	module_active: { type: 'boolean'; options: { name: string } }
	surface_visible: { type: 'boolean'; options: { surface: string } }
	fixture_visible: { type: 'boolean'; options: { fixture: string } }
	output_state: {
		type: 'boolean'
		options: {
			kind: string
			index: number
			videoProp: string
			laserProp: string
		}
	}
	bank_selected: { type: 'boolean'; options: { bank: string } }
	cue_playing: { type: 'boolean'; options: CueOptions }
	scene_playing: { type: 'boolean'; options: SceneOptions }
	column_playing: {
		type: 'boolean'
		options: { bank: string; column: number }
	}
	param_compare: {
		type: 'boolean'
		options: { path: string; operator: string; value: string }
	}
	param_value: { type: 'value'; options: { path: string } }
	osc_query_connected: { type: 'boolean'; options: Record<string, never> }
}

const PLAYING_NOTE = DIALECT.reportsCueState
	? 'Read from MadMapper'
	: 'MadMapper 5 does not report which cue is playing: this follows the last cue started from Companion'

export function commonFeedbacks(self: MadMapperHost): CompanionFeedbackDefinitions<CommonFeedbacksSchema> {
	const s = self.structure
	const o = commonOptions(self)
	const hasLaser = DIALECT.outputKinds.some((k) => k.id === 'Laser-Output')

	return {
		master_switch: {
			type: 'boolean',
			name: 'Master: freeze / test pattern active',
			defaultStyle: WARNING_STYLE,
			options: [
				{
					id: 'target',
					type: 'dropdown',
					label: 'Parameter',
					default: 'freeze_engine',
					choices: choices(MASTER_SWITCHES),
				},
			],
			callback: (fb) => self.getBool(masterPath(toText(fb.options.target) || 'freeze_engine')),
		},

		ableton_link: {
			type: 'boolean',
			name: 'BPM: Ableton Link enabled',
			defaultStyle: ACTIVE_STYLE,
			options: [],
			callback: () => self.getBool(masterPath('Global_BPM/Ableton_Link')),
		},

		media_selected: {
			type: 'boolean',
			name: 'Media: is selected',
			defaultStyle: ACTIVE_STYLE,
			options: [o.media],
			callback: (fb) => {
				const name = cleanName(fb.options.name)
				const selected = self.getValue(`${DIALECT.mediaRoot}/select_by_name`)
				// MadMapper reports the selected media by its displayed name ("Solid Color" for Solid_Color)
				return !!name && (selected === (s.mediaLabels[name] ?? name) || selected === name)
			},
		},

		media_playback: {
			type: 'boolean',
			name: 'Media: movie is playing / paused',
			defaultStyle: ACTIVE_STYLE,
			options: [
				o.movie,
				{
					id: 'state',
					type: 'dropdown',
					label: 'State',
					default: 'Forward',
					choices: [
						{ id: 'Forward', label: 'Playing' },
						{ id: 'Backward', label: 'Playing backward' },
						{ id: 'Pause', label: 'Paused' },
					],
				},
			],
			callback: (fb) => {
				const name = cleanName(fb.options.name)
				return !!name && self.getValue(`${DIALECT.mediaRoot}/${name}/play_mode`) === toText(fb.options.state)
			},
		},

		media_time: {
			type: 'advanced',
			affectedProperties: ['text', 'bgcolor', 'color'],
			name: 'Media: movie time (total / played / left)',
			description:
				'Writes the time of a movie on the button as mm:ss. The button turns red when less than the chosen number of seconds is left',
			options: [
				o.movie,
				{
					id: 'show',
					type: 'dropdown',
					label: 'Show',
					default: 'remaining',
					choices: [
						{ id: 'remaining', label: 'Time left' },
						{ id: 'elapsed', label: 'Time played' },
						{ id: 'total', label: 'Total time' },
					],
				},
				{
					id: 'warn',
					type: 'number',
					label: 'Warn when less than (seconds, 0 = never)',
					default: 10,
					min: 0,
					max: 86400,
					asInteger: true,
				},
			],
			callback: (fb) => {
				const time = movieTime(self, cleanName(fb.options.name))
				const clock = clockTexts(time)
				const show = fb.options.show === 'elapsed' || fb.options.show === 'total' ? fb.options.show : 'remaining'
				const warn = toInt(fb.options.warn, 0, 0)
				if (time && warn > 0 && time.remaining < warn) {
					return {
						text: clock[show],
						bgcolor: WARNING_STYLE.bgcolor,
						color: WARNING_STYLE.color,
					}
				}
				return { text: clock[show] }
			},
		},

		module_active: {
			type: 'boolean',
			name: 'Modules: module is active',
			defaultStyle: ACTIVE_STYLE,
			options: [o.module],
			callback: (fb) => self.getBool(`${modulePath(fb.options.name)}/active`),
		},

		surface_visible: {
			type: 'boolean',
			name: 'Surfaces: surface is visible',
			defaultStyle: ACTIVE_STYLE,
			options: [o.surface],
			callback: (fb) => self.getBool(`${surfacePath(fb.options.surface)}/visible`),
		},

		fixture_visible: {
			type: 'boolean',
			name: 'Fixtures: fixture / group is on',
			description: 'Read from MadMapper every few seconds',
			defaultStyle: ACTIVE_STYLE,
			options: [o.fixture],
			callback: (fb) => self.getBool(`${fixturePath(fb.options.fixture)}/visible`),
		},

		output_state: {
			type: 'boolean',
			name: 'Outputs: output setting is on',
			defaultStyle: ACTIVE_STYLE,
			options: [
				{
					id: 'kind',
					type: 'dropdown',
					label: 'Output',
					default: 'Video-Output',
					choices: choices(DIALECT.outputKinds),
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
				{
					id: 'videoProp',
					type: 'dropdown',
					label: 'Parameter',
					default: 'enabled',
					choices: choices(VIDEO_OUTPUT_PROPS),
					isVisibleExpression: `$(options:kind) == 'Video-Output'`,
				},
				{
					id: 'laserProp',
					type: 'dropdown',
					label: 'Parameter',
					default: 'enabled',
					choices: choices(LASER_OUTPUT_PROPS),
					isVisibleExpression: hasLaser ? `$(options:kind) == 'Laser-Output'` : 'false',
				},
			],
			callback: (fb) => {
				const kind = DIALECT.outputKinds.some((k) => k.id === fb.options.kind)
					? toText(fb.options.kind)
					: 'Video-Output'
				const prop =
					kind === 'Video-Output' ? fb.options.videoProp : kind === 'Laser-Output' ? fb.options.laserProp : 'enabled'
				return self.getBool(`${outputPath(kind, fb.options.index)}/${toText(prop) || 'enabled'}`)
			},
		},

		bank_selected: {
			type: 'boolean',
			name: 'Cues: bank is active',
			defaultStyle: ACTIVE_STYLE,
			options: [o.bank],
			callback: (fb) => self.getValue(DIALECT.activeBankPath) === bankName(fb.options.bank),
		},

		cue_playing: {
			type: 'boolean',
			name: 'Cues: cue is playing',
			description: PLAYING_NOTE,
			defaultStyle: ACTIVE_STYLE,
			options: [o.bank, ...o.cue],
			callback: (fb) => self.cueIsPlaying(cueTarget(fb.options, false)),
		},

		scene_playing: {
			type: 'boolean',
			name: 'Cues: scene is playing',
			description: PLAYING_NOTE,
			defaultStyle: ACTIVE_STYLE,
			options: [o.bank, ...o.scene],
			callback: (fb) => self.cueIsPlaying(cueTarget(fb.options, true)),
		},

		column_playing: {
			type: 'boolean',
			name: 'Cues: a cue of the column is playing',
			description: PLAYING_NOTE,
			defaultStyle: ACTIVE_STYLE,
			options: [
				o.bank,
				{
					id: 'column',
					type: 'number',
					label: 'Column',
					default: 1,
					min: 1,
					max: 256,
					asInteger: true,
				},
			],
			callback: (fb) => self.columnIsPlaying(bankName(fb.options.bank), toInt(fb.options.column, 1, 1)),
		},

		param_compare: {
			type: 'boolean',
			name: 'Any parameter: compare value',
			defaultStyle: ACTIVE_STYLE,
			options: [
				o.param,
				{
					id: 'operator',
					type: 'dropdown',
					label: 'Condition',
					default: 'on',
					choices: [
						{ id: 'on', label: 'Is on / true' },
						{ id: 'eq', label: '=' },
						{ id: 'ne', label: '≠' },
						{ id: 'gt', label: '>' },
						{ id: 'gte', label: '≥' },
						{ id: 'lt', label: '<' },
						{ id: 'lte', label: '≤' },
					],
				},
				{
					id: 'value',
					type: 'textinput',
					label: 'Value',
					default: '0',
					useVariables: true,
					isVisibleExpression: `$(options:operator) != 'on'`,
				},
			],
			callback: (fb) => {
				const path = cleanPath(fb.options.path)
				if (fb.options.operator === 'on') return self.getBool(path)
				return compareValues(self.getValue(path), toText(fb.options.operator), toText(fb.options.value))
			},
		},

		param_value: {
			type: 'value',
			name: 'Any parameter: value',
			description: 'Returns the current value of a parameter, to store in a local variable',
			options: [o.param],
			callback: (fb) => self.getValue(cleanPath(fb.options.path)) ?? null,
		},

		osc_query_connected: {
			type: 'boolean',
			name: 'MadMapper reachable (OSC Query)',
			defaultStyle: ACTIVE_STYLE,
			options: [],
			callback: () => self.oscQueryConnected,
		},
	}
}

export function compareValues(actual: JsonValue | undefined, operator: string, expected: string): boolean {
	if (actual === undefined || actual === null) return false
	const raw = Array.isArray(actual) ? actual[0] : actual
	const a = typeof raw === 'boolean' ? (raw ? 1 : 0) : Number(raw)
	const b = Number(expected)
	const numeric = expected.trim() !== '' && Number.isFinite(a) && Number.isFinite(b)
	if (!numeric) {
		const s = toText(raw)
		if (operator === 'eq') return s === expected
		if (operator === 'ne') return s !== expected
		return false
	}
	switch (operator) {
		case 'eq':
			return Math.abs(a - b) < 1e-6
		case 'ne':
			return Math.abs(a - b) >= 1e-6
		case 'gt':
			return a > b
		case 'gte':
			return a >= b - 1e-6
		case 'lt':
			return a < b
		case 'lte':
			return a <= b + 1e-6
		default:
			return false
	}
}
