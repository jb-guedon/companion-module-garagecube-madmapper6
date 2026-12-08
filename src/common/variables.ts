import type { CompanionVariableDefinitions, CompanionVariableValue } from '@companion-module/base'
import { DIALECT } from '../dialect.js'
import type { MadMapperHost } from './host.js'
import { MAX_MOVIES, clockTexts, movieTime } from './movies.js'
import { fixturePath, masterPath, modulePath, surfacePath } from './util.js'

/** Surface, fixture, module and bank variables depend on the project, so the schema is open */
export type VariablesSchema = Record<string, CompanionVariableValue>

const LEVELS: [string, string][] = [
	['master_level', 'Master level (%)'],
	['master_video_level', 'Video level (%)'],
	['master_audio_level', 'Audio level (%)'],
	['master_dmx_level', 'DMX level (%)'],
	['master_laser_level', 'Laser level (%)'],
	['audio_input_level', 'Audio input gain (%)'],
]

const SWITCHES: [string, string][] = [
	['freeze_engine', 'Engine frozen'],
	['freeze_video_output', 'Video output frozen'],
	['freeze_dmx_output', 'DMX output frozen'],
	['freeze_laser_output', 'Laser output frozen'],
	['test_pattern', 'Test pattern on'],
]

const MAX_PER_KIND = 64

/** Variable ids may only contain letters, digits and underscores */
export function variableId(name: string): string {
	return name
		.normalize('NFD')
		.replace(/[̀-ͯ]/g, '')
		.replace(/[^A-Za-z0-9]+/g, '_')
		.replace(/^_+|_+$/g, '')
		.toLowerCase()
}

/** A bank in variable and preset ids: "Bank-3" keeps the id "3" it had when banks were numbers */
export function bankKey(bank: string): string {
	const numbered = /^Bank-(\d+)$/.exec(bank)
	return numbered ? numbered[1] : variableId(bank) || 'unnamed'
}

/** Unique variable ids for a list of names */
function ids(prefix: string, names: string[]): [string, string][] {
	const used = new Set<string>()
	return names.slice(0, MAX_PER_KIND).map((name) => {
		const base = `${prefix}_${variableId(name) || 'unnamed'}`
		let id = base
		for (let i = 2; used.has(id); i++) id = `${base}_${i}`
		used.add(id)
		return [id, name]
	})
}

const round = (value: number | undefined, digits: number): number | undefined =>
	value === undefined ? undefined : Math.round(value * 10 ** digits) / 10 ** digits

const pct = (value: number | undefined): number | undefined =>
	value === undefined ? undefined : Math.round(value * 100)

export { round }

export function commonVariableDefinitions(self: MadMapperHost): CompanionVariableDefinitions<VariablesSchema> {
	const s = self.structure
	const defs: CompanionVariableDefinitions<VariablesSchema> = {}
	for (const [id, name] of LEVELS) defs[id] = { name }
	defs.engine_speed = { name: 'Engine speed' }
	defs.bpm = { name: 'BPM' }
	defs.ableton_link = { name: 'Ableton Link enabled' }
	for (const [id, name] of SWITCHES) defs[id] = { name }
	defs.selected_media = { name: 'Selected media' }
	defs.media_count = { name: 'Number of media in the project' }
	defs.active_bank = { name: 'Active bank' }
	for (const bank of s.banks) {
		defs[`bank_${bankKey(bank)}_last_cue`] = {
			name: DIALECT.reportsCueState ? `${bank}: last cue started` : `${bank}: last cue started from Companion`,
		}
	}
	for (const [id, name] of ids('module', s.modules)) defs[`${id}_active`] = { name: `Module ${name}: active` }
	for (const [id, name] of ids('surface', s.surfaces)) {
		defs[`${id}_visible`] = { name: `Surface ${name}: visible` }
		defs[`${id}_opacity`] = { name: `Surface ${name}: opacity (%)` }
	}
	const labels = new Map(s.fixtures.map((f) => [f.path, f.label]))
	for (const [id, path] of ids(
		'fixture',
		s.fixtures.map((f) => f.path),
	)) {
		defs[`${id}_luminosity`] = {
			name: `Fixture ${labels.get(path) ?? path}: luminosity (%)`,
		}
		defs[`${id}_on`] = { name: `Fixture ${labels.get(path) ?? path}: on` }
	}
	for (const [id, name] of ids('movie', s.movies.slice(0, MAX_MOVIES))) {
		const label = s.mediaLabels[name] ?? name
		defs[`${id}_total`] = { name: `Movie ${label}: total time (mm:ss)` }
		defs[`${id}_elapsed`] = { name: `Movie ${label}: time played (mm:ss)` }
		defs[`${id}_remaining`] = { name: `Movie ${label}: time left (mm:ss)` }
	}
	defs.osc_query_connected = { name: 'MadMapper reachable through OSC Query' }
	defs.last_sent = { name: 'Last OSC address sent' }
	return defs
}

export function commonVariableValues(self: MadMapperHost): VariablesSchema {
	const s = self.structure
	const values: VariablesSchema = {}
	for (const [id] of LEVELS) values[id] = pct(self.getNumber(masterPath(id)))
	values.engine_speed = round(self.getNumber(masterPath('engine_speed')), 2)
	values.bpm = round(self.getNumber(masterPath('Global_BPM/BPM')), 1)
	values.ableton_link = self.getBool(masterPath('Global_BPM/Ableton_Link'))
	for (const [id] of SWITCHES) values[id] = self.getBool(masterPath(id))

	const selected = self.getValue(`${DIALECT.mediaRoot}/select_by_name`)
	values.selected_media = typeof selected === 'string' ? (s.mediaLabels[selected] ?? selected) : ''
	values.media_count = s.media.length
	const activeBank = self.getValue(DIALECT.activeBankPath)
	values.active_bank = typeof activeBank === 'string' ? activeBank : ''
	for (const bank of s.banks) values[`bank_${bankKey(bank)}_last_cue`] = self.lastCueOf(bank)

	for (const [id, name] of ids('module', s.modules)) values[`${id}_active`] = self.getBool(`${modulePath(name)}/active`)
	for (const [id, name] of ids('surface', s.surfaces)) {
		values[`${id}_visible`] = self.getBool(`${surfacePath(name)}/visible`)
		values[`${id}_opacity`] = pct(self.getNumber(`${surfacePath(name)}/opacity`))
	}
	for (const [id, path] of ids(
		'fixture',
		s.fixtures.map((f) => f.path),
	)) {
		values[`${id}_luminosity`] = pct(self.getNumber(`${fixturePath(path)}/luminosity`))
		values[`${id}_on`] = self.getBool(`${fixturePath(path)}/visible`)
	}

	for (const [id, name] of ids('movie', s.movies.slice(0, MAX_MOVIES))) {
		const clock = clockTexts(movieTime(self, name))
		values[`${id}_total`] = clock.total
		values[`${id}_elapsed`] = clock.elapsed
		values[`${id}_remaining`] = clock.remaining
	}
	values.osc_query_connected = self.oscQueryConnected
	values.last_sent = self.lastSent
	return values
}
