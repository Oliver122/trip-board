# Fonts of the PDF export

Embedded by `src/export/pdf-text.ts` and copied into the API image. License: [OFL.txt](./OFL.txt).

| File                                        | For                                          | Source                           |
| ------------------------------------------- | -------------------------------------------- | -------------------------------- |
| `NotoSans-Regular.ttf`, `NotoSans-Bold.ttf` | Latin, Greek, Cyrillic                       | Noto Sans 2.015, unchanged       |
| `NotoSansCJKjp-Regular.ttf`                 | Japanese, Chinese, Korean, symbols such as □ | Noto Sans CJK JP 2.004, modified |

The CJK font has every character of the original in its Japanese form. `build-cjk.py` made it from the original `NotoSansCJK-Regular.ttc`:

- glyphs without a character of their own, layout rules and vertical metrics are left out (12 MB instead of 19 MB),
- its line height is that of Noto Sans, so both sit on one baseline,
- its outlines are quadratic (TrueType). fontkit parses and keeps every cubic outline it embeds: 200 MB of heap for 6,000 different characters instead of 25 MB, too much for a container with 384 MB.
