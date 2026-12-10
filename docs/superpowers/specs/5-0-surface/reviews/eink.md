# E-ink 7-ink frame review (agglomerative-clustering 5.0 types)

## 1. Guesses from names (before coding)
- Palette: bytes + colorSpace; Clustering: stored hierarchy; buildPalette: image -> k colours (extraction).
- quantizeToIndices(image, palette): my main call. I GUESSED index i = my ink i, but did not trust it: the doc only says "entries: every colour, transparent entry included" and "palette gets the entry added AFTER it". Nothing says a given palette is kept in order, not deduplicated, not reordered. I added a runtime check comparing result.entries to my ink bytes.
- chooseFrom: the 40-paints -> 7 call. Guessed OK from comment. But `indices` are "ascending" positions in the palette, so the output is NOT in any slot order I care about.
- init/worker/isCodedError/constants: obvious.

## 2. Compile record
Core compiled first time (no errors). Friction was semantic, not type errors. Probe errors (deliberate) were clear, except:
- `const a: Uint8Array = r.indices` on IndexedImage gives a 6-line Uint16Array/findLast error: unreadable; I must narrow on indexBits (I did, `!== 8`, fine).
- Overload failure for `quantizeToIndices(img, palette, {colorSpace})` lists three overloads and says only "'colorSpace' does not exist in MappingIndexOptions" - OK but noisy.
- `dither:{method:'atkinson', steps:4}` error is a generic "number not assignable to undefined" over all overloads; doesn't point at steps.

## 3. Friction (with code)
1. Paint mode slot order. `chooseFrom` returns ascending paint positions; I then must decide which of the 7 goes in firmware slot 0..6. The API has no notion of this, so I wrote a 7! brute-force assignment against default ink colours (bestAssignment in core.ts). Also: is "7 of 40" meant to replace the 7 inks, or are the 40 paints a source for each ink? Ambiguous in my project, and the library gives no help either way.
2. Colour space is scattered: Palette ctor takes colorSpace (default 'rgb'), chooseFrom takes its own colorSpace (default 'rgb', "the space the search scores in"), buildClustering takes one, mapping takes none ("the palette's own"). For a fixed ink palette I must remember to create it with 'oklab' to get perceptual matching. Does PaletteLike raw bytes imply rgb? Presumably, unstated. Does chooseFrom's palette colorSpace conflict with its option? Unstated. Dithering error diffusion presumably in the palette's space - not stated.
3. Nibble packing is on me (no 4-bit output; fine, but indexBits 8 only tells me what's returned; for <=16 colours I'd expect 8). Not a library issue, but I'd like a helper.
4. Calibration storage: `new Palette(JSON.parse(s))` works via the second overload; typed as `any` from JSON.parse so no validation at compile time. JSON.stringify(palette) works via toJSON. Good. But nothing says bytes are validated (range, length multiple of 3) other than "nothing is coerced" - I assume it throws invalid-argument.
5. Image copying: toImage wraps without copying; does the call hold my buffer after await (e.g. I mutate for the next frame)? Not stated in types.
6. Palette size: no stated max (my 7 is fine). Duplicate colours in a palette (two inks calibrated identically)? Unknown -> could break my index trust.

## 4. Liked
- RawImage requires width/height; no `width` option to forget. Dithering just works with image width.
- `format:'rgb'` accepted directly (no RGBA padding).
- DitherOptions union is well typed (steps only with ordered).
- chooseFrom is exactly my second use case, returns palette too.
- Palette round-trips through JSON/structured clone; Clustering.toJSON throws on purpose.
- CodedError with `argument`.

## 5. Missing
- Guarantee/statement that a supplied palette's order = output index order (and that entries[0..n) == the palette). This is THE contract for firmware use.
- A way to say "chooseFrom, keep output in my order" or return indices in selection-order; or a mapping helper.
- 4-bit/packed output option (minor).
- Whether quantizeToIndices with a palette of 7 and no transparent gives entries.length === 7 and transparentIndex null (I assume).
- Statement of tie handling for duplicate palette colours.

## 6. Ambiguities in my code
- checkIndexed's order assertion: I assume entries is the palette as given; if not, my check throws (safe fail, good, but I'd have no remedy).
- Nibble order (high first) is a firmware guess, unrelated.
- Dither in oklab vs inks measured in sRGB: assumed fine; is `Palette(..., 'oklab')` the right choice for dithering a 7-ink panel? Unknown; I chose it.
- In paint mode I clustered in oklab and passed colorSpace 'oklab' to chooseFrom; I don't know if the paint palette's own colorSpace overrides it.

## 7. Rating
7/10: surface is small and typed well and fits both use cases, but the key index-order guarantee and the colour-space-in-three-places story are not stated in the types, and paint mode leaves slot assignment to me.
