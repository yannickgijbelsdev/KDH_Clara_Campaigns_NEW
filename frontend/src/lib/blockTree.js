// Blocks form a shallow tree: top-level blocks, and a "columns" block whose
// props.cells is an array of block lists (one level deep, no columns in columns).
// A position is { parent: null | columnsId, cell: number, index: number }.

export const COLUMN_LAYOUTS = {
  "1-1": [50, 50],
  "1-2": [33.33, 66.67],
  "2-1": [66.67, 33.33],
  "1-1-1": [33.33, 33.33, 33.34],
  "1-1-1-1": [25, 25, 25, 25],
};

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

/** Change the number of columns without losing content: extra cells move into the last one. */
export function setLayout(block, layout) {
  const widths = COLUMN_LAYOUTS[layout] || COLUMN_LAYOUTS["1-1"];
  const cells = cellsOf(block).map((c) => [...(c || [])]);
  while (cells.length < widths.length) cells.push([]);
  while (cells.length > widths.length) {
    const extra = cells.pop();
    cells[cells.length - 1].push(...extra);
  }
  return { ...block, props: { ...block.props, layout, cells } };
}

export function countBlocks(blocks) {
  return (blocks || []).reduce((n, b) => n + 1 + (b.type === "columns" ? cellsOf(b).reduce((m, c) => m + (c || []).length, 0) : 0), 0);
}
