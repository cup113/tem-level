# Sources and provenance

This directory holds everything `scripts/build-data.mjs` reads. The build is offline and never
downloads anything. Licensing and reuse conditions are in [../NOTICE.md](../NOTICE.md).

| File | Rows | Licence | Notes |
| --- | ---: | --- | --- |
| `ecdict-cet4-cet6.csv` | 5,805 | **MIT** (see `ECDICT.LICENSE`) | Filtered ECDICT subset, all 13 columns |
| `ECDICT.LICENSE` | — | MIT | Verbatim upstream licence, Copyright (c) 2025 Linwei |
| `ecdict.meta.json` | — | — | Machine-readable pin, filter, hashes, byte sizes |
| `英语专业四八级词汇表.txt` | 12,740 entries | **unresolved** | TEM4/TEM8 list; leading `*` = TEM8-only; not openly licensed |
| `word-frequency-60000-english.csv` | 60,022 data rows | **unresolved** | COCA-style frequency list; not openly licensed |

## ECDICT pin

- Repository: <https://github.com/skywind3000/ECDICT>
- Commit: `39cfb9672c0906b63569e0453c2e6abfb9ab182a`
- Upstream raw file:
  <https://raw.githubusercontent.com/skywind3000/ECDICT/39cfb9672c0906b63569e0453c2e6abfb9ab182a/ecdict.csv>
- Raw size / SHA-256: 66,009,548 bytes /
  `d1ecbdf9ee2b920afb6f430ca6b6bb9f559588cf0dff86e04bd255f9390843cc`
- Licence: MIT; upstream `LICENSE` SHA-256
  `f8552dd246f61a4e064569eae6194a01c6b3d63b03bf27c6ca863593c549ed0f`; vendored as
  `ECDICT.LICENSE`.

The raw 66 MB file is **not** committed. `pnpm fetch:ecdict` downloads it to `.cache/ecdict/`,
checks the raw SHA-256, filters, and checks the filtered file before writing:

- Filter: keep rows whose `tag` column contains `cet4` or `cet6` as whitespace-separated tokens.
- Output: `ecdict-cet4-cet6.csv`, header + 5,805 rows, original row order, all 13 columns
  (`word, phonetic, definition, translation, pos, collins, oxford, tag, bnc, frq, exchange,
  detail, audio`), minimal CSV quoting, LF line endings, no trailing newline.
- 5,805 rows = 3,849 tagged `cet4` + 5,407 tagged `cet6` − 3,451 tagged both.
- Output size / SHA-256: 1,654,636 bytes /
  `637bbfd975256777aa86eb2bccbc85577dfc163a11f67be57784d56a5306d66b`.
- `pnpm fetch:ecdict -- --raw path/to/ecdict.csv` filters an existing copy of the pinned raw file.
- `ecdict.meta.json` records the same facts; `build-data.mjs` and the tests verify them.

### How ECDICT rows become entries

- Every one of the 5,805 rows is represented in `data/lexicon.json`.
- 5,416 rows overlap a TEM headword (matched by trim + lowercase + collapsed whitespace), so the
  final lexicon has 12,740 TEM entries + **389** ECDICT-only entries = **13,129** entries.
- The 389 new words break down as 17 tagged only `cet4`, 271 tagged only `cet6`, and 101 tagged
  both. The tag-inclusive counts are 118 (new words with a `cet4` tag) and 372 (with a `cet6`
  tag); adding those two double-counts the 101 both-tag words and does not give a word count.
- Membership is multi-label and ordered CET4 › CET6 › TEM4 › TEM8. ECDICT CET tags are independent
  (no cumulation), and TEM membership is retained in addition to them.
- Definition: a CET-tagged word uses ECDICT's `translation`, normalized by replacing literal
  `\n`/`\r\n` escapes with a real line break, joining lines with `；`, turning ASCII `,`/`;`
  punctuation into `，`/`；`, and collapsing spaces. A TEM-only word uses the existing TEM
  definition. No definition is invented for unlisted words.
