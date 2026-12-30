# Data notice

The **code** in this repository is licensed under Apache-2.0; see [LICENSE](LICENSE).
The data files in `sources/` are a separate matter and are **not** all under that licence.

## ECDICT — MIT

The CET4/CET6 membership labels and the definitions used for CET-tagged words come from
[skywind3000/ECDICT](https://github.com/skywind3000/ECDICT), pinned to commit
`39cfb9672c0906b63569e0453c2e6abfb9ab182a`.

- Upstream file: `ecdict.csv` (66,009,548 bytes), SHA-256
  `d1ecbdf9ee2b920afb6f430ca6b6bb9f559588cf0dff86e04bd255f9390843cc`. It is **not** vendored.
- Vendored subset: [sources/ecdict-cet4-cet6.csv](sources/ecdict-cet4-cet6.csv), 5,805 rows,
  1,654,636 bytes, SHA-256
  `637bbfd975256777aa86eb2bccbc85577dfc163a11f67be57784d56a5306d66b`.
- Filter: keep only rows whose `tag` column contains `cet4` or `cet6` as whitespace-separated
  tokens. All 13 original columns, original row order, minimal CSV quoting and LF line endings are
  preserved by `scripts/fetch-ecdict.mjs`; the script verifies the raw hash, the counts and the
  output hash. Machine-readable details are in [sources/ecdict.meta.json](sources/ecdict.meta.json).
- ECDICT is distributed under the MIT License. Its licence text is included verbatim as
  [sources/ECDICT.LICENSE](sources/ECDICT.LICENSE) (Copyright (c) 2025 Linwei). That text must
  travel with copies of the subset.

ECDICT's CET tags are its own incomplete classification, **not an official complete syllabus**:
for example `a`, `able` and `about` have no `cet4` tag in ECDICT and fall through to their TEM4
membership in this project. See [sources/README.md](sources/README.md) for the pin, the merge
counts and the tag-inclusive double-count note.

## TEM word list — licence unresolved

`sources/英语专业四八级词汇表.txt` is the TEM4/TEM8 word list this demo was originally built
from (a leading `*` marks an entry as TEM8-only). Its provenance is not documented in this
repository and it remains the property of its original compiler(s). Its inclusion does **not**
grant any licence to reuse or redistribute it; it is not an openly licensed dataset. The
Apache-2.0 grant covers the code only. If you fork the project, check your own rights to this
list, or replace it with a list you are allowed to publish.

## COCA-style frequency list — licence unresolved

`sources/word-frequency-60000-english.csv` is a 60,000-lemma frequency list with COCA-style
columns (rank, POS, word, total, spoken, fiction, magazine, newspaper, academic). It was converted
from the original GB18030 export to UTF-8 (the build still accepts the original encoding). Its
provenance is not documented in this repository, and it is **not** openly licensed; the same
caution as for the TEM list applies. Check your rights before redistributing it or derived
frequency facts.

## Generated data

`data/lexicon.json` is generated from the three sources by `scripts/build-data.mjs` and is not
committed. It contains the same restricted TEM/COCA facts and the MIT-licensed ECDICT subset, so
the notices above apply to it as well. ECDICT definitions in that file are a normalised rendering
of ECDICT's `translation` column (literal `\n` escapes joined with `；`, ASCII commas/semicolons
turned into Chinese punctuation); no meaning is added.

If you fork the project, check your own rights to the TEM and COCA-style lists, or replace
`sources/` with lists you are allowed to publish.
