import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {normalizeRules,matchProfile,buildArtifacts} from './core.js';
const rules=normalizeRules([{domain:'https://example.com/a',profile:'us'},{domain:'jp.example.com',profile:'jp'},{domain:'real.example.com',profile:'default'}]);
assert.equal(matchProfile('x.jp.example.com',rules),'jp');
assert.equal(matchProfile('real.example.com',rules),'default');
assert.equal(matchProfile('other.test',rules),'default');
assert.equal(matchProfile('notexample.com',rules),'default');
assert.throws(()=>normalizeRules([{domain:'a.test',profile:'us'},{domain:'a.test',profile:'jp'}]));
assert.throws(()=>normalizeRules([{domain:'a.test',profile:'bogus'}]));
assert.throws(()=>normalizeRules([{domain:'a.test/path',profile:'us'}]));
const artifacts=buildArtifacts(rules);
assert.equal(artifacts.scripts.length,2);assert.equal(artifacts.network.length,4);
const parent=artifacts.scripts.find(s=>s.matches.includes('*://example.com/*'));
assert(parent.excludeMatches.includes('*://real.example.com/*'));
assert(parent.excludeMatches.includes('*://*.jp.example.com/*'));
assert(artifacts.scripts.every(s=>s.runAt==='document_start'&&s.world==='MAIN'&&s.persistAcrossSessions));
for(const profile of ['us','jp']){
 const context=vm.createContext({});
 vm.runInContext('class Navigator{};globalThis.navigator=new Navigator()',context);
 vm.runInContext(fs.readFileSync(new URL('./engine.js',import.meta.url),'utf8'),context);
 vm.runInContext(fs.readFileSync(new URL('./'+profile+'.js',import.meta.url),'utf8'),context);
 const evaluate=code=>vm.runInContext(code,context);
 assert.equal(evaluate('navigator.language'),profile==='us'?'en-US':'ja-JP');
 assert.equal(evaluate('Intl.DateTimeFormat().resolvedOptions().timeZone'),profile==='us'?'America/New_York':'Asia/Tokyo');
 assert.equal(evaluate('new Intl.DateTimeFormat("en",{timeZone:"UTC"}).resolvedOptions().timeZone'),'UTC');
 assert.equal(evaluate('new Date("2026-01-15T12:00:00Z").getTimezoneOffset()'),profile==='us'?300:-540);
 assert.equal(evaluate('new Date("2026-07-15T12:00:00Z").getTimezoneOffset()'),profile==='us'?240:-540);
 assert.equal(evaluate('new Date("2026-01-15T12:00:00Z").getHours()'),profile==='us'?7:21);
 assert.equal(evaluate('new Date("2026-01-15T23:00:00Z").getDate()'),profile==='us'?15:16);
 assert.equal(evaluate('new Date(NaN).toLocaleString()'),'Invalid Date');
 assert(evaluate('Number.isNaN(new Date(NaN).getHours())'));
 assert.equal(evaluate('new Date("2026-01-15T12:00:00Z").toLocaleTimeString("en-GB",{hour12:false})'),profile==='us'?'07:00:00':'21:00:00');
}
JSON.parse(fs.readFileSync(new URL('./manifest.json',import.meta.url)));
console.log('PASS: domain validation, longest-match rules, default exclusions, early persistent scripts, US/JP locales, explicit timezone, DST, date rollover, invalid dates.');

