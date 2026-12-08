import type ModuleInstance from './main.js'
import { filterPresets } from './common/edition.js'
import { LIGHT } from './light.js'
import { AMBER, BLACK, BLUE, GREEN, GREY, WHITE, commonPresets, style, type Presets } from './common/presets.js'
import { bankKey } from './common/variables.js'

export function UpdatePresets(self: ModuleInstance): void {
	const v = (name: string): string => `$(${self.label}:${name})`
	const presets: Presets = {}
	const sections = commonPresets(self, presets)

	// ---------------------------------------------------------------------------
	// Conductor, one group per bank (MadMapper 6 only), right after Master

	const conductorGroups = self.structure.conductorBanks.map((bank) => {
		const key = bankKey(bank)
		const short = /^\d+$/.test(key) ? `B${key}` : bank
		const ids: string[] = []
		const add = (preset: string, text: string, command: string, bg = GREY, state?: 'playing' | 'paused') => {
			const id = `conductor_${key}_${preset}`
			ids.push(id)
			presets[id] = {
				type: 'simple',
				name: `${bank}: ${text.split('\\n').slice(1).join(' ')}`,
				style: style(text, bg),
				steps: [{ down: [{ actionId: 'conductor_transport', options: { bank, command } }], up: [] }],
				feedbacks: state
					? [
							{
								feedbackId: 'conductor_playing',
								options: { bank, state },
								style: { bgcolor: state === 'paused' ? AMBER : GREEN, color: WHITE },
							},
						]
					: [],
			}
		}
		add('toggle', `${short}\\nPLAY/PAUSE`, 'toggle', GREY, 'playing')
		add('play', `${short}\\nPLAY`, 'play', GREY, 'playing')
		add('pause', `${short}\\nPAUSE`, 'pause', GREY, 'paused')
		add('stop', `${short}\\nSTOP`, 'stop', GREY)
		add('restart', `${short}\\nFROM START`, 'play_from_beginning', GREY)
		add('prev_marker', `${short}\\n◀ MARKER`, 'go_to_previous_marker', BLUE)
		add('next_marker', `${short}\\nMARKER ▶`, 'go_to_next_marker', BLUE)

		const posId = `conductor_${key}_position`
		ids.push(posId)
		presets[posId] = {
			type: 'simple',
			name: `${bank}: state & position`,
			style: style(`${short}\\n${v(`bank_${key}_state`)}\\n${v(`bank_${key}_position`)}`, BLACK, '14'),
			steps: [],
			feedbacks: [
				{
					feedbackId: 'conductor_playing',
					options: { bank, state: 'playing' },
					style: { bgcolor: GREEN, color: WHITE },
				},
			],
		}

		return { id: `conductor_bank_${key}`, type: 'simple' as const, name: bank, presets: ids }
	})
	sections.splice(1, 0, { id: 'conductor', name: 'Conductor', definitions: conductorGroups })

	const kept = filterPresets(sections, presets, self.config.edition, LIGHT)
	self.setPresetDefinitions(kept.sections, kept.presets)
}
