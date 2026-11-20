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
const {validateInput, validatePlan, runGlucosePipeline, publicError} = require('../src/lib/server/glucose-ai.ts');
(async () => {
  delete process.env.OPENAI_API_KEY;
  const now = new Date().toISOString();
  const records = [{glucose:100,timestamp:now,readingType:'Fasting',exerciseNote:'walked',notes:'PRIVATE NOTE',sleepHours:7}];
  const plan = {analyses:['basic'],period:'last_7_days',reading_type:'all',clarification:''};
  assert.throws(()=>validatePlan({...plan,analyses:['execute_code']}));
  assert.throws(()=>validateInput({question:'?',entries:[{glucose:-1,timestamp:now}]}));
  assert.throws(()=>validateInput({question:'?',entries:new Array(1001).fill({})}));
  const routes = [
    ['What is my average glucose this week?', ['basic'], 'this_week'],
    ['How are my fasting glucose levels?', ['basic'], 'last_7_days'],
    ['Do I have lower glucose on days when I exercise?', ['exercise'], 'last_7_days'],
    ['Is there a relationship between my sleep and glucose?', ['sleep'], 'last_7_days'],
    ['What happens to my glucose after meals?', ['meals'], 'last_7_days'],
    ['What patterns have you noticed?', ['basic','exercise','sleep','meals','trend'], 'last_7_days'],
    ['How has my glucose changed over the last month?', ['trend'], 'last_30_days'],
  ];
  for (const [question,analyses,period] of routes) {
    let calls=0;
    const expectedPlan={...plan,analyses,period};
    const client={responses:{create:async payload=>{
      calls++;
      assert.equal(payload.store,false);
      assert.equal(payload.reasoning.effort,'none');
      assert.ok(!JSON.stringify(payload).includes('PRIVATE NOTE'));
      assert.ok(!JSON.stringify(payload).includes('walked'));
      if(calls===1){
        assert.equal(payload.input,question);
        assert.equal(payload.text.format.type,'json_schema');
        return {status:'completed',output_text:JSON.stringify(expectedPlan)};
      }
      const result=JSON.parse(payload.input).statistics;
      assert.deepEqual(result.plan,expectedPlan);
      assert.ok(result.analyses);
      assert.ok(!Object.hasOwn(result,'entries'));
      return {status:'completed',output_text:'Calculated sample: '+result.sample.count+' readings, average '+result.sample.average+' mg/dL'};
    }}};
    const input=validateInput({question,entries:records});
    const answer=await runGlucosePipeline(input,client);
    assert.equal(calls,analyses.includes("basic")?2:1);
    assert.deepEqual(answer.plan.analyses,analyses);
    if(analyses.includes('basic')) assert.ok(answer.answer.includes('100 mg/dL'));
    else assert.ok(answer.answer.includes('not enough relevant data'));
    if(analyses[0]==='basic') {
      calls=0;
      const updated=await runGlucosePipeline(validateInput({question,entries:[...records,{...records[0],glucose:200}]}),client);
      assert.equal(updated.analysis.sample.average,150);
    }
  }
  let clarifications=0;
  const clarified=await runGlucosePipeline(validateInput({question:'What insulin dose?',entries:records}),{responses:{create:async()=>{
    clarifications++;
    return {status:'completed',output_text:JSON.stringify({...plan,analyses:[],clarification:'Please consult a qualified healthcare professional for dosing decisions.'})};
  }}});
  assert.equal(clarifications,1);
  assert.ok(clarified.answer.includes('healthcare'));
  for(const [status,code,expected] of [[401,'invalid_api_key','invalid_key'],[429,'insufficient_quota','credits_exhausted'],[429,'rate_limit_exceeded','rate_limited'],[500,'server_error','api_failure']]){
    assert.equal(publicError(new OpenAI.APIError(status,{code},'private',new Headers())).code,expected);
  }
  const {POST}=require('../src/app/api/glucose-qa/route.ts');
  const request=(body,origin)=>new Request('http://localhost:3000/api/glucose-qa',{method:'POST',headers:origin?{origin}:{},body:JSON.stringify(body)});
  assert.equal((await POST(request({question:'?',entries:[]}))).status,200);
  assert.equal((await POST(request({question:'?',entries:[]},'https://example.com'))).status,403);
  assert.equal((await POST(request({question:'',entries:[]}))).status,400);
  assert.equal((await (await POST(request({question:'?',entries:records}))).json()).error.code,'not_configured');
  console.log('PASS mocked routing for seven question types, evidence payloads, updated entries, clarification, request validation and API errors with zero paid calls');
})().catch(e=>{console.error(e);process.exitCode=1;});
