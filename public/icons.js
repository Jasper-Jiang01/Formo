const svg = (body, cls = "", size = 16) =>
  `<svg class="ui-ic${cls ? " " + cls : ""}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

export const ic = {
  // 8 Node kinds
  asset: () =>
    svg(
      '<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.5-3.5a2 2 0 0 0-2.8 0L6 20"/>',
    ),
  brief: () =>
    svg(
      '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z"/><path d="M14 2v6h6"/><path d="M8 13h8"/><path d="M8 17h5"/>',
    ),
  palette: () =>
    svg(
      '<circle cx="13.5" cy="6.5" r=".75" fill="currentColor"/><circle cx="17.5" cy="10.5" r=".75" fill="currentColor"/><circle cx="8.5" cy="7.5" r=".75" fill="currentColor"/><circle cx="6.5" cy="12.5" r=".75" fill="currentColor"/><path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.9 0 1.6-.7 1.6-1.6 0-.4-.2-.8-.4-1.1-.3-.3-.4-.7-.4-1.1 0-.9.7-1.6 1.6-1.6H16c3.3 0 6-2.7 6-6 0-4.9-4.5-8.6-10-8.6Z"/>',
    ),
  layout: () =>
    svg(
      '<rect x="3" y="3" width="18" height="18" rx="2.5"/><path d="M3 9h18"/><path d="M9 21V9"/>',
    ),
  style: () =>
    svg(
      '<path d="m12 3 8 4.5v9L12 21l-8-4.5v-9L12 3Z"/><path d="m12 12 8-4.5"/><path d="M12 12v9"/><path d="M12 12 4 7.5"/>',
    ),
  generate: () =>
    svg(
      '<path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3Z"/>',
    ),
  edit: () =>
    svg(
      '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
    ),
  export: () =>
    svg(
      '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/><path d="M12 15V3"/>',
    ),

  // UI micro-icons
  plus: (s = 15) => svg('<path d="M12 5v14"/><path d="M5 12h14"/>', "", s),
  minus: (s = 15) => svg('<path d="M5 12h14"/>', "", s),
  x: (s = 15) => svg('<path d="M18 6 6 18"/><path d="m6 6 12 12"/>', "", s),
  more: () =>
    svg(
      '<circle cx="6" cy="12" r="1.4" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none"/><circle cx="18" cy="12" r="1.4" fill="currentColor" stroke="none"/>',
      "",
      16,
    ),
  chevronDown: () => svg('<path d="m6 9 6 6 6-6"/>', "chev", 14),
  cloudCheck: () =>
    svg(
      '<path d="M17.5 19H9a7 7 0 1 1 6.7-9h1.8a4.5 4.5 0 0 1 0 9Z"/><path d="m9 14 2 2 4-4"/>',
      "",
      14,
    ),
  sparkle: (s = 14) =>
    svg(
      '<path d="m12 3-1.8 5.2a2 2 0 0 1-1.2 1.2L3.8 11.2 9 13a2 2 0 0 1 1.2 1.2L12 19.4l1.8-5.2a2 2 0 0 1 1.2-1.2l5.2-1.8-5.2-1.8a2 2 0 0 1-1.2-1.2Z"/>',
      "",
      s,
    ),
  arrowUp: (s = 15) => svg('<path d="m5 12 7-7 7 7"/><path d="M12 19V5"/>', "", s),
  refresh: (s = 14) =>
    svg('<path d="M21 12a9 9 0 1 1-2.64-6.36L21 8"/><path d="M21 3v5h-5"/>', "", s),
  check: (s = 13) => svg('<path d="M20 6 9 17l-5-5"/>', "", s),
  lock: (s = 12) =>
    svg(
      '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
      "",
      s,
    ),
  star: (s = 14) =>
    svg(
      '<polygon points="12 2 15.1 8.3 22 9.3 17 14.1 18.2 21 12 17.8 5.8 21 7 14.1 2 9.3 8.9 8.3 12 2"/>',
      "",
      s,
    ),
  upload: (s = 15) =>
    svg(
      '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m17 8-5-5-5 5"/><path d="M12 3v12"/>',
      "",
      s,
    ),
  squareX: (s = 14) =>
    svg('<rect x="3" y="3" width="18" height="18" rx="3"/><path d="m9 9 6 6"/><path d="m15 9-6 6"/>', "", s),
  branch: (s = 12) =>
    svg(
      '<line x1="6" y1="3" x2="6" y2="15"/><circle cx="18" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M18 9a9 9 0 0 1-9 9"/>',
      "",
      s,
    ),
};
