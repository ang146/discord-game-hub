import { expect, test } from "vitest";
import { fitDiscardRivers, RIVER_CAPACITY } from "../../client/src/games/mahjong/riverLayout";
test.each([[480,280],[480,480],[800,800],[1360,800],[2048,763]])("river fit at %i × %i enlarges the fixed tile size by 20% and fits whole cells", (w,h) => {
  const gap = Math.max(4,Math.min(7,h*.0065));
  const top = h*(h<450?.43:.445), bottom = h*(h<450?.57:.555);
  const boxes = [
    {width:w*.285-gap,height:h*.7-bottom},
    {width:w*.175,height:h*.7-top-gap},
    {width:w*.285-gap,height:top-h*.305},
    {width:w*.175,height:bottom-h*.305-gap},
  ];
  const fit=fitDiscardRivers(boxes,h*.036);
  const baseline=Math.floor(Math.min(h*.036,...boxes.map(box=>Math.max(...Array.from({length:RIVER_CAPACITY},(_,i)=>{
    const columns=i+1, rows=Math.ceil(RIVER_CAPACITY/columns);
    return Math.min(box.width/(columns+.13*(columns-1)+.40),box.height/(1.24*rows+.26*(rows-1)+.40));
  }))))*10)/10;
  expect(fit.size).toBeCloseTo(baseline*1.2,8);
  expect(fit.size).toBeGreaterThan(0);
  fit.grids.forEach(({columns,rows},i)=>{
    expect(columns*rows).toBeGreaterThan(0);
    expect(fit.size*(columns+.13*(columns-1)+.40)).toBeLessThanOrEqual(boxes[i].width);
    expect(fit.size*(1.24*rows+.26*(rows-1)+.40)).toBeLessThanOrEqual(boxes[i].height);
  });
});
