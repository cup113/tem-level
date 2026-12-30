import { afterEach, describe, expect, it, vi } from 'vitest';
import {
	trackDefinitionToggled,
	trackEvent,
	trackExampleClicked,
	trackLookupCompleted,
	trackLookupFailed
} from '../src/lib/analytics.ts';
import { EXAMPLES } from '../src/lib/examples.ts';

afterEach(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

describe('Umami analytics helper', () => {
	it('calls the official umami.track(eventName, data) signature', () => {
		const track = vi.fn();
		trackEvent({ track }, 'example_clicked', { example: 'abandon' });
		expect(track).toHaveBeenCalledTimes(1);
		expect(track).toHaveBeenCalledWith('example_clicked', { example: 'abandon' });
	});

	it('is a no-op without a tracker, without a track function, or when tracking throws', () => {
		expect(() => trackEvent(undefined, 'lookup_failed', { reason: 'network' })).not.toThrow();
		expect(() => trackEvent({}, 'lookup_failed', { reason: 'network' })).not.toThrow();
		expect(() =>
			trackEvent(
				{
					track: () => {
						throw new Error('analytics blocked');
					}
				},
				'lookup_failed',
				{ reason: 'network' }
			)
		).not.toThrow();
	});

	it('is SSR-safe and a no-op when window.umami is absent', () => {
		expect(() => {
			trackLookupCompleted({ result: 'listed', memberships: ['CET4'], input: 'form' });
			trackLookupFailed('server');
			trackExampleClicked(EXAMPLES[0]);
			trackDefinitionToggled('expanded');
		}).not.toThrow();

		vi.stubGlobal('window', {});
		expect(() => trackLookupFailed('network')).not.toThrow();
	});

	it('sends only category/outcome values for the four events', () => {
		const track = vi.fn();
		vi.stubGlobal('window', { umami: { track } });

		trackLookupCompleted({
			result: 'listed',
			memberships: ['CET4', 'TEM4', 'not-a-level'],
			input: 'form'
		});
		trackLookupCompleted({ result: 'unlisted', memberships: [], input: 'example' });
		trackLookupFailed('bad_response');
		trackExampleClicked('abandon');
		trackDefinitionToggled('collapsed');

		expect(track.mock.calls).toEqual([
			['lookup_completed', { result: 'listed', memberships: ['CET4', 'TEM4'], input: 'form' }],
			['lookup_completed', { result: 'unlisted', memberships: [], input: 'example' }],
			['lookup_failed', { reason: 'bad_response' }],
			['example_clicked', { example: 'abandon' }],
			['definition_toggled', { action: 'collapsed' }]
		]);

		// The fixed example label travels only with example_clicked; lookup
		// events carry categories, never the searched word/definition.
		expect(JSON.stringify(track.mock.calls[0][1])).not.toContain('abandon');
		expect(JSON.stringify(track.mock.calls[1][1])).not.toContain('abandon');
		expect(JSON.stringify(track.mock.calls[2][1])).not.toContain('abandon');
		expect(JSON.stringify(track.mock.calls[4][1])).not.toContain('abandon');
		expect(track.mock.calls[3][1]).toEqual({ example: 'abandon' });
		for (const [, data] of track.mock.calls) {
			expect(
				Object.keys(data).every((key) =>
					['result', 'memberships', 'input', 'reason', 'example', 'action'].includes(key)
				)
			).toBe(true);
		}
	});
});
