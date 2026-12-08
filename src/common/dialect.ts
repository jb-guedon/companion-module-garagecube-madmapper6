import type { Choice, CueTarget } from './util.js'

/**
 * What differs between MadMapper 5 and MadMapper 6 for the features both have.
 * Each module describes its version in src/dialect.ts; everything in src/common uses only this.
 */
export interface Dialect {
	/** "MadMapper 5" / "MadMapper 6" */
	product: string
	/** Text of the connection status preset */
	statusText: string
	/** "/medias" (5) or "/media" (6) */
	mediaRoot: string
	/** "/application/medias" (5) or "/application/media" (6) */
	appMediaRoot: string
	/** Address holding the active bank name ("Bank-1"), with the bank list in its RANGE VALS */
	activeBankPath: string
	/** Root of a bank, by name: "/cues/Bank-1" (5), "/timelines/Bank-1" (6.1) or "/show/Bank-1" (6.2) */
	bankPath(bank: string): string
	/** Where a bank's start_next, start_previous and start_by_number live: "columns" (5, 6.1) or "tasks" (6.2) */
	columnsPath(bank: string): string
	mediaTypes: Choice[]
	/** Outputs that can save a snapshot / ILDA frame */
	snapshotKinds: Choice[]
	/** Outputs whose settings the "output setting is on" feedback can read */
	outputKinds: Choice[]
	/** Rows of a column in the cue grid */
	maxCueRow: number
	/** True when the scene of the current column can be played ("current" in the scene column list) */
	sceneInCurrentColumn: boolean
	/** Address that starts a cue or a scene (a trigger) */
	cuePath(t: CueTarget): string
	/** Cue grid navigation commands (next / previous cue, column…) */
	navigation: Choice[]
	navigationPath(bank: string, command: string): string
	/**
	 * True when MadMapper reports which cues are playing (6).
	 * MadMapper 5 does not: the "playing" feedbacks then follow the last cue started from Companion.
	 */
	reportsCueState: boolean
}
