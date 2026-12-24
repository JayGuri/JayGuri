// Rebuilds the parts of README.md between <!-- name:start --> and <!-- name:end -->
// and the pictures in assets/. Text outside those markers is left alone.
//
// The words come from the portfolio's lib/content.js, so a change to the site
// reaches this page within a day. Everything is made before anything is written:
// if a source fails or changes shape, this stops and the last good page stays up.
//
//   node scripts/update.mjs          rebuild
//   node scripts/update.mjs --links  only check that every link still opens
import { mkdtemp, readFile, writeFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { pathToFileURL } from 'node:url';

const USER = 'JayGuri';
const SITE = 'https://guridev.vercel.app';
const SITE_REPO = `https://raw.githubusercontent.com/${USER}/guridev/main`;
const ASSETS = `https://raw.githubusercontent.com/${USER}/${USER}/main/assets`;
const TOKEN = process.env.GITHUB_TOKEN;
const root = new URL('../', import.meta.url);

async function get(url, options = {}) {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(90_000), ...options });
      if (res.ok || attempt === 3) return res;
    } catch (error) {
      if (attempt === 3) throw new Error(`${url}: ${error.cause?.code ?? error.message}`);
    }
    await new Promise((done) => setTimeout(done, attempt * 3000));
  }
}
async function need(url, options) {
  const res = await get(url, options);
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  return res;
}