// Regex matching and actual early-injection payload.
const {requestPattern}=await import('./core.js');
const google=String.raw`^(?:[a-z0-9-]+\.)*google\.(?:com|co\.jp|co\.uk|com\.au|de|fr|ca)$`;
const regexRules=normalizeRules([{type:'regex',domain:google,profile:'us'},{type:'domain',domain:'accounts.google.com',profile:'default'},{type:'regex',domain:String.raw`(?:[a-z0-9-]+\.)*example\.org`,profile:'jp'}]);
for(const host of ['google.com','mail.google.com','www.google.co.jp','maps.google.co.uk','google.de'])assert.equal(matchProfile(host,regexRules),'us',host);
for(const host of ['evilgoogle.com','google.com.evil.test','not-google.com','youtube.com'])assert.equal(matchProfile(host,regexRules),'default',host);
assert.equal(matchProfile('accounts.google.com',regexRules),'default');
assert.equal(matchProfile('EXAMPLE.ORG',regexRules),'jp');
assert.throws(()=>normalizeRules([{type:'regex',domain:'[',profile:'us'}]));
const compiled=buildArtifacts(regexRules,fs.readFileSync(new URL('./engine.js',import.meta.url),'utf8'));
assert.equal(compiled.mode,'regex');assert.equal(compiled.network[0].action.type,'allow');
const filter=new RegExp(requestPattern(regexRules.find(r=>r.type==='regex'&&r.profile==='us')),'i');
assert(filter.test('https://mail.google.co.jp:8443/path'));
assert(!filter.test('https://google.com.evil.test/'));
assert(!filter.test('https://evil.test/google.com/'));
for(const [host,expected] of [['www.google.co.jp','en-US'],['example.org','ja-JP'],['accounts.google.com','original'],['google.com.evil.test','original']]){
 const context=vm.createContext({location:{hostname:host}});
 vm.runInContext('class Navigator{};Navigator.prototype.language="original";globalThis.navigator=new Navigator()',context);
 vm.runInContext(compiled.scripts[0].js[0].code,context);
 assert.equal(vm.runInContext('navigator.language',context),expected,host);
}
console.log('PASS: Google domain whitelist, hostile lookalikes, domain exclusion, generated document_start payload, regex network URL boundaries.');

// Exercise background save, mode migration, validation and rollback through mocked Chrome APIs.
let messageHandler;let state={rules:[]},scripts=[],userScripts=[],network=[];
let userEnabled=true,failNetwork=false;
const clone=value=>structuredClone(value);
globalThis.chrome={
 runtime:{id:'test-extension',getURL:p=>p,onInstalled:{addListener(){}},onStartup:{addListener(){}},onMessage:{addListener(fn){messageHandler=fn;}}},
 storage:{local:{async get(){return clone(state);},async set(v){Object.assign(state,clone(v));},async remove(key){delete state[key];}}},
 action:{async setBadgeText(){}},
 scripting:{async getRegisteredContentScripts(){return clone(scripts);},async unregisterContentScripts(){scripts=[];},async registerContentScripts(v){scripts=clone(v);}},
 userScripts:{async getScripts(){if(!userEnabled)throw Error('not enabled');return clone(userScripts);},async unregister(){userScripts=[];},async register(v){userScripts=clone(v);}},
 declarativeNetRequest:{async isRegexSupported({regex}){return {isSupported:!regex.includes('(?='),reason:'syntaxError'};},async getDynamicRules(){return clone(network);},async updateDynamicRules({addRules}){if(failNetwork){failNetwork=false;throw Error('simulated network failure');}network=clone(addRules);}}
};
globalThis.fetch=async()=>({text:async()=>fs.readFileSync(new URL('./engine.js',import.meta.url),'utf8')});
await import('./background.js');
const save=rules=>new Promise(resolve=>messageHandler({type:'saveRules',rules},{id:'test-extension'},resolve));
assert((await save([{domain:'example.com',profile:'us'}])).ok);
assert.equal(scripts.length,1);assert.equal(userScripts.length,0);
userEnabled=false;
assert.equal((await save(regexRules)).ok,false);assert.equal(scripts.length,1);
userEnabled=true;
assert((await save(regexRules)).ok);assert.equal(scripts.length,0);assert.equal(userScripts.length,1);
const savedState=clone(state),savedNetwork=clone(network),savedUserScripts=clone(userScripts);
assert.equal((await save([{type:'regex',domain:'google(?=x)',profile:'us'}])).ok,false);
assert.deepEqual(state,savedState);
failNetwork=true;
assert.equal((await save([{domain:'example.org',profile:'jp'}])).ok,false);
assert.deepEqual(state,savedState);assert.deepEqual(network,savedNetwork);assert.deepEqual(userScripts,savedUserScripts);
assert((await save([])).ok);assert.equal(scripts.length,0);assert.equal(userScripts.length,0);assert.equal(network.length,0);
console.log('PASS: background save, permission errors, regex API validation, domain-to-regex migration, failure rollback, clear rules.');
