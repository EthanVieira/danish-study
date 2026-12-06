// Validates the level files against the structure the tracker (site/index.html) parses,
// and checks the things a renumbering or a resource swap tends to break.
// Run: node site/validate.js            (all six level files)
//      node site/validate.js 01-A1.md   (one file)
// Exit code 1 on structural errors (bad or duplicate IDs, unknown tags, dangling step references).
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const ALL = ['01-A1.md', '02-A2.md', '03-B1.md', '04-B2.md', '05-C1.md', '06-C2.md'];
const args = process.argv.slice(2).filter(a => !a.startsWith('--'));
const verbose = process.argv.includes('--verbose');
const files = args.length ? args : ALL;
const stepRe = /^- \[[ xX]\] \*\*([A-C][12]-\d{3,4}[a-z]?)\*\*\s*(.*)$/;
const TYPES = ['Setup', 'Study', 'Drill', 'Input', 'Produce', 'Culture', 'Check', 'Habit'];
const EFFORTS = ['Casual', 'Focused', 'Deep'];

function parseMinutes(tag) {
  if (!tag) return 0;
  const m = tag.match(/(\d+(?:[.,]\d+)?)\s*(min|h)\b/i); if (!m) return 0;
  let v = parseFloat(m[1].replace(',', '.')); if (m[2].toLowerCase() === 'h') v *= 60;
  const x = tag.match(/[×x]\s*(\d+)/); if (x) v *= parseInt(x[1], 10);
  return Math.round(v);
}

