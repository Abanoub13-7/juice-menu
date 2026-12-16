/**
 * The console's own look, without its data.
 *
 * These three are what a screen that is not a console page still needs when it has to
 * speak the console's language - the failure screen in RouteBoundary is the one case.
 * They live here, apart from console.tsx, so that screen does not pull the console's
 * bell, its membership hooks and their Supabase queries into a guest's download.
 */

/** The console's motion: one keyframe set and one reduced-motion rule for every page. */
export function ConsoleStyle() {
  return (
    <style>{`
      @keyframes pf-rise{from{opacity:0;transform:translateY(14px)}to{opacity:1;transform:none}}
      @keyframes pf-grow{from{transform:scaleY(0)}to{transform:scaleY(1)}}
      @keyframes pf-fill{from{transform:scaleX(0)}to{transform:scaleX(1)}}
      @keyframes pf-pulse{0%{box-shadow:0 0 0 0 rgba(142,224,53,.55)}100%{box-shadow:0 0 0 9px rgba(142,224,53,0)}}
      @keyframes pf-float{0%,100%{transform:translateY(0) rotate(-2deg)}50%{transform:translateY(-6px) rotate(2deg)}}
      .pf-rise{animation:pf-rise .6s cubic-bezier(.2,.8,.2,1) both}
      .pf-grow{transform-origin:bottom;animation:pf-grow .8s cubic-bezier(.2,.8,.2,1) both}
      .pf-fill{transform-origin:right;animation:pf-fill .9s cubic-bezier(.2,.8,.2,1) both}
      .pf-live{animation:pf-pulse 1.8s ease-out infinite}
      .pf-float{animation:pf-float 6s ease-in-out infinite}
      @media (prefers-reduced-motion:reduce){.pf-rise,.pf-grow,.pf-fill,.pf-live,.pf-float{animation:none}}
      /* A console page takes its form controls with it. Without this an input keeps the
         browser's white box and the console's pale ink on top of it, which is unreadable.
         color-scheme dark also draws the native checkbox, the select arrow and the open
         option list in the dark, so nothing white is left inside a panel. */
      .pf-console{color-scheme:dark}
      .pf-console input:not([type=checkbox]):not([type=radio]):not([type=file]),
      .pf-console select,.pf-console textarea{background-color:rgba(255,255,255,.06);color:#eef6ea;border-color:rgba(255,255,255,.16)}
      .pf-console input::placeholder,.pf-console textarea::placeholder{color:rgba(238,246,234,.38)}
      .pf-console input:disabled,.pf-console select:disabled,.pf-console textarea:disabled{opacity:.65}
      /* A screen showing a saved copy is not live: nothing that changes a shop can be
         pressed until a read lands. A control that only reads opts back in with .pf-allow. */
      .pf-not-live button:not(.pf-allow),.pf-not-live [role=button]:not(.pf-allow){pointer-events:none;opacity:.5}
      .pf-console select option{background-color:#0b2116;color:#eef6ea}
    `}</style>
  )
}

export const CONSOLE_PAGE = 'relative min-h-screen overflow-hidden bg-[#07170f] px-4 pb-10 pt-5 text-[#eef6ea]'
export const PANEL = 'rounded-[28px] border border-white/10 bg-white/[0.045] p-4 backdrop-blur'
