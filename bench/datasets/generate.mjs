import {writeFileSync} from 'node:fs';
let state=12345;const next=()=>{state^=state<<13;state^=state>>>17;state^=state<<5;return state>>>0;};
const messages=['Synthetic short event','Synthetic café 漢字 🦀','Synthetic '+ 'x'.repeat(480),'Synthetic '+ 'y'.repeat(1800)];
const fixtures=Array.from({length:1000},(_,i)=>({timestamp:new Date(1794566400000+Math.floor(i/4)*1000).toISOString(),service:`svc-${next()%32}`,level:['debug','info','warn','error'][next()%4],message:messages[next()%messages.length]}));
writeFileSync(new URL('./fixtures.json',import.meta.url),JSON.stringify({version:1,seed:12345,fixtures})+'\n');
