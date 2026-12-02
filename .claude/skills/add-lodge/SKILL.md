---
name: add-lodge
description: Add a fictional lodge to the demo data, run the tests and commit. Use when asked to add a lodge, or with /add-lodge.
argument-hint: <lodge name> <position in words or as lat, lon>
---

Add one lodge to the synthetic data. Input: $ARGUMENTS

1. **Read the input.** It holds a lodge name and a position, either coordinates or words such as
   "2 km north of Kijito Bend Camp". If the name or the position is missing or unclear, ask.
2. **Work out the coordinates**, 3 decimals. For a position in words, start from the lodge or trap
   it refers to: 1 km is 0.00904 degrees of latitude and 0.00898 degrees of longitude here.
   Stop and ask if the result is outside latitude -1.36 to -1.25 and longitude 35.14 to 35.27,
   or within 1 km of an existing lodge.
3. **Pick the rates** in line with the lodges in `LODGES` in `scripts/generate_data.py`: a base
   rate inside their range, floor about 85% of base, ceiling about 130% of base, all rounded to 10 USD.
4. **Append the lodge to the end of `LODGES`.** Never insert or reorder: traps and animals are
   anchored to lodges by index. Do not edit `data/lodges.json` by hand, it is generated.
5. **Regenerate with the same reference time**, so only the lodge changes:
   `python3 scripts/generate_data.py --now <generatedAt from data/meta.json>`
   Check with `git diff --stat data/` that only `lodges.json` changed. If other files changed, stop.
6. **Run `npm test`.** If a test fails, stop and report. Do not commit.
7. **Update the lodge count** in `README.md`, `CLAUDE.md` and `index.html` where they say "four".
8. **Commit** the generator, the data and the text changes with the message `Add lodge <name>`.
   Do not push: a push to `main` publishes the site.
9. **Report** the coordinates, the three rates, the wildlife score and today's price of the new lodge.
