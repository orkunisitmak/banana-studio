// Shared by the comparison dialog and the inline source/edit viewer.
export const imageComparisonStageStyles = `
.cmp-stage-space,.cmp-stage-space *{box-sizing:border-box}
.cmp-stage-space{
  container-type:size; display:flex; align-items:center; justify-content:center;
  width:100%; height:100%; min-height:0; overflow:hidden;
}
.cmp-stage{
  position:relative; display:flex; flex-direction:column; justify-content:flex-end; flex:none;
  background:var(--pr-field,#0c1730); touch-action:none; user-select:none; cursor:grab;
}
.cmp-stage:active{cursor:grabbing}
.cmp-stage:focus-visible,.cmp-stage-space button:focus-visible{outline:2px solid var(--pr-focus,#98c4ff); outline-offset:-3px}
.cmp-layer{position:absolute; inset:0; overflow:hidden; border-radius:inherit; background:#081125}
.cmp-transform{position:absolute; inset:0; transform-origin:center; will-change:transform}
.cmp-transform img{position:absolute; inset:0; width:100%; height:100%; object-fit:contain; pointer-events:none; user-select:none}

/* The layers clip their own transforms. Notices may use the surrounding matte
   when a portrait original is much narrower than the available space. */
.cmp-stage-status{
  position:relative; z-index:4; align-self:center; display:flex; flex:none; pointer-events:none;
  width:max(100%,min(100cqw,360px)); padding:0 6px 6px;
}
.cmp-stage-status .cmp-status{
  display:inline-flex; align-items:center; gap:8px; max-width:100%; padding:7px 10px;
  background:#09152bf5; color:var(--pr-text,#f7faff); border:1px solid #a9c9ff4d; border-radius:14px;
  font:500 12px/1.35 system-ui,sans-serif; white-space:normal; overflow-wrap:anywhere; pointer-events:none;
}
.cmp-stage-status .cmp-status[data-error=true]{padding:3px 3px 3px 10px; color:#ffe0a6; border-color:#ffc97866}
.cmp-stage-space .cmp-status button{
  pointer-events:auto; flex:none; cursor:pointer; min-height:32px; padding:3px 11px;
  font:inherit; border-radius:12px; border:1px solid #b9d7ff4f; color:#fff; background:#244583;
}
.cmp-stage-space .cmp-status button:hover{background:var(--pr-accent,#2455e6)}
.cmp-stage-space .cmp-status button:disabled{opacity:.7; cursor:progress}
@container (max-height:220px){
  .cmp-stage-status{padding:0 4px 4px}
  .cmp-stage-status:has(~ .cmp-stage-status){margin-bottom:auto; padding-top:4px}
  .cmp-stage-status .cmp-status{font-size:11px; line-height:1.2; gap:4px}
}
.cmp-divider{position:absolute; inset:0; z-index:3; pointer-events:none; overflow:hidden; border-radius:inherit}
.cmp-divider-line{position:absolute; inset-block:0; width:2px; background:#fff; box-shadow:0 0 0 1px #0a1c4259,0 0 12px #071329b3; transform:translateX(-1px)}
.cmp-divider-control{
  position:absolute; inset-block:0; width:48px; left:clamp(0px,calc(var(--split) - 24px),calc(100% - 48px));
  cursor:ew-resize; pointer-events:auto; touch-action:none; outline:none;
}
.cmp-divider-grip{
  position:absolute; top:50%; left:50%; transform:translate(-50%,-50%); display:grid; place-items:center;
  width:38px; height:48px; border-radius:24px; color:#fff; border:2px solid #eff6ff;
  background:linear-gradient(145deg,#497fff,var(--pr-accent,#2455e6) 60%,#1742ba);
  box-shadow:inset 0 1px 2px #fff6,0 4px 18px #0009;
}
.cmp-divider-grip svg{width:18px; height:18px; flex:none}
.cmp-divider-control:focus-visible .cmp-divider-grip{outline:3px solid var(--pr-focus,#98c4ff); outline-offset:2px; box-shadow:0 0 0 2px #071026,0 0 16px #020718}
`;

