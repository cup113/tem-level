// Privacy-safe Umami custom events. Only outcome/category values and the fixed
// example labels are sent; the searched word, query, definition and frequency
// never enter an event payload.
import { EXAMPLES, type ExampleWord } from './examples.ts';
import { LEVELS } from './levels.ts';

export type LookupInputSource = 'form' | 'example';
export type LookupFailureReason = 'validation' | 'network' | 'server' | 'bad_response';
export type DefinitionToggleAction = 'expanded' | 'collapsed';

export type AnalyticsEventName =
	| 'lookup_completed'
	| 'lookup_failed'
	| 'example_clicked'
	| 'definition_toggled';

export interface UmamiTracker {
	track?: (eventName: string, data?: Record<string, unknown>) => void;
}

export interface LookupCompletedData {
	result: 'listed' | 'unlisted';
	memberships: string[];
	input: LookupInputSource;
}

const FAILURE_REASONS: readonly LookupFailureReason[] = [
	'validation',
	'network',
	'server',
	'bad_response'
];

/**
 * Call the official `umami.track(eventName, data)` when it exists. A missing
 * tracker, an undefined `window` (SSR) or an analytics failure is a no-op and
 * can never break the lookup flow.
 */
export function trackEvent(
	umami: UmamiTracker | undefined,
	eventName: AnalyticsEventName,
	data: Record<string, unknown>
): void {
	if (!umami || typeof umami.track !== 'function') return;
	try {
		umami.track(eventName, data);
	} catch {
		// Analytics is best-effort.
	}
}

function browserUmami(): UmamiTracker | undefined {
	if (typeof window === 'undefined') return undefined;
	return (window as unknown as { umami?: UmamiTracker }).umami;
}

export function trackLookupCompleted(data: LookupCompletedData): void {
	trackEvent(browserUmami(), 'lookup_completed', {
		result: data.result === 'listed' ? 'listed' : 'unlisted',
		memberships: data.memberships.filter((level) => (LEVELS as readonly string[]).includes(level)),
		input: data.input === 'example' ? 'example' : 'form'
	});
}

export function trackLookupFailed(reason: LookupFailureReason): void {
	trackEvent(browserUmami(), 'lookup_failed', {
		reason: FAILURE_REASONS.includes(reason) ? reason : 'server'
	});
}

export function trackExampleClicked(example: ExampleWord): void {
	if (!(EXAMPLES as readonly string[]).includes(example)) return;
	trackEvent(browserUmami(), 'example_clicked', { example });
}

export function trackDefinitionToggled(action: DefinitionToggleAction): void {
	trackEvent(browserUmami(), 'definition_toggled', {
		action: action === 'expanded' ? 'expanded' : 'collapsed'
	});
}
