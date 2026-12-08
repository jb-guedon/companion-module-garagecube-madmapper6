import type { CompanionActionDefinitions } from '@companion-module/base'
import type ModuleInstance from './main.js'
import { filterDefinitions } from './common/edition.js'
import { LIGHT } from './light.js'
import {
	choices,
	commonActions,
	commonOptions,
	computeValue,
	nameChoices,
	type CommonActionsSchema,
} from './common/actions.js'
import {
	COLUMN_CHOICES,
	CURRENT_COLUMN,
	LASER_OUTPUT_PROPS,
	ON_OFF_TOGGLE,
	SET_INC_DEC,
	bankName,
	cleanName,
	oscKey,
	outputPath,
	toFloat,
	toText,
} from './common/util.js'
import {
	CELL_PARAMS,
	CONDUCTOR_COMMANDS,
	CONDUCTOR_PARAMS,
	EDITOR_COMMANDS,
	cellPath,
	conductorPath,
	editorPath,
} from './dialect.js'

type OnOffToggle = 'on' | 'off' | 'toggle'
type SetIncDec = 'set' | 'inc' | 'dec'

/** Actions only MadMapper 6 has (laser outputs, buffers, timelines) */
type MadMapper6ActionsSchema = {
	output_laser: { options: { index: number; prop: string; state: OnOffToggle } }
	output_buffer_enable: {
		options: { kind: 'Video-Buffer' | 'Laser-Buffer' | 'DMX-Output'; index: number; state: OnOffToggle }
	}
	conductor_transport: { options: { bank: string; command: string } }
	conductor_loop: { options: { bank: string; state: OnOffToggle } }
	conductor_set: { options: { bank: string; param: string; mode: SetIncDec; value: number } }
	conductor_marker: { options: { bank: string; method: 'go_to_marker_by_name' | 'go' | 'go_and_play'; marker: string } }
	cell_set: {
		options: { bank: string; column: string; kind: 'cue' | 'scene'; row: number; param: string; value: number }
	}
	editor_transport: { options: { command: string } }
}

export type ActionsSchema = CommonActionsSchema & MadMapper6ActionsSchema

/** The bank option of the conductor actions and feedbacks: the banks that have a conductor */
// eslint-disable-next-line @typescript-eslint/explicit-module-boundary-types -- the literal option type is what the schemas check
export function conductorBankOption(self: ModuleInstance) {
	const banks = self.structure.conductorBanks
	return {
		id: 'bank',
		type: 'dropdown',
		label: 'Conductor bank',
		default: banks[0] ?? 'Bank-1',
		choices: nameChoices(banks),
		allowCustom: true,
	} as const
}

