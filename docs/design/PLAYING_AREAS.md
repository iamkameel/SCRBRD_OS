# Where he hits it, and how he meets it

**Status, 1 Jan 2027:** built for the signed-in app. The public page and the big screen are as they were (section 5).

Two questions a boy asks after a match: where do my shots go, and did I middle them. The wheel answers the first only for
the balls that scored. These charts also hold the balls he hit for no run, and keep them apart from the ones he left or missed.

## 1 · The rule for a ball for no run

- **A dot is not a 0.** A ball he hit for no run is drawn, hatched, in the area it went to. A ball he left or missed is never drawn.
- **Hit, but nobody gave it a place:** counted, and said once under the chart ("2 balls had no place recorded, so they are not drawn").
- **Not "he hit it":** wides, byes, leg byes, and a ball off the pads or body. No-balls are left out too, and any runs off them are
  said. A catch is a hit; a bowled, lbw or stumping is not.
- **So the figures add up:** balls by area, plus those with no place, are the balls he hit.

## 2 · Who sees what

| chart | where | who |
|---|---|---|
| Where he hits it, every innings | My profile, Wheel; his page, Career | him, his family, his side's staff |
| Where he hit it, and how he met each shot, one innings | Match Centre, Charts, with his name picked | live: the staff who may open the match, and him and his family for himself. Over: him, his family, his side's staff |
| Where the side hit it | Match Centre, Charts and Coach | live: everybody signed in who may open the match. Over: his side's staff whole; the other side's staff the scoring shots by area, and no more |

Each chart is drawn from what that reader is sent under db/262's one question; the only new read is section 4's. The side's chart after a match has no
ball for no run, no runs, no name and no filter. Tapping an area lights it and says nothing more.

## 3 · The drawing

Ten areas, named, leg side on the right for a right-hander. A patch's size is its balls, on one scale for both switches. Solid
scored, hatched did not; lime is the area he tapped. Every area is in words below, which is also what a screen reader hears.
Fewer than six balls are listed, not drawn.

- **A left-hander's chart** is his own way round. In a side's chart his shots are mirrored, so cover is cover, and it says so.
- **Once the match is over, and both hands batted,** the other side's chart names no area: what is sent does not say whose shot was whose.
- **A hand nobody has recorded** is taken as right-handed, and the chart says that.
- **How he met each shot:** one mark a ball. Filled, middled; half, edged; cross, missed; square, off the pads. Then in counts: "6 of 8
  middled, 2 missed". A ball with no contact recorded is counted once at the foot, never as a miss. Nothing is red, and no word judges.
- A ball taken back or put right counts once, as it stands. A super over is an innings of its own.

## 4 · Across his innings

- **His field** is drawn from his wheel's read, which holds only balls with a place. His runs there are set beside his career line,
  with why they differ.
- **How he meets each shot** has a read of its own, `player_shot_meets`: counts by shot and by how the bat met it, for the same readers
  and the same matches as his wheel. A ball he missed has no place, so the wheel's read cannot say it. More than 24 balls of one
  shot are drawn as a bar, as long as the shot was played, and never as a percentage.

## 5 · The public page and the big screen

Unchanged. The public page draws the side's scoring shots by sector, without names. To name the areas there it would need, for each
innings, whether everybody who batted stands the same way round, worked out from the hands the page already receives; where both
hands batted it could name nothing. Balls for no run would need a new total from the server: the whole side's only, with the same
floor under it as the scoring shots, never for one pupil, a pair or an over. And it needs room: the public pages' first load is at
470 KB of 470, so the drawing would have to be a part fetched when the tab opens, as today's is. The big screen would take the same
totals at an innings break. Neither needs anything about one pupil.
