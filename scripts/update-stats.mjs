// Fills assets/stats-template.svg with live GitHub numbers and writes assets/stats.svg.
// Runs in a GitHub Action every day (no packages needed, Node 20+).
import { readFile, writeFile } from 'node:fs/promises';

const USER = process.env.GH_USER || 'HimadriNag';
const TOKEN = process.env.GITHUB_TOKEN;

async function gql(query, variables = {}) {
  const res = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: { Authorization: `bearer ${TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, variables })
  });
  const json = await res.json();
  if (json.errors) throw new Error(JSON.stringify(json.errors));
  return json.data;
}

if (process.env.PLACEHOLDER) { await writeFile('assets/stats.svg', fill(await readFile('assets/stats-template.svg', 'utf8'), { commits: '—', prs: '—', oss_merged: '—', issues: '—', repos: '—', updated: 'soon' })); process.exit(0); }

// account info, totals and open-source pull requests (PRs to repos you don't own)
const base = await gql(`query($login: String!, $oss: String!, $ossMerged: String!) {
  user(login: $login) {
    createdAt
    pullRequests { totalCount }
    issues { totalCount }
    repositoriesContributedTo(contributionTypes: [COMMIT, PULL_REQUEST, ISSUE, REPOSITORY], includeUserRepositories: true) { totalCount }
  }
  oss: search(query: $oss, type: ISSUE) { issueCount }
  ossMerged: search(query: $ossMerged, type: ISSUE) { issueCount }
}`, { login: USER, oss: `author:${USER} is:pr -user:${USER}`, ossMerged: `author:${USER} is:pr is:merged -user:${USER}` });

// all-time commits: GitHub only gives one year at a time, so add up every year
let commits = 0;
const start = new Date(base.user.createdAt).getUTCFullYear();
for (let y = start; y <= new Date().getUTCFullYear(); y++) {
  const d = await gql(`query($login: String!, $from: DateTime!, $to: DateTime!) {
    user(login: $login) { contributionsCollection(from: $from, to: $to) { totalCommitContributions restrictedContributionsCount } }
  }`, { login: USER, from: `${y}-01-01T00:00:00Z`, to: `${y}-12-31T23:59:59Z` });
  const c = d.user.contributionsCollection;
  commits += c.totalCommitContributions + c.restrictedContributionsCount;
}

const numbers = {
  commits,
  prs: base.user.pullRequests.totalCount,
  oss_merged: base.ossMerged.issueCount,
  issues: base.user.issues.totalCount,
  repos: base.user.repositoriesContributedTo.totalCount,
  updated: new Date().toISOString().slice(0, 10)
};
console.log(numbers);

await writeFile('assets/stats.svg', fill(await readFile('assets/stats-template.svg', 'utf8'), numbers));

// The template has no fonts: letters are drawn as shapes. Each number slot is
// drawn here from the glyph shapes stored at the end of the template.
function fill(svg, values) {
  const G = JSON.parse(svg.match(/<!--GLYPHS (.*?) -->/s)[1]);
  svg = svg.replace(/<!--GLYPHS .*? -->/s, '');
  for (const [k, v] of Object.entries(values)) svg = svg.replaceAll(`{{${k}}}`, String(v));   // the text read out by screen readers
  const slot = /<g data-slot="(\w+)" data-font="(\w+)" data-size="([\d.]+)" data-x="([\d.-]+)" data-y="([\d.-]+)" data-anchor="(\w+)" data-pre="([^"]*)"([^>]*)><\/g>/g;
  return svg.replace(slot, (m, key, fk, size, x, y, anchor, pre, rest) => {
    const v = values[key];
    const text = pre + (typeof v === 'number' ? v.toLocaleString('en-US') : String(v));
    const f = G[fk], s = size / f.upm;
    const glyphs = [...text].map(c => f.g[c] || f.g['-']);
    const w = glyphs.reduce((t, g) => t + g[1] * s, 0);
    let cx = +x - (anchor === 'middle' ? w / 2 : anchor === 'end' ? w : 0);
    let out = '';
    for (const g of glyphs) { out += `<path d="${g[0]}" transform="translate(${cx.toFixed(2)} ${y}) scale(${s.toFixed(5)} ${(-s).toFixed(5)})"/>`; cx += g[1] * s; }
    return `<g${rest}>${out}</g>`;
  });
}