- `word` spelling for an overlapping entry stays the TEM spelling (for example `A. D.`);
  ECDICT-only entries keep their own spelling (for example `B.C.`).

## TEM word list

`英语专业四八级词汇表.txt` keeps the original parser rules in `scripts/build-data.mjs`:
phonetic brackets stripped, numbered homographs merged with `；`, comma-separated aliases split
into separate rows, damaged lines without a headword skipped, and TEM4 winning over TEM8 when two
spellings/rows merge to the same normalized headword. Counts are guarded at **12,740 entries**
(8,740 TEM4 / 4,000 TEM8), with 284 merges and 1 skipped line in the current file.

The headword parser also repairs these upstream forms (the review found them):

- Lines whose pronunciation is not bracketed (`casino kəˈsiːnəʊ /n. 赌场`, `chaotic / keɪˈɒtɪk n. …`,
  `add-on n. …`, `continual …`, `distaste …`, `draft …`, `false …`, `humanity …`, `presumption …`,
  `sod …`) take the first token as the headword; pronunciation/POS after it is the definition tail.
  This also fixes `rusty`, `sadness` and other no-bracket rows while preserving `CAD`, `HIV`, `HRH`,
  `lb` and `e. g.`.
- Space-separated variant spellings are split into separate rows: `authorise authorize`,
  `axe ax`, `carcass carcase`, `dryer drier`, `enrol enroll`, `enthral enthrall`,
  `flautist flutist`, `labourer laborer`, `paralyse paralyze`, `parlour parlor`,
  `philosophic philosophical`.
- Full-width-comma variant spellings are split too: `civilisation，civilization`,
  `fulfil，fulfill`, `homeopath(y)，homoeopath(y)`, `kerosene，kerosine`,
  `neighbourhood，neighborhood`, `plough，plow`, `sheikh，sheik`.
- Parenthetical optional spellings expand: `afterward(s)` → afterward/afterwards,
  `council(l)or` → councilor/councillor, `alphabetic(al)` → alphabetic/alphabetical,
  `judg(e) ment` → judgment/judgement, `coup d'é tat(s)` → coup d'état/coup d'états, and so on.
  `question(n)aire` yields only the real spelling `questionnaire` (not `questionaire`).
- True multiword heads stay whole. The lowercase ones are an explicit allowlist (`ad hoc`,
  `bona fide`, `booby trap`, `buzz word`, `de luxe`, `et al`, `et cetera`, `kung fu`,
  `reductio ad absurdum`, `space shuttle`, `zip code`); heads containing periods, apostrophes,
  accents, uppercase or hyphens (`A. D.`, `O. K.`, `e. g.`, `Grand Prix`, `Santa Claus`,
  `United Nations`, `à la carte`, `ball-point pen`, `coup d'état`, …) are never split.

Still skipped or deliberately not expanded: the 1 damaged line with no headword
(`v. 1. (日月等)…`); grammatical-note parentheses (`bad(worse, worst)`, `far (farther, …)`) only
contribute their base spelling (`bad`, `far`) and the note is not a headword; some definitions
still carry source OCR noise. The old junk keys (`casino k`, `chaotic / ke`, `add-on n.`,
`coup d'é tat`, `judg`, `gonorrh`, `Hallowe`, and the combined `authorise authorize` etc.) are
gone and asserted absent by tests.

Provenance and licensing of this list are **unresolved**; it is not openly licensed. See
`../NOTICE.md`.

## COCA-style frequency list

`word-frequency-60000-english.csv` is parsed exactly as before: one representative spelling per
punctuation/case-insensitive group, lowest rank winning, then a trim + lowercase + collapsed
whitespace lookup on that representative spelling. This is why `A. D.` has no rank while `ad`
has one, and `an` has none while `a` has one. 53,795 unique lemmas come from 60,022 rows; 521
listed words have no rank.

Provenance and licensing are **unresolved**; it is not openly licensed. See `../NOTICE.md`.
