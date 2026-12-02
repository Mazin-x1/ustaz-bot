// Offline tests: PDF ingestion, retrieval, intent detection, formatting. No network needed.
const assert = require('assert');
const { ingest, search, section, md2html, detectIntent } = require('./bot.js');
(async () => {
  const txt = Buffer.from(('Chapter 1: Firewalls\n\nA firewall filters network traffic using rules. '.repeat(30) + '\n\nChapter 2: Encryption\n\nSymmetric encryption uses one shared key. '.repeat(30)));
  const b = await ingest(txt, 'sec.txt');
  assert(b.chunks.length > 2);
  assert(/Encryption/.test(search(b, 'symmetric key encryption')[0].text));
  assert(section(b, 1).chunks.length > 0);
  assert.equal(detectIntent('اختبرني'), 'quiz'); assert.equal(detectIntent('كمل'), 'study'); assert.equal(detectIntent('what is a firewall?'), null);
  assert(md2html('**hi** <x>').includes('<b>hi</b>') && md2html('<x>').includes('&lt;x&gt;'));
  console.log('all tests passed');
})();
