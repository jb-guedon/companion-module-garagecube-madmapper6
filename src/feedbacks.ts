import type { CompanionFeedbackDefinitions } from '@companion-module/base'
import type ModuleInstance from './main.js'
import { conductorBankOption } from './actions.js'
import { ACTIVE_STYLE, commonFeedbacks, type CommonFeedbacksSchema } from './common/feedbacks.js'
import { filterDefinitions } from './common/edition.js'
import { bankName } from './common/util.js'
import { conductorPath } from './dialect.js'
import { LIGHT } from './light.js'

type MadMapper6FeedbacksSchema = {
	conductor_playing: { type: 'boolean'; options: { bank: string; state: 'playing' | 'paused' | 'stopped' } }
}

export type FeedbacksSchema = CommonFeedbacksSchema & MadMapper6FeedbacksSchema

export function UpdateFeedbacks(self: ModuleInstance): void {
	const specific: CompanionFeedbackDefinitions<MadMapper6FeedbacksSchema> = {
		conductor_playing: {
			type: 'boolean',
			name: 'Conductor: transport state',
			defaultStyle: ACTIVE_STYLE,
			options: [
				conductorBankOption(self),
				{
					id: 'state',
					type: 'dropdown',
					label: 'State',
					default: 'playing',
					choices: [
						{ id: 'playing', label: 'Playing' },
						{ id: 'paused', label: 'Paused' },
						{ id: 'stopped', label: 'Stopped' },
					],
				},
			],
			callback: (feedback) => {
				const base = conductorPath(bankName(feedback.options.bank))
				const playing = self.getBool(`${base}/play`)
				const paused = self.getBool(`${base}/pause`)
				switch (feedback.options.state) {
					case 'paused':
						return paused
					case 'stopped':
						return !playing && !paused
					default:
						return playing && !paused
				}
			},
		},
	}
	self.setFeedbackDefinitions(
		filterDefinitions({ ...commonFeedbacks(self), ...specific }, self.config.edition, LIGHT.feedbacks),
	)
}
