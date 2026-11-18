import http from 'k6/http';
import exec from 'k6/execution';
import crypto from 'k6/crypto';
import {SharedArray} from 'k6/data';
import {Counter,Trend} from 'k6/metrics';
const fixtures=new SharedArray('deterministic fixtures',()=>JSON.parse(open('../datasets/fixtures.json')).fixtures);
const profile=JSON.parse(__ENV.PROFILE_JSON);
const phase=__ENV.PHASE;
const duration=Number(__ENV.DURATION);
let previousRate=profile.rate;
const expectedIterations=profile.stages&&phase==='measure'?Math.floor(profile.stages.reduce((sum,s)=>{const count=(previousRate+s.target)/2*parseInt(s.duration,10);previousRate=s.target;return sum+count;},0)):profile.rate*duration;
const schedule=profile.stages&&phase==='measure'?{executor:'ramping-arrival-rate',startRate:profile.rate,timeUnit:'1s',stages:profile.stages}:{executor:'constant-arrival-rate',rate:profile.rate,timeUnit:'1s',duration:`${duration}s`};
export const options={scenarios:{load:{...schedule,preAllocatedVUs:profile.vus,maxVUs:profile.vus,gracefulStop:'10s'}},summaryTrendStats:['min','med','max','p(95)','p(99)'],systemTags:['status','method','scenario','error_code'],discardResponseBodies:false};
const successes=new Counter('successful_events');const latency=new Trend('successful_post_ms',true);const reads=new Trend('successful_get_ms',true);
export default function(){
 const i=exec.scenario.iterationInTest;
 if(i>=expectedIterations){console.log(JSON.stringify({kind:"schedulerBoundary",phase,iteration:i}));return;}
 // Seeded deterministic permutation, independent of VU scheduling/order.
 const pick=(Math.imul((i+profile.seed)>>>0,2654435761)>>>0)%100;
 const write=pick<profile.writePercent;
 const base=(Math.imul((i+profile.seed)>>>0,1664525)>>>0)%fixtures.length;
 const events=write?Array.from({length:profile.batchSize},(_,j)=>({id:`${__ENV.PAIR}-${phase}-${profile.name}-${i}-${j}`,...fixtures[(base+j)%fixtures.length]})):[];
 const path=write?'/v1/logs':`/v1/logs?service=${fixtures[base].service}&level=${fixtures[base].level}&limit=100`;
 const body=write?JSON.stringify({events}):null;
 const start=Date.now();const response=write?http.post(__ENV.BASE_URL+path,body,{headers:{'Content-Type':'application/json'},timeout:'7s'}):http.get(__ENV.BASE_URL+path,{timeout:'7s'});
 const elapsed=Date.now()-start;let accepted=null;let code=null;
 try{const parsed=response.json();accepted=parsed.accepted??null;code=parsed.error?.code??null;}catch{}
 if(write&&response.status===201){successes.add(events.length);latency.add(elapsed);}else if(!write&&response.status===200)reads.add(elapsed);
 console.log(JSON.stringify({ledgerVersion:3,phase,iteration:i,path,method:write?'POST':'GET',startMs:start,scenarioOffsetMs:start-exec.scenario.startTime,durationMs:elapsed,status:response.status,errorCode:response.error_code||code,accepted,bodySha256:body?crypto.sha256(body,'hex'):null}));
}