function parse(file) {
  const text = fs.readFileSync(path.join(root, file), 'utf8');
  const lines = text.split(/\r?\n/);
  const code = (file.match(/0\d-([A-C][12])\.md$/) || [])[1];
  const errors = [], warns = [];
  let mode = 'intro', block = null, week = null, step = null, title = '';
  const steps = [], blocks = [], appendices = [];
  let timeLine = '', goalLine = false, patterns = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]; let m;
    if (!title && (m = line.match(/^# (.*)/))) { title = m[1]; continue; }
    if (/^\*\*Time:\*\*/.test(line)) timeLine = line;
    if (/^\*\*Goal at exit:\*\*/.test(line)) goalLine = true;
    if ((m = line.match(/^## Appendix ([A-Z]):\s*(.*)/))) { step = null; mode = 'app'; appendices.push(m[1]); continue; }
    if (mode === 'app') continue;
    if (/^## Patterns\b/.test(line)) { step = null; mode = 'patterns'; patterns = true; continue; }
    if (mode === 'patterns' && !/^## /.test(line)) continue;
    if ((m = line.match(/^## (.*)/))) { step = null; mode = 'block'; block = { title: m[1].trim(), weeks: [] }; blocks.push(block); week = null; continue; }
    if ((m = line.match(/^### (.*)/))) {
      step = null;
      if (!block) { errors.push('line ' + (i + 1) + ': ### heading before any ## block'); continue; }
      week = { title: m[1].trim(), steps: [], stated: null, line: i + 1 }; block.weeks.push(week); continue;
    }
    if (mode === 'block' && week && !week.steps.length && (m = line.match(/^About ([\d.,½]+)\s*h of (?:timed )?steps/))) {
      week.stated = parseFloat(m[1].replace(',', '.').replace('½', '.5'));
    }
    if (mode === 'block' && (m = line.match(stepRe))) {
      let rest = m[2], tags = []; const t = rest.match(/^\[([^\]]+)\]\s*(.*)$/);
      if (t) { tags = t[1].split('·').map(s => s.trim()); rest = t[2]; }
      const type = tags.length ? tags[0] : (/Milestone/.test(rest) ? 'Milestone' : 'Step');
      const effort = tags.find(x => EFFORTS.includes(x)) || '';
      const timeTag = tags.find(x => /\d/.test(x)) || '';
      const minutes = parseMinutes(timeTag);
      step = { id: m[1], title: rest.trim(), type, effort, minutes, body: [], line: i + 1 };
      if (!week) { week = { title: '', steps: [], stated: null }; block.weeks.push(week); }
      week.steps.push(step); steps.push(step);
      if (type !== 'Milestone' && !TYPES.includes(type)) errors.push('line ' + (i + 1) + ' ' + step.id + ': unknown type tag "' + type + '"');
      if (type !== 'Check' && type !== 'Milestone' && !effort) warns.push(step.id + ': no effort tag');
      if (type !== 'Check' && type !== 'Milestone' && !minutes) warns.push(step.id + ': no time tag');
      continue;
    }
    if (step && /^\s+\S/.test(line)) { step.body.push(line); continue; }
    if (step && line.trim() === '') { const nx = lines[i + 1] || ''; if (/^\s+\S/.test(nx)) { step.body.push(''); continue; } step = null; continue; }
    if (mode === 'block' && /^- \[/.test(line)) errors.push('line ' + (i + 1) + ': step line does not match "- [ ] **XX-NNNN** [Type · Effort · N min] Title"');
  }
  if (!code) errors.push('file name must be like 01-A1.md');
  if (!title) errors.push('missing "# Level ..." title');
  if (!goalLine) errors.push('missing "**Goal at exit:**" line');
  if (!timeLine) errors.push('missing "**Time:**" line');
  if (!patterns) warns.push('no "## Patterns" section');
  // ids: unique, in this level, consecutive (a letter suffix continues the number before it)
  const seen = new Set(); let expect = 1;
  steps.forEach(s => {
    if (seen.has(s.id)) errors.push('duplicate id ' + s.id); seen.add(s.id);
    if (code && !s.id.startsWith(code + '-')) errors.push('id ' + s.id + ' does not belong to level ' + code);
    const n = parseInt(s.id.split('-')[1], 10), suffix = /[a-z]$/.test(s.id);
    if (suffix) { if (n !== expect - 1) errors.push('id ' + s.id + ' out of sequence'); }
    else { if (n !== expect) errors.push('id ' + s.id + ' out of sequence (expected ' + code + '-' + String(expect).padStart(4, '0') + ')'); expect = n + 1; }
  });
  steps.forEach(s => {
    const body = s.body.join('\n');
    if (s.type === 'Check') {
      if (!/Pass if|Pass:|Same criteria|Criteria as|If any part failed/.test(body + ' ' + s.title)) warns.push(s.id + ' (Check): no "Pass if:" line');
    } else if (s.type !== 'Milestone' && s.body.length && !/Done when:/.test(body)) warns.push(s.id + ': body without a "Done when:" line');
  });
  // stated step count in the Time line
  const sm = timeLine.match(/([\d,]+) (?:numbered )?steps/);
  if (sm && parseInt(sm[1].replace(/,/g, ''), 10) !== steps.length) warns.push('Time line says ' + sm[1] + ' steps; the file has ' + steps.length);
  // stated week hours against the sum of the week's time tags
  blocks.forEach(b => b.weeks.forEach(w => {
    if (w.stated == null) return;
    const h = w.steps.reduce((a, s) => a + s.minutes, 0) / 60;
    if (Math.abs(h - w.stated) > 0.75) warns.push(w.title + ': intro says about ' + w.stated + ' h of steps; the time tags add up to ' + h.toFixed(1) + ' h');
  }));
  return { file, code, title, text, lines, steps, blocks, appendices, errors, warns, timeLine };
}

const parsedAll = ALL.filter(f => fs.existsSync(path.join(root, f))).map(parse);
const allIds = new Set(); parsedAll.forEach(p => p.steps.forEach(s => allIds.add(s.id)));
let failed = false;
const extra = ['README.md'].filter(f => fs.existsSync(path.join(root, f)));
function danglingRefs(text, label, out) {
  const re = /\b([A-C][12]-\d{4}[a-z]?)\b/g; let m; const miss = new Set();
  while ((m = re.exec(text))) if (!allIds.has(m[1])) miss.add(m[1]);
  miss.forEach(id => out.push(label + ': reference to ' + id + ', which is not a step'));
}
parsedAll.filter(p => files.includes(p.file)).forEach(p => {
  danglingRefs(p.text, p.file, p.errors);
  const byType = {}; p.steps.forEach(s => { byType[s.type] = (byType[s.type] || 0) + 1; });
  const minutes = p.steps.reduce((a, s) => a + s.minutes, 0);
  console.log('\n' + p.file + '  ' + p.title);
  console.log('  steps: ' + p.steps.length + '  (' + Object.entries(byType).map(([k, v]) => k + ' ' + v).join(', ') + ')');
  console.log('  timed steps: ' + (minutes / 60).toFixed(1) + ' h   appendices: ' + p.appendices.join(''));
  if (verbose) p.blocks.forEach(b => console.log('    ' + b.title + ': ' + b.weeks.filter(w => w.title).map(w => w.title.replace(/^Week (\d+).*/, 'W$1') + ' ' + w.steps.length + ' steps/' + (w.steps.reduce((a, s) => a + s.minutes, 0) / 60).toFixed(1) + 'h').join(', ')));
  if (p.warns.length) { console.log('  WARNINGS (' + p.warns.length + '):'); p.warns.slice(0, 60).forEach(w => console.log('    ' + w)); if (p.warns.length > 60) console.log('    ... ' + (p.warns.length - 60) + ' more'); }
  if (p.errors.length) { failed = true; console.log('  ERRORS (' + p.errors.length + '):'); p.errors.slice(0, 60).forEach(e => console.log('    ' + e)); if (p.errors.length > 60) console.log('    ... ' + (p.errors.length - 60) + ' more'); }
  else console.log('  OK');
});
if (!args.length) extra.forEach(f => { const out = []; danglingRefs(fs.readFileSync(path.join(root, f), 'utf8'), f, out); if (out.length) { failed = true; console.log('\n' + f + ' ERRORS:'); out.forEach(e => console.log('    ' + e)); } });
// the tracker pins the step that starts each daily
const html = path.join(__dirname, 'index.html');
if (!args.length && fs.existsSync(html)) {
  const src = fs.readFileSync(html, 'utf8'); const re = /from:'([A-C][12]-\d{4}[a-z]?)'/g; let m;
  while ((m = re.exec(src))) {
    const s = parsedAll.flatMap(p => p.steps).find(x => x.id === m[1]);
    if (!s) { failed = true; console.log('\nsite/index.html: HABITS points at ' + m[1] + ', which is not a step'); }
    else if (s.type !== 'Habit') { failed = true; console.log('\nsite/index.html: HABITS points at ' + m[1] + ', which is not a Habit step'); }
  }
}
process.exit(failed ? 1 : 0);
