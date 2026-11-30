# Emboss tactile library — combined handoff

**14 November 2026.** This package combines the completed page-fit collection and the 42 separate native-display adaptations. It contains **898 unique educational meanings**, not 940: the adaptations are alternative representations of existing meanings.

## Start here

Unzip `emboss-tactile-current.zip`. Use the resulting **`emboss-tactile/`** directory as the asset root. Load **`manifest.json`** in that directory as the unified import manifest. Every `path` and `master_path` in this unified manifest is relative to that same asset root. Keep both collection subdirectories and their internal structure.

The supplied `index.html` links to both galleries and their instructions/limitations. It is a viewer entry point, not an Emboss importer. Integration into Emboss itself has not been performed or tested in the application.

## Contents and counts

| Content | Meanings / frames |
|---|---:|
| Unique meanings | 898 |
| Paper meanings within 170 × 200 mm | 876 (275 unchanged + 601 remade) |
| Paper original-size exceptions | 22 |
| Existing Monarch single-frame designs | 861 |
| Existing Dot Pad single-frame designs | 856 |
| Separate adapted meanings | 42 (37 need Monarch adaptations; all 42 need Dot Pad adaptations) |
| New linked teaching frames / editable frame masters | 281 |
| New adaptation exports | 546 (265 Monarch + 281 Dot Pad) |
| All SVG exports in this package | 4,957 |

The combined display selection supplies a single native frame or an adaptation sequence for every one of the 898 meanings on each profile. That is **digital design coverage**, not physical/touch approval. Multiple adaptation frames must not be counted as additional meanings.

The 22 paper exceptions retain their original-size artwork and are included for explicitly selected large-page/fold-out treatment. They are not page-fit successes and must not be silently shrunk. Their IDs and reasons are available by filtering `manifest.meanings` where `paper_fit == "too-detailed-for-one-page"`.

## Import algorithm for Emboss

1. Load `manifest.json`; confirm `schema == "emboss-tactile-bundle-v1"`.
2. Index `meanings` by `concept_id`. Preserve stable IDs and labels. Do not identify meaning from the filename alone.
3. For paper, select `meaning.paper[profile]`, where profile is `swell-paper-v1`, `index-embossed-v1` or `viewplus-variable-height-v1`. Read the SVG at its authored physical dimensions. Check `paper_fit` first. `paper_auto_fit_allowed: false` means offer an explicit original-size exception rather than auto-fit. Even when true, use the authored size; do not rescale strokes or dots to fill a larger page. Arrange the title, Braille key and other page furniture outside the drawing.
4. For a display, select `meaning.displays[profile]`, where profile is `monarch-display-v1` or `dotpad-display-v1`. `representation` is either `single-native-frame` or `adaptation-sequence`. Read its ordered `frames` array; do not select only its first image and discard the rest.
5. Resolve each file path against the extracted package root. Check its SHA256 against `sha256` before import. Master paths and hashes are included for editing/reproduction; masters are not the display payload.
6. For `adaptation-sequence`, use stable `frame_id` values, `frame_number`, `title` and `teaching_key`. Provide accessible Previous/Next frame controls, a frame selector, the current position and a way to read the full key. Keep `concept_id` as the parent. Present `reason` and `acceptance_requirement` as the meaning's adaptation notes.
7. For a single native frame, keep the detailed original meaning record and teaching notes from `tactile-pagefit/catalogue.json`, at the JSON Pointer given by `pagefit_catalogue_meaning_pointer`. Read `page_fit_teaching_key`, `teaching_keys`, `display_fit[profile]` and other applicable notes when present; the field sets vary by meaning. Retain linked teaching companions and limitations alongside the artwork.
8. Do not composite registered map layers into one image: that recreates the pin-grid collisions the adaptation avoids. Switch layers without changing registration, centring, orientation or scale. Other sequences may use enlarged details or count models; their keys explain the relationship. Do not imply that all frames share a physical scale.

A minimal selection looks like:

```js
const meaning = manifest.meanings.find(m => m.concept_id === chosenId);
const selection = meaning.displays[chosenDisplayProfile];
const frame = selection.frames[currentFrameIndex];
const svgURL = new URL(frame.path, assetRootURL); // assetRootURL ends with /
// Fetch/read the exact bytes, verify frame.sha256, then parse data-pins.
// Display frame.title/frame.teaching_key where supplied, plus meaning notes.
```

The `teaching_key_source` value on a single-frame selection combines a local catalogue path and a JSON Pointer. It is **not** an HTML anchor; split at `#`, read the JSON file, then resolve the pointer.

## Native display data