// ── Links ───────────────────────────────────────────────────────────────────
if (process.argv.includes('--links')) {
  const page = await readFile(new URL('README.md', root), 'utf8');
  // Not the view counter: opening it would count as a view.
  const links = [...new Set(page.match(/https?:\/\/[^\s)"'<>]+/g))].filter((url) => !url.includes('komarev.com'));
  // These answer "no" to any script, whether or not the page is there.
  const refuses = [401, 403, 429, 999];
  const results = await Promise.all(links.map(async (url) => {
    const status = await get(url, { headers: { 'user-agent': 'Mozilla/5.0' } }).then((r) => r.status, (e) => e.message);
    return { url, status, ok: (status >= 200 && status < 400) || refuses.includes(status) };
  }));
  for (const { url, status, ok } of results) console.log(ok ? 'ok  ' : 'DEAD', status, url);
  process.exit(results.every((r) => r.ok) ? 0 : 1);
}

// ── Sources ─────────────────────────────────────────────────────────────────
async function siteContent() {
  const dir = await mkdtemp(join(tmpdir(), 'site-'));
  try {
    await writeFile(join(dir, 'package.json'), '{"type":"module"}');
    for (const file of ['content.js', 'site.js']) {
      await writeFile(join(dir, file), await (await need(`${SITE_REPO}/lib/${file}`)).text());
    }
    return await import(pathToFileURL(join(dir, 'content.js')));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

// Every day of the last year, oldest first: [{ date: '2026-12-24', count: 3 }]
async function contributions() {
  if (TOKEN) {
    const query = `{ user(login: "${USER}") { contributionsCollection { contributionCalendar { weeks { contributionDays { date contributionCount } } } } } }`;
    const res = await need('https://api.github.com/graphql', {
      method: 'POST', headers: { authorization: `bearer ${TOKEN}` }, body: JSON.stringify({ query }),
    });
    const { data, errors } = await res.json();
    if (errors) throw new Error(errors[0].message);
    return data.user.contributionsCollection.contributionCalendar.weeks
      .flatMap((week) => week.contributionDays.map((d) => ({ date: d.date, count: d.contributionCount })));
  }
  // Without a token (on your own computer) the public calendar has the same numbers.
  const html = await (await need(`https://github.com/users/${USER}/contributions`)).text();
  const counts = new Map([...html.matchAll(/for="(contribution-day-component-[\d-]+)"[^>]*>(\d+|No) contribution/g)]
    .map(([, id, n]) => [id, Number(n) || 0]));
  return [...html.matchAll(/data-date="([\d-]+)" id="(contribution-day-component-[\d-]+)"/g)]
    .map(([, date, id]) => ({ date, count: counts.get(id) ?? 0 }))
    .sort((a, b) => a.date.localeCompare(b.date));
}

async function recentRepos() {
  const headers = TOKEN ? { authorization: `bearer ${TOKEN}` } : {};
  const repos = await (await need(`https://api.github.com/users/${USER}/repos?per_page=100&sort=pushed`, { headers })).json();
  return repos.filter((r) => !r.fork && !r.archived && r.name !== USER).slice(0, 5);
}

const [content, days, repos, fontFile] = await Promise.all([
  siteContent(), contributions(), recentRepos(), readFile(new URL('scripts/mona-sans.woff2', root)),
]);
const { PERSON, EXPERIENCE, PROJECTS, ABOUT, DESK } = content;
const about = (id) => ABOUT.find((section) => section.id === id);
if (days.length < 360 || !repos.length || PROJECTS.length < 3) throw new Error('A source came back nearly empty.');

// ── Pictures ────────────────────────────────────────────────────────────────
const THEMES = {
  dark: {
    skyTop: '#0B1016', skyLow: '#1D3040', disc: '#E6ECEE', far: '#22384A', bridge: '#8FA6B3', waves: ['#28536A', '#1C3D50', '#132B3A'],
    surface: '#0F1418', edge: '#26313A', text: '#E6ECEE', soft: '#A9B4BA', accent: '#6FD3CF', bar: '#45A8A4', buoy: '#F2C14E', stars: true,
  },
  light: {
    skyTop: '#DCE8EC', skyLow: '#F6E7D3', disc: '#F0A93B', far: '#C3D0D4', bridge: '#57707C', waves: ['#A9CBCF', '#86B4BA', '#639CA4'],
    surface: '#F4F7F8', edge: '#D0DADE', text: '#0F1418', soft: '#46535B', accent: '#156460', bar: '#2A8580', buoy: '#C2410C', stars: false,
  },
};
const xml = (text) => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
const FONT = `@font-face{font-family:Mona;src:url(data:font/woff2;base64,${fontFile.toString('base64')}) format('woff2');font-weight:200 900}
text{font-family:Mona,system-ui,-apple-system,'Segoe UI',sans-serif}`;

function banner(t) {
  const [px, top, deck] = [735, 92, 292];
  const cables = Array.from({ length: 13 }, (_, i) => 26 + i * 17).flatMap((d, i) =>
    [-1, 1].map((side) => `M${px} ${top + 78 - i * 5}L${px + side * d} ${deck}`)).join('');
  const skyline = [[468, 26], [488, 44], [506, 32], [530, 58], [548, 38], [930, 40], [950, 66], [972, 50]]
    .map(([x, h]) => `<rect x="${x}" y="${deck + 14 - h}" width="15" height="${h}"/>`).join('');
  const stars = Array.from({ length: 34 }, (_, i) => // scattered, but the same every time
    `<circle class="star" style="animation-delay:${-(i % 7)}s" cx="${(i * 307) % 1000}" cy="${14 + ((i * 89) % 190)}" r="${0.7 + (i % 3) * 0.4}"/>`).join('');
  const wave = (y, h, i) => {
    const swell = Array.from({ length: 7 }, (_, k) => `q50 ${-h} 100 0t100 0`).join('');
    return `<path class="wave" style="animation-duration:${15 - i * 3}s" fill="${t.waves[i]}" d="M-200 ${y}${swell}V400H-200Z"/>`;
  };
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 380" role="img" aria-label="${xml(PERSON.name)}. ${xml(PERSON.question)}">
<style>${FONT}
@media (prefers-reduced-motion:no-preference){
.wave{animation:drift linear infinite}
.buoy{animation:bob 5s ease-in-out infinite;transform-origin:590px 322px}
.ring{animation:send 3.6s ease-out infinite;transform-origin:590px 254px}
.star{animation:twinkle 7s ease-in-out infinite}
}
@keyframes drift{to{transform:translateX(200px)}}
@keyframes bob{0%,100%{transform:translateY(-3px) rotate(-4deg)}50%{transform:translateY(4px) rotate(4deg)}}
@keyframes send{0%{transform:scale(.3);opacity:0}15%{opacity:.9}100%{transform:scale(1.5);opacity:0}}
@keyframes twinkle{50%{opacity:.25}}</style>
<defs><linearGradient id="sky" x2="0" y2="1"><stop stop-color="${t.skyTop}"/><stop offset=".8" stop-color="${t.skyLow}"/></linearGradient>
<clipPath id="frame"><rect width="1000" height="380" rx="14"/></clipPath></defs>
<g clip-path="url(#frame)"><rect width="1000" height="380" fill="url(#sky)"/>
${t.stars ? `<g fill="#fff" opacity=".8">${stars}</g>` : ''}
<circle cx="890" cy="82" r="30" fill="${t.disc}"/>
<g fill="${t.far}">${skyline}</g>
<g stroke="${t.bridge}" fill="none"><path stroke-width=".9" opacity=".75" d="${cables}"/>
<path stroke-width="5" d="M440 ${deck}H1000"/><path stroke-width="7" stroke-linejoin="round" d="M${px - 20} 340L${px - 13} 215L${px} ${top}L${px + 13} 215L${px + 20} 340"/>
<path stroke-width="4" d="M${px - 13} 215H${px + 13}M500 ${deck}V330M900 ${deck}V330M965 ${deck}V330"/></g>
${wave(312, 14, 0)}
<g transform="translate(36)"><g class="buoy"><g fill="none" stroke="${t.buoy}" stroke-width="2"><circle class="ring" cx="590" cy="254" r="26" opacity=".5"/><circle class="ring" style="animation-delay:-1.8s" cx="590" cy="254" r="26" opacity=".25"/></g>
<path d="M590 256V292" stroke="${t.text}" stroke-width="2.5"/><circle cx="590" cy="254" r="4" fill="${t.buoy}"/>
<path d="M580 292H600L608 320H572Z" fill="${t.buoy}"/><path d="M562 320H618L610 338H570Z" fill="${t.text}"/></g></g>
${wave(332, 16, 1)}${wave(354, 14, 2)}
<text x="52" y="128" font-size="86" font-weight="760" letter-spacing="-2.5" fill="${t.text}">${xml(PERSON.name)}</text>
<text x="56" y="174" font-size="25" font-weight="500" fill="${t.soft}">Full-stack and machine learning</text>
<text x="56" y="228" font-size="25" font-weight="650" fill="${t.accent}">${xml(PERSON.question)}</text>
</g></svg>`;
}

const day = (date, options) => new Date(date).toLocaleDateString('en-GB', { timeZone: 'UTC', ...options });
const total = days.reduce((sum, d) => sum + d.count, 0);
const active = days.filter((d) => d.count).length;
let longest = 0;
days.reduce((run, d) => { const now = d.count ? run + 1 : 0; longest = Math.max(longest, now); return now; }, 0);

function activity(t) {
  const weeks = [];
  for (let i = 0; i < days.length; i += 7) weeks.push(days.slice(i, i + 7));
  const sums = weeks.map((week) => week.reduce((sum, d) => sum + d.count, 0));
  const peak = Math.max(...sums, 1);
  const [left, base, high, step] = [40, 262, 104, 920 / weeks.length];
  const bars = sums.map((n, i) => {
    if (!n) return '';
    const [h, w, x] = [Math.max(3, (n / peak) * high), step - 3, left + i * step];
    const r = Math.min(4, h);
    return `<path d="M${x.toFixed(1)} ${base}v${(r - h).toFixed(1)}q0 ${-r} ${r} ${-r}h${(w - 2 * r).toFixed(1)}q${r} 0 ${r} ${r}v${(h - r).toFixed(1)}z"/>`;
  }).join('');
  const best = sums.indexOf(peak);
  const bestX = Math.min(Math.max(left + (best + 0.5) * step, 70), 910);
  let last = '';
  const months = weeks.map((week, i) => {
    const month = day(week[0].date, { month: 'short' });
    if (month === last) return '';
    last = month;
    // The first is often a sliver of a month, and would run into the next.
    return i === 0 || i > weeks.length - 3 ? '' : `<text x="${(left + i * step).toFixed(1)}" y="286">${month}</text>`;
  }).join('');
  const tile = (x, value, label) => `<text x="${x}" y="68" font-size="42" font-weight="700" fill="${t.text}">${value.toLocaleString('en-US')}</text><text x="${x}" y="94" font-size="17" fill="${t.soft}">${label}</text>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 310" role="img" aria-label="${total} GitHub contributions in the last year, on ${active} days. Longest streak ${longest} days.">
<style>${FONT}</style>
<rect x=".5" y=".5" width="999" height="309" rx="14" fill="${t.surface}" stroke="${t.edge}"/>
${tile(40, total, 'contributions in the last year')}${tile(380, active, 'days with at least one')}${tile(680, longest, 'days, the longest streak')}
<path d="M${left} ${base + 0.5}H960" stroke="${t.edge}"/><g fill="${t.bar}">${bars}</g>
<text x="${bestX.toFixed(1)}" y="${base - high - 10}" font-size="15" text-anchor="middle" fill="${t.soft}">${peak} in a week</text>
<g font-size="15" fill="${t.soft}">${months}</g></svg>`;
}

// The line under the greeting: each one is typed, held, then deleted.
const buoy = EXPERIENCE.find((e) => e.id === 'iitb');
const TYPED = [
  `${buoy.role} @ ${buoy.org}`, 'Full-stack developer', 'Machine learning, and checking it works',
  'Photographer', 'Collector of 50+ cubes', 'Building for fun',
];
function typing(t) {
  const [char, size, mid] = [12.6, 21, 260];
  const steps = []; // [time in ms, line, letters showing]
  let now = 0;
  TYPED.forEach((line, i) => {
    for (let n = 0; n <= line.length; n++, now += 60) steps.push([now, i, n]);
    now += 1700;
    for (let n = line.length - 1; n >= 0; n--, now += 25) steps.push([now, i, n]);
    now += 300;
  });
  const animate = (attribute, frames) => {
    const kept = frames.filter(([, value], k) => !k || value !== frames[k - 1][1]);
    return `<animate attributeName="${attribute}" calcMode="discrete" dur="${now}ms" repeatCount="indefinite" keyTimes="${kept.map(([at]) => +(at / now).toFixed(5)).join(';')}" values="${kept.map(([, value]) => value).join(';')}"/>`;
  };
  const left = (line) => mid - (line.length * char) / 2;
  const text = (line, extra = '') => `<text x="${left(line).toFixed(1)}" y="29" textLength="${(line.length * char).toFixed(1)}"${extra}>${xml(line)}</text>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 520 44" role="img" aria-label="${xml(TYPED.join('. '))}">
<style>text{font:600 ${size}px ui-monospace,SFMono-Regular,Menlo,Consolas,'Liberation Mono',monospace;fill:${t.accent}}
.still{display:none}@media (prefers-reduced-motion:reduce){.typed{display:none}.still{display:inline}}</style>
<g class="still">${text(TYPED[0])}</g><g class="typed">
${TYPED.map((line, i) => `<clipPath id="c${i}"><rect x="${left(line).toFixed(1)}" width="0" height="44">${animate('width', [[0, 0], ...steps.filter((s) => s[1] === i).map(([at, , n]) => [at, +(n * char).toFixed(1)])])}</rect></clipPath>${text(line, ` clip-path="url(#c${i})"`)}`).join('\n')}
<rect y="10" width="2.5" height="25" fill="${t.buoy}">${animate('x', steps.map(([at, i, n]) => [at, +(left(TYPED[i]) + n * char + 2).toFixed(1)]))}</rect></g></svg>`;
}

// A different one each day. Only add a quote you can trace to where it was said.
const QUOTES = [
  ['We can only see a short distance ahead, but we can see plenty there that needs to be done.', 'Alan Turing', 'Computing Machinery and Intelligence, 1950'],
  ['The first principle is that you must not fool yourself, and you are the easiest person to fool.', 'Richard Feynman', 'Cargo Cult Science, 1974'],
  ['Beware of bugs in the above code; I have only proved it correct, not tried it.', 'Donald Knuth', 'a memo from 1977'],
  ['Football, bloody hell.', 'Sir Alex Ferguson', 'after the 1999 Champions League final'],
  ['Program testing can be used to show the presence of bugs, but never to show their absence!', 'Edsger Dijkstra', 'Notes on Structured Programming, 1970'],
  ['With great power there must also come great responsibility.', 'Stan Lee', 'Amazing Fantasy #15, 1962'],
  ['The purpose of computing is insight, not numbers.', 'Richard Hamming', 'Numerical Methods for Scientists and Engineers, 1962'],
  ['For a successful technology, reality must take precedence over public relations, for nature cannot be fooled.', 'Richard Feynman', 'on the Challenger accident, 1986'],
];
const [saying, who, where] = QUOTES[Math.floor(Date.now() / 86_400_000) % QUOTES.length];
function quote(t) {
  const lines = [''];
  for (const word of saying.split(' ')) {
    if (`${lines.at(-1)} ${word}`.length > 52) lines.push(word);
    else lines[lines.length - 1] = `${lines.at(-1)} ${word}`.trim();
  }
  const height = 104 + lines.length * 34;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 ${height}" role="img" aria-label="${xml(`“${saying}” ${who}, ${where}`)}">
<style>${FONT}</style>
<rect x=".5" y=".5" width="799" height="${height - 1}" rx="14" fill="${t.surface}" stroke="${t.edge}"/>
<text x="34" y="98" font-size="110" font-weight="800" fill="${t.buoy}">“</text>
<g font-size="25" font-weight="600" fill="${t.text}">${lines.map((line, i) => `<text x="104" y="${58 + i * 34}">${xml(line)}</text>`).join('')}</g>
<text x="104" y="${height - 34}" font-size="17" fill="${t.soft}"><tspan font-weight="700" fill="${t.accent}">${xml(who)}</tspan>, ${xml(where)}</text></svg>`;
}

const files = new Map();
for (const [name, theme] of Object.entries(THEMES)) {
  files.set(`banner-${name}.svg`, banner(theme));
  files.set(`activity-${name}.svg`, activity(theme));
  files.set(`typing-${name}.svg`, typing(theme));
  files.set(`quote-${name}.svg`, quote(theme));
}

for (const [name, time] of [['dark', 'night'], ['light', 'day']]) {
  files.set(`desk-${name}.webp`, Buffer.from(await (await need(`${SITE_REPO}/public/photos/desk/poster-pinned-${time}.webp`)).arrayBuffer()));
}

// ── Words ───────────────────────────────────────────────────────────────────
const picture = (name, alt, { width = '100%', type = 'svg' } = {}) => `<picture>
  <source media="(prefers-color-scheme: dark)" srcset="${ASSETS}/${name}-dark.${type}">
  <img alt="${xml(alt)}" src="${ASSETS}/${name}-light.${type}" width="${width}">
</picture>`;
const fold = (summary, body) => `<details>\n<summary>${summary}</summary>\n\n${body}\n\n</details>`;
const bold = (stats) => stats.map((s) => `- **${s.value}** ${s.label}`).join('\n');
const linkList = (links) => links.map((l) => `[${l.label}](${l.href})`).join(' · ');
const table = (head, rows) => [head, head.map(() => '---'), ...rows]
  .map((row) => `| ${row.map((cell) => String(cell).replace(/\|/g, '\\|')).join(' | ')} |`).join('\n');

const isResearch = (p) => p.kind.startsWith('Research');
const isLive = (p) => p.gallery?.length && p.links.some((l) => l.label !== 'Source');
const live = PROJECTS.filter((p) => !isResearch(p) && isLive(p));
const others = PROJECTS.filter((p) => !isResearch(p) && !isLive(p));

const cards = await Promise.all(live.map(async (p) => {
  const shot = p.gallery[0];
  const file = `project-${p.id}${extname(shot.src)}`;
  files.set(file, Buffer.from(await (await need(`${SITE_REPO}/public${shot.src}`)).arrayBuffer()));
  return `<td width="50%" valign="top">
<a href="${p.links[0].href}"><img src="${ASSETS}/${file}" alt="${xml(shot.alt)}" width="100%"></a>

**[${p.name}](${p.links[0].href})**<br>
${p.tagline}

**${p.stats[0].value}** ${p.stats[0].label}

<sub>${p.kind}. ${p.period}.</sub><br>
${linkList(p.links)} · [Write-up](${SITE}/work/${p.id})

</td>`;
}));
const rows = [];
for (let i = 0; i < cards.length; i += 2) rows.push(`<tr>\n${cards.slice(i, i + 2).join('\n')}\n</tr>`);

// Badge colours and Simple Icons names. A tool that is not here still gets a plain badge.
const LOGOS = {
  Python: ['3776AB', 'python'], TypeScript: ['3178C6', 'typescript'], JavaScript: ['F7DF1E', 'javascript', 'black'], C: ['5C6BC0', 'c'], 'C++': ['00599C', 'cplusplus'], Java: ['E76F00', 'openjdk'],
  PyTorch: ['EE4C2C', 'pytorch'], TensorFlow: ['FF6F00', 'tensorflow'], 'scikit-learn': ['F7931E', 'scikitlearn'], Pandas: ['150458', 'pandas'], NumPy: ['013243', 'numpy'], OpenCV: ['5C3EE8', 'opencv'], 'Hugging Face': ['FFD21E', 'huggingface', 'black'],
  React: ['20232A', 'react', '61DAFB'], 'Next.js': ['000000', 'nextdotjs'], 'Three.js': ['000000', 'threedotjs'], 'Tailwind CSS': ['0E9FBC', 'tailwindcss'], 'Node.js': ['43853D', 'nodedotjs'], FastAPI: ['05998B', 'fastapi'], Strapi: ['4945FF', 'strapi'],
  Kafka: ['231F20', 'apachekafka'], Flink: ['E6526F', 'apacheflink'], Docker: ['2496ED', 'docker'], 'GitHub Actions': ['2088FF', 'githubactions'], MongoDB: ['3F9C45', 'mongodb'], PostgreSQL: ['4169E1', 'postgresql'], MySQL: ['4479A1', 'mysql'], Redis: ['DC382D', 'redis'],
  'ESP32-S3': ['E7352C', 'espressif'], Arduino: ['00878F', 'arduino'], SymPy: ['3B5526', 'sympy'],
  Portfolio: ['156460', 'vercel'], Résumé: ['C2410C'], LinkedIn: ['0A66C2'], ORCID: ['6B9A1F', 'orcid'], Email: ['D14836', 'gmail'],
};
const badge = (name, style = 'for-the-badge') => {
  const [colour, logo, ink = 'white'] = LOGOS[name] ?? ['46535B'];
  const label = encodeURIComponent(name.replace(/-/g, '--').replace(/_/g, '__'));
  return `<img alt="${xml(name)}" src="https://img.shields.io/badge/${label}-${colour}?style=${style}${logo ? `&logo=${logo}&logoColor=${ink}` : ''}">`;
};
const GROUP_EMOJI = { Languages: '⌨️', 'AI and data': '🧠', 'Web and backend': '🌐', 'Data and infra': '🗄️', Hardware: '📡', 'Formal methods': '📐' };

const [study] = about('profile').education;
const awards = about('trophies').awards;
const wins = awards.filter((a) => a.place === 'Winner').map((a) => a.event);
const chair = EXPERIENCE.find((e) => e.id === 's4ds');
const story = (heading, meta, line, stats, more, links = '') =>
  `### ${heading}\n\n${line}${links && `\n\n${links}`}\n\n${fold('What I measured', `<sub>${meta}</sub>\n\n${bold(stats)}\n\n${more}`)}`;
const credit = ({ credit: c }) => `<a href="${c.href}">${c.by}</a>`;

const blocks = {
  banner: picture('banner', `${PERSON.name}. ${PERSON.question}`),
  typing: picture('typing', TYPED.join('. '), { width: '520' }),
  links: [['Portfolio', SITE], ['Résumé', `${SITE}${PERSON.resume}`], ['LinkedIn', PERSON.links.linkedin], ['ORCID', PERSON.links.orcid], ['Email', `mailto:${PERSON.email}`]]
    .map(([name, href]) => `<a href="${href}">${badge(name)}</a>`).join('\n'),
  intro: `${PERSON.intro}

- 🎓 **${study.detail}** at ${study.school}, ${PERSON.location}. ${study.meta}, CGPA ${study.cgpa}.
- 🔬 **${buoy.role} at ${buoy.org}.** ${buoy.summary}
- 👥 **${chair.role} of ${chair.org}, ${chair.period}.** ${chair.summary}
- 🏆 **${wins.length} hackathon wins:** ${wins.join(' and ')}.
- 💼 **${PERSON.openTo}**
- 💬 **Ask me about** federated learning, LoRa radios, language models that get checked by solvers, running a hackathon, or cubes.`,
  now: about('profile').now.map((n) => `- ${n.what} (${/^[\w-]+(\.[\w-]+)+$/.test(n.where) ? `[${n.where}](https://${n.where})` : n.where})`).join('\n'),
  projects: `<table>\n${rows.join('\n')}\n</table>${others.map((p) => `\n\n**${p.name}** (${p.kind}, ${p.period}): ${p.tagline} ${linkList(p.links)}`).join('')}`,
  research: [
    story('🏔️ A flood-warning buoy for glacial lakes', `${buoy.role}, ${buoy.org}. ${buoy.period}.`, buoy.status, buoy.stats, buoy.summary),
    ...PROJECTS.filter(isResearch).map((p) => story(`${{ mechanism: '📐 ', hunger: '🧠 ' }[p.id] ?? ''}${p.name}`, `${p.kind}. ${p.period}.`, p.tagline, p.stats, p.note,
      linkList([...p.links, { label: 'Write-up', href: `${SITE}/work/${p.id}` }]))),
  ].join('\n\n'),
  experience: fold(`<b>Where I have worked and what I have led:</b> ${EXPERIENCE.map((e) => e.org).join(', ')}`,
    table(['Role', 'What'], EXPERIENCE.map((e) => [`**${e.role}**<br>${e.org}<br><sub>${e.period}</sub>`, e.summary]))),
  awards: fold(`<b>Awards and placings:</b> ${awards.length}, from hackathons, research and running a society`,
    table(['Result', 'Event'], awards.map((a) => [`**${a.place}**`, `${a.event}<br><sub>${a.detail}</sub>`]))),
  toolkit: about('toolkit').groups.map((g) => `**${GROUP_EMOJI[g.name] ?? '🔧'} ${g.name}**\n\n<p>\n${g.items.map((name) => badge(name)).join('\n')}\n</p>`).join('\n\n'),
  desk: `<a href="${SITE}/#desk">${picture('desk', 'My desk in 3D: three monitors, a stack of cubes, a table tennis bat, a camera, a drone and a neon red devil on the wall', { type: 'webp' })}</a>

- 🧊 **Cubes.** Over 50 kinds at home, stacked in towers like the one on the left.
- 🏓 **The bat.** ${DESK.bat.line}
- 📷 **${DESK.camera.name}.** ${DESK.camera.facts[0]}
- 🚁 **${DESK.drone.name}.** ${DESK.drone.line}
- 🔴 **${DESK.mat.name}.** ${DESK.mat.line} ${DESK.mat.facts[0]}
- ☕ **${DESK.fuel.name}.** ${DESK.fuel.line}

<sub>Wall photographs: Ronaldo by ${credit(DESK.ronaldo)} and Ramos by ${credit(DESK.ramos)}, both <a href="${DESK.ramos.credit.licenseHref}">${DESK.ramos.credit.license}</a>, cropped.</sub>`,
  activity: `${picture('activity', `${total} GitHub contributions in the last year, on ${active} days. Longest streak ${longest} days.`)}

${fold('<b>What I pushed to last</b>', table(['Repository', 'Pushed'], repos.map((r) => [
    `[${r.name}](${r.html_url})${r.language ? ` · ${r.language}` : ''}${r.description ? `<br><sub>${r.description}</sub>` : ''}`, day(r.pushed_at, { day: 'numeric', month: 'short', year: 'numeric' }).replaceAll(' ', '&nbsp;'),
  ])))}`,
  quote: picture('quote', `“${saying}” ${who}, ${where}`),
};

let page = await readFile(new URL('README.md', root), 'utf8');
for (const [name, body] of Object.entries(blocks)) {
  if (/undefined|\[object/.test(body)) throw new Error(`"${name}" has a hole in it: the site's content.js has changed shape.`);
  const [start, end] = [`<!-- ${name}:start -->`, `<!-- ${name}:end -->`];
  const [from, to] = [page.indexOf(start), page.indexOf(end)];
  if (from < 0 || to < from) throw new Error(`README.md has lost its "${name}" markers.`);
  page = `${page.slice(0, from + start.length)}\n${body}\n${page.slice(to)}`;
}

for (const [name, body] of files) await writeFile(new URL(`assets/${name}`, root), body);
for (const name of await readdir(new URL('assets/', root))) if (!files.has(name)) await rm(new URL(`assets/${name}`, root));
await writeFile(new URL('README.md', root), page);
console.log(`Rebuilt: ${live.length} live projects, ${total} contributions, ${files.size} pictures.`);
