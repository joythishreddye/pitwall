# Fonts

`app/layout.tsx` loads these with `next/font/local`, so builds never download fonts.

| File | Family | Weights | sha256 (first 16) |
| --- | --- | --- | --- |
| inter-latin.woff2 | Inter (variable) | 100 to 900 | c940764593d0fe5d |
| ibm-plex-sans-latin.woff2 | IBM Plex Sans (variable) | 400 to 700 | 056e4e2459f57a00 |
| jetbrains-mono-latin.woff2 | JetBrains Mono (variable) | 100 to 800 | 1e06740a02a443fb |
| barlow-400-latin.woff2 | Barlow | 400 normal | 7a686e76312866b7 |
| barlow-500-italic-latin.woff2 | Barlow | 500 italic | bf0d088f7b5d55a5 |
| barlow-500-latin.woff2 | Barlow | 500 normal | 80e7dc5605dd451b |
| barlow-600-latin.woff2 | Barlow | 600 normal | 488b58098126c00b |
| barlow-700-latin.woff2 | Barlow | 700 normal | 98aa8b5c2582107d |
| barlow-condensed-500-latin.woff2 | Barlow Condensed | 500 normal | 31ff5e6e96a096fd |
| barlow-condensed-600-italic-latin.woff2 | Barlow Condensed | 600 italic | 32073a7ccad7865e |
| barlow-condensed-600-latin.woff2 | Barlow Condensed | 600 normal | 5bc49d41f32810a1 |
| barlow-condensed-700-italic-latin.woff2 | Barlow Condensed | 700 italic | d55f5f9f9adf4928 |
| barlow-condensed-700-latin.woff2 | Barlow Condensed | 700 normal | e3e520cb7468f2ef |
| barlow-condensed-800-italic-latin.woff2 | Barlow Condensed | 800 italic | 73f94496e8103658 |
| barlow-condensed-800-latin.woff2 | Barlow Condensed | 800 normal | 89eec21b1a1d6fd5 |
| barlow-500-latin.ttf | Barlow | 500 normal, for next/og | 7fabe8617f237f4a |
| barlow-600-latin.ttf | Barlow | 600 normal, for next/og | 797d881dc2d78a3b |
| barlow-condensed-800-latin.ttf | Barlow Condensed | 800 normal, for next/og | f90468def91328a6 |

- **Source:** the latin subset files Google Fonts served to `next/font/google` on 2026-11-26, byte for byte; the
  Barlow and Barlow Condensed files (static, one per weight and style) from Google Fonts' css2 API on 2026-12-02.
- **The three .ttf files** are the .woff2 files of the same names with their compression undone: `next/og`, which draws a
  shared race link's picture (`app/races/[id]/card`), can't read woff2.
- **Which pages:** Barlow and Barlow Condensed are the new look's fonts: the shell and the homepage.
  Inter, IBM Plex Sans and JetBrains Mono stay for the pages not yet rebuilt.
- **Licence:** SIL Open Font License 1.1, one `OFL-*.txt` per family, from github.com/google/fonts.
- **Coverage:** latin only. Letters outside it (ł, ő, ş, Cyrillic, Greek) use the fallback font. The site's text and the knowledge docs had none on 2026-11-26.
- **Updating a font** changes glyphs, so the screenshot baselines need regenerating and approving.
