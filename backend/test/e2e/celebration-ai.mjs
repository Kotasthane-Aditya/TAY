// End-to-end: /ai/parse-celebration and the celebrations array of /ai/extract. Run against a PRIVATE backend (never a real database):
//   node test/e2e/celebration-ai.mjs   (BASE is hard-wired to http://127.0.0.1:3100/api/v1)
const B='http://127.0.0.1:3100/api/v1';
const call=async(p,body,t)=>{const r=await fetch(B+p,{method:'POST',headers:{'content-type':'application/json',...(t?{authorization:'Bearer '+t}:{})},body:JSON.stringify(body)});return {s:r.status,j:await r.json().catch(()=>({}))}};
let bad=0; const ok=(n,c,x='')=>{if(!c)bad++;console.log(c?'PASS':'FAIL',n,c?'':x)};
const login=await call('/auth/login',{email:'employee@acme.test',password:'Demo@1234'});
const t=login.j.accessToken;
let r=await call('/ai/parse-celebration',{text:'remind me on 31 dec to give birthday wish to aditya',source:'voice'},t);
ok('parse-celebration 200',r.s===200&&r.j.celebrations?.length===1,JSON.stringify(r.j));
const c=r.j.celebrations?.[0]; console.log(JSON.stringify(c));
ok('shape',c&&c.kind==='birthday'&&c.name==='Aditya'&&c.month===12&&c.day===31&&r.j.extractionId&&r.j.provider==='heuristic');
r=await call('/ai/parse-celebration',{text:'आदित्य का वाढदिवस ३१ डिसेंबरला',source:'voice',language:'mr-IN'},t);
ok('marathi',r.s===200&&r.j.celebrations?.[0]?.name==='आदित्य'&&r.j.celebrations[0].month===12,JSON.stringify(r.j));
r=await call('/ai/parse-celebration',{text:'x'},t); ok('too short -> 422',r.s===422,JSON.stringify(r.j));
r=await call('/ai/parse-celebration',{text:'hello there friend'},t); ok('no celebration -> empty list',r.s===200&&Array.isArray(r.j.celebrations)&&r.j.celebrations.length===0,JSON.stringify(r.j));
r=await call('/ai/parse-celebration',{text:'aditya birthday 31 dec'}); ok('needs auth',r.s===401,r.s);
r=await call('/ai/extract',{text:'Priya birthday 14 Feb. Send the report by Friday. spent 450 on a taxi',source:'text'},t);
ok('extract returns all three',r.s===200&&r.j.celebrations?.length===1&&r.j.candidates?.length===1&&r.j.expenses?.length===1,JSON.stringify(r.j).slice(0,300));
r=await call('/ai/extract',{text:'send the report to finance by friday',source:'text'},t);
ok('extract celebrations defaults to []',r.s===200&&Array.isArray(r.j.celebrations)&&r.j.celebrations.length===0);
console.log(bad?bad+' FAILED':'ALL PASS'); process.exit(bad?1:0);
