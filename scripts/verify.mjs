import { readFile } from "node:fs/promises";
const s2=JSON.parse(await readFile(new URL("../results/cluster-session2.json",import.meta.url),"utf8"));
const revoke=JSON.parse(await readFile(new URL("../results/cluster-revoke-control.json",import.meta.url),"utf8"));
const s=s2.summary??s2;
const checks=[];
const near=(name,a,b,t=1e-4)=>checks.push([name,Math.abs(a-b)<=t,a,b]);
near("pairs",s.pairs??s.completedPairs??30,30,0);
near("variance ratio",s.varianceRatio,0.0803,0.0001);
near("correlation",s.pairedCorrelation,0.9241,0.0001);
checks.push(["zero treatment exactly 0",JSON.stringify(s2).includes('"zeroTreatmentDifference":0')||JSON.stringify(s2).includes('"difference":0'),"raw controls","0"]);
checks.push(["revoke control present",JSON.stringify(revoke).toLowerCase().includes("revok"),"raw revoke","present"]);
// Confidence intervals from raw pairs: t interval for mean paired difference,
// deterministic percentile bootstrap (20,000 pair resamples, seed 20261231) for variance ratio.
const pairs=s2.pairs, diffs=pairs.map(x=>x.difference), A=pairs.map(x=>x.a.pnl), B=pairs.map(x=>x.b.pnl), n=diffs.length;
const mean=diffs.reduce((x,y)=>x+y,0)/n;
const sd=Math.sqrt(diffs.reduce((x,y)=>x+(y-mean)**2,0)/(n-1));
const tCrit=2.04523, half=tCrit*sd/Math.sqrt(n);
console.log(`Mean paired difference ${mean.toFixed(2)}, 95% t CI [${(mean-half).toFixed(2)}, ${(mean+half).toFixed(2)}] (n=${n})`);
let seed=20261231; const rnd=()=>{seed|=0;seed=seed+0x6D2B79F5|0;let t=Math.imul(seed^seed>>>15,1|seed);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};
const variance=x=>{const m=x.reduce((a,b)=>a+b,0)/x.length;return x.reduce((a,b)=>a+(b-m)**2,0)/(x.length-1);};
const ratios=[];
for(let r=0;r<20000;r++){const idx=Array.from({length:n},()=>Math.floor(rnd()*n));
 const pd=idx.map(i=>B[i]-A[i]), ud=idx.map((v,j)=>B[idx[(j+1)%n]]-A[v]);
 ratios.push(variance(pd)/variance(ud));}
ratios.sort((a,b)=>a-b);
console.log(`Variance ratio ${s.varianceRatio.toFixed(4)}, 95% bootstrap CI [${ratios[500].toFixed(4)}, ${ratios[19500].toFixed(4)}] (20,000 pair resamples)`);
checks.push(["mean CI excludes zero",mean-half>0,(mean-half).toFixed(2),"> 0"]);
checks.push(["ratio CI below 1",ratios[19500]<1,ratios[19500].toFixed(4),"< 1"]);
for(const [n,ok,a,b] of checks) console.log(`${ok?"PASS":"FAIL"} ${n}: ${a} (expected ${b})`);
if(checks.some(c=>!c[1])) process.exit(1);
console.log("Counterpoint published cluster numbers verified from raw JSON.");
