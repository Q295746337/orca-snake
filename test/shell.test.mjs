import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const html = await readFile(resolve(ROOT, 'index.html'), 'utf8');
const css = await readFile(resolve(ROOT, 'src/style.css'), 'utf8');

const CONTRACT_IDS = [
  'app',
  'board',
  'score',
  'high-score',
  'level',
  'overlay',
  'overlay-title',
  'overlay-text',
  'btn-start',
  'btn-restart',
  'btn-sound',
  'hint',
];

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function ruleBlock(source, selector) {
  const pattern = new RegExp(`(?:^|\\n)${escapeRegExp(selector)}\\s*\\{([^}]*)\\}`);
  const match = source.match(pattern);
  return match ? match[1] : '';
}

function occurrences(source, needle) {
  return source.split(needle).length - 1;
}

test('index.html is a complete zh-CN HTML5 document', () => {
  assert.match(html, /^<!DOCTYPE html>/i, 'should start with an HTML5 doctype');
  assert.match(html, /<html[^>]*\blang=["']zh-CN["']/, 'html element should declare zh-CN');
  assert.match(html, /<meta[^>]*\bcharset=["']utf-8["']/i, 'should declare UTF-8');

  const viewport = html.match(/<meta[^>]*\bname=["']viewport["'][^>]*>/i)?.[0] ?? '';
  assert.match(viewport, /\bcontent=["'][^"']*width=device-width/i, 'viewport should include width=device-width');
  assert.match(html, /<title>Orca Snake · 深海觅食<\/title>/, 'title should match the contract');
  assert.match(html, /<\/html>\s*$/, 'should close the html element');
});

test('every contracted id exists and appears exactly once', () => {
  for (const id of CONTRACT_IDS) {
    const matches = html.match(new RegExp(`\\bid=["']${escapeRegExp(id)}["']`, 'g')) ?? [];
    assert.equal(matches.length, 1, `#${id} should appear exactly once`);
  }

  const allIds = [...html.matchAll(/\bid=["']([^"']+)["']/g)].map((match) => match[1]);
  assert.equal(new Set(allIds).size, allIds.length, 'all id attributes in the document should be unique');
});

test('board canvas is 600x600, accessible, and has no inline handler', () => {
  const canvases = html.match(/<canvas\b[^>]*>/gi) ?? [];
  assert.equal(canvases.length, 1, 'should contain exactly one canvas');

  const canvas = canvases[0];
  assert.match(canvas, /\bid=["']board["']/, 'canvas should be #board');
  assert.match(canvas, /\bwidth=["']600["']/, 'canvas width should be 600');
  assert.match(canvas, /\bheight=["']600["']/, 'canvas height should be 600');

  const label = canvas.match(/\baria-label=["']([^"']+)["']/)?.[1] ?? '';
  assert.ok(label.trim().length >= 8, 'canvas should carry a meaningful aria-label');
});

test('all buttons are type=button and the overlay is initially visible', () => {
  const buttons = html.match(/<button\b[^>]*>/gi) ?? [];
  assert.equal(buttons.length, 3, 'should contain exactly three buttons');
  for (const button of buttons) {
    assert.match(button, /\btype=["']button["']/, 'every button should declare type=button');
    assert.ok(/id=["']btn-(start|restart|sound)["']/.test(button), 'every button should be a contracted control');
  }

  const overlayTag = html.match(/<[a-z]+\b[^>]*\bid=["']overlay["'][^>]*>/i)?.[0] ?? '';
  assert.ok(overlayTag, 'overlay element should exist');
  assert.doesNotMatch(overlayTag, /\bhidden\b/, '#overlay should not start hidden');

  const overlayStart = html.search(/<[a-z]+\b[^>]*\bid=["']overlay["'][^>]*>/i);
  const overlayEnd = html.indexOf('</div>', html.indexOf('id="overlay-text"'));
  const overlayInner = html.slice(overlayStart, overlayEnd);
  assert.match(overlayInner, /id=["']overlay-title["']/, 'overlay should contain #overlay-title');
  assert.match(overlayInner, /id=["']overlay-text["']/, 'overlay should contain #overlay-text');
  assert.match(overlayInner, /id=["']overlay-title["'][^>]*>[^<]+</, '#overlay-title should have initial copy');
  assert.match(overlayInner, /id=["']overlay-text["'][^>]*>[^<]+</, '#overlay-text should have initial copy');
});

test('start overlay exposes a native three-option difficulty radio group', () => {
  const overlayStart = html.search(/<div\b[^>]*\bid=["']overlay["']/);
  const controlsStart = html.indexOf('<div class="controls"');
  assert.ok(overlayStart >= 0 && controlsStart > overlayStart, 'overlay should precede the controls');
  const overlayMarkup = html.slice(overlayStart, controlsStart);

  assert.match(overlayMarkup, /<fieldset\b[^>]*\bid=["']difficulty-picker["']/);
  assert.match(overlayMarkup, /<legend\b[^>]*>[^<]*选择难度[^<]*<\/legend>/);

  const radios = [...overlayMarkup.matchAll(/<input\b[^>]*\btype=["']radio["'][^>]*>/gi)].map(
    (match) => match[0],
  );
  assert.equal(radios.length, 3, 'should provide exactly three difficulty radios');
  assert.deepEqual(
    radios.map((tag) => tag.match(/\bvalue=["']([^"']+)["']/)?.[1]).sort(),
    ['easy', 'hard', 'standard'],
  );
  for (const tag of radios) {
    assert.match(tag, /\bname=["']difficulty["']/, 'radios should share a native radio group');
    assert.match(tag, /\bid=["']difficulty-(easy|standard|hard)["']/);
    assert.doesNotMatch(tag, /\bdisabled\b|\btabindex=["']-1["']/);
  }
  const checked = radios.filter((tag) => /\bchecked\b/.test(tag));
  assert.equal(checked.length, 1, 'standard should be the initial fallback selection');
  assert.match(checked[0], /\bvalue=["']standard["']/);

  const optionLabels = [
    ...overlayMarkup.matchAll(
      /<label\b[^>]*class=["'][^"']*\bdifficulty-option\b[^"']*["'][^>]*>([\s\S]*?)<\/label>/gi,
    ),
  ];
  assert.equal(optionLabels.length, 3, 'each radio should be wrapped in a clickable label');
  const visibleText = optionLabels
    .map((match) => match[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim())
    .join(' ');
  for (const label of ['轻松', '标准', '困难']) assert.match(visibleText, new RegExp(label));
  assert.equal((visibleText.match(/\d+ms 起/g) ?? []).length, 3);
});

test('HUD and overlay expose the current difficulty readout', () => {
  const hudStart = html.indexOf('<div class="hud"');
  const boardStart = html.indexOf('<div class="board-frame"');
  assert.ok(hudStart >= 0 && boardStart > hudStart, 'HUD should precede the board');
  const hudMarkup = html.slice(hudStart, boardStart);
  assert.match(hudMarkup, /id=["']hud-difficulty["'][^>]*>标准</);

  const overlayStart = html.search(/<div\b[^>]*\bid=["']overlay["']/);
  const controlsStart = html.indexOf('<div class="controls"');
  const overlayMarkup = html.slice(overlayStart, controlsStart);
  assert.match(overlayMarkup, /id=["']overlay-difficulty["'][^>]*>标准</);
  assert.ok(
    overlayMarkup.indexOf('id="overlay-difficulty"') > overlayMarkup.indexOf('id="overlay-text"'),
    'overlay difficulty should accompany the settlement copy',
  );
  assert.ok(
    overlayMarkup.indexOf('id="difficulty-picker"') > overlayMarkup.indexOf('id="overlay-difficulty"'),
    'difficulty picker should follow the current-difficulty readout',
  );
});

test('overlay includes the local leaderboard Top 5 container and empty state', () => {
  for (const id of [
    'leaderboard',
    'leaderboard-title',
    'leaderboard-table',
    'leaderboard-rows',
    'leaderboard-empty',
    'leaderboard-note',
  ]) {
    const matches = html.match(new RegExp(`\\bid=["']${escapeRegExp(id)}["']`, 'g')) ?? [];
    assert.equal(matches.length, 1, `#${id} should appear exactly once`);
  }

  const leaderboardTag =
    html.match(/<section\b[^>]*\bid=["']leaderboard["'][^>]*>/i)?.[0] ?? '';
  assert.ok(leaderboardTag, 'leaderboard should be a section');
  assert.match(leaderboardTag, /\bhidden\b/, 'leaderboard should start hidden outside settlement');
  assert.match(leaderboardTag, /\baria-labelledby=["']leaderboard-title["']/);

  const overlayIndex = html.search(/<div\b[^>]*\bid=["']overlay["']/i);
  const leaderboardIndex = html.search(/<section\b[^>]*\bid=["']leaderboard["']/i);
  const controlsIndex = html.search(/<div\b[^>]*\bclass=["'][^"']*controls[^"']*["']/i);
  assert.ok(overlayIndex >= 0, 'overlay should exist');
  assert.ok(
    leaderboardIndex > overlayIndex && leaderboardIndex < controlsIndex,
    'leaderboard should live inside the overlay before the controls',
  );

  assert.match(html, /id=["']leaderboard-title["'][^>]*>本地排行榜</);
  assert.match(html, />TOP 5</);
  assert.match(html, /id=["']leaderboard-empty["'][^>]*>还没有记录，完成一局后上榜</);
  for (const heading of ['排名', '分数', '难度', '日期']) {
    assert.match(html, new RegExp(`<th[^>]*>${heading}</th>`), `should have ${heading} column`);
  }
  assert.match(html, /<tbody\b[^>]*\bid=["']leaderboard-rows["']/);

  const leaderboardEnd = html.indexOf('</section>', leaderboardIndex);
  const leaderboardHtml = html.slice(leaderboardIndex, leaderboardEnd);
  assert.doesNotMatch(
    leaderboardHtml,
    /<(?:button|a|input|select|textarea)\b/i,
    'leaderboard should not add interactive elements or alter keyboard behavior',
  );
});

test('stylesheet and module entry use local paths, with the favicon as the only data: resource', () => {
  assert.match(
    html,
    /<link[^>]*\brel=["']stylesheet["'][^>]*\bhref=["']\.\/src\/style\.css["'][^>]*>/i,
    'should link ./src/style.css as a stylesheet',
  );

  const scripts = html.match(/<script\b[^>]*>[\s\S]*?<\/script>/gi) ?? [];
  assert.equal(scripts.length, 1, 'should contain exactly one script element');
  const script = scripts[0];
  assert.match(script, /\btype=["']module["']/i, 'script should be an ES module');
  assert.match(script, /\bsrc=["']\.\/src\/ui\.js["']/i, 'script should load ./src/ui.js');
  assert.match(script, /^<script\b[^>]*>\s*<\/script>$/i, 'script must not contain inline code');

  const scriptIndex = html.indexOf(script);
  assert.ok(scriptIndex > html.indexOf('</main>'), 'script should sit after the main content');
  assert.ok(scriptIndex < html.lastIndexOf('</body>'), 'script should sit before the closing body tag');

  const resourceAttributes = [...html.matchAll(/\b(?:href|src)=["']([^"']+)["']/gi)].map((match) => match[1]);
  const nonDataResources = resourceAttributes.filter((value) => !value.startsWith('data:'));
  assert.deepEqual(
    [...new Set(nonDataResources)].sort(),
    ['./src/style.css', './src/ui.js'],
    'only the local stylesheet and module entry may be referenced as external resources',
  );
  const dataResources = resourceAttributes.filter((value) => value.startsWith('data:'));
  assert.equal(dataResources.length, 1, 'the inline favicon should be the only data: resource');
  assert.match(dataResources[0], /^data:image\/svg\+xml;base64,/, 'data: resources must be base64-encoded SVG');
});

test('favicon is an inline base64 SVG data URI inside the head', () => {
  const iconLinks = [...html.matchAll(/<link\b[^>]*\brel=["']icon["'][^>]*>/gi)].map((match) => match[0]);
  assert.equal(iconLinks.length, 1, 'should declare exactly one rel="icon" link');

  const iconTag = iconLinks[0];
  assert.match(iconTag, /\btype=["']image\/svg\+xml["']/, 'favicon should declare type image/svg+xml');

  const href = iconTag.match(/\bhref=["']([^"']+)["']/)?.[1] ?? '';
  assert.ok(href.startsWith('data:'), 'favicon href should be a data: URI');
  assert.match(href, /^data:image\/svg\+xml;base64,/, 'favicon should be base64-encoded so no literal URL appears in HTML');
  assert.doesNotMatch(href, /https?:\/\//i, 'favicon data URI must not contain a literal remote URL');

  const headStart = html.indexOf('<head>');
  const headEnd = html.indexOf('</head>');
  const iconIndex = html.indexOf(iconTag);
  assert.ok(iconIndex > headStart && iconIndex < headEnd, 'favicon link should live inside head');

  const base64 = href.slice('data:image/svg+xml;base64,'.length);
  assert.match(base64, /^[A-Za-z0-9+/]+={0,2}$/, 'favicon payload should be valid base64');
  const svg = Buffer.from(base64, 'base64').toString('utf8');
  assert.match(svg, /^<svg\b[^>]*\bviewBox="0 0 64 64"/, 'decoded favicon should be a 64x64 SVG');
  assert.match(svg, /<\/svg>\s*$/, 'decoded favicon SVG should be complete');
  assert.doesNotMatch(svg, /<script\b/i, 'favicon SVG should not contain scripts');
  assert.doesNotMatch(svg, /<image\b|\bhref=/i, 'favicon SVG should not reference external resources');
});

test('there are no inline scripts, event handlers, or remote resources', () => {
  assert.doesNotMatch(html, /https?:\/\//i, 'index.html should not contain http(s) URLs');
  assert.doesNotMatch(css, /https?:\/\//i, 'style.css should not contain http(s) URLs');
  assert.doesNotMatch(html, /\s(?:src|href)=["']\/\//i, 'index.html should not reference protocol-relative URLs');
  assert.doesNotMatch(css, /@import\b/i, 'style.css should not import external stylesheets');
  assert.doesNotMatch(css, /\burl\(\s*["']?(?:https?:)?\/\//i, 'style.css should not load remote assets');

  const inlineHandlers = [...html.matchAll(/\son[a-z]+\s*=\s*["'][^"']*["']/gi)].map((match) => match[0].trim());
  assert.deepEqual(inlineHandlers, [], 'no inline event handler attributes should be present');

  const scriptBlocksWithBody = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)]
    .filter((match) => match[2].trim().length > 0);
  assert.equal(scriptBlocksWithBody.length, 0, 'no script element should have inline code');
});

test('stylesheet hides [hidden] content and styles the core shell selectors', () => {
  const hiddenRule = ruleBlock(css, '[hidden]');
  assert.match(hiddenRule, /display\s*:\s*none\s*!important/, '[hidden] must force display: none !important');

  const overlayRule = ruleBlock(css, '#overlay');
  assert.match(overlayRule, /position\s*:\s*absolute/, '#overlay should be absolutely positioned');
  assert.match(overlayRule, /inset\s*:\s*0/, '#overlay should cover the whole board');
  assert.match(overlayRule, /display\s*:\s*flex/, '#overlay should centre its content with flex');
  assert.match(overlayRule, /justify-content\s*:\s*center/, '#overlay should centre vertically');
  assert.match(overlayRule, /align-items\s*:\s*center/, '#overlay should centre horizontally');

  const boardStageRule = ruleBlock(css, '.board-stage');
  assert.match(boardStageRule, /width\s*:\s*100%/, 'board container should be full width');
  assert.match(boardStageRule, /aspect-ratio\s*:\s*1\s*\/\s*1/, 'board container should stay square');

  const boardRule = ruleBlock(css, '#board');
  assert.match(boardRule, /width\s*:\s*100%/, '#board should fill its container horizontally');
  assert.match(boardRule, /height\s*:\s*100%/, '#board should fill its container vertically');

  const startRule = ruleBlock(css, '#btn-start');
  assert.ok(startRule.length > 0, '#btn-start should have a dedicated rule');
  assert.match(startRule, /linear-gradient/, '#btn-start should be the primary gradient button');
});

test('stylesheet provides interaction, status, typography, and responsive rules', () => {
  assert.match(css, /\.btn:hover\b/, 'buttons should style hover');
  assert.match(css, /\.btn:active\b/, 'buttons should style active');
  assert.match(css, /\.btn:focus-visible\b/, 'buttons should style focus-visible');
  assert.match(css, /#btn-start:hover\b/, 'primary button should style hover');
  assert.match(css, /#btn-start:active\b/, 'primary button should style active');

  for (const status of ['paused', 'over', 'won']) {
    assert.ok(
      css.includes(`#app[data-status="${status}"]`),
      `stylesheet should react to data-status="${status}"`,
    );
  }

  assert.match(css, /@media\s*\([^)]*max-width\s*:\s*640px[^)]*\)/, 'should include a ≤640px media query');

  const sansStack = css.match(/--font-sans\s*:\s*([^;]+);/)?.[1] ?? '';
  assert.match(sansStack, /"Microsoft YaHei"/, 'system stack should include Microsoft YaHei');
  assert.match(sansStack, /"PingFang SC"/, 'system stack should include PingFang SC');
  assert.match(sansStack, /\bsystem-ui\b/, 'system stack should include system-ui');

  const monoStack = css.match(/--font-mono\s*:\s*([^;]+);/)?.[1] ?? '';
  assert.match(monoStack, /\bui-monospace\b/, 'numeric stack should include ui-monospace');
  assert.match(monoStack, /Consolas/, 'numeric stack should include Consolas');
  assert.match(monoStack, /\bmonospace\b/, 'numeric stack should end in monospace');

  const valueRule = ruleBlock(css, '.hud__value');
  assert.match(valueRule, /font-family\s*:\s*var\(--font-mono\)/, 'HUD numbers should use the monospace stack');

  assert.ok(occurrences(css, '{') === occurrences(css, '}'), 'CSS braces should be balanced');
});

test('difficulty selector has visible keyboard focus, selected, and narrow-screen styles', () => {
  const inputRule = ruleBlock(css, '.difficulty-option input');
  assert.ok(inputRule.length > 0, 'hidden radio input should have a dedicated rule');
  assert.doesNotMatch(
    inputRule,
    /display\s*:\s*none/,
    'radios must stay focusable through keyboard navigation',
  );

  const focusRule = ruleBlock(
    css,
    '.difficulty-option input:focus-visible + .difficulty-option__label',
  );
  assert.match(focusRule, /outline\s*:\s*2px\s+solid/, 'focused difficulty should show a visible outline');
  assert.match(focusRule, /outline-offset\s*:/);
  assert.match(focusRule, /box-shadow\s*:/);

  assert.match(css, /\.difficulty-option input:checked \+ \.difficulty-option__label\b/);
  assert.match(css, /\.difficulty-option:hover \.difficulty-option__label\b/);

  const pickerRule = ruleBlock(css, '.difficulty-picker');
  assert.match(pickerRule, /min-width\s*:\s*0/, 'picker should not force horizontal overflow');
  const optionsRule = ruleBlock(css, '.difficulty-picker__options');
  assert.match(optionsRule, /grid-template-columns\s*:\s*repeat\(3,\s*minmax\(0,\s*1fr\)\)/);
  assert.match(css, /@media\s*\([^)]*max-width\s*:\s*480px[^)]*\)/);
  assert.match(css, /\.difficulty-option__meta\s*\{[^}]*white-space\s*:\s*nowrap/);
});

test('leaderboard styles match the theme, highlight current results, and stay responsive', () => {
  const leaderboardRule = ruleBlock(css, '.leaderboard');
  assert.ok(leaderboardRule.length > 0, '.leaderboard should have a dedicated rule');
  assert.match(leaderboardRule, /max-width\s*:\s*100%/);
  assert.match(leaderboardRule, /overflow\s*:\s*hidden/);
  assert.match(leaderboardRule, /border-radius\s*:/);
  assert.match(leaderboardRule, /linear-gradient/);

  const tableRule = ruleBlock(css, '.leaderboard__table');
  assert.match(tableRule, /width\s*:\s*100%/);
  assert.match(tableRule, /table-layout\s*:\s*fixed/);

  assert.match(css, /\.leaderboard__row--current\b/);
  assert.match(css, /\.leaderboard__row--current td\b/);
  assert.match(css, /\.leaderboard__empty\b/);
  assert.match(css, /\.leaderboard__date\b/);
  assert.match(
    ruleBlock(css, '.leaderboard__score'),
    /font-family\s*:\s*var\(--font-mono\)/,
    'leaderboard scores should use the monospace stack',
  );
  assert.match(css, /\.leaderboard__difficulty\[data-difficulty="easy"\]/);
  assert.match(css, /\.leaderboard__difficulty\[data-difficulty="standard"\]/);
  assert.match(css, /\.leaderboard__difficulty\[data-difficulty="hard"\]/);
  assert.match(css, /#app\[data-status="over"\] \.leaderboard\b/);
  assert.match(css, /#app\[data-status="won"\] \.leaderboard\b/);

  const mobileStart = css.search(/@media\s*\(max-width\s*:\s*640px\)/);
  assert.ok(mobileStart >= 0, 'should include a ≤640px media query');
  const nextMedia = css.indexOf('@media', mobileStart + 1);
  const mobileLeaderboard = css.indexOf('.leaderboard {', mobileStart);
  assert.ok(
    mobileLeaderboard > mobileStart && mobileLeaderboard < nextMedia,
    '≤640px media query should tune the leaderboard layout',
  );
});
