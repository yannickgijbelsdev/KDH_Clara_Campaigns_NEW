// Blocks form a shallow tree: top-level blocks, and a "columns" block whose
// props.cells is an array of block lists (one level deep, no columns in columns).
// A position is { parent: null | columnsId, cell: number, index: number }.

// Columns sit on a 12-part grid (like Bootstrap): units always add up to 12.
export const GRID = 12;
export const MIN_UNITS = 2;
export const MAX_COLUMNS = 6;
export const COLUMN_PRESETS = {
  "1-1": [6, 6],
  "1-2": [4, 8],
  "2-1": [8, 4],
  "1-1-1": [4, 4, 4],
  "1-1-1-1": [3, 3, 3, 3],
  "1-2-1": [3, 6, 3],
};

export function validUnits(u) {
  return Array.isArray(u) && u.length >= 1 && u.length <= MAX_COLUMNS
    && u.every((n) => Number.isInteger(n) && n >= 1) && u.reduce((a, b) => a + b, 0) === GRID;
}

/** The units of a columns block (custom grid first, then the old presets). */
export function columnUnits(block) {
  const p = block?.props || {};
  if (validUnits(p.units)) return p.units;
  return COLUMN_PRESETS[p.layout] || COLUMN_PRESETS["1-1"];
}

/** n columns, as even as the 12-grid allows (the remainder goes to the first ones). */
export function evenUnits(n) {
  const count = Math.max(1, Math.min(MAX_COLUMNS, n));
  const base = Math.floor(GRID / count);
  return Array.from({ length: count }, (_, i) => base + (i < GRID - base * count ? 1 : 0));
}

/** Move the divider after column i to `boundary` (in units from the left), keeping both sides at least MIN_UNITS. */
export function moveDivider(units, i, boundary) {
  if (i < 0 || i >= units.length - 1) return units;
  const before = units.slice(0, i).reduce((a, b) => a + b, 0);
  const pair = units[i] + units[i + 1];
  const left = Math.max(MIN_UNITS, Math.min(pair - MIN_UNITS, Math.round(boundary) - before));
  if (left === units[i]) return units;
  const next = [...units];
  next[i] = left;
  next[i + 1] = pair - left;
  return next;
}

const cellsOf = (b) => (Array.isArray(b?.props?.cells) ? b.props.cells : []);

export function findBlock(blocks, id) {
  for (const b of blocks || []) {
    if (b.id === id) return b;
    if (b.type === "columns") {
      for (const cell of cellsOf(b)) {
        const f = (cell || []).find((c) => c.id === id);
        if (f) return f;
      }
    }
  }
  return null;
}

/** Where a block lives. */
export function locate(blocks, id) {
  const top = (blocks || []).findIndex((b) => b.id === id);
  if (top >= 0) return { parent: null, cell: 0, index: top };
  for (const b of blocks || []) {
    if (b.type !== "columns") continue;
    const cells = cellsOf(b);
    for (let c = 0; c < cells.length; c++) {
      const i = (cells[c] || []).findIndex((x) => x.id === id);
      if (i >= 0) return { parent: b.id, cell: c, index: i };
    }
  }
  return null;
}

/** The list a position points into, and how to replace it. */
function withList(blocks, pos, fn) {
  if (!pos || pos.parent == null) return fn([...(blocks || [])]);
  return (blocks || []).map((b) => {
    if (b.id !== pos.parent) return b;
    const cells = cellsOf(b).map((c) => [...(c || [])]);
    while (cells.length <= pos.cell) cells.push([]);
    cells[pos.cell] = fn(cells[pos.cell]);
    return { ...b, props: { ...b.props, cells } };
  });
}

export function removeById(blocks, id) {
  const pos = locate(blocks, id);
  if (!pos) return [blocks, null];
  let removed = null;
  const next = withList(blocks, pos, (list) => { [removed] = list.splice(pos.index, 1); return list; });
  return [next, removed];
}

export function insertAt(blocks, pos, block) {
  if (pos?.parent != null && block.type === "columns") return blocks; // no columns inside columns
  return withList(blocks, pos, (list) => {
    const i = Math.max(0, Math.min(pos?.index ?? list.length, list.length));
    list.splice(i, 0, block);
    return list;
  });
}

/** Move a block to a position (index as seen before the move). */
export function moveTo(blocks, id, pos) {
  const from = locate(blocks, id);
  if (!from) return blocks;
  const block = findBlock(blocks, id);
  if (pos.parent === id) return blocks; // into itself
  if (pos.parent != null && block.type === "columns") return blocks;
  const same = from.parent === pos.parent && (from.parent == null || from.cell === pos.cell);
  let index = pos.index;
  if (same && index > from.index) index -= 1;
  if (same && index === from.index) return blocks;
  const [without] = removeById(blocks, id);
  return insertAt(without, { ...pos, index }, block);
}

export function updateById(blocks, id, fn) {
  return (blocks || []).map((b) => {
    if (b.id === id) return fn(b);
    if (b.type !== "columns") return b;
    let changed = false;
    const cells = cellsOf(b).map((cell) => (cell || []).map((c) => {
      if (c.id !== id) return c;
      changed = true;
      return fn(c);
    }));
    return changed ? { ...b, props: { ...b.props, cells } } : b;
  });
}

/** Deep copy with fresh ids (also for the blocks inside columns). */
export function cloneBlock(b, uid) {
  const copy = JSON.parse(JSON.stringify(b));
  copy.id = uid();
  if (copy.type === "columns") copy.props.cells = cellsOf(copy).map((cell) => (cell || []).map((c) => ({ ...c, id: uid() })));
  return copy;
}

/** Give the grid new units without losing content: blocks of removed columns move into the last one. */
export function setUnits(block, units) {
  if (!validUnits(units)) return block;
  const cells = cellsOf(block).map((c) => [...(c || [])]);
  while (cells.length < units.length) cells.push([]);
  while (cells.length > units.length) {
    const extra = cells.pop();
    cells[cells.length - 1].push(...extra);
  }
  const preset = Object.keys(COLUMN_PRESETS).find((k) => COLUMN_PRESETS[k].join() === units.join());
  return { ...block, props: { ...block.props, units, layout: preset || "custom", cells } };
}

export const setLayout = (block, layout) => setUnits(block, COLUMN_PRESETS[layout] || COLUMN_PRESETS["1-1"]);

/** Change only how many columns there are: even widths, content kept. */
export const setColumnCount = (block, n) => setUnits(block, evenUnits(n));

export function countBlocks(blocks) {
  return (blocks || []).reduce((n, b) => n + 1 + (b.type === "columns" ? cellsOf(b).reduce((m, c) => m + (c || []).length, 0) : 0), 0);
}