export function UpdateActions(self: ModuleInstance): void {
	const o = { ...commonOptions(self), conductorBank: conductorBankOption(self) }
	const { markers } = self.structure
	const state = {
		id: 'state',
		type: 'dropdown',
		label: 'State',
		default: 'toggle',
		choices: choices(ON_OFF_TOGGLE),
	} as const

	const specific: CompanionActionDefinitions<MadMapper6ActionsSchema> = {
		// -------------------------------------------------------------------------
		// Outputs

		output_laser: {
			name: 'Outputs: laser output settings',
			options: [
				{ id: 'index', type: 'number', label: 'Laser output', default: 1, min: 1, max: 64, asInteger: true },
				{ id: 'prop', type: 'dropdown', label: 'Parameter', default: 'enabled', choices: choices(LASER_OUTPUT_PROPS) },
				state,
			],
			callback: (action) => {
				const prop = toText(action.options.prop) || 'enabled'
				self.sendSwitch(`${outputPath('Laser-Output', action.options.index)}/${prop}`, action.options.state)
			},
		},

		output_buffer_enable: {
			name: 'Outputs: enable buffer / DMX output',
			options: [
				{
					id: 'kind',
					type: 'dropdown',
					label: 'Type',
					default: 'DMX-Output',
					choices: [
						{ id: 'DMX-Output', label: 'DMX output' },
						{ id: 'Video-Buffer', label: 'Video buffer' },
						{ id: 'Laser-Buffer', label: 'Laser buffer' },
					],
				},
				{ id: 'index', type: 'number', label: 'Number', default: 1, min: 1, max: 64, asInteger: true },
				state,
			],
			callback: (action) => {
				self.sendSwitch(`${outputPath(action.options.kind, action.options.index)}/enabled`, action.options.state)
			},
		},

		// -------------------------------------------------------------------------
		// Conductor & timeline editor

		conductor_transport: {
			name: 'Conductor: transport',
			options: [
				o.conductorBank,
				{ id: 'command', type: 'dropdown', label: 'Command', default: 'toggle', choices: choices(CONDUCTOR_COMMANDS) },
			],
			callback: (action) => {
				transport(self, conductorPath(bankName(action.options.bank)), toText(action.options.command) || 'toggle')
			},
		},

		conductor_loop: {
			name: 'Conductor: loop',
			options: [o.conductorBank, state],
			callback: (action) => {
				self.sendSwitch(`${conductorPath(bankName(action.options.bank))}/loop_enabled`, action.options.state)
			},
		},

		conductor_set: {
			name: 'Conductor: position / speed / loop points',
			options: [
				o.conductorBank,
				{ id: 'param', type: 'dropdown', label: 'Parameter', default: 'position', choices: choices(CONDUCTOR_PARAMS) },
				{ id: 'mode', type: 'dropdown', label: 'Mode', default: 'set', choices: choices(SET_INC_DEC) },
				{ id: 'value', type: 'number', label: 'Value', default: 0, min: -100000, max: 100000, step: 0.01 },
			],
			callback: (action) => {
				const path = `${conductorPath(bankName(action.options.bank))}/${toText(action.options.param) || 'position'}`
				const fallback = action.options.param === 'speed' ? 1 : 0
				self.sendFloat(path, computeValue(self, path, action.options.mode, toFloat(action.options.value), fallback))
			},
		},

		conductor_marker: {
			name: 'Conductor: go to marker',
			options: [
				o.conductorBank,
				{
					id: 'method',
					type: 'dropdown',
					label: 'Action',
					default: 'go_to_marker_by_name',
					choices: [
						{ id: 'go_to_marker_by_name', label: 'Go to marker (by name)' },
						{ id: 'go', label: 'Marker: go' },
						{ id: 'go_and_play', label: 'Marker: go and play' },
					],
				},
				{
					id: 'marker',
					type: 'dropdown',
					label: 'Marker',
					default: markers[0] ?? '',
					choices: nameChoices(markers),
					allowCustom: true,
				},
			],
			callback: (action) => {
				const marker = cleanName(action.options.marker)
				if (!marker) return
				const base = `${conductorPath(bankName(action.options.bank))}/markers`
				if (action.options.method === 'go' || action.options.method === 'go_and_play') {
					self.sendTrigger(`${base}/${oscKey(marker)}/${action.options.method}`)
				} else {
					self.sendOsc(`${base}/go_to_marker_by_name`, [{ type: 's', value: marker }])
				}
			},
		},

		cell_set: {
			name: 'Cues: fade time / position / loop points',
			options: [
				o.bank,
				{
					id: 'column',
					type: 'dropdown',
					label: 'Column',
					default: 'current',
					choices: choices([CURRENT_COLUMN, ...COLUMN_CHOICES]),
					allowCustom: true,
				},
				{
					id: 'kind',
					type: 'dropdown',
					label: 'Cell',
					default: 'cue',
					choices: [
						{ id: 'cue', label: 'Cue (row 1 – 32)' },
						{ id: 'scene', label: 'Scene' },
					],
				},
				{
					id: 'row',
					type: 'number',
					label: 'Row',
					default: 1,
					min: 1,
					max: 32,
					asInteger: true,
					isVisibleExpression: `$(options:kind) == 'cue'`,
				},
				{ id: 'param', type: 'dropdown', label: 'Parameter', default: 'fade_time', choices: choices(CELL_PARAMS) },
				{ id: 'value', type: 'number', label: 'Value', default: 0, min: -100000, max: 100000, step: 0.01 },
			],
			callback: (action) => {
				const o2 = action.options
				const base = cellPath(bankName(o2.bank), o2.column, o2.kind === 'scene', o2.row)
				self.sendFloat(`${base}/${toText(o2.param) || 'fade_time'}`, toFloat(o2.value))
			},
		},

		editor_transport: {
			name: 'Timeline editor: transport',
			options: [
				{ id: 'command', type: 'dropdown', label: 'Command', default: 'play', choices: choices(EDITOR_COMMANDS) },
			],
			callback: (action) => {
				const base = editorPath()
				const command = toText(action.options.command) || 'play'
				switch (command) {
					case 'play':
						self.sendTrigger(`${base}/play`)
						self.setLocal(`${base}/play`, true)
						self.setLocal(`${base}/pause`, false)
						break
					case 'pause':
						self.sendTrigger(`${base}/pause`)
						self.setLocal(`${base}/pause`, true)
						self.setLocal(`${base}/play`, false)
						break
					case 'stop':
						self.sendTrigger(`${base}/stop`)
						self.setLocal(`${base}/play`, false)
						break
					case 'record_on':
					case 'record_off':
						self.sendBool(`${base}/record`, command === 'record_on')
						break
					case 'loop_on':
					case 'loop_off':
						self.sendBool(`${base}/loop`, command === 'loop_on')
						break
					default:
						self.sendTrigger(`${base}/${command}`)
				}
			},
		},
	}

	self.setActionDefinitions(
		filterDefinitions({ ...commonActions(self), ...specific }, self.config.edition, LIGHT.actions),
	)
}

/** Play / pause / stop of a conductor */
function transport(self: ModuleInstance, base: string, command: string): void {
	const playPath = `${base}/play`
	const pausePath = `${base}/pause`
	const isPlaying = self.getBool(playPath) && !self.getBool(pausePath)
	// play / pause are trigger addresses: MadMapper does not report them, so the state is the last command sent
	const play = (): void => {
		self.sendTrigger(playPath)
		self.setLocal(playPath, true)
		self.setLocal(pausePath, false)
	}
	const pause = (): void => {
		self.sendTrigger(pausePath)
		self.setLocal(pausePath, true)
		self.setLocal(playPath, false)
	}
	switch (command) {
		case 'play':
			play()
			break
		case 'pause':
			pause()
			break
		case 'toggle':
			if (isPlaying) pause()
			else play()
			break
		case 'stop':
			self.sendTrigger(`${base}/stop`)
			self.setLocal(playPath, false)
			self.setLocal(pausePath, false)
			break
		case 'play_from_beginning':
			self.sendTrigger(`${base}/play_from_beginning`)
			self.setLocal(playPath, true)
			self.setLocal(pausePath, false)
			break
		default:
			self.sendTrigger(`${base}/${command}`)
	}
}
