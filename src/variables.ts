import type ModuleInstance from './main.js'
import {
	bankKey,
	commonVariableDefinitions,
	commonVariableValues,
	round,
	type VariablesSchema,
} from './common/variables.js'
import { conductorPath } from './dialect.js'

export type { VariablesSchema }

export function UpdateVariableDefinitions(self: ModuleInstance): void {
	const defs = commonVariableDefinitions(self)
	for (const bank of self.structure.conductorBanks) {
		const key = bankKey(bank)
		defs[`bank_${key}_state`] = { name: `${bank}: conductor state (playing / paused / stopped)` }
		defs[`bank_${key}_position`] = { name: `${bank}: conductor position` }
		defs[`bank_${key}_speed`] = { name: `${bank}: conductor speed` }
		defs[`bank_${key}_loop`] = { name: `${bank}: conductor loop enabled` }
	}
	for (const bank of self.structure.banks) {
		defs[`bank_${bankKey(bank)}_playing_cues`] = { name: `${bank}: cues playing (names)` }
	}
	self.setVariableDefinitions(defs)
	UpdateVariableValues(self)
}

export function UpdateVariableValues(self: ModuleInstance, lastSentOnly = false): void {
	if (lastSentOnly) {
		self.setVariableValues({ last_sent: self.lastSent })
		return
	}
	const values = commonVariableValues(self)
	for (const bank of self.structure.conductorBanks) {
		const key = bankKey(bank)
		const base = conductorPath(bank)
		const playing = self.getBool(`${base}/play`)
		const paused = self.getBool(`${base}/pause`)
		values[`bank_${key}_state`] = paused ? 'paused' : playing ? 'playing' : 'stopped'
		values[`bank_${key}_position`] = round(self.getNumber(`${base}/position`), 2)
		values[`bank_${key}_speed`] = round(self.getNumber(`${base}/speed`), 2)
		values[`bank_${key}_loop`] = self.getBool(`${base}/loop_enabled`)
	}
	for (const bank of self.structure.banks) {
		values[`bank_${bankKey(bank)}_playing_cues`] = self
			.cueStatesOf(bank)
			.filter((c) => c.isPlaying)
			.map((c) => c.name)
			.join(', ')
	}
	self.setVariableValues(values)
}
