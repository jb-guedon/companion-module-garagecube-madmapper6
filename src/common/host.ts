import type { JsonValue, OSCMetaArgument } from '@companion-module/base'
import type { ModuleConfig } from './config.js'
import type { CommonStructure, ParamInfo } from './oscquery.js'
import type { CueTarget } from './util.js'

/** What the shared actions, feedbacks, variables and presets need from the module instance */
export interface MadMapperHost {
	readonly label: string
	config: ModuleConfig
	structure: CommonStructure
	oscQueryConnected: boolean
	lastSent: string

	log(level: 'info' | 'warn' | 'error' | 'debug', message: string): void

	getValue(path: string): JsonValue | undefined
	getBool(path: string): boolean
	getNumber(path: string): number | undefined
	rangeOf(path: string, fallback: [number, number]): [number, number]
	getParam(path: string): ParamInfo | undefined
	setLocal(path: string, value: JsonValue): void

	sendOsc(path: string, args?: OSCMetaArgument[]): void
	sendTrigger(path: string): void
	sendBool(path: string, value: boolean): void
	sendFloat(path: string, value: number): void
	sendInt(path: string, value: number): void
	sendString(path: string, value: string): void
	sendSwitch(path: string, mode: unknown): void

	refreshFromOscQuery(): Promise<void>

	/** A cue or scene was started from Companion */
	noteCueStarted(target: CueTarget | { bank: string; column: number }): void
	/** Is this cue / scene playing (6), or the last one started from Companion (5)? */
	cueIsPlaying(target: CueTarget): boolean
	columnIsPlaying(bank: string, column: number): boolean
	/** Name (or position) of the last cue started in a bank */
	lastCueOf(bank: string): string
}
