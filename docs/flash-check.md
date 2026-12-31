# The flash check

Pictures that flash fast can cause a seizure. The forum measures every moving
picture (GIF, animated PNG, animated WebP) before anybody sees it move, with
the WCAG 2.2 rule for
[general flash and red flash thresholds](https://www.w3.org/TR/WCAG22/#dfn-general-flash-and-red-flash-thresholds)
(read 2026-12-31).

## The rule

A picture passes when it has at most three general flashes and at most three
red flashes in any second, or when the flashing covers at most a quarter of any
341 by 256 pixel part of the screen: 21,824 pixels.

- **General flash**: the relative luminance goes up by 0.1 or more and down
  again, or down and up, with the darker side under 0.80.
- **Red flash**: two opposing changes to and from a saturated red. Saturated
  red is R / (R + G + B) of 0.8 or more, with linear values, and the two
  colours are more than 0.2 apart in the CIE 1976 (u', v') diagram.
- **Exception**: a fine, balanced pattern, such as white noise or a
  checkerboard that swaps its squares, with squares under 0.1 degree. At 341
  pixels for 10 degrees that is 3.41 pixels, so 3 passes and 4 doesn't.

## Where the rule leaves room

These are our readings. When two are possible we take the stricter one.

1. One pixel of the picture is one CSS pixel, and the picture is alone on the screen.
2. A change runs from a peak to the next valley, so a slow fade in many small
   steps is one change. It has to be 0.1 or more in total.
3. Two opposing changes are one flash. Six changes in a second are three
   flashes and pass. A seventh makes more than three, and fails. EA's IRIS
   checker draws the same line (`MaxTransitions: 6`).
4. "Any one-second period" holds its start and not its end: changes at 0 and at
   exactly 1000 ms are not in the same second.
5. Flashing parts add up when they flash in the same second, also when they
   take turns.
6. Flashes in different places in one second add up when each covers more than
   the area: three here and one there are four. Something that only moves is not a
   flash: as much gets brighter in one place as gets darker in another.
7. A picture that repeats is measured across the jump from its last frame to
   its first. One that plays once is not.
8. Browsers show a frame of 10 ms or less for 100 ms. Both are measured and
   the worse one counts.
9. See-through parts are measured on white and on black, and the worse one counts.
10. Black has no colour of its own, so for the red rule it sits where white does.
11. A dithered colour counts as the average of its dots, so gaps narrower than
    3.41 pixels in a flashing patch are part of it when the average over the 12
    by 12 pixels around them changes by 0.1 or more.