// Keep the portal self-contained when mounted without the application shell.
export const imageCompareStyles = `
${imageComparisonStageStyles}
.cmp.pr-shell{
  --cmp-rim:var(--pr-line,#a9c9ff38); --cmp-light:var(--pr-light,#a9c9ff); --cmp-muted:var(--pr-muted,#b4c3df);
  --cmp-glass:linear-gradient(145deg,#354f8080,#162342a6 62%,#21386380),#0b162db5;
  --cmp-shadow:inset 0 1px 2px #d1e3ff1c,0 8px 24px -10px #02091b99;
  --cmp-primary:linear-gradient(125deg,#366bf6,var(--pr-accent,#2455e6) 62%,#204ecd);
  --cmp-gap:clamp(9px,1.5vmin,16px); --cmp-edge:max(var(--pr-gutter,3.5vw),calc((100% - var(--pr-width,1560px)) / 2));
  --cmp-tap:40px; --cmp-curve:var(--pr-radius,24px); --cmp-inset:clamp(16px,1.7vw,26px);
  position:fixed; inset:0; z-index:250; isolation:isolate; box-sizing:border-box; overflow:hidden;
  padding:max(var(--cmp-gap),env(safe-area-inset-top)) max(var(--cmp-edge),env(safe-area-inset-right)) max(8px,env(safe-area-inset-bottom)) max(var(--cmp-edge),env(safe-area-inset-left));
  display:grid; grid-template-columns:minmax(0,1fr); grid-template-rows:auto auto minmax(0,1fr) auto;
  grid-template-areas:'header' 'tools' 'body' 'footer'; gap:var(--cmp-gap);
  background:var(--pr-air,radial-gradient(ellipse at 28% 0%,#274e9b99,transparent 55%),radial-gradient(ellipse at 100% 90%,#203d704d,transparent 55%),#090f1f);
  color:var(--pr-text,#f7faff); color-scheme:dark; font:13px/1.45 system-ui,sans-serif;
}
.cmp *{box-sizing:border-box; scrollbar-width:thin; scrollbar-color:#a9c9ff52 transparent}
:where(.cmp) button{font:inherit; cursor:pointer}
:where(.cmp) button:disabled{cursor:default}
.cmp button:focus-visible{outline:2px solid var(--pr-focus,#98c4ff); outline-offset:1px}
.cmp svg{width:17px; height:17px; flex:none}
.cmp-sr{position:absolute; width:1px; height:1px; overflow:hidden; white-space:nowrap; clip-path:inset(50%)}
.cmp-muted,.cmp-guide,.cmp-footer-title{color:var(--cmp-muted); font-size:12px}

/* Separate view, framing and navigation docks leave the art unobstructed. */
.cmp-header{grid-area:header; display:grid; grid-template-columns:minmax(0,1fr) auto minmax(0,1fr); align-items:center; gap:var(--cmp-gap)}
.cmp-title,.cmp-controls,.cmp-tabs,.cmp-btn,.cmp-subbar,.cmp-card-head,.cmp-image-actions,.cmp-image-target,.cmp-image-name,.cmp-info-head{display:flex; align-items:center}
.cmp-title{gap:9px; white-space:nowrap}
.cmp-title strong{font-size:clamp(19px,1.7vw,28px); font-weight:550; line-height:1.15; letter-spacing:-.05em}
.cmp-title svg{width:23px; height:23px; color:var(--cmp-light)}
.cmp-title sup{position:static; align-self:flex-start; margin-left:-4px; font-size:12px; line-height:1.2; color:var(--cmp-light); font-variant-numeric:tabular-nums}
.cmp-header-actions{justify-self:end; gap:8px}
.cmp-tabs,.cmp-zoom-controls,.cmp-stepper{
  flex:none; gap:2px; padding:3px; border:1px solid var(--cmp-rim); border-top-color:#cee0ff70;
  border-radius:99px; background:var(--cmp-glass); box-shadow:var(--cmp-shadow);
}
.cmp-btn,.cmp-image-target{
  justify-content:center; gap:7px; min-height:var(--cmp-tap); padding:4px 14px; border:1px solid transparent; border-radius:99px;
  background:transparent; color:#e1ebff; font-weight:550; line-height:1.2; white-space:nowrap;
}
.cmp-btn:disabled{opacity:.46}
.cmp-icon{flex:none; width:var(--cmp-tap); padding:0}
.cmp-header .cmp-tabs{padding:4px}
.cmp-header .cmp-tabs .cmp-btn{min-width:114px; font-size:14px}
.cmp-header-actions .cmp-btn,.cmp-info-head .cmp-btn,.cmp-image-actions .cmp-btn,.cmp-stepper .cmp-btn{border-color:var(--cmp-rim); background:#d6e6ff0c}
.cmp-btn:not(:disabled):hover,.cmp-image-target:hover,.cmp-thumb-row button:not(:disabled):hover{background-color:#bed9ff1f; color:#fff}
.cmp-btn[aria-pressed=true],.cmp-btn[aria-expanded=true]{border-color:#d7e6ff42; color:#fff; background:var(--cmp-primary); box-shadow:inset 0 1px 1px #fff4,0 3px 9px #07194270}
.cmp-subbar{grid-area:tools; justify-content:space-between; gap:var(--cmp-gap); --cmp-tap:36px}
.cmp-subbar .cmp-tabs .cmp-btn[aria-pressed=true]{background:#bed9ff26; box-shadow:inset 0 1px 2px #e1edff2e}
.cmp-stepper{white-space:nowrap; gap:9px; font-variant-numeric:tabular-nums}
.cmp-reference{padding:0 6px 0 12px}
.cmp-guide{display:grid; text-align:center; gap:2px}
.cmp-active-label{color:var(--cmp-light); font-weight:600}
.cmp-zoom{min-width:42px; text-align:center; color:#f4f8ff; font-variant-numeric:tabular-nums; font-weight:600}

/* Grid rows follow the reference aspect ratio. Only Strip takes its height
   from the scroller, with a glimpse of the next card at the trailing edge. */
.cmp-body{grid-area:body; display:flex; gap:var(--cmp-gap); position:relative; min-height:0; min-width:0}
.cmp-workspace,.cmp-pair,.cmp-strip .cmp-card{display:flex; flex-direction:column; min-height:0; min-width:0}
.cmp-workspace,.cmp-pair,.cmp-pair-view,.cmp-grid,.cmp-strip{flex:1; min-height:0; min-width:0}
.cmp-grid,.cmp-strip{gap:var(--cmp-gap); padding:3px; scroll-padding:3px; overscroll-behavior:contain}
.cmp-grid{display:grid; align-content:start; grid-template-columns:minmax(0,1fr); grid-auto-rows:max-content; overflow:hidden auto}
.cmp-strip{display:flex; overflow:auto hidden; scroll-snap-type:x proximity}
.cmp-strip .cmp-card{height:100%; flex:0 0 68%; scroll-snap-align:start; max-width:1100px}
.cmp-strip .cmp-canvas{flex:1; min-height:0; aspect-ratio:auto!important}
.cmp-card,.cmp-pair-view,.cmp-pair-head .cmp-card-head{
  min-width:0; border:1px solid var(--cmp-rim); border-radius:var(--cmp-curve); overflow:hidden;
  background:var(--cmp-glass); box-shadow:var(--cmp-shadow);
}
.cmp-card[data-reference=true]{border-color:#709cffb3}
.cmp-card[data-candidate=true]{border-color:#b5daff99}
.cmp-card[data-active=true],.cmp-pair-head .cmp-card-head[data-active=true],.cmp-thumb[data-active=true]{outline:2px solid var(--cmp-light); outline-offset:1px}
.cmp-card-head{justify-content:space-between; flex:none; gap:5px; padding:7px 10px; --cmp-tap:36px}
.cmp-image-target{padding:3px 10px 3px 5px}
.cmp-image-target[aria-pressed=true]{background:#bed9ff1c; color:#fff; border-color:var(--cmp-rim)}
.cmp-card-head[data-active=true] .cmp-image-target{background:var(--cmp-primary); border-color:#bcd6ff66}
.cmp-image-name{gap:8px; font-variant-numeric:tabular-nums}
.cmp-image-zoom{font-size:11px; font-weight:500; color:#dceaff}
.cmp-image-actions{gap:5px}
.cmp-badge{display:inline-grid; flex:none; place-items:center; width:24px; height:24px; border:1px solid #fff5; border-radius:50%; font:650 12px/1 system-ui,sans-serif; background:var(--pr-accent,#2455e6); color:#fff}
.cmp-badge-b{background:#c0dcff; color:#0a224d}
.cmp-canvas,.cmp-pair-view{position:relative; width:100%; background:radial-gradient(ellipse at 50% 20%,#101f40,#070e1e 80%)}
.cmp-canvas>.cmp-stage-space{position:absolute; inset:0}
.cmp-pair{padding:3px; gap:var(--cmp-gap)}
.cmp-pair-head{display:flex; align-items:center; justify-content:space-between; gap:var(--cmp-gap)}
.cmp-pair-head .cmp-card-head{border-radius:99px; padding:4px; gap:12px}
.cmp-pair-view{box-shadow:inset 0 1px 5px #0005,0 18px 50px -26px #000a}

/* Candidate reel and pin controls */
.cmp-footer{grid-area:footer; min-width:0; min-height:0}
.cmp-footer-title{display:flex; align-items:baseline; justify-content:center; gap:16px; padding-bottom:3px}
.cmp-footer-title span:first-child{color:#eff5ff; font-weight:550}
.cmp-filmstrip{display:flex; gap:8px; padding:4px; width:max-content; max-width:100%; margin:auto; overflow:auto hidden; overscroll-behavior:contain}
.cmp-thumb{flex:none; width:104px; padding:4px 4px 1px; border-radius:17px; border:1px solid var(--cmp-rim); background:#a5c7ff0d}
.cmp-thumb[data-reference=true]{background:#2355da40; border-color:#6793ff}
.cmp-thumb[data-candidate=true]{background:#afd6ff1a; border-color:#b9dbff}
.cmp-thumb-select{position:relative; display:block; width:100%; height:clamp(46px,7vh,66px); border:0; padding:0; overflow:hidden; border-radius:12px; color:var(--cmp-muted); background:#071124}
.cmp-thumb-select:not(:disabled):hover{box-shadow:0 0 0 2px var(--cmp-light)}
.cmp-thumb-select img{display:block; width:100%; height:100%; object-fit:contain}
.cmp-thumb-select .cmp-badge{position:absolute; left:3px; top:3px; width:21px; height:21px; font-size:11px; box-shadow:0 2px 6px #0009}
.cmp-thumb-fallback{display:grid; align-content:end; height:100%; padding:3px; font-size:11px; background:linear-gradient(140deg,#24467866,#0d172e)}
.cmp-thumb-row{display:flex; align-items:center; justify-content:space-between; gap:2px; font-size:11px; color:var(--cmp-muted); font-variant-numeric:tabular-nums}
.cmp-thumb-row button{min-height:32px; white-space:nowrap; border:0; border-radius:12px; background:none; padding:2px 5px; color:#d9e9ff; font-weight:550}
.cmp-thumb-row button:disabled{color:var(--cmp-light)}

/* Scroll details and shortcut help independently; keep dismiss actions in view. */
.cmp-info,.cmp-shortcuts{
  overflow:auto; overscroll-behavior:contain; padding:0 var(--cmp-inset) var(--cmp-inset); border-radius:var(--cmp-curve);
  border:1px solid #b6cfff4f; border-top-color:#d2e5ff70; background:linear-gradient(145deg,#1e355f,#0f1c38 65%,#17294a);
  box-shadow:inset 0 1px 2px #fff2,0 25px 60px -16px #02091bd9; overflow-wrap:anywhere;
}
.cmp-info{flex:none; align-self:center; width:clamp(300px,27vw,400px); max-height:100%}
.cmp-info-head{position:sticky; top:0; z-index:1; margin-inline:calc(-1 * var(--cmp-inset)); padding:14px var(--cmp-inset); gap:9px; background:linear-gradient(125deg,#233d6b,#172949); border-bottom:1px solid var(--cmp-rim)}
.cmp-info-head strong{font-size:clamp(17px,1.3vw,21px); font-weight:550; letter-spacing:-.035em}
.cmp-info-head button{margin-left:auto}
.cmp-info dl{display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:18px 12px; margin:var(--cmp-inset) 0 0}
.cmp-info dt{font-size:12px; color:var(--cmp-muted); margin-bottom:5px}
.cmp-info dd{margin:0; font-size:14px; line-height:1.6}
.cmp-prompt{grid-column:1/-1; border-top:1px solid var(--cmp-rim); padding-top:16px}
.cmp-prompt dd{white-space:pre-wrap}
.cmp-loading,.cmp-info-error{margin:15px 0 0; padding:9px 12px; color:var(--cmp-light); background:#7ca5ff1a; border-radius:13px}
.cmp-info-error{color:#ffe3ac; background:#ffc45b14}
.cmp-shortcuts-backdrop{
  position:absolute; inset:0; z-index:20; display:flex; align-items:center; justify-content:center; background:#020719c9;
  padding:max(12px,env(safe-area-inset-top)) max(12px,env(safe-area-inset-right)) max(12px,env(safe-area-inset-bottom)) max(12px,env(safe-area-inset-left));
}
.cmp-shortcuts{width:min(100%,580px); max-height:100%}
.cmp-shortcuts p{margin:14px 0 0; line-height:1.55; color:#d2e1fa}
.cmp-shortcuts dl{margin:16px 0 0; border-top:1px solid var(--cmp-rim)}
.cmp-shortcuts dl>div{display:grid; grid-template-columns:145px 1fr; align-items:center; gap:12px; padding:8px 0; border-bottom:1px solid var(--cmp-rim)}
.cmp-shortcuts dt,.cmp-shortcuts dd{margin:0}
.cmp-shortcuts kbd{display:inline-block; border:1px solid #bddeff4d; border-bottom-width:2px; border-radius:8px; background:#08152c99; padding:4px 8px; color:#d9e9ff; font:12px/1.25 ui-monospace,monospace}

@media (max-width:1050px){
  .cmp-guide{position:absolute; width:1px; height:1px; overflow:hidden; clip-path:inset(50%)}
}
@media (max-width:900px){
  .cmp-info{position:absolute; z-index:10; right:0; bottom:0; width:min(100%,365px); max-height:90%}
}
@media (max-width:759px){
  .cmp.pr-shell{--cmp-edge:16px; --cmp-gap:9px; --cmp-tap:38px; --cmp-curve:19px}
  .cmp-header{grid-template-columns:1fr auto auto}
  .cmp-header .cmp-tabs .cmp-btn{min-width:0; padding-inline:12px; font-size:13px}
  .cmp-title svg{display:none}
  .cmp-stepper .cmp-reference,.cmp-candidate-word{position:absolute; width:1px; height:1px; overflow:hidden; clip-path:inset(50%)}
  .cmp-strip .cmp-card{flex-basis:86%}
  .cmp-card-head{padding:5px 6px}
  .cmp-thumb{width:92px}
  .cmp-thumb-row button{padding-inline:3px}
  .cmp-pair-head .cmp-card-head{gap:5px}
}
@media (max-width:559px){
  .cmp.pr-shell{--cmp-edge:12px; --cmp-gap:8px}
  .cmp-header{grid-template-columns:minmax(0,1fr) auto}
  .cmp-title{grid-column:1/-1}
  .cmp-title svg{display:block; width:19px; height:19px}
  .cmp-header .cmp-tabs .cmp-btn{flex:1; padding-inline:7px}
  .cmp-header-actions{gap:5px}
  .cmp-subbar .cmp-tabs .cmp-btn{padding-inline:10px}
  .cmp-stepper,.cmp-zoom-controls{gap:2px}
  .cmp-sync,.cmp-fit{width:var(--cmp-tap); padding:0}
  .cmp-sync span,.cmp-fit span{position:absolute; width:1px; height:1px; overflow:hidden; clip-path:inset(50%)}
  .cmp-pair-head{display:grid; grid-template-columns:repeat(2,minmax(0,1fr))}
  .cmp-pair-head .cmp-card-head{padding:3px; gap:2px; --cmp-tap:33px}
  .cmp-pair-head .cmp-image-target{padding:2px 4px; gap:4px; font-size:11px}
  .cmp-pair-head .cmp-image-name{flex-direction:column; gap:0}
  .cmp-pair-head .cmp-image-zoom{font-size:10px}
  .cmp-pair-head .cmp-badge{width:20px; height:20px; font-size:11px}
  .cmp-pair-head .cmp-image-actions{gap:2px}
  .cmp-info{width:100%}
  .cmp-info-head{padding-block:10px}
  .cmp-shortcuts dl>div{grid-template-columns:108px 1fr; gap:8px; font-size:12px}
  .cmp-shortcuts kbd{font-size:11px; padding-inline:5px}
  .cmp-footer-title span:first-child{display:none}
}
@media (max-width:389px){
  .cmp.pr-shell{--cmp-edge:9px; --cmp-gap:6px; --cmp-tap:36px}
  .cmp-subbar{--cmp-tap:33px; font-size:12px}
  .cmp-subbar .cmp-tabs .cmp-btn{padding-inline:7px}
  .cmp-zoom{min-width:31px}
  .cmp-pair-head .cmp-image-word{display:none}
  .cmp-pair-head .cmp-image-target{flex:1}
  .cmp-pair-head .cmp-image-actions .cmp-icon{width:32px}
  .cmp-filmstrip{gap:6px}
}
@media (max-height:650px){
  .cmp-footer-title{display:none}
  .cmp-thumb-select{height:44px}
}
/* Short landscapes trade one row of thumbnails for a scrollable side reel. */
@media (max-height:500px) and (orientation:landscape){
  .cmp.pr-shell{
    --cmp-edge:9px; --cmp-gap:5px; --cmp-tap:34px; --cmp-curve:16px;
    grid-template-areas:'header header' 'tools tools' 'body footer';
    grid-template-columns:minmax(0,1fr) 104px; grid-template-rows:auto auto minmax(0,1fr);
    padding-bottom:max(4px,env(safe-area-inset-bottom));
  }
  .cmp-header .cmp-tabs,.cmp-subbar .cmp-tabs,.cmp-zoom-controls,.cmp-stepper{padding:2px}
  .cmp-subbar,.cmp-card-head{--cmp-tap:32px; font-size:12px}
  .cmp-card-head,.cmp-pair-head .cmp-card-head{padding:3px}
  .cmp-filmstrip{height:100%; width:100%; flex-direction:column; overflow:hidden auto; gap:5px}
  .cmp-thumb{width:100%; padding:3px 3px 0; border-radius:14px}
  .cmp-thumb-select{height:38px}
  .cmp-info{position:absolute; z-index:10; right:0; bottom:0; width:min(100%,340px); max-height:100%}
  .cmp-info-head{padding-block:6px}
}
@media (max-height:500px) and (max-width:559px){
  .cmp-title{position:absolute; width:1px; height:1px; overflow:hidden; clip-path:inset(50%)}
}
@media (prefers-reduced-motion:reduce){.cmp *{scroll-behavior:auto!important; transition:none!important}}
`;
