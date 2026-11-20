/* eslint-disable @typescript-eslint/no-require-imports -- CommonJS harness loads TypeScript without another test dependency. */
// Offline checks: OpenAI transport is always mocked; no credentials are loaded.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const OpenAI = require('openai').default;
const Module = require('node:module');
const resolve = Module._resolveFilename;
Module._resolveFilename = function(id, ...args) {
  return resolve.call(this, id.startsWith('@/') ? process.cwd() + '/src/' + id.slice(2) : id, ...args);
};
require.extensions['.ts'] = (mod, file) => mod._compile(ts.transpileModule(fs.readFileSync(file, 'utf8'), {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true}}).outputText, file);
const {validateInput, calculateStats, explainGlucose, publicError} = require('../src/lib/server/glucose-ai.ts');
(async () => {
  const before = process.env.OPENAI_API_KEY;
  delete process.env.OPENAI_API_KEY;
  await assert.rejects(explainGlucose('hello', {}), e => e.code === 'not_configured');
  const now = new Date().toISOString();
  const input = validateInput({question:'Compare my readings',entries:[{glucose:100,timestamp:now,readingType:'Fasting'},{glucose:200,timestamp:now,readingType:'After Meal'},{glucose:null,timestamp:now}]});
  assert.throws(() => validateInput({question:'?',entries:[{glucose:-1,timestamp:now}]}));
  assert.throws(() => validateInput({question:'?',entries: new Array(1001).fill({})}));
  const stats = await calculateStats(input.entries);
  assert.equal(stats.count, 2);
  assert.equal(stats.average, 150);
  assert.equal(stats.fasting_average, 100);
  assert.equal(stats.after_meal_average, 200);
  assert.equal(stats.above_180_count, 1);
  assert.equal((await calculateStats([])).average, null);
  const previous = new Date(Date.now() - 8*86400000).toISOString();
  const periods = await calculateStats([{glucose:80,timestamp:previous,readingType:'Fasting'},{glucose:120,timestamp:now,readingType:'Fasting'}]);
  assert.equal(periods.previous_7_days_average,80);
  assert.equal(periods.last_7_days_average,120);
  let calls = 0;
  const client = {responses:{create: async payload => {
    calls++;
    assert.equal(payload.max_output_tokens,400);
    assert.equal(payload.store,false);
    assert.equal(payload.reasoning.effort,'none');
    assert.deepEqual(JSON.parse(payload.input).statistics,stats);
    return {status:'completed',output_text:'Your average is 150 mg/dL.'};
  }}};
  assert.equal(await explainGlucose('What is my average?', stats, client),'Your average is 150 mg/dL.');
  assert.equal(calls,1);
  await assert.rejects(explainGlucose('?',stats,{responses:{create:async()=>({status:'incomplete',output_text:''})}}),e=>e.code==='incomplete_response');
  for (const [status,code,expected] of [[401,'invalid_api_key','invalid_key'],[429,'insufficient_quota','credits_exhausted'],[429,'rate_limit_exceeded','rate_limited'],[500,'server_error','api_failure'],[404,'model_not_found','model_unavailable']]) {
    assert.equal(publicError(new OpenAI.APIError(status,{code},'secret detail',new Headers())).code, expected);
  }
  assert.equal(publicError(new Error('secret')).message.includes('secret'),false);
  const {POST} = require('../src/app/api/glucose-qa/route.ts');
  const request = (body, origin) => new Request('http://localhost:3000/api/glucose-qa', {method:'POST',headers:origin ? {origin} : {},body:JSON.stringify(body)});
  assert.equal((await POST(request({question:'?',entries:[]}))).status,200);
  assert.equal((await POST(request({question:'?',entries:[]},'https://example.com'))).status,403);
  assert.equal((await POST(request({question:'',entries:[]}))).status,400);
  const missingKey = await POST(request({question:'?',entries:input.entries}));
  assert.equal((await missingKey.json()).error.code,'not_configured');
  assert.equal((await POST(new Request('http://localhost:3000/api/glucose-qa',{method:'POST',body:'x'.repeat(512001)}))).status,413);
  if (before !== undefined) process.env.OPENAI_API_KEY = before;
  console.log('PASS: validation, Python statistics, empty data, date windows, mocked responses, missing/invalid keys, quota, rate limits, model failures, and incomplete output. Zero paid API calls.');
})().catch(e=>{console.error(e);process.exitCode=1;});
