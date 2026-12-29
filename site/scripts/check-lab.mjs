import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {withBrowser} from './preview.mjs';
const lab=JSON.parse(await readFile('src/data/lab.json'));
const spec=JSON.parse(await readFile('src/data/encoder.json'));
await withBrowser(async(origin,browser)=>{
 const page=await browser.newPage({reducedMotion:'reduce'});
 const requests=[],errors=[];
 page.on('request',r=>requests.push(r.url()));
 page.on('pageerror',e=>errors.push(e.message));
 await page.addInitScript(()=>document.addEventListener('securitypolicyviolation',e=>console.error('Policy violation '+e.violatedDirective+' '+e.blockedURI)));
 page.on('console',m=>{if(m.type()==='error'&&!m.text().includes('[W:onnxruntime:Default, cpuid_info.cc:91 LogEarlyWarning] Unknown CPU vendor'))errors.push(m.text())});
 const res=await page.goto(origin+'/lab/');
 const policy=res.headers()['content-security-policy'];
 assert.ok(policy.includes("'wasm-unsafe-eval'"),'Missing lab WebAssembly policy');
 for(const path of ['/','/paper/','/facts/','/about/','/missing-page']){
   const r=await page.request.get(origin+path);
   assert.ok(!r.headers()['content-security-policy']?.includes('wasm-unsafe-eval'));
 }
 await page.waitForFunction(()=>document.querySelector('#prepared').onchange);
 assert.equal(await page.locator('#prepared option').count(),lab.questions.length);
 const lake=lab.questions.find(q=>q.id==='no_answer-006');
 await page.selectOption('#prepared',lake.id);
 await page.getByText(/False acceptance\./).waitFor();
 assert.equal(new URL(page.url()).searchParams.get('q'),lake.id);
 const lakeRes=await page.goto(origin+'/lab/lake/');
 assert.match(lakeRes.headers()['content-security-policy'], /'wasm-unsafe-eval'/);
 await page.getByText(/False acceptance\./).waitFor();
 await page.locator('#lab-stage > svg').waitFor();
 const quake=lab.questions.find(q=>q.fact_ids.includes(43));
 await page.selectOption('#prepared',quake.id);
 assert.equal(new URL(page.url()).searchParams.get('q'),quake.id);
 await page.getByRole('navigation',{name:'Primary'}).getByRole('link',{name:'facts'}).click();
 await page.goBack({waitUntil:'commit'});
 assert.equal(new URL(page.url()).searchParams.get('q'),quake.id);
 await page.waitForFunction((name)=>document.querySelector('#asked').textContent===name,quake.question);
 await page.reload();
 await page.waitForFunction((name)=>document.querySelector('#asked').textContent===name,quake.question);
 const borderline=lab.questions.find(q=>q.hits[0].score===lab.threshold&&q.fact_ids.length);
 await page.selectOption('#prepared',borderline.id);
 const cutoff=lab.threshold.toFixed(6);
 assert.equal(await page.locator('#decision').textContent(),`Meets the cutoff. Closest score ${cutoff} · Cutoff ${cutoff}.`);
 const refused=lab.questions.find(q=>q.group==='no_answer'&&q.route==='out_of_scope');
 await page.selectOption('#prepared',refused.id);
 await page.getByText(/I have no fact about this/).waitFor();
 const nepali=lab.questions.find(q=>q.id==='nepali-009');
 await page.selectOption('#prepared',nepali.id);
 await page.locator('#space').click();
 await page.waitForFunction(()=>[...document.querySelectorAll('#lab-stage .relief-tick')].every(n=>getComputedStyle(n).visibility==='visible')&&document.querySelectorAll('#lab-stage .relief-tick').length===3);
 await page.locator('#land').click();
 await page.locator('#lift').focus();await page.keyboard.press('End');
 await page.waitForFunction(()=>document.querySelector('#lift').getAttribute('aria-valuetext')==='Together by meaning');
 await page.keyboard.press('Home');
 await page.waitForFunction(()=>document.querySelector('#lift').getAttribute('aria-valuetext')==='At their places');
 assert.match(await page.locator('#position').textContent(),/° N/);
 assert.ok(requests.every(url=>new URL(url).origin===origin));
 assert.ok(!requests.some(url=>url.includes('/model/')));
 await page.route('**/manifest.json',async route=>{await new Promise(r=>setTimeout(r,400));await route.continue().catch(()=>{})});
 await page.locator('.type-question summary').click();
 await page.locator('#load').click();await page.locator('#cancel').click();
 await page.getByText('Download cancelled.').waitFor();
 await page.unroute('**/manifest.json');
 await page.locator('#load').click();
 await page.waitForFunction(()=>!document.querySelector('#ask-form').hidden || !document.querySelector('#load').disabled,null,{timeout:180000});
 assert.equal(await page.locator('#ask-form').evaluate(el=>el.hidden),false,await page.locator('#model-status').innerText());
 await page.locator('#free').waitFor();
 await page.fill('#free','   ');
 await page.getByRole('button',{name:'Find facts'}).click();
 await page.getByText('Enter a question before searching.').waitFor();
 assert.equal(await page.locator('#free').getAttribute('aria-invalid'),'true');
 await page.fill('#free',nepali.question);
 await page.getByRole('button',{name:'Find facts'}).click();
 await page.waitForFunction(()=>document.querySelector('#prepared').selectedIndex===-1);
 assert.equal(new URL(page.url()).search, '');
 assert.match(await page.locator('#ranked li').first().textContent(),new RegExp(nepali.hits[0].score.toFixed(3)));
 const winner=lab.facts.find(f=>f.id===nepali.hits[0].id);
 await page.locator('#lab-stage .relief-answer:visible').waitFor();
 assert.equal(await page.locator('#lab-stage .relief-answer:visible a').getAttribute('href'),winner.sources[0].url);
 assert.equal(await page.locator('#position a').getAttribute('href'),winner.place.source);
 assert.ok(await page.locator('#separation').innerText());
 const capital = 'What is the capital city of Nepal?';
 await page.fill('#free', capital);
 // Submit and change view in the same browser task, before encoding resolves.
 const searching = await page.evaluate(() => {
   document.querySelector('#ask-form').requestSubmit();
   document.querySelector('#space').click();
   return document.querySelector('#search-status').textContent;
 });
 assert.equal(searching, 'Searching for the closest passages…');
 await page.getByRole('heading', { name: capital, exact: true }).waitFor();
 assert.match(await page.locator('#ranked li').first().innerText(), /Kathmandu/);
 assert.equal(await page.locator('#lift').getAttribute('aria-valuetext'), 'Together by meaning');
 assert.equal(await page.locator('#search-status').textContent(), 'Search complete.');
 const cases=lab.facts.slice(0,5).map((f,i)=>({role:'passage',text:f.question+' '+f.answer,vector:lab.vectors[i]}));
 for(const group of ['nepali','reworded','romanised','no_answer','nepali']){
   const q=lab.questions.find(q=>q.group===group&&!cases.some(c=>c.text===q.question));
   cases.push({role:'query',text:q.question,vector:q.vector});
 }
 const cosines=await page.evaluate(async({cases,spec})=>{
   const {loadEncoder}=await import('/encode.mjs');const session=await loadEncoder(spec,new AbortController().signal);
   try{return await cases.reduce(async(p,c)=>{const soFar=await p;const v=await session.encode(c.text,c.role);
     return [...soFar,v.reduce((s,x,i)=>s+x*c.vector[i],0)/(Math.hypot(...v)*Math.hypot(...c.vector))]},Promise.resolve([]))}
   finally{await session.dispose()}
 },{cases,spec});
 assert.ok(cosines.every(v=>v>.999),String(cosines));
 assert.deepEqual(errors,[]);
 assert.ok(requests.every(url=>new URL(url).origin===origin));
 console.log('Checked prepared retrieval, refusal, typed Nepali, cancellation, local cache, CSP and ten vectors. Minimum cosine',Math.min(...cosines));
}, [], { ignoreDefaultArgs: ['--disable-back-forward-cache'] });
