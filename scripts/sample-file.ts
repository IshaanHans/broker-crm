/**
 * Writes the example import file, data/leads.csv, and the same leads as src/data/leads.json for
 * the tests. 100 generated leads with fixed dates (as of 14 Dec 2026) and a different seed from
 * the app's own sample, so importing it visibly changes the data. Run: npm run sample:file
 */
import { writeFileSync } from 'node:fs';
import { leadsToCsv } from '../shared/csv';
import { generateSampleLeads } from '../shared/sampleLeads';

const leads = generateSampleLeads({ count: 100, asOf: new Date(2026, 11, 14), seed: 1214 });
writeFileSync(new URL('../data/leads.csv', import.meta.url), leadsToCsv(leads));
writeFileSync(new URL('../src/data/leads.json', import.meta.url), JSON.stringify(leads, null, 2) + '\n');
console.log(`Wrote ${leads.length} leads to data/leads.csv and src/data/leads.json.`);
