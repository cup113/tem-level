<script lang="ts">
	import { onMount, tick } from 'svelte';
	import ResultCard from '../lib/components/ResultCard.svelte';
	import {
		trackExampleClicked,
		trackLookupCompleted,
		trackLookupFailed,
		type LookupInputSource
	} from '../lib/analytics.ts';
	import { EXAMPLES, type ExampleWord } from '../lib/examples.ts';
	import { MAX_WORD_LENGTH, normalizeWord, validateWord } from '../lib/levels.ts';
	import type { LookupResult } from '../lib/types.ts';

	const MAX_CARDS = 25;

	interface Card {
		key: string;
		hit: LookupResult;
	}

	let word = $state('');
	let notice = $state('');
	let loading = $state(false);
	let cards = $state<Card[]>([]);
	let inputEl: HTMLInputElement | undefined;

	onMount(() => {
		inputEl?.focus();
	});

	async function search(raw: string, input: LookupInputSource): Promise<void> {
		if (loading) return;
		notice = '';

		const checked = validateWord(raw);
		if (!checked.ok) {
			trackLookupFailed('validation');
			if (checked.reason === 'too_long') {
				notice = `输入过长，请控制在 ${MAX_WORD_LENGTH} 个字符以内。`;
			} else if (checked.reason !== 'empty') {
				notice = '请输入英文单词。';
			}
			return;
		}

		loading = true;
		try {
			const response = await fetch('/api/lookup', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ word: checked.query })
			});

			let payload: unknown = null;
			try {
				payload = await response.json();
			} catch {
				payload = null;
			}

			if (!response.ok) {
				const message =
					typeof payload === 'object' && payload !== null && 'error' in payload
						? String((payload as { error?: unknown }).error ?? '')
						: '';
				trackLookupFailed('server');
				notice = message || '查询失败，请稍后重试。';
				return;
			}

			const hit = payload as LookupResult | null;
			if (!hit || typeof hit.word !== 'string' || typeof hit.query !== 'string') {
				trackLookupFailed('bad_response');
				notice = '查询失败，请稍后重试。';
				return;
			}

			// The same normalisation as the server: a repeat query moves its
			// existing card to the top instead of stacking a duplicate.
			const key = normalizeWord(checked.query);
			cards = [{ key, hit }, ...cards.filter((card) => card.key !== key)].slice(0, MAX_CARDS);
			trackLookupCompleted({
				result: hit.inAnyList ? 'listed' : 'unlisted',
				memberships: hit.memberships,
				input
			});
			word = hit.query;
			await tick();
			inputEl?.select();
		} catch {
			trackLookupFailed('network');
			notice = '网络异常，请稍后重试。';
		} finally {
			loading = false;
		}
	}

	async function useExample(example: ExampleWord): Promise<void> {
		if (loading) return;
		trackExampleClicked(example);
		await search(example, 'example');
		inputEl?.focus();
	}

	function submit(event: SubmitEvent): void {
		event.preventDefault();
		if (word.trim()) void search(word, 'form');
	}

	function clearNotice(): void {
		if (notice) notice = '';
	}
</script>

<svelte:head>
	<title>CET / TEM 词级查询</title>
</svelte:head>

<main class="mx-auto w-full max-w-[420px] px-[18px] pt-6 pb-10">
	<header class="flex items-baseline justify-between gap-3">
		<strong class="font-serif text-[15px] font-bold tracking-[0.04em]">CET / TEM 词级查询</strong>
	</header>

	<form class="mt-4 mb-[18px] flex gap-2" role="search" aria-busy={loading} onsubmit={submit}>
		<label class="sr-only" for="word">单词</label>
		<input
			id="word"
			name="word"
			type="text"
			class="search-input"
			placeholder="输入单词，如 abandon"
			autocomplete="off"
			autocapitalize="off"
			spellcheck="false"
			bind:this={inputEl}
			bind:value={word}
			oninput={clearNotice}
		/>
		<button
			type="submit"
			class={['search-button', { 'is-loading': loading }]}
			disabled={loading}
		>
			查询
		</button>
	</form>

	<p class="notice" role="status" aria-live="polite" aria-atomic="true">{notice}</p>

	<section class="results" aria-live="polite" aria-label="查询结果" aria-busy={loading}>
		{#each cards as card (card.key)}
			<ResultCard hit={card.hit} />
		{/each}
	</section>

	{#if cards.length === 0}
		<div class="px-0.5 pt-7 pb-2">
			<p class="mb-3 text-sm text-muted">输入一个英文单词，查看词级、释义与词频。</p>
			<div class="flex flex-wrap gap-2">
				{#each EXAMPLES as example (example)}
					<button type="button" class="chip" disabled={loading} onclick={() => void useExample(example)}>
						{example}
					</button>
				{/each}
			</div>
		</div>
	{/if}

	<p class="legend">
		CET4 / CET6 来自 ECDICT 的 CET 标签；TEM4 / TEM8 来自英语专业四八级词汇表。<br />
		一个词可同时属于多个词表，徽标只显示优先级最高的一级：CET4 › CET6 › TEM4 › TEM8。<br />
		未收录：四个词表均未收录，仍可能查到 COCA 词频。
	</p>
</main>
