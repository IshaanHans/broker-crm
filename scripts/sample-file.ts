/**
 * Writes the example import file, data/leads.csv, and the same leads as src/data/leads.json for
 * the tests: the app's own 120 sample leads, with their dates fixed as of 14 Dec 2026.
 * Run: npm run sample:file
 */
import { writeFileSync } from 'node:fs';
import { leadsToCsv } from '../shared/csv';
import { generateSampleLeads } from '../shared/sampleLeads';

const leads = generateSampleLeads({ asOf: new Date(2026, 11, 14) });
writeFileSync(new URL('../data/leads.csv', import.meta.url), leadsToCsv(leads));
writeFileSync(new URL('../src/data/leads.json', import.meta.url), JSON.stringify(leads, null, 2) + '\n');
console.log(`Wrote ${leads.length} leads to data/leads.csv and src/data/leads.json.`);