- Monarch: 96 columns × 40 rows; `viewBox="0 0 96 40"`.
- Dot Pad: 60 columns × 40 rows; `viewBox="0 0 60 40"`. Its separate Braille line is not artwork.
- The root `data-pins` attribute contains 40 space-separated strings, top row first, left column first. Each string is exactly the profile width. `1` means raised and `0` means lowered.
- Each raised pin also has a black unit rectangle at integer coordinates. Use the binary matrix for device output; do not resample the SVG screenshot, infer heights from antialiasing, stretch the matrix or convert millimetres into pins.
- Native displays use one raised height. They do not use ViewPlus's paper-embossing grey/height interpretation.
- Many shared adaptations intentionally occupy a 60 × 40 design centred in Monarch's 96 × 40 grid. Preserve the 18-column offset and full 96-column matrix; do not stretch or crop it automatically.
- Monarch pitch is a nominal manufacturer-derived approximation; Dot Pad physical pitch remains unconfirmed. See the profile JSON files. The package is designed in native grid units and is not hardware calibration.

## Two source catalogue formats

The unified manifest already normalises paths and frame ordering. If reading the source catalogues directly:

- `tactile-pagefit/catalogue.json`: `meanings` plus flat `exports`. Export `source_path` and `master_path` already include the `tactile-pagefit/` prefix and resolve from the **package root**.
- `tactile-display-adaptations/catalogue.json`: `meanings` keyed by `parent_concept_id`, plus `frames`. Each frame contains an `exports` array. Paths resolve from **`tactile-display-adaptations/`**, not the package root. Prefix that directory once.

The page-fit documentation and its `unsuitable` entries are preserved unchanged. Statements there that the 42 adaptations are only proposals describe that collection's earlier snapshot. The separate completed adaptation catalogue and this unified manifest supply the finished sequences. Do not overwrite the old fit judgement with an unqualified “good”: the original single-frame design remains unsuitable, and the alternative is a simplified, keyed sequence.

## Instructions and limitations to retain in Emboss

- `tactile-pagefit/PAGEFIT-README.md`: page-fit purpose, use and reproduction.
- `tactile-pagefit/PAGEFIT-TEACHING-KEYS.html`: paper/display teaching explanations.
- `tactile-pagefit/KNOWN-LIMITATIONS.html` and `known-limitations.json`: page-fit limitations.
- `tactile-pagefit/PAGEFIT-REPORT.html`: the 22 paper exceptions and important simplifications.
- `tactile-pagefit/PAGEFIT-SIMPLIFICATIONS.html`: all 601 paper remakes.
- `tactile-pagefit/instructions/VIEWPLUS-SHADING.txt`: intended paper material/height treatment. Preserve authored shading and dots; do not invent a blanket colour-to-height remapping. Actual printer calibration remains pending.
- `tactile-display-adaptations/README.md` and `KNOWN-LIMITATIONS.md`: new sequence use and representation limits.
- Both catalogues' per-meaning/per-frame notes, and retained `companions/` and teaching-key files.
- `instructions/original-pagefit-design-brief.md`: the supplied design brief, retained for reference. Its production instructions are historical requirements, not a request to regenerate or modify the originals during import.

These are experimental curriculum materials. Digital inspections and geometry checks are not independent tactile proofreading, BANA certification, printer/device calibration, learner recognition or individual suitability testing. Preserve the `physical_evaluation: "pending"` state in the application. Small codes, complex sequences and geographic layers especially need actual-device and learner evaluation. No visible words or Braille are embedded in the artwork; Emboss/teacher must provide the external accessible titles and keys.

## Verify and reproduce

From the extracted `emboss-tactile/` root:

```sh
python3 -B verify-package.py
python3 -B tactile-display-adaptations/tools/regenerate.py --verify
```

The package verifier checks SHA256s for every packaged payload file, resolves all unified manifest paths, checks catalogue/meaning/frame coverage and validates every display pin matrix. Standard-library Python 3 is sufficient. The checksum list is for integrity checking, not a cryptographic signature.

To reproduce exports into **new**, separate folders:

```sh
python3 -B tactile-pagefit/tools/regenerate-pagefit.py /absolute/path/to/new-pagefit-exports
python3 -B tactile-display-adaptations/tools/regenerate.py --output /absolute/path/to/new-adaptation-exports
```

Both commands preserve the packaged originals and check exact reproduction. Do not choose an existing output folder. These exporters reproduce authored masters; they do not create new pedagogical designs or automatically simplify images.

## Licence and preservation

Copyright Sensory App House Ltd, CC BY-NC 4.0. Every SVG keeps its non-visible notice. Preserve it in copied or derived files. The artwork licence does not grant blanket rights to unrelated external reference material.

Both packaged source collections are byte-for-byte copies of the completed source folders. No original artwork or source catalogue was modified for this bundle.
