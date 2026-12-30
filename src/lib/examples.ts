/** Fixed example chips; also the only values sent in example_clicked events. */
export const EXAMPLES = ['abandon', 'abacus', 'serendipity'] as const;

export type ExampleWord = (typeof EXAMPLES)[number];
