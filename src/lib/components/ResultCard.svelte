<script lang="ts">
	import { trackDefinitionToggled } from '../analytics.ts';
	import { levelLabel } from '../levels.ts';
	import type { LookupResult } from '../types.ts';

	let { hit }: { hit: LookupResult } = $props();

	let defEl: HTMLParagraphElement | undefined;
	let expanded = $state(false);
	let overflowing = $state(false);

	const badgeTone = $derived(hit.primaryLevel ? `level-${hit.primaryLevel.toLowerCase()}` : 'level-none');
	const badgeText = $derived(levelLabel(hit.primaryLevel));
	const membershipTitle = $derived(
		hit.memberships.length
			? `最高优先级：${hit.primaryLevel ?? ''}；全部归属：${hit.memberships.join('、')}`
			: '未收录于 CET4 / CET6 / TEM4 / TEM8'
	);
	const secondaryMemberships = $derived(hit.memberships.slice(1));
	const rankBand = $derived(
		hit.frequency ? (hit.frequency.rank <= 5000 ? 'band-1' : hit.frequency.rank <= 15000 ? 'band-2' : 'band-3') : ''
	);
	const emptyDefText = $derived(hit.frequency ? '词表未收，无释义' : '词表与词频表均未收此词');

	// A card is clamped to four lines. Measure after it is in the document,
	// after collapsing again, and whenever the viewport/definition box changes
	// size (window resize or ResizeObserver) so the expander cannot go stale.
	// While expanded there is nothing to clamp, so the effect is detached.
	$effect(() => {
		void hit.definition;
		const element = defEl;
		if (expanded || !element) return;

		const measure = () => {
			overflowing = element.scrollHeight > element.clientHeight + 2;
		};
		measure();

		let observer: ResizeObserver | undefined;
		if (typeof ResizeObserver !== 'undefined') {
			observer = new ResizeObserver(measure);
			observer.observe(element);
		}
		window.addEventListener('resize', measure);

		return () => {
			observer?.disconnect();
			window.removeEventListener('resize', measure);
		};
	});

	function toggleExpanded() {
		const next = !expanded;
		expanded = next;
		trackDefinitionToggled(next ? 'expanded' : 'collapsed');
	}
</script>

<article class="card">
	<div class="flex items-start justify-between gap-3">
		<h2 class="word">{hit.word}</h2>
		<span class={['badge', badgeTone]} title={membershipTitle}>{badgeText}</span>
	</div>

	<p class={['def', expanded && 'expanded', !hit.definition && 'empty']} bind:this={defEl}>
		{#if hit.definition}{hit.definition}{:else}{emptyDefText}{/if}
	</p>

	{#if overflowing && hit.definition}
		<button type="button" class="more" aria-expanded={expanded} onclick={toggleExpanded}>
			{expanded ? '收起' : '展开'}
		</button>
	{/if}

	{#if hit.definition || hit.frequency}
		<p class="meta">
			{#if hit.frequency}
				<span>
					COCA 排名 <b class={['rank', rankBand]}>{hit.frequency.rank.toLocaleString('en-US')}</b>
				</span>
				<span>出现 {hit.frequency.total.toLocaleString('en-US')} 次</span>
			{:else}
				<span>词频表未收</span>
			{/if}
			{#if secondaryMemberships.length > 0}
				<span>另属 {secondaryMemberships.join(' · ')}</span>
			{/if}
		</p>
	{/if}
</article>
