export const youtubePreviewStyles = `
.ytp-dialog.pr-shell {
  --ytp-edge: max(12px, min(var(--pr-gutter), 3vw), env(safe-area-inset-left), env(safe-area-inset-right));
  --ytp-space: clamp(8px, 1.5dvh, 16px);
  --ytp-button: 42px;
  position: fixed; inset: 0; z-index: 250; isolation: isolate;
  display: flex; flex-direction: column; min-height: 0; overflow: auto;
  color-scheme: dark; font-size: 13px; line-height: 1.35;
  scrollbar-color: var(--pr-accent) transparent;
}
.ytp-dialog * { box-sizing: border-box }
.ytp-dialog :is(button, select, input) { font-family: inherit; font-size: inherit }
.ytp-dialog :is(button, summary, select) { cursor: pointer }
.ytp-dialog button:disabled { opacity: .4; cursor: default }
.ytp-dialog :is(button, input, select, summary):focus-visible { outline: 2px solid var(--pr-focus); outline-offset: 2px }
.ytp-header, .ytp-toolbar {
  width: 100%; max-width: var(--pr-width); margin-inline: auto; padding-inline: var(--ytp-edge);
}
.ytp-header {
  flex: none; display: grid; align-items: center; gap: var(--pr-gap);
  grid-template-columns: minmax(0,1fr) auto auto auto;
  grid-template-areas: "caption dimensions browse close";
  padding-block: calc(var(--ytp-space) + env(safe-area-inset-top)) var(--ytp-space);
}
.ytp-caption { grid-area: caption; display: flex; gap: 12px; align-items: center }
.ytp-caption h2 { margin: 0; font-size: clamp(19px, 2vw, 26px); line-height: 1.16 }
.ytp-caption p { margin: 3px 0 0; color: var(--pr-muted) }
.ytp-close { grid-area: close; justify-self: end }
.ytp-icon-button { display: inline-grid; place-items: center; flex: none; width: var(--ytp-button); height: var(--ytp-button) }
.ytp-navigation { grid-area: browse; display: flex; align-items: center; gap: 8px }
.ytp-navigation-status, .ytp-dimensions { font-variant-numeric: tabular-nums; font-weight: 600 }
.ytp-navigation-status { min-width: 74px; text-align: center }
.ytp-dimensions { grid-area: dimensions; text-align: right; color: var(--pr-light); white-space: nowrap }
.ytp-navigation-status small, .ytp-dimensions span { display: block; margin-top: 2px; color: var(--pr-muted); font-size: 11px; font-weight: 400 }

/* Only the tools scroll when editing in a short window. Keep the feed and close button in reach. */
.ytp-toolbar { flex: 0 1 auto; min-height: min(72px, 25dvh); overflow: auto; padding-block: 2px var(--ytp-space) }
.ytp-controls {
  --tools-gap: clamp(8px, 1vw, 14px);
  display: flex; align-items: center; flex-wrap: wrap; gap: var(--tools-gap); padding: var(--tools-gap);
}
.ytp-controls > * { min-width: 0 }
.ytp-switch, .ytp-viewport, .ytp-actions { display: flex; align-items: center; gap: 8px }
.ytp-switch { flex: 1.3 1 290px; background: var(--pr-field); border: 1px solid var(--pr-line); border-radius: 999px; padding: 3px; gap: 3px }
.ytp-switch button, .ytp-action, .ytp-edit summary {
  display: flex; justify-content: center; align-items: center; gap: 7px;
  min-height: var(--ytp-button); border-radius: 999px; padding: 6px 10px; font-weight: 500;
}
.ytp-switch button { flex: 1; min-height: calc(var(--ytp-button) - 6px); padding-inline: 6px }
.ytp-switch button[aria-pressed=false] { background: transparent; border: 0; color: var(--pr-muted) }
.ytp-switch button[aria-pressed=false]:hover, .ytp-edit summary:hover { background: var(--pr-line); color: var(--pr-text) }
.ytp-viewport { flex: 1.15 1 270px }
.ytp-size-label { display: block; position: relative; flex: 1; min-width: 0; margin: 0 }
.ytp-size-label select { display: block; appearance: none; width: 100%; min-height: var(--ytp-button); border-radius: 999px; padding: 6px 32px 6px 12px }
.ytp-size-label option { background: var(--pr-field); color: var(--pr-text) }
.ytp-size-label svg { position: absolute; right: 12px; top: calc(50% - 8px); pointer-events: none; color: var(--pr-light) }
.ytp-actions { flex: 1.15 1 262px }
.ytp-action { flex: 1 1 auto }
.ytp-edit { flex: 1 1 220px }
.ytp-edit summary { color: var(--pr-light); list-style: none }
.ytp-edit summary::-webkit-details-marker { display: none }
.ytp-edit[open] { flex-basis: 100%; border-top: 1px solid var(--pr-line); padding: 4px }
.ytp-edit[open] summary { justify-content: flex-start; padding-inline: 0; color: var(--pr-text) }
.ytp-edit[open] summary svg:last-child { margin-left: auto; transform: rotate(180deg) }
.ytp-edit > div { display: grid; grid-template-columns: 2fr 1fr minmax(100px, 0.65fr); gap: var(--tools-gap) }
.ytp-edit label { display: grid; gap: 5px; min-width: 0; color: var(--pr-muted); font-size: 12px }
.ytp-edit input { width: 100%; min-width: 0; padding: 10px 12px; font-size: 14px; color: var(--pr-text) }
.ytp-scroll {
  flex: 1 0 min(31dvh, 240px); min-height: 0; overflow: auto; overscroll-behavior: contain;
  background: linear-gradient(115deg, #07112b80, transparent, #07112b80);
}
.ytp-scroll:focus-visible { outline: 2px solid var(--pr-focus); outline-offset: -3px }
.ytp-footer {
  flex: none; padding: var(--ytp-space) var(--ytp-edge) calc(var(--ytp-space) + env(safe-area-inset-bottom));
  border-top: 1px solid var(--pr-line); color: var(--pr-muted); font-size: 12px; line-height: 1.45;
  text-align: center; text-wrap: balance;
}
.ytp-image-status {
  position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center;
  gap: 8px; padding: 12px 24px; font-size: 13px; text-align: center; color: var(--pr-text);
  background: radial-gradient(ellipse at top, var(--pr-panel), var(--pr-bg));
}
.ytp-image-status svg { color: var(--pr-light) }
.ytp-image-status button { min-height: 38px; padding: 6px 16px }
@media (prefers-reduced-motion: no-preference) {
  @keyframes ytp-spin { to { transform: rotate(1turn) } }
  .ytp-loader { animation: ytp-spin 1s linear infinite }
}
@media (max-width: 1120px) {
  .ytp-controls > * { flex: 1 1 calc((100% - var(--tools-gap)) / 2) }
}
@media (max-width: 700px) {
  .ytp-dialog.pr-shell { --ytp-button: 40px; font-size: 12px }
  .ytp-header { grid-template-columns: minmax(0,1fr) auto auto; grid-template-areas: "caption caption close" "browse dimensions dimensions"; gap: 8px }
  .ytp-caption { gap: 8px }
  .ytp-edit input { font-size: 16px }
  .ytp-footer { font-size: 11px; text-align: left; text-wrap: pretty }
}
@media (max-width: 620px) {
  .ytp-controls > * { flex-basis: 100% }
  .ytp-edit > div { grid-template-columns: 1fr }
}
.ytp-sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%) }
@media (max-width: 380px), (max-height: 520px) {
  .ytp-caption p { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%) }
}

/* The simulated site keeps its own typography, theme and measured CSS pixels at every zoom preset. */
.ytp-canvas {
  position: relative; margin: 0 auto; background: var(--ytp-bg); color: var(--ytp-fg);
  --ytp-bg: #fff; --ytp-fg: #0f0f0f; --ytp-muted: #606060; --ytp-chip: #f2f2f2; --ytp-line: #ddd;
  border-radius: 16px; overflow: hidden; box-shadow: 0 8px 40px #0005;
  font: 400 16px/1.5 Arial,Helvetica,sans-serif; letter-spacing: normal; min-height: 650px;
}
.ytp-canvas[data-theme=dark]{--ytp-bg:#0f0f0f;--ytp-fg:#f1f1f1;--ytp-muted:#aaa;--ytp-chip:#272727;--ytp-line:#3f3f3f}
.ytp-masthead{height:56px;display:flex;align-items:center;padding:0 24px;gap:24px}.ytp-logo{display:flex;align-items:center;gap:3px;white-space:nowrap}.ytp-logo b{font-size:23px;letter-spacing:-1.2px;font-stretch:condensed}.ytp-search{height:40px;width:45%;margin-left:auto;border:1px solid var(--ytp-line);border-radius:24px;color:var(--ytp-muted);padding-left:18px;display:flex;align-items:center;justify-content:space-between;font-size:16px}.ytp-search svg{width:60px;height:38px;padding:8px 20px;border-left:1px solid var(--ytp-line);background:var(--ytp-chip);border-radius:0 24px 24px 0}.ytp-masthead-end{display:flex;align-items:center;gap:24px;margin-left:auto}.ytp-canvas[data-device=desktop] .ytp-masthead-end>svg:first-child,.ytp-canvas[data-device=upnext] .ytp-masthead-end>svg:first-child{display:none}.ytp-account{display:inline-flex;width:30px;height:30px;align-items:center;justify-content:center;border-radius:50%;background:#784735;color:#fff;font-size:15px}
.ytp-sidebar{position:absolute;left:0;top:72px;width:var(--ytp-sidebar);display:flex;align-items:center;flex-direction:column;gap:32px}.ytp-sidebar>span{display:flex;flex-direction:column;align-items:center;gap:8px;font-size:9px}.ytp-sidebar svg{width:22px;height:22px}.ytp-main{margin-left:var(--ytp-sidebar);padding:0 var(--ytp-padding) 32px}.ytp-chips{display:flex;gap:12px;overflow:hidden;white-space:nowrap;height:56px;align-items:center;margin-bottom:24px}.ytp-chips span{background:var(--ytp-chip);padding:8px 12px;border-radius:8px;font-size:14px;font-weight:600}.ytp-chips span[data-active=true]{background:var(--ytp-fg);color:var(--ytp-bg)}
.ytp-grid{max-width:var(--ytp-feed-width);margin:0 auto;display:grid;grid-template-columns:repeat(var(--ytp-columns),minmax(0,1fr));column-gap:var(--ytp-gap);row-gap:40px}.ytp-card{min-width:0}.ytp-thumbnail{width:100%;aspect-ratio:16/9;position:relative;background:#080808;border-radius:12px;overflow:hidden}.ytp-thumbnail>img,.ytp-thumbnail>svg{width:100%;height:100%;display:block;object-fit:contain}.ytp-duration{position:absolute;right:8px;bottom:8px;background:#000c;color:#fff;border-radius:4px;font-size:12px;font-weight:600;line-height:16px;padding:1px 4px}.ytp-card-details{display:flex;gap:12px;padding-top:12px;align-items:flex-start}.ytp-avatar>img{width:100%;height:100%;object-fit:cover;border-radius:50%}.ytp-avatar{width:36px;height:36px;flex-shrink:0;border-radius:50%;background:var(--pr-accent);color:#fff;display:flex;align-items:center;justify-content:center;font-size:16px}.ytp-card-copy{flex:1;min-width:0}.ytp-card-copy h3{font-size:16px;line-height:22px;font-weight:500;margin:0 0 4px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;overflow-wrap:anywhere}.ytp-card-copy p{font-size:14px;line-height:20px;margin:0;color:var(--ytp-muted)}.ytp-card-details>svg{flex-shrink:0}
.ytp-canvas[data-device=mobile]{min-height:0}.ytp-canvas[data-device=mobile] .ytp-masthead{height:56px;padding:0 12px;gap:12px}.ytp-canvas[data-device=mobile] .ytp-masthead-end{gap:18px}.ytp-canvas[data-device=mobile] .ytp-masthead-end>svg:nth-child(2){display:none}.ytp-canvas[data-device=mobile] .ytp-chips{padding:0;height:56px;margin-bottom:24px;gap:8px}.ytp-canvas[data-device=mobile] .ytp-grid{row-gap:24px}.ytp-canvas[data-device=mobile] .ytp-thumbnail{border-radius:12px}.ytp-canvas[data-device=mobile] .ytp-card-details{padding:12px 0 0;gap:8px}.ytp-canvas[data-device=mobile] .ytp-card-copy h3{font-size:14px;line-height:20px}.ytp-canvas[data-device=mobile] .ytp-card-copy p{font-size:12px;line-height:18px}.ytp-mobile-nav{display:flex;justify-content:space-around;border-top:1px solid var(--ytp-line);padding:12px}.ytp-mobile-nav>span{display:flex;align-items:center;flex-direction:column;gap:5px;font-size:10px}.ytp-mobile-nav>.ytp-account{justify-content:center;font-size:15px}
.ytp-metadata{display:flex;flex-wrap:wrap;column-gap:5px;align-items:center}.ytp-metadata>svg{flex-shrink:0}.ytp-metadata>span{white-space:nowrap;max-width:100%;overflow:hidden;text-overflow:ellipsis}.ytp-thumbnail>img.ytp-channel-thumbnail{object-fit:cover}
.ytp-canvas[data-sidebar=expanded] .ytp-sidebar{align-items:stretch;gap:0;padding:0 12px}.ytp-canvas[data-sidebar=expanded] .ytp-sidebar>span{flex-direction:row;justify-content:flex-start;font-size:14px;gap:24px;padding:10px 12px;border-radius:10px}.ytp-canvas[data-sidebar=expanded] .ytp-sidebar>span:first-child{background:var(--ytp-chip)}.ytp-sidebar hr{border:0;border-top:1px solid var(--ytp-line);margin:12px 0}.ytp-sidebar strong{font-size:16px;padding:10px 12px}.ytp-canvas[data-sidebar=expanded] .ytp-sidebar .ytp-account{width:24px;height:24px}
.ytp-watch{max-width:1754px;margin:0 auto;padding:24px var(--ytp-padding) 32px;display:flex;gap:24px;align-items:flex-start}
.ytp-watch-primary{flex:1 1 0;min-width:0}
.ytp-player{width:100%;aspect-ratio:16/9;border-radius:12px;background:radial-gradient(circle at center,#242424,#0f0f0f);position:relative;display:grid;place-items:center;color:#fff;overflow:hidden}
.ytp-player-play{width:64px;height:44px;border-radius:12px;background:#0009;display:grid;place-items:center}
.ytp-player-bar{position:absolute;left:12px;right:12px;bottom:12px;height:3px;background:#ffffff40;border-radius:2px}
.ytp-player-bar>span{display:block;width:36%;height:100%;background:#ff0033;border-radius:2px}
.ytp-watch-title{margin:12px 0 10px;font-size:20px;line-height:28px;font-weight:700}
.ytp-watch-channel{display:flex;align-items:center;gap:12px}
.ytp-watch-channel>div{display:flex;flex-direction:column;min-width:0}
.ytp-watch-channel>div strong{font-size:16px;line-height:22px;font-weight:500}
.ytp-watch-channel>div span{font-size:12px;line-height:18px;color:var(--ytp-muted)}
.ytp-subscribe-pill{margin-left:12px;padding:8px 16px;border-radius:999px;background:var(--ytp-fg);color:var(--ytp-bg);font-size:14px;font-weight:500}
.ytp-watch-secondary{width:var(--ytp-feed-width);flex:none}
.ytp-watch-secondary .ytp-chips{height:auto;margin-bottom:12px;gap:8px}
.ytp-watch-secondary .ytp-chips span{padding:6px 12px;font-size:14px;line-height:20px}
.ytp-upnext-list{display:flex;flex-direction:column;gap:8px}
.ytp-upnext-card{display:flex;gap:8px;align-items:flex-start;min-width:0}
.ytp-upnext-card .ytp-thumbnail{width:168px;flex:none;border-radius:8px}
.ytp-upnext-card .ytp-duration{right:4px;bottom:4px}
.ytp-upnext-copy{flex:1;min-width:0;padding-right:4px}
.ytp-upnext-copy h3{font-size:14px;line-height:20px;font-weight:500;margin:0 0 4px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;overflow-wrap:anywhere}
.ytp-upnext-copy p{font-size:12px;line-height:18px;margin:0;color:var(--ytp-muted)}
.ytp-upnext-card>svg{flex-shrink:0;color:var(--ytp-fg)}
`;
