import React from "react";
import {expect,test} from "vitest";
import {renderToStaticMarkup} from "react-dom/server";
import {rollWallBreak,openingPackets} from "../../server/src/games/mahjong/rules/opening";
import {buildWall,Wall,seats,nextSeat} from "../../server/src/games/mahjong/rules/tiles";
import {MahjongWall} from "../../client/src/games/mahjong/MahjongWall";
import {replacementFlights,MAHJONG_REPLACEMENT_FLIGHT_MS,MAHJONG_OPENING_MS} from "../../shared/games/mahjong/opening";
import {physicalWallStackIndex} from "../../shared/games/mahjong/wallGeometry";

const directions=["bottom","right","top","left"];
function expectedIndex(seat:number,direction:string,index:number,stacks:number) {
  const canonicalSide=(4-seat)%4;
  return canonicalSide*stacks+((direction==="bottom"||direction==="left")?stacks-index-1:index);
}

test.each([136,144])("all dealer/dice values break after clockwise counted stack (%s)", total=>{
  for(const dealer of seats) for(let a=1;a<=6;a++) for(let b=1;b<=6;b++) for(let c=1;c<=6;c++){
    const values=[(a-.5)/6,(b-.5)/6,(c-.5)/6];
    const result=rollWallBreak(dealer,total,()=>values.shift()!);
    const sum=a+b+c,selectedSeat=(dealer+sum-1)%4,side=(4-selectedSeat)%4;
    expect(result.dice).toEqual([a,b,c]);
    expect(result.start).toBe(((side*(total/8)+sum)*2)%total);
  }
});

test.each([136,144])("every viewer maps all canonical stacks exactly once (%s)",total=>{
  const stacks=total/8;
  for(const viewer of seats) {
    const indices:number[]=[];
    for(const seat of seats){
      const direction=directions[(seat-viewer+4)%4];
      for(let i=0;i<stacks;i++){
        const actual=physicalWallStackIndex(seat,direction,i,stacks);
        expect(actual).toBe(expectedIndex(seat,direction,i,stacks));
        indices.push(actual);
      }
    }
    expect(new Set(indices).size).toBe(total/2);
  }
});

test.each([false,true])("draw front and tail across all physical side boundaries and opening counts (%s)",flowers=>{
  const tiles=buildWall(flowers,()=>.999),total=tiles.length,stacks=total/8;
  const boundaries=[0,1,stacks*2-2,stacks*2,stacks*4-2,stacks*4,stacks*6-2,stacks*6,total-2,total-1];
  for(const start of boundaries){
    const wall=new Wall(flowers,()=>.999,start);
    for(let n=0;n<5;n++)expect(wall.draw()).toBe(tiles[(start+n)%total]);
    for(let n=1;n<=5;n++)expect(wall.draw(true)).toBe(tiles[(start+total-n)%total]);
    expect(wall.remaining).toBe(total-10);
    expect(wall.front).toBe(5);expect(wall.back).toBe(5);
  }
  for(const dealer of seats){
    const groups=openingPackets(dealer),counts=[0,0,0,0];
    expect(groups.slice(0,4).map(g=>g.seat)).toEqual([dealer,nextSeat(dealer),nextSeat(nextSeat(dealer)),nextSeat(nextSeat(nextSeat(dealer)))]);
    for(const group of groups)counts[group.seat]+=group.offsets.length;
    expect(counts).toEqual(seats.map(s=>s===dealer?14:13));
  }
});

test.each([136,144])("rendered wall agrees with server physical break and front/tail depletion (%s)",total=>{
  const stacks=total/8;
  for(const viewer of seats){
    const roll=rollWallBreak(3,total,()=>.8);
    const front=53,back=5;
    const markup=renderToStaticMarkup(<MahjongWall previousRef={{current:undefined}} runtimeId="wall" handNumber={1} revision={1} viewer={viewer} hk={false} wall={{...roll,dealer:3,total,front,back,readyAt:null}}/>);
    const sides=[...markup.matchAll(/data-wall-side="([^"]+)">([^<]*(?:<span[^>]*><\/span>)+)<\/div>/g)];
    expect(sides).toHaveLength(4);
    let count=0,breaks=0;
    for(const [,direction,inner] of sides){
      const seat=(directions.indexOf(direction)+viewer)%4;
      const entries=[...inner.matchAll(/data-height="(\d+)" data-wall-offset="\d+" data-break="(true|false)"/g)];
      expect(entries).toHaveLength(stacks);
      entries.forEach(([,height,isBreak],index)=>{
        const physical=expectedIndex(seat,direction,index,stacks);
        const offset=(2*physical-roll.start+total)%total;
        const expected=[offset,offset+1].filter(value=>value>=front&&value<total-back).length;
        expect(Number(height)).toBe(expected);
        expect(isBreak).toBe(String(offset===0));
        count+=Number(height);breaks+=Number(isBreak==="true");
      });
    }
    expect(count).toBe(total-front-back);
    expect(breaks).toBe(1);
  }
});

test("replacement flights preserve authoritative order and sequential tail offsets",()=>{
  expect(replacementFlights([0,1,0,2],0,3,144)).toEqual([
    {seat:0,offsets:[143],delay:0},
    {seat:1,offsets:[142],delay:MAHJONG_REPLACEMENT_FLIGHT_MS},
    {seat:0,offsets:[141],delay:2*MAHJONG_REPLACEMENT_FLIGHT_MS},
  ]);
  expect(replacementFlights([0,1,0,2],3,4,144)).toEqual([{seat:2,offsets:[140],delay:0}]);
});
test("the opening markup includes all three dice",()=>{
  const roll=rollWallBreak(0,144,()=>0.5);
  const markup=renderToStaticMarkup(<MahjongWall previousRef={{current:undefined}} runtimeId="wall" handNumber={1} revision={1} viewer={0} hk={false} wall={{...roll,dealer:0,total:144,front:0,back:0,readyAt:Date.now()+MAHJONG_OPENING_MS}}/>);
  expect([...markup.matchAll(/data-face="\d"/g)]).toHaveLength(3);
});
