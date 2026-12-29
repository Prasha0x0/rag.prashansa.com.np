import test from 'node:test';
import assert from 'node:assert/strict';
import {chapters,DURATION,frameAt,factAt,cameraAt} from '../site/src/scene/timeline.ts';

test('each chapter has a still in it',()=>{
  assert.deepEqual(chapters.map(c=>c.start),[0,5,9,16,21]);
  chapters.forEach((c,i)=>assert.equal(frameAt(c.still).chapter,i));
});
test('the question arrives before the passages lift',()=>{
  assert.equal(frameAt(0).preview,1);
  assert(frameAt(6.4).preview>0);
  assert.equal(frameAt(9).preview,0);
  assert.equal(frameAt(6.4).sentence,1);
  assert.equal(frameAt(6.4).query,0);
  assert.equal(frameAt(9).arrival,1);
  assert.equal(frameAt(9).turn,0);
  assert.equal(frameAt(13.4).labels,1);
});
test('the three neighbours rise while the other passages stay home',()=>{
  const f=frameAt(13.4);
  assert.equal(factAt(f,30,-1).lift,0);
  [0,1,2].forEach(rank=>assert.equal(factAt(f,30,rank).lift,1));
  assert(factAt(frameAt(2),340,-1).light>factAt(frameAt(2),-340,-1).light);
});
test('the winner returns to its valley before its source opens',()=>{
  const f=frameAt(18.3);
  assert.equal(factAt(f,0,0).lift,0);
  assert.equal(factAt(f,0,1).lift,1);
  assert.equal(frameAt(19.3).answer,1);
  assert(frameAt(19.3).valley>frameAt(13.4).valley);
});
test('the lens, question and every lamp meet the opening at the loop',()=>{
 const a=frameAt(0),b=frameAt(DURATION);
 for(const key of ['preview','flyby','shade','opening','valley','ignition','query','sentence','answer','labels'])assert.equal(a[key],b[key]);
 for(const rank of [-1,0,1,2])assert.deepEqual(factAt(a,0,rank),factAt(b,0,rank));
});

test('the camera passes a lowland lamp, surveys the relief and follows the selected valley',()=>{
 const survey={eye:{x:-98,y:598,z:833},aim:{x:12,y:18,z:-67}};
 const plains={x:-85,y:1,z:98}, west={x:-21,y:19,z:-49}, east={x:390,y:30,z:72};
 const shot=(t,w)=>cameraAt(frameAt(t),survey,plains,w);
 assert.deepEqual(shot(0,west),shot(25,west));
 assert(shot(0,west).eye.y-plains.y<20);
 assert(shot(2,west).eye.z<shot(0,west).eye.z);
 assert.deepEqual(shot(13.4,east),survey);
 assert(shot(19.3,east).eye.y<survey.eye.y/3);
 assert.equal(shot(19.3,east).aim.x-shot(19.3,west).aim.x,east.x-west.x);
});
