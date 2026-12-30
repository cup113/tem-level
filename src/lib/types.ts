import type { Level } from './levels.ts';

/** COCA rank and corpus occurrences for one exact spelling. */
export interface FrequencyFact {
	rank: number;
	total: number;
}

/** One lookup's answer for the web UI and the /api/lookup JSON endpoint. */
export interface LookupResult {
	/** The user's query, trimmed but otherwise as typed. */
	query: string;
	/** The headword as spelled by the owning list, or the trimmed query if unlisted. */
	word: string;
	inAnyList: boolean;
	/** Highest-priority membership; null when the word is in none of the four lists. */
	primaryLevel: Level | null;
	/** Every membership, in priority order. Empty when unlisted. */
	memberships: Level[];
	/** Chinese definition, or an empty string when unlisted. */
	definition: string;
	frequency: FrequencyFact | null;
}

/**
 * One MCP tool result. Membership-first: there is deliberately no derived
 * primary level, no query echo and no inAnyList flag.
 */
export interface McpLookupResult {
	word: string;
	memberships: Level[];
	definition: string;
	frequency: FrequencyFact | null;
}

/** One dataset entry. */
export interface LexiconWord {
	word: string;
	primaryLevel: Level;
	memberships: Level[];
	definition: string;
}

/** The generated data/lexicon.json shape. */
export interface LexiconData {
	schemaVersion: number;
	levels: readonly Level[];
	sources: {
		ecdict: {
			repository: string;
			commit: string;
			rawFile: string;
			rawUrl: string;
			rawSha256: string;
			subsetFile: string;
			subsetSha256: string;
			license: string;
			rows: number;
			cet4Rows: number;
			cet6Rows: number;
		};
		tem: { file: string; entries: number; license: string };
		coca: { file: string; entries: number; license: string };
	};
	stats: {
		totalWords: number;
		temEntries: number;
		tem4: number;
		tem8: number;
		ecdictRows: number;
		ecdictCet4: number;
		ecdictCet6: number;
		ecdictOnly: number;
		ecdictOnlyCet4: number;
		ecdictOnlyCet6: number;
		ecdictOnlyBoth: number;
		frequencyEntries: number;
	};
	words: LexiconWord[];
	/** [word, rank, total], the representative spelling for each COCA group. */
	freq: [string, number, number][];
}
