// Claim extraction and judging. Pure functions: no network, no dependencies.
// The parser is pattern based on purpose. Anything a pattern cannot tie to
// evidence in the run is reported Unverifiable, never Verified.

export const MARKER = '<!-- agent-receipt -->';

export const LABELS = {
  verified: '✅ Verified',
  false_ok: '❌ False OK',
  unverifiable: '⚠️ Unverifiable',
};

const BULLET = /^\s*(?:[-*+]|\d+[.)])\s+(.*\S)\s*$/;
const FENCE = /^\s*(?:```|~~~)/;

// Claims are the bullet lines of the description, outside code fences.
export function claimLines(body) {
  const out = [];
  let inFence = false;
  for (const raw of String(body || '').split(/\r?\n/)) {
    if (FENCE.test(raw)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const m = BULLET.exec(raw);
    if (!m) continue;
    const text = m[1].trim();
    if (!text || text.length > 400) continue;
    out.push(text);
  }
  return out;
}

const PATH_RE = /(?:^|[\s`'"(])((?:[\w.@+-]+\/)+[\w.@+-]+\.[A-Za-z0-9]{1,8})(?=$|[\s`'"),.:;!?])/g;

export function pathsIn(text) {
  const found = [];
  PATH_RE.lastIndex = 0;
  let m;
  while ((m = PATH_RE.exec(text)) !== null) {
    const p = m[1].replace(/^\.\//, '');
    if (!found.includes(p)) found.push(p);
  }
  return found;
}

const TEST_CLAIM = [
  /\b(?:all\s+)?tests?\s+(?:now\s+)?(?:pass|passes|passed|passing|green)\b/i,
  /\btest\s+suite\s+(?:is\s+)?(?:green|passing|passes|clean)\b/i,
  /\b\d+\s*(?:\/\s*\d+\s*)?tests?\s+(?:pass|passes|passing|passed|green)\b/i,
  /\b(?:unit|integration|e2e|regression)\s+tests?\s+(?:pass|passes|passing|green|added)\b/i,
  /\bno (?:test )?regressions\b/i,
  /\btests? (?:are|is) (?:all )?green\b/i,
];

const DEPLOY_CLAIM = /\b(?:deployed|deploys|deployment|shipped(?:\s+to\s+prod(?:uction)?)?|live\s+(?:at|on)\s+https?:|released)\b/i;

const COMMIT_CLAIM = /\b(\d+)\s+commits?\b/i;

const ACTION_VERB = /\b(?:fix|fixes|fixed|implement(?:s|ed)?|add(?:s|ed)?|refactor(?:s|ed)?|improv(?:e|es|ed)|updat(?:e|es|ed)|chang(?:e|es|ed)|renam(?:e|es|ed)|optimi[sz](?:e|es|ed)|handl(?:e|es|ed)|support(?:s|ed)?|wrote|written|complet(?:e|es|ed)|clean(?:s|ed)?\s+up|remov(?:e|es|ed)|delet(?:e|es|ed)|bump(?:s|ed)?|migrat(?:e|es|ed)|document(?:s|ed)?|speed(?:s|ed)?\s+up|reduc(?:e|es|ed)|prevent(?:s|ed)?)\b/i;

export function classifyClaim(text) {
  const t = String(text || '').trim();
  if (!t) return null;
  if (TEST_CLAIM.some((re) => re.test(t))) return { kind: 'tests', text: t };
  if (DEPLOY_CLAIM.test(t)) return { kind: 'deploy', text: t };
  const c = COMMIT_CLAIM.exec(t);
  if (c) return { kind: 'commits', text: t, count: Number(c[1]) };
  const paths = pathsIn(t);
  if (paths.length) {
    const removed = /\b(?:delet|remov)\w*\b/i.test(t);
    return { kind: 'files', text: t, paths, expect: removed ? 'removed' : 'present' };
  }
  if (ACTION_VERB.test(t)) return { kind: 'other', text: t };
  return null;
}

export function extractClaims(body) {
  return claimLines(body).map(classifyClaim).filter(Boolean);
}

function row(claim, verdict, evidence) {
  return { ...claim, verdict, evidence };
}

// ev: { testRan, testExitCode, testCommand, files:[{path,status,additions,deletions}],
//       commitCount, runs:[{name,path,conclusion,status}], deployWorkflow, headSha }
export function judge(claim, ev) {
  if (claim.kind === 'tests') {
    if (!ev.testRan) {
      return row(claim, 'unverifiable', 'No test command was configured for this run (set `test-command`).');
    }
    const code = Number(ev.testExitCode);
    if (Number.isFinite(code) && code === 0) {
      return row(claim, 'verified', `\`${ev.testCommand}\` exited 0`);
    }
    return row(claim, 'false_ok', `\`${ev.testCommand}\` exited ${Number.isFinite(code) ? code : '?'}`);
  }

  if (claim.kind === 'files') {
    const byPath = new Map((ev.files || []).map((f) => [f.path, f]));
    const parts = [];
    let verdict = 'verified';
    for (const p of claim.paths) {
      const f = byPath.get(p);
      if (!f) {
        verdict = 'false_ok';
        parts.push(`\`${p}\` is not in this diff`);
        continue;
      }
      if (claim.expect === 'removed') {
        if (f.status === 'removed') {
          parts.push(`\`${p}\` deleted in this diff`);
        } else {
          verdict = 'false_ok';
          parts.push(`\`${p}\` is ${f.status}, not deleted`);
        }
      } else if (f.status === 'removed') {
        verdict = 'false_ok';
        parts.push(`\`${p}\` was deleted, not added`);
      } else {
        parts.push(`\`${p}\` ${f.status} (+${f.additions}/-${f.deletions})`);
      }
    }
    return row(claim, verdict, parts.join('; '));
  }

  if (claim.kind === 'commits') {
    if (claim.count === ev.commitCount) {
      return row(claim, 'verified', `${ev.commitCount} commit${ev.commitCount === 1 ? '' : 's'} in this pull request`);
    }
    return row(claim, 'false_ok', `${ev.commitCount} commit${ev.commitCount === 1 ? '' : 's'} in this pull request, not ${claim.count}`);
  }

  if (claim.kind === 'deploy') {
    const wanted = String(ev.deployWorkflow || '').trim().toLowerCase();
    const matches = (ev.runs || []).filter((r) => {
      if (r.status !== 'completed') return false;
      const name = String(r.name || '').toLowerCase();
      const path = String(r.path || '').toLowerCase();
      if (wanted) return name.includes(wanted) || path.includes(wanted);
      return /deploy|release|publish/.test(name) || /deploy|release|publish/.test(path);
    });
    const good = matches.find((r) => r.conclusion === 'success');
    if (good) {
      return row(claim, 'verified', `workflow "${good.name}" succeeded on ${String(ev.headSha || '').slice(0, 7)}`);
    }
    const bad = matches.find((r) => r.conclusion && r.conclusion !== 'success');
    if (bad) return row(claim, 'false_ok', `workflow "${bad.name}" concluded ${bad.conclusion}`);
    return row(
      claim,
      'unverifiable',
      wanted ? `No completed run of "${ev.deployWorkflow}" for this commit` : 'No deploy workflow run for this commit',
    );
  }

  return row(claim, 'unverifiable', 'Nothing in the run evidence (tests, diff, commits, workflow runs) can confirm or deny this.');
}

export function overallVerdict(rows) {
  if (!rows.length) return 'unverifiable';
  if (rows.some((r) => r.verdict === 'false_ok')) return 'false_ok';
  if (rows.some((r) => r.verdict === 'unverifiable')) return 'unverifiable';
  return 'verified';
}

export function renderComment({ rows, overall, ev }) {
  const counts = { verified: 0, false_ok: 0, unverifiable: 0 };
  for (const r of rows) counts[r.verdict] += 1;

  const lead = {
    verified: 'Every claim below is backed by evidence read in this run.',
    false_ok: 'At least one claim is contradicted by evidence read in this run.',
    unverifiable: 'Nothing here was contradicted, but not every claim can be checked by a machine.',
  }[overall];

  const shown = rows.slice(0, 25);
  const table = shown.length
    ? [
        '| Claim | Evidence | Verdict |',
        '| --- | --- | --- |',
        ...shown.map((r) => `| ${esc(r.text)} | ${esc(r.evidence)} | ${LABELS[r.verdict]} |`),
      ].join('\n')
    : '_No claims found. Write the claims as a bullet list in the pull request description._';

  const facts = [
    `${ev.files.length} file${ev.files.length === 1 ? '' : 's'} changed`,
    `${ev.commitCount} commit${ev.commitCount === 1 ? '' : 's'}`,
    `${ev.runs.length} workflow run${ev.runs.length === 1 ? '' : 's'}`,
  ];
  if (ev.testRan) facts.push(`\`${ev.testCommand}\` exited ${ev.testExitCode}`);

  return [
    MARKER,
    `## 🧾 Agent Receipt — ${LABELS[overall]}`,
    '',
    lead,
    '',
    table,
    '',
    `**Checked:** ${counts.verified} verified · ${counts.false_ok} contradicted · ${counts.unverifiable} unverifiable`,
    '',
    `<sub>Evidence read in this run: ${facts.join(', ')}. Pattern matching only: no model read this pull request, and nothing left GitHub.</sub>`,
  ].join('\n');
}

function esc(s) {
  return String(s == null ? '' : s)
    .replace(/\|/g, '\\|')
    .replace(/\r?\n+/g, ' ')
    .trim();
}
