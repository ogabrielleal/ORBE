import assert from 'node:assert/strict';
import test from 'node:test';
import {ceiling,checkText,lawStatus,screenName,segments,share,time,usd} from '../lib/monitoring.ts';
import {enterScreen,leaveScreen,startRequest,takeTimes} from '../lib/web-times.ts';
import {toneOf} from '../lib/list-columns.ts';

test('formats times, shares and costs',()=>{
  assert.equal(time(94.6),'95 ms');assert.equal(time(1530),'1,5 s');
  assert.equal(share(1,200),'0,5%');assert.equal(share(0,0),'—');
  assert.equal(usd(.0005),'US$ 0,0005');assert.equal(usd(12),'US$ 12,00');
  assert.equal(screenName('open:fiscal'),'Fiscal · abrir a tela');
  assert.deepEqual([0,37,120,250,900].map(ceiling),[100,50,200,250,1000]);
});
test('interrupts the line when there was no use',()=>{
  const at=hour=>({at:`2027-01-01T0${hour}:00:00Z`});
  assert.deepEqual(segments([at(1),at(2),at(5)],24).map(l=>l.length),[2,1]);
});
test('describes the state of a law without hiding that it changed',()=>{
  assert.equal(lawStatus({status:'draft',approved:false}),'Aguardando conferência');
  assert.equal(lawStatus({status:'draft',approved:true}),'Mudou, conferir');
  assert.equal(lawStatus({status:'approved',approved:true}),'Aprovado');
  assert.equal(toneOf(lawStatus({status:'draft',approved:false})),'wait');
  assert.match(checkText({checkStatus:'failed',checkError:'HTTP 500'}),/HTTP 500/);
});
test('measures the screen until the last response and delivers once a minute',async()=>{
  assert.deepEqual(takeTimes(1000),[]);
  enterScreen('fiscal',100);
  const first=startRequest(110),second=startRequest(120);
  first(200);second(450);second(900);
  await new Promise(done=>setTimeout(done,900));
  assert.deepEqual(takeTimes(30_000),[]);
  assert.deepEqual(takeTimes(62_000),[{screen:'fiscal',kind:'request',ms:90},{screen:'fiscal',kind:'request',ms:330},{screen:'fiscal',kind:'open',ms:350}]);
  // A hidden tab only counts the requests.
  enterScreen('home',0);leaveScreen();startRequest(0)(50);
  await new Promise(done=>setTimeout(done,900));
  assert.deepEqual(takeTimes(200_000).map(e=>e.kind),['request']);
});
