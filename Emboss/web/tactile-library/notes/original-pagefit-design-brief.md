# Instruction for the symbol generator: a page-size copy of the tactile collection (13 Nov 2026)

Why: BANA *Guidelines and Standards for Tactile Graphics* (2022) 3.4.2 and 3.4.4.2 — a textbook graphic goes on the book's own braille
paper (usually 11.5 x 11 in) within 40 cells x 25 lines, and that includes the title, key, transcriber's note, running head and page
number. The drawing area that fits every page size Emboss offers (down to UK A4 at 28 cells: 28 x 6.2 mm = 174 mm) is about
170 mm x 200 mm. 623 of the 898 symbols are larger (some canvases are 1-2.7 m), so they need re-making at page size, not scaling.

---

**Task: make a page-size copy of the tactile symbol collection.**

Source: `[author's working files]/SVGs/tactile/` — do **not** change anything in it.
Destination: a new folder `[author's working files]/SVGs/tactile-pagefit/` (it must not already exist).

Goal: every symbol usable on one braille page, and (step 8) on the Monarch and Dot Pad displays where it can be. Each drawing (its whole artwork, no title or labels) must fit within **170 mm wide x
200 mm high** at 1:1, in all three profiles (swell-paper, Index embossed, ViewPlus variable height).

1. Symbols already within 170 x 200 mm: copy their master and three exports unchanged.
2. Symbols larger than that: **regenerate them at the smaller size from the master — do not just scale the SVG.** Keep physical sizes in
   millimetres as the profiles define them: line widths, the Index dot diameter and dot spacing (re-place the dots on the Index grid at
   the new size), and these minimums from BANA *Guidelines and Standards for Tactile Graphics* (2022): areas at least 6.35 mm across,
   lines at least 12.7 mm long, point symbols at least 6.35 mm, at least 3 mm between separate parts. Simplify detail that cannot keep
   those sizes, the way the existing profiles do.
3. If a symbol cannot stay readable at 170 x 200 mm (too much detail to simplify honestly), do not force it: keep it at its original
   size and mark it `"page_fit": "too-detailed-for-one-page"` with a short reason, so it can be offered as a fold-out or a multi-page
   graphic later.
4. Keep everything else as it is: the stable `aac.*` / `edu.*` IDs, file names and folder layout, semantic tags, the non-visible
   copyright metadata (Copyright Sensory App House Ltd, CC BY-NC 4.0), and no words or braille in the artwork.
5. Write `tactile-pagefit/catalogue.json` in the same form as the original, with the new dimensions and SHA256 hashes, and for each
   meaning `"page_fit": "unchanged" | "regenerated" | "too-detailed-for-one-page"`. Add a `PAGEFIT-README.md` saying what was done,
   the counts in each group, and which symbols were simplified.
6. Follow the collection's own `instructions/HOW-TO-MAKE-MORE.txt`, `instructions/VIEWPLUS-SHADING.txt` and
   `instructions/svg-regions.json`, and use `tools/regenerate.py` where it can produce a given size; verify the hashes as that tool does.
7. Report the counts, the 20 symbols most changed by simplification (to look at by eye), and anything you could not do.
8. **Two versions for refreshable tactile displays**, designed on each display's own pin grid — not converted from the paper
   versions automatically. Add them as two new profiles in the same `tactile-pagefit/` folder, beside the other three:
   - `exports/monarch-display-v1/`: the APH Monarch, **96 pins wide x 40 pins high**, equidistant pins (HumanWare gives 9.7 dots per
     inch, about 2.6 mm between pins: the whole grid is about 250 x 105 mm, a wide, short shape of 2.4 : 1).
   - `exports/dotpad-display-v1/`: the Dot Pad, **60 pins wide x 40 pins high** for graphics (its separate 20-cell braille line holds
     the title or a label, never part of the drawing). Its pin spacing is not confirmed — design on the pin grid itself, and write the
     spacing you assumed into the profile file so it can be checked with Dot.
   For both: each pin is up or down at one height — no grey, no line weights, no smooth curves. Draw lines one pin wide with at least
   one empty pin between separate lines and parts; show areas as a regular pin pattern (no more than three different patterns in one
   symbol, each clearly different by touch); keep closed shapes closed and openings open; no words or braille in the drawing. Use as
   much of the grid as the symbol needs, centred, keeping its proportions. Write each export as an SVG whose viewBox is the pin grid
   (`0 0 96 40` or `0 0 60 40`), with one element per raised pin (e.g. `<rect x="c" y="r" width="1" height="1"/>`), plus a
   `data-pins` attribute holding the grid as rows of 0/1, so a program can read the pins without drawing the SVG.
   Many symbols will not survive on so few pins (maps, anatomy, atomic shell models, flags with many parts). Do not force them: for each
   meaning and each display set `"display_fit": "good" | "simplified" | "unsuitable"` in the catalogue with a short reason, and export
   only the `good` and `simplified` ones. Add a `profiles/monarch-display-v1.json` and `profiles/dotpad-display-v1.json` in the same form
   as the existing profile files (status draft, physical evaluation pending), and report the counts per display.
