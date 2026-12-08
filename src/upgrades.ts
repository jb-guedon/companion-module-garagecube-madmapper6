import type {
	CompanionMigrationAction,
	CompanionMigrationFeedback,
	CompanionMigrationOptionValues,
	CompanionStaticUpgradeProps,
	CompanionStaticUpgradeResult,
	CompanionStaticUpgradeScript,
	CompanionUpgradeContext,
} from '@companion-module/base'
import type { ModuleConfig } from './common/config.js'
import { toText } from './common/util.js'

const plain = (v: unknown): unknown =>
	v && typeof v === 'object' && 'value' in (v as Record<string, unknown>) ? (v as { value: unknown }).value : v
const val = (value: unknown): { value: never; isExpression: false } => ({ value: value as never, isExpression: false })

/** "Bank-3" -> 3 */
function bankNumber(bank: unknown): number {
	const m = /(\d+)\s*$/.exec(toText(plain(bank)))
	return m ? parseInt(m[1], 10) : 1
}

/** Options of the 0.2.0 cue grid cell ({bank, column, kind, row}) as cue_play / scene_play options */
function cellToTarget(o: CompanionMigrationOptionValues): { scene: boolean; options: CompanionMigrationOptionValues } {
	const scene = plain(o.kind) === 'scene'
	const options: CompanionMigrationOptionValues = {
		bank: o.bank,
		method: val('cell'),
		column: val(toText(plain(o.column)) || 'current'),
		name: val(''),
	}
	if (!scene) options.row = o.row
	return { scene, options }
}

export const UpgradeScripts: CompanionStaticUpgradeScript<ModuleConfig>[] = [
	/*
	 * 0.2.0
	 * - MadMapper 6 serves OSC Query on the OSC input port + 1 (8011), not on 8010
	 * - "Outputs: video / laser output settings" is split into a video and a laser action
	 * - "Cue grid: cue / scene command" now only plays: its command option is dropped
	 */
	function (
		_context: CompanionUpgradeContext<ModuleConfig>,
		props: CompanionStaticUpgradeProps<ModuleConfig, undefined>,
	): CompanionStaticUpgradeResult<ModuleConfig, undefined> {
		let updatedConfig: ModuleConfig | null = null
		if (props.config) {
			const config = { ...props.config }
			if (config.oscQueryPort === undefined || config.oscQueryPort === config.port) {
				config.oscQueryPort = (Number(config.port) || 8010) + 1
				updatedConfig = config
			}
		}

		const updatedActions: CompanionMigrationAction[] = []
		for (const action of props.actions) {
			if (action.actionId === 'output_switch') {
				const laser = plain(action.options.kind) === 'Laser-Output'
				action.actionId = laser ? 'output_laser' : 'output_video'
				action.options = {
					index: action.options.index,
					prop: laser ? action.options.laserProp : action.options.videoProp,
					state: action.options.state,
				}
				updatedActions.push(action)
			} else if (action.actionId === 'cell_command' && 'command' in action.options) {
				delete action.options.command
				updatedActions.push(action)
			}
		}

		return { updatedConfig, updatedActions, updatedFeedbacks: [] }
	},

	/*
	 * 0.3.0 — same actions and feedbacks as the MadMapper 5 module for everything both versions have
	 * - "Cue grid: play cue / scene" and "play cue by name" become "Cues: play a cue" / "Cues: play a scene"
	 * - "Cue grid: navigate" becomes "Cues: navigate"
	 * - "Timelines: select bank" by name becomes a bank number
	 * - "cue / scene playing" feedbacks take the same options as the play actions
	 */
	function (
		_context: CompanionUpgradeContext<ModuleConfig>,
		props: CompanionStaticUpgradeProps<ModuleConfig, undefined>,
	): CompanionStaticUpgradeResult<ModuleConfig, undefined> {
		const updatedActions: CompanionMigrationAction[] = []
		for (const action of props.actions) {
			const o = action.options
			if (action.actionId === 'cell_command') {
				const { scene, options } = cellToTarget(o)
				action.actionId = scene ? 'scene_play' : 'cue_play'
				action.options = options
			} else if (action.actionId === 'cue_play_by_name') {
				action.actionId = 'cue_play'
				action.options = { bank: o.bank, method: val('name'), column: val('1'), row: val(1), name: o.name }
			} else if (action.actionId === 'cell_navigate') {
				action.actionId = 'cue_navigate'
				action.options = { bank: o.bank, command: o.direction }
			} else if (action.actionId === 'bank_select' && 'method' in o) {
				const bank = plain(o.method) === 'name' ? val(bankNumber(o.name)) : o.bank
				action.options = { bank }
			} else {
				continue
			}
			updatedActions.push(action)
		}

		const updatedFeedbacks: CompanionMigrationFeedback[] = []
		for (const feedback of props.feedbacks) {
			const o = feedback.options
			if (feedback.feedbackId === 'cell_playing') {
				const { scene, options } = cellToTarget(o)
				feedback.feedbackId = scene ? 'scene_playing' : 'cue_playing'
				feedback.options = options
			} else if (feedback.feedbackId === 'cue_playing' && !('method' in o)) {
				feedback.options = { bank: o.bank, method: val('name'), column: val('1'), row: val(1), name: o.name }
			} else {
				continue
			}
			updatedFeedbacks.push(feedback)
		}

		return { updatedConfig: null, updatedActions, updatedFeedbacks }
	},

	/*
	 * 1.1.0 — banks are named as in MadMapper ("Bank-3", "lines"…), since MadMapper 6.2 projects use other names
	 * - a bank stored as a number becomes "Bank-N"; expressions are left alone (a number they return still works)
	 */
	function (
		_context: CompanionUpgradeContext<ModuleConfig>,
		props: CompanionStaticUpgradeProps<ModuleConfig, undefined>,
	): CompanionStaticUpgradeResult<ModuleConfig, undefined> {
		const renamed = (options: CompanionMigrationOptionValues): boolean => {
			const bank = options.bank
			if (!bank || bank.isExpression) return false
			const name = toText(bank.value).trim()
			if (!/^\d+$/.test(name)) return false
			options.bank = val(`Bank-${parseInt(name, 10)}`)
			return true
		}
		return {
			updatedConfig: null,
			updatedActions: props.actions.filter((action) => renamed(action.options)),
			updatedFeedbacks: props.feedbacks.filter((feedback) => renamed(feedback.options)),
		}
	},
]
